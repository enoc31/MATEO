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
import { ekklesiaV2Api } from '../../services/ekklesiaV2Api';

describe('ExpensesHub v2', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  it('shows the treasury view to a Líder de ministerio who is also Tesorero', async () => {
    render(
      <ExpensesHubContent
        navigate={vi.fn()}
        actor={{ userId: 'u-lid-tes', roles: ['lider_ministerio', 'tesorero'], ongId: 'ong-sim' }}
      />,
    );

    expect(
      await screen.findByRole('heading', { name: /Gastos y Órdenes de Pago/i }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: /Mis solicitudes de gasto/i }),
    ).not.toBeInTheDocument();
  });

  it("shows the whole hub to a Líder de ministerio who is also Pastor, with both roles' actions", async () => {
    render(
      <ExpensesHubContent
        navigate={vi.fn()}
        actor={{ userId: 'u-pas-lid', roles: ['pastor', 'lider_ministerio'], ongId: 'ong-sim' }}
      />,
    );

    expect(
      await screen.findByRole('heading', { name: /Gastos y Órdenes de Pago/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Registrar solicitud/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Registrar gasto/i })).not.toBeInTheDocument();
  });

  it('shows only own solicitudes and Registrar solicitud button for lider_ministerio', async () => {
    const overview = await ekklesiaV2Api.getOverview('ong-sim');
    const tipo = overview.tipos_gasto[0];
    await ekklesiaV2Api.submitLeaderRequest(
      {
        tipo_gasto_id: tipo.id,
        partida_id: tipo.partida_id,
        tercero_id: null,
        tercero_nombre: null,
        ministerio_o_fondo: 'Jóvenes',
        descripcion: 'Transporte retiro juvenil',
        moneda_original: 'USD',
        monto_original: 60,
        tasa_bcv: null,
        fecha_gasto: '2026-12-05',
        documento: {
          tipo_documento: 'recibo',
          numero_documento: 'REC-01',
          fecha_documento: '2026-12-05',
          adjunto_url: 'https://example.com/rec01.jpg',
        },
      },
      { ongId: 'ong-sim', userId: 'u-lid', roles: ['lider_ministerio'] },
    );

    const navigate = vi.fn();
    render(
      <ExpensesHubContent
        navigate={navigate}
        actor={{ userId: 'u-lid', roles: ['lider_ministerio'], ongId: 'ong-sim' }}
      />,
    );

    expect(
      await screen.findByRole('heading', { name: /Mis solicitudes de gasto/i }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Transporte retiro juvenil/i)).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: /Gastos y OP/i })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Registrar solicitud/i }));
    expect(navigate).toHaveBeenCalledWith('/app/registrar-gasto');
  });

  it('allows tesorero to emit OP from Solicitudes por atender and sign OP', async () => {
    const overview = await ekklesiaV2Api.getOverview('ong-sim');
    const tipo = overview.tipos_gasto[0];
    await ekklesiaV2Api.submitLeaderRequest(
      {
        tipo_gasto_id: tipo.id,
        partida_id: tipo.partida_id,
        tercero_id: null,
        tercero_nombre: null,
        ministerio_o_fondo: 'Templo',
        descripcion: 'Mantenimiento luces',
        moneda_original: 'USD',
        monto_original: 150,
        tasa_bcv: null,
        fecha_gasto: '2026-12-05',
        documento: {
          tipo_documento: 'factura',
          numero_documento: 'FAC-88',
          fecha_documento: '2026-12-05',
          adjunto_url: 'https://example.com/fac88.pdf',
        },
      },
      { ongId: 'ong-sim', userId: 'u-lid', roles: ['lider_ministerio'] },
    );

    const navigate = vi.fn();
    render(
      <ExpensesHubContent
        navigate={navigate}
        actor={{ userId: 'u-tes', roles: ['tesorero'], ongId: 'ong-sim' }}
      />,
    );

    expect(
      await screen.findByRole('heading', { name: /Gastos y Órdenes de Pago/i }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: /Solicitudes por atender/i }));
    expect(await screen.findByText(/Mantenimiento luces/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Emitir OP/i }));
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(/OP-2026-00001/);
    });

    fireEvent.click(screen.getByRole('tab', { name: /Gastos y OP/i }));
    expect(await screen.findByText(/Sin segunda firma/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^Firmar$/i }));
    await waitFor(() => {
      expect(screen.queryByText(/Sin segunda firma/i)).not.toBeInTheDocument();
    });
  });
});
