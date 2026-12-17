import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';

vi.mock('../../supabaseConfig', () => ({
  supabaseConfig: {
    url: 'https://placeholder-url.supabase.co',
    anonKey: 'placeholder-anon-key',
    isSimulationMode: true,
  },
}));

import { TesoreriaDashboardContent } from './TesoreriaDashboardPage';
import { ekklesiaV2Api } from '../../services/ekklesiaV2Api';

describe('TesoreriaDashboardPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('renders treasury dashboard cards and navigates on action click', async () => {
    const navigate = vi.fn();
    render(
      <TesoreriaDashboardContent
        navigate={navigate}
        actor={{ ongId: 'ong-sim', userId: 'u-1', roles: ['tesorero'] }}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId('card-flujo-caja')).toBeInTheDocument();
    });

    expect(screen.getByTestId('card-saldos-cuentas')).toBeInTheDocument();
    expect(screen.getByTestId('card-pagos-pendientes')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Pagos pendientes' }));
    expect(navigate).toHaveBeenCalledWith('/app/pagos-pendientes');
  });

  it('restricts access for lider_ministerio', () => {
    const spy = vi.spyOn(ekklesiaV2Api, 'getTesoreriaDashboardData');
    render(
      <TesoreriaDashboardContent
        navigate={vi.fn()}
        actor={{ ongId: 'ong-sim', userId: 'u-2', roles: ['lider_ministerio'] }}
      />,
    );

    expect(screen.getByRole('alert')).toHaveTextContent(/Acceso restringido/i);
    expect(spy).not.toHaveBeenCalled();
  });
});
