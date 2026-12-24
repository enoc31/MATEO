import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

vi.mock('../../supabaseConfig', () => ({
  supabaseConfig: {
    url: 'https://placeholder-url.supabase.co',
    anonKey: 'placeholder-anon-key',
    isSimulationMode: true,
  },
}));

import { AnticiposContent } from './AnticiposPage';
import { ekklesiaV2Api } from '../../services/ekklesiaV2Api';

const validDoc = {
  tipo_documento: 'factura' as const,
  numero_documento: 'FAC-22',
  fecha_documento: '2026-12-06',
  adjunto_url: 'https://example.com/fac22.pdf',
};

describe('AnticiposPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('creates an advance, warns on partida change when applying, and restricts return to admin', async () => {
    const overview = await ekklesiaV2Api.getOverview('ong-sim');
    const partidaA = overview.partidas[0];
    const partidaB = overview.partidas[1];
    const tipoB =
      overview.tipos_gasto.find((t) => t.partida_id === partidaB.id) ?? overview.tipos_gasto[0];
    const tercero = overview.terceros[0];

    const opB = await ekklesiaV2Api.registerDirectExpense(
      {
        tipo_gasto_id: tipoB.id,
        partida_id: partidaB.id,
        tercero_id: tercero.id,
        tercero_nombre: tercero.nombre,
        descripcion: 'OP en partida diferente',
        moneda_original: 'USD',
        monto_original: 60,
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

    const { unmount } = render(
      <AnticiposContent
        navigate={vi.fn()}
        actor={{ ongId: 'ong-sim', userId: 'u-1', roles: ['tesorero'] }}
      />,
    );

    await waitFor(() => {
      expect(screen.getByLabelText(/Monto \(USD\)/i)).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/Partida presupuestaria/i), {
      target: { value: partidaA.id },
    });
    fireEvent.change(screen.getByLabelText(/Monto \(USD\)/i), { target: { value: '100' } });
    fireEvent.change(screen.getByLabelText(/Referencia bancaria/i), {
      target: { value: 'TRF-ANT-1' },
    });
    fireEvent.change(screen.getByLabelText(/Descripción del anticipo/i), {
      target: { value: 'Anticipo prueba' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Otorgar Anticipo/i }));

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(/Anticipo/i);
    });

    // Tesorero cannot see "Devolver saldo"
    expect(screen.queryByRole('button', { name: /Devolver saldo/i })).not.toBeInTheDocument();

    // Apply to OP in partidaB -> shows partida change warning
    fireEvent.click(screen.getByRole('button', { name: /Aplicar a OP/i }));
    fireEvent.change(screen.getByLabelText(/Orden de Pago del mismo proveedor/i), {
      target: { value: opB.orden_pago.id },
    });
    expect(screen.getByRole('note')).toHaveTextContent(/Cambio de partida presupuestaria/i);

    fireEvent.click(screen.getByRole('button', { name: /Confirmar aplicación/i }));
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(/aplicado/i);
    });

    unmount();

    // Admin sees "Devolver saldo"
    render(
      <AnticiposContent
        navigate={vi.fn()}
        actor={{ ongId: 'ong-sim', userId: 'u-adm', roles: ['administrador'] }}
      />,
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Devolver saldo/i })).toBeInTheDocument();
    });
  });
});
