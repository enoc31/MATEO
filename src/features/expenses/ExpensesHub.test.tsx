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

import { ExpensesHubContent } from './ExpensesHub';
import { ekklesiaExpensesApi } from '../../services/ekklesiaExpensesApi';

describe('ExpensesHub (Mateo Ekklesia)', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  it('renders KPIs, opens registration modal with live double-entry & budget preview, and posts a contado expense', async () => {
    const navigate = vi.fn();
    render(
      <ExpensesHubContent
        navigate={navigate}
        actor={{ userId: 'u-tes', role: 'tesorero', ongId: 'ong-sim' }}
      />,
    );

    expect(await screen.findByRole('heading', { name: /^Gastos$/i })).toBeInTheDocument();
    expect(screen.getByText(/TOTAL CONTABILIZADO/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Registrar Gasto/i }));
    expect(await screen.findByText(/Registrar Gasto Ekklesia/i)).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText(/Pago factura de electricidad/i), {
      target: { value: 'Factura electricidad templo' },
    });
    fireEvent.change(screen.getByPlaceholderText('0.00'), {
      target: { value: '120' },
    });

    expect(await screen.findByTestId('journal-preview')).toBeInTheDocument();
    expect(screen.getByText(/Cuadre exacto/i)).toBeInTheDocument();
    expect(screen.getByTestId('budget-impact-preview')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Contabilizar Gasto/i }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    expect(await screen.findByText(/\$120,00/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Listado de Gastos/i }));
    expect(await screen.findByText(/Factura electricidad templo/i)).toBeInTheDocument();
  });

  it('shows Por Aprobar badge for lider_ministerio submission and allows tesorero approval', async () => {
    const cuentas = await ekklesiaExpensesApi.getPlanCuentas('ong-sim');
    const servicios = cuentas.find((c) => c.codigo === '5.2.02')!;
    const cajaUsd = cuentas.find((c) => c.codigo === '1.1.01')!;
    const today = new Date().toISOString().slice(0, 10);

    await ekklesiaExpensesApi.registerExpense(
      {
        fecha_gasto: today,
        descripcion: 'Agua potable culto dominical',
        cuenta_gasto_id: servicios.id,
        cuenta_contrapartida_id: cajaUsd.id,
        modalidad_pago: 'contado',
        moneda_original: 'USD',
        monto_original: 65,
        tasa_bcv: null,
        proveedor: 'Hidrológica',
        ministerio_o_fondo: '',
        referencia_pago: null,
        comprobante_url: null,
        autorizar_sobregiro: false,
        justificacion_sobregiro: null,
      },
      { role: 'lider_ministerio', userId: 'u-lid', ongId: 'ong-sim' },
    );

    render(
      <ExpensesHubContent
        navigate={vi.fn()}
        actor={{ userId: 'u-tes', role: 'tesorero', ongId: 'ong-sim' }}
      />,
    );

    expect(await screen.findByTestId('pending-approval-badge')).toHaveTextContent('1');
    fireEvent.click(screen.getByRole('tab', { name: /Por Aprobar/i }));
    expect(await screen.findByText(/Agua potable culto dominical/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^Aprobar$/i }));
    await waitFor(() => {
      expect(screen.queryByTestId('pending-approval-badge')).not.toBeInTheDocument();
    });
  });

  it('handles Cuentas por Pagar settlement with VES FX differential preview and voiding with contra-asiento', async () => {
    const cuentas = await ekklesiaExpensesApi.getPlanCuentas('ong-sim');
    const mant = cuentas.find((c) => c.codigo === '5.2.03')!;
    const cxp = cuentas.find((c) => c.codigo === '2.1.01')!;
    const today = new Date().toISOString().slice(0, 10);

    await ekklesiaExpensesApi.registerExpense(
      {
        fecha_gasto: today,
        descripcion: 'Pintura fachada',
        cuenta_gasto_id: mant.id,
        cuenta_contrapartida_id: cxp.id,
        modalidad_pago: 'por_pagar',
        moneda_original: 'VES',
        monto_original: 4000,
        tasa_bcv: 40,
        proveedor: 'Ferretería Central',
        ministerio_o_fondo: '',
        referencia_pago: null,
        comprobante_url: null,
        autorizar_sobregiro: false,
        justificacion_sobregiro: null,
      },
      { role: 'tesorero', userId: 'u-tes', ongId: 'ong-sim' },
    );

    render(
      <ExpensesHubContent
        navigate={vi.fn()}
        actor={{ userId: 'u-tes', role: 'tesorero', ongId: 'ong-sim' }}
      />,
    );

    expect(await screen.findByTestId('pending-cxp-badge')).toHaveTextContent('1');
    fireEvent.click(screen.getByRole('tab', { name: /Cuentas por Pagar/i }));
    expect(await screen.findByText(/Pintura fachada/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Registrar Pago/i }));
    expect(await screen.findByTestId('pay-journal-preview')).toBeInTheDocument();
    expect(screen.getByText(/Ganancia Cambiaria/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Confirmar Pago/i }));
    await waitFor(() => {
      expect(screen.queryByTestId('pending-cxp-badge')).not.toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('tab', { name: /Listado de Gastos/i }));
    fireEvent.click(await screen.findByRole('button', { name: /^Anular$/i }));
    fireEvent.change(screen.getByPlaceholderText(/Factura duplicada/i), {
      target: { value: 'Error de proveedor' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Confirmar Anulación/i }));

    await waitFor(() => {
      expect(screen.getByText('Anulado')).toBeInTheDocument();
    });
  });

  it('hides Registrar Gasto button for read-only auditor_iglesia role', async () => {
    render(
      <ExpensesHubContent
        navigate={vi.fn()}
        actor={{ userId: 'u-aud', role: 'auditor_iglesia', ongId: 'ong-sim' }}
      />,
    );

    expect(await screen.findByRole('heading', { name: /^Gastos$/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Registrar Gasto/i })).not.toBeInTheDocument();
  });
});
