import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('../../supabaseConfig', () => ({
  supabaseConfig: {
    url: 'https://placeholder-url.supabase.co',
    anonKey: 'placeholder-anon-key',
    isSimulationMode: true,
  },
}));

import { IngresosGastosDashboardContent } from './IngresosGastosDashboardPage';

describe('IngresosGastosDashboardPage', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('blocks lider_ministerio from financial dashboard', () => {
    render(
      <IngresosGastosDashboardContent
        navigate={vi.fn()}
        actor={{ userId: 'u-lid', roles: ['lider_ministerio'], ongId: 'ong-sim' }}
      />,
    );
    expect(screen.getByText(/Acceso restringido al tablero financiero/i)).toBeInTheDocument();
  });

  it('renders IngresosGastosCards for tesorero', async () => {
    render(
      <IngresosGastosDashboardContent
        navigate={vi.fn()}
        actor={{ userId: 'u-tes', roles: ['tesorero'], ongId: 'ong-sim' }}
      />,
    );
    expect(
      await screen.findByRole('heading', { name: /Tablero de Ingresos y Gastos/i }),
    ).toBeInTheDocument();
    expect(await screen.findByTestId('card-ingresos-categoria')).toBeInTheDocument();
  });
});
