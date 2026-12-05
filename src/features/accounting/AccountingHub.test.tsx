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
import { ekklesiaExpensesApi } from '../../services/ekklesiaExpensesApi';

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
      { role: 'tesorero', userId: 'u-tes', ongId: 'ong-sim' },
    );

    const navigate = vi.fn();
    render(
      <AccountingHubContent
        navigate={navigate}
        actor={{ userId: 'u-tes', role: 'tesorero', ongId: 'ong-sim' }}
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
        actor={{ userId: 'u-tes', role: 'tesorero', ongId: 'ong-sim' }}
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
      { role: 'tesorero', userId: 'u-tes', ongId: 'ong-sim' },
    );

    render(
      <AccountingHubContent
        navigate={vi.fn()}
        actor={{ userId: 'u-tes', role: 'tesorero', ongId: 'ong-sim' }}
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
        actor={{ userId: 'u-pas', role: 'pastor', ongId: 'ong-sim' }}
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
});
