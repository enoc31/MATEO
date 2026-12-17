import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

vi.mock('../../supabaseConfig', () => ({
  supabaseConfig: {
    url: 'https://placeholder-url.supabase.co',
    anonKey: 'placeholder-anon-key',
    isSimulationMode: true,
  },
}));

import { AccountingHubContent } from './AccountingHub';
import { JournalLedgerTab } from './JournalLedgerTab';
import { ekklesiaExpensesApi } from '../../services/ekklesiaExpensesApi';
import { ekklesiaV2Api } from '../../services/ekklesiaV2Api';
import type { AsientoContable } from '../../services/ekklesiaAccountingTypes';

describe('AccountingHub (Mateo Ekklesia)', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  it('displays journal entries with balanced Debe/Haber lines and quick navigation links', async () => {
    const cuentas = await ekklesiaExpensesApi.getPlanCuentas('ong-sim');
    const servicios = cuentas.find((c) => c.codigo === '5.2.02')!;
    const cajaUsd = cuentas.find((c) => c.codigo === '1.1.01')!;
    const today = new Date().toISOString().slice(0, 10);

    await ekklesiaExpensesApi.registerExpense(
      {
        fecha_gasto: today,
        descripcion: 'Pago internet iglesia',
        cuenta_gasto_id: servicios.id,
        cuenta_contrapartida_id: cajaUsd.id,
        modalidad_pago: 'contado',
        moneda_original: 'USD',
        monto_original: 95,
        tasa_bcv: null,
        proveedor: 'ISP Local',
        ministerio_o_fondo: '',
        referencia_pago: null,
        comprobante_url: null,
        autorizar_sobregiro: false,
        justificacion_sobregiro: null,
      },
      { roles: ['tesorero'], userId: 'u-tes', ongId: 'ong-sim' },
    );

    const navigate = vi.fn();
    render(
      <AccountingHubContent
        navigate={navigate}
        actor={{ userId: 'u-tes', roles: ['tesorero'], ongId: 'ong-sim' }}
      />,
    );

    expect(
      await screen.findByRole('heading', { name: /Contabilidad y Presupuesto/i }),
    ).toBeInTheDocument();
    expect(await screen.findByText(/GAS-\d{4}-0001 — Pago internet iglesia/i)).toBeInTheDocument();
    expect(screen.getByText(/Debe = Haber/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Conciliación/i }));
    expect(navigate).toHaveBeenCalledWith('/app/reconciliation');
  });

  it('allows creating a new subaccount in Plan de Cuentas and toggling active state', async () => {
    render(
      <AccountingHubContent
        navigate={vi.fn()}
        actor={{ userId: 'u-tes', roles: ['tesorero'], ongId: 'ong-sim' }}
      />,
    );

    expect(await screen.findByText(/Contabilidad y Presupuesto/i)).toBeInTheDocument();

    fireEvent.click(screen.getByText('Plan de Cuentas'));
    expect(await screen.findByTestId('chart-of-accounts-tab')).toBeInTheDocument();
    expect(screen.getByText(/Ganancia por Diferencial Cambiario/i)).toBeInTheDocument();

    fireEvent.click(screen.getByText(/Nueva Subcuenta/i));
    fireEvent.change(screen.getByPlaceholderText(/Ej: 5\.3\.05/i), {
      target: { value: '5.3.05' },
    });
    fireEvent.change(screen.getByPlaceholderText(/Ministerio de Comunicaciones/i), {
      target: { value: 'Ministerio de Medios Digitales' },
    });
    fireEvent.click(screen.getByText(/Guardar Cuenta/i));

    expect(await screen.findByText(/Ministerio de Medios Digitales/i)).toBeInTheDocument();
  }, 15000);

  it('shows budget KPIs, detects overdraft badge, and allows creating a new budget allocation', async () => {
    const cuentas = await ekklesiaExpensesApi.getPlanCuentas('ong-sim');
    const servicios = cuentas.find((c) => c.codigo === '5.2.02')!;
    const cajaUsd = cuentas.find((c) => c.codigo === '1.1.01')!;
    const today = new Date().toISOString().slice(0, 10);

    // Exceeds default 500 budget on 5.2.02 -> triggers Sobregiro indicator
    await ekklesiaExpensesApi.registerExpense(
      {
        fecha_gasto: today,
        descripcion: 'Reparación transformador',
        cuenta_gasto_id: servicios.id,
        cuenta_contrapartida_id: cajaUsd.id,
        modalidad_pago: 'contado',
        moneda_original: 'USD',
        monto_original: 620,
        tasa_bcv: null,
        proveedor: null,
        ministerio_o_fondo: '',
        referencia_pago: null,
        comprobante_url: null,
        autorizar_sobregiro: true,
        justificacion_sobregiro: 'Emergencia aprobada',
      },
      { roles: ['tesorero'], userId: 'u-tes', ongId: 'ong-sim' },
    );

    render(
      <AccountingHubContent
        navigate={vi.fn()}
        actor={{ userId: 'u-tes', roles: ['tesorero'], ongId: 'ong-sim' }}
      />,
    );

    expect(
      await screen.findByRole('heading', { name: /Contabilidad y Presupuesto/i }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Presupuesto Ekklesia/i }));
    expect(await screen.findByTestId('ekklesia-budgets-tab')).toBeInTheDocument();
    expect(screen.getByText('Sobregiro')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Asignar Presupuesto/i }));
    fireEvent.change(screen.getByPlaceholderText(/Alabanza, Misiones/i), {
      target: { value: 'Jóvenes' },
    });
    fireEvent.change(screen.getByPlaceholderText('500.00'), {
      target: { value: '350' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Guardar Presupuesto/i }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(await screen.findByText(/Jóvenes/i)).toBeInTheDocument();
  });

  it('renders read-only mode for pastor role without management buttons', async () => {
    render(
      <AccountingHubContent
        navigate={vi.fn()}
        actor={{ userId: 'u-pas', roles: ['pastor'], ongId: 'ong-sim' }}
      />,
    );

    expect(
      await screen.findByRole('heading', { name: /Contabilidad y Presupuesto/i }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Plan de Cuentas/i }));
    expect(screen.queryByRole('button', { name: /Nueva Subcuenta/i })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Presupuesto Ekklesia/i }));
    expect(screen.queryByRole('button', { name: /Asignar Presupuesto/i })).not.toBeInTheDocument();
  });

  it('shows 4 budget figures (Asignado, Comprometido, Ejecutado, Disponible) and creates partida budget', async () => {
    const overview = await ekklesiaV2Api.getOverview('ong-sim');
    const partida = overview.partidas[0];
    const cajaCuenta =
      overview.cuentas_pago.find((c) => c.tipo === 'caja') ?? overview.cuentas_pago[0];

    // Create an advance to generate Comprometido = 125
    await ekklesiaV2Api.createAdvance(
      {
        fecha: new Date().toISOString().slice(0, 10),
        tercero_id: overview.terceros[0].id,
        partida_id: partida.id,
        descripcion: 'Anticipo ayuda alimentaria',
        moneda_original: 'USD',
        monto_original: 125,
        tasa_bcv: null,
        cuenta_pago_id: cajaCuenta.id,
        referencia_bancaria: cajaCuenta.tipo === 'banco' ? 'REF-125' : null,
        comprobante_caja: cajaCuenta.tipo === 'caja' ? 'COMP-125' : null,
        autorizar_sobregiro: false,
        justificacion_sobregiro: null,
      },
      { userId: 'u-tes', roles: ['tesorero'], ongId: 'ong-sim' },
    );

    render(
      <AccountingHubContent
        navigate={vi.fn()}
        actor={{ userId: 'u-tes', roles: ['tesorero'], ongId: 'ong-sim' }}
        tipoOrganizacion="ekklesia"
      />,
    );

    expect(
      await screen.findByRole('heading', { name: /Contabilidad y Presupuesto/i }),
    ).toBeInTheDocument();
    // Legacy EEFF button is hidden in Ekklesia
    expect(screen.queryByRole('button', { name: /EEFF/i })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Presupuesto Ekklesia/i }));
    expect(await screen.findByTestId('ekklesia-budgets-tab')).toBeInTheDocument();

    // Verify 5 KPIs and 4 table columns
    expect(screen.getByText(/TOTAL COMPROMETIDO \(USD\)/i)).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Asignado' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Comprometido' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Ejecutado' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Disponible' })).toBeInTheDocument();
    expect(screen.getAllByText(/125[.,]00/).length).toBeGreaterThanOrEqual(1);

    // Create new partida budget
    fireEvent.click(screen.getByRole('button', { name: /Asignar Presupuesto/i }));
    expect(screen.getByLabelText(/Partida de Presupuesto/i)).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText(/Alabanza, Misiones/i), {
      target: { value: 'Misiones' },
    });
    fireEvent.change(screen.getByPlaceholderText('500.00'), {
      target: { value: '750' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Guardar Presupuesto/i }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(await screen.findByText(/Misiones/i)).toBeInTheDocument();
  });

  it('displays and filters anticipo, aplicacion_anticipo, and devolucion_anticipo journal entries', () => {
    const asientos: AsientoContable[] = [
      {
        id: 'as-1',
        ong_id: 'ong-sim',
        numero_asiento: 10,
        fecha: '2026-12-07',
        descripcion: 'Entrega anticipo ANT-0001',
        tipo: 'anticipo',
        origen_tipo: 'anticipo_ekklesia',
        origen_id: 'ant-1',
        asiento_reversa_id: null,
        estado: 'contabilizado',
        creado_por: 'u-tes',
        lineas: [
          {
            id: 'l1',
            asiento_id: 'as-1',
            ong_id: 'ong-sim',
            cuenta_id: 'c1',
            cuenta_codigo: '1.1.06',
            cuenta_nombre: 'Anticipos',
            descripcion: 'Anticipo',
            debe: 200,
            haber: 0,
          },
          {
            id: 'l2',
            asiento_id: 'as-1',
            ong_id: 'ong-sim',
            cuenta_id: 'c2',
            cuenta_codigo: '1.1.01',
            cuenta_nombre: 'Caja USD',
            descripcion: 'Salida caja',
            debe: 0,
            haber: 200,
          },
        ],
      },
      {
        id: 'as-2',
        ong_id: 'ong-sim',
        numero_asiento: 11,
        fecha: '2026-12-07',
        descripcion: 'Aplicación anticipo a OP-2026-00001',
        tipo: 'aplicacion_anticipo',
        origen_tipo: 'anticipo_ekklesia',
        origen_id: 'ant-1',
        asiento_reversa_id: null,
        estado: 'contabilizado',
        creado_por: 'u-tes',
        lineas: [],
      },
      {
        id: 'as-3',
        ong_id: 'ong-sim',
        numero_asiento: 12,
        fecha: '2026-12-07',
        descripcion: 'Devolución saldo anticipo ANT-0001',
        tipo: 'devolucion_anticipo',
        origen_tipo: 'anticipo_ekklesia',
        origen_id: 'ant-1',
        asiento_reversa_id: null,
        estado: 'contabilizado',
        creado_por: 'u-adm',
        lineas: [],
      },
    ];

    render(<JournalLedgerTab asientos={asientos} />);

    expect(screen.getByText('Entrega anticipo ANT-0001')).toBeInTheDocument();
    expect(screen.getByText('Aplicación anticipo a OP-2026-00001')).toBeInTheDocument();
    expect(screen.getByText('Devolución saldo anticipo ANT-0001')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Filtrar por tipo de asiento'), {
      target: { value: 'devolucion_anticipo' },
    });

    expect(screen.queryByText('Entrega anticipo ANT-0001')).not.toBeInTheDocument();
    expect(screen.getByText('Devolución saldo anticipo ANT-0001')).toBeInTheDocument();
  });
});
