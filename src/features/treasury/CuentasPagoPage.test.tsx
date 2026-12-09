import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

vi.mock('../../supabaseConfig', () => ({
  supabaseConfig: {
    url: 'https://placeholder-url.supabase.co',
    anonKey: 'placeholder-anon-key',
    isSimulationMode: true,
  },
}));

import { CuentasPagoContent } from './CuentasPagoPage';

describe('CuentasPagoPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('lists payment accounts, creates a new account linked to 1.1.x, and toggles active status', async () => {
    render(
      <CuentasPagoContent
        navigate={vi.fn()}
        actor={{ ongId: 'ong-sim', userId: 'u-1', roles: ['tesorero'] }}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText(/Banco Mercantil/i)).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/Nombre/i), {
      target: { value: 'Banco Plaza USD' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Agregar cuenta/i }));

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(/Banco Plaza USD/i);
    });

    expect(screen.getByText('Banco Plaza USD')).toBeInTheDocument();

    const toggleButtons = screen.getAllByRole('button', { name: 'Desactivar' });
    fireEvent.click(toggleButtons[0]);

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(/desactivada/i);
    });
  });
});
