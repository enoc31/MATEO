import { describe, expect, it, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';

vi.mock('../../supabaseConfig', () => ({
  supabaseConfig: {
    url: 'https://placeholder-url.supabase.co',
    anonKey: 'placeholder-anon-key',
    isSimulationMode: true,
  },
}));

import { PagosPendientesContent } from './PagosPendientesPage';
import { ekklesiaV2Api } from '../../services/ekklesiaV2Api';

const validDoc = {
  tipo_documento: 'factura' as const,
  numero_documento: 'FAC-10',
  fecha_documento: '2026-12-06',
  adjunto_url: 'https://example.com/fac.pdf',
};

describe('PagosPendientesPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('lists pending OPs, enforces same-provider selection, executes payment and reverses it', async () => {
    const overview = await ekklesiaV2Api.getOverview('ong-sim');
    const tipo = overview.tipos_gasto[0];
    const t1 = overview.terceros[0];
    const t2 = overview.terceros[1];

    const op1 = await ekklesiaV2Api.registerDirectExpense(
      {
        tipo_gasto_id: tipo.id,
        partida_id: tipo.partida_id,
        tercero_id: t1.id,
        tercero_nombre: t1.nombre,
        descripcion: 'Servicio OP 1',
        moneda_original: 'USD',
        monto_original: 80,
        tasa_bcv: null,
        fecha_gasto: '2026-12-06',
        documento: validDoc,
        pagar_ahora: false,
        cuenta_pago_id: null,
        referencia_pago: null,
        autorizar_sobregiro: false,
        justificacion_sobregiro: null,
      },
      { ongId: 'ong-sim', userId: 'u-1', roles: ['tesorero'] },
    );

    const op2 = await ekklesiaV2Api.registerDirectExpense(
      {
        tipo_gasto_id: tipo.id,
        partida_id: tipo.partida_id,
        tercero_id: t2.id,
        tercero_nombre: t2.nombre,
        descripcion: 'Servicio OP otro proveedor',
        moneda_original: 'USD',
        monto_original: 50,
        tasa_bcv: null,
        fecha_gasto: '2026-12-06',
        documento: validDoc,
        pagar_ahora: false,
        cuenta_pago_id: null,
        referencia_pago: null,
        autorizar_sobregiro: false,
        justificacion_sobregiro: null,
      },
      { ongId: 'ong-sim', userId: 'u-1', roles: ['tesorero'] },
    );

    render(
      <PagosPendientesContent
        navigate={vi.fn()}
        actor={{ ongId: 'ong-sim', userId: 'u-1', roles: ['tesorero'] }}
      />,
    );

    await waitFor(() => {
      expect(screen.getByLabelText(`Seleccionar ${op1.orden_pago.numero_op}`)).toBeInTheDocument();
    });

    const cb1 = screen.getByLabelText(`Seleccionar ${op1.orden_pago.numero_op}`);
    const cb2 = screen.getByLabelText(`Seleccionar ${op2.orden_pago.numero_op}`);
    fireEvent.click(cb1);
    expect(cb2).toBeDisabled();

    fireEvent.change(screen.getByLabelText(/Referencia bancaria/i), {
      target: { value: 'TRF-TEST-99' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Confirmar y Ejecutar Pago/i }));

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(/ejecutado/i);
    });

    // Reverse payment
    fireEvent.click(screen.getByRole('button', { name: /Reversar pago/i }));
    fireEvent.change(screen.getByLabelText(/Motivo obligatorio del reverso/i), {
      target: { value: 'Error de transferencia' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Confirmar reverso/i }));

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(/reversado/i);
    });
  });

  it('loads once on opening, and does not load again when the account changes', async () => {
    const getOverview = vi.spyOn(ekklesiaV2Api, 'getOverview');
    // Everything pending, any further load included, ends inside act.
    await act(async () => {
      render(
        <PagosPendientesContent
          navigate={vi.fn()}
          actor={{ ongId: 'ong-sim', userId: 'u-1', roles: ['tesorero'] }}
        />,
      );
    });
    const cuenta = screen.getByLabelText<HTMLSelectElement>(/Cuenta de pago/i);
    const [primera, segunda] = [...cuenta.options].map((o) => o.value);
    expect(cuenta).toHaveValue(primera);
    expect(getOverview).toHaveBeenCalledTimes(1);

    await act(async () => {
      fireEvent.change(cuenta, { target: { value: segunda } });
    });
    expect(cuenta).toHaveValue(segunda);
    expect(getOverview).toHaveBeenCalledTimes(1);
  });
});
