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

import { EkklesiaExpensesConfigContent } from './EkklesiaExpensesConfigPage';

describe('EkklesiaExpensesConfigPage', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('renders 3 expense config tabs without partidas de presupuesto and updates politica de firmas', async () => {
    render(
      <EkklesiaExpensesConfigContent
        navigate={vi.fn()}
        actor={{ userId: 'u-adm', roles: ['admin_iglesia'], ongId: 'ong-sim' }}
      />,
    );

    expect(
      await screen.findByRole('heading', { name: /Configuración de gastos/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Tipos de gasto/i })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: /Partidas de presupuesto/i })).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Proveedores y beneficiarios/i })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Política de firmas/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Política de firmas/i }));
    fireEvent.change(screen.getByLabelText(/Combinación de firmantes/i), {
      target: { value: 'tesorero_pastor' },
    });
    fireEvent.change(screen.getByLabelText(/Modo de segunda firma/i), {
      target: { value: 'exigir' },
    });
    fireEvent.change(screen.getByLabelText(/Monto mínimo/i), {
      target: { value: '250' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Guardar política de firmas/i }));

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(/Política de firmas actualizada/i);
    });
  });
});
