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

import { EkklesiaRegisterExpenseContent } from './EkklesiaRegisterExpensePage';

describe('EkklesiaRegisterExpensePage', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  it('registers a direct expense with Pagar ahora and shows collapsible asiento contable', async () => {
    const navigate = vi.fn();
    render(
      <EkklesiaRegisterExpenseContent
        navigate={navigate}
        actor={{ userId: 'u-tes', roles: ['tesorero'], ongId: 'ong-sim' }}
      />,
    );

    expect(await screen.findByRole('heading', { name: /^Registrar gasto$/i })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Descripción del gasto/i), {
      target: { value: 'Compra bolsas alimentos' },
    });
    fireEvent.change(screen.getByLabelText(/Monto \*/i), {
      target: { value: '85' },
    });
    fireEvent.change(screen.getByLabelText(/Número de documento/i), {
      target: { value: 'FAC-220' },
    });
    fireEvent.change(screen.getByLabelText(/URL o archivo adjunto/i), {
      target: { value: 'https://example.com/fac220.pdf' },
    });

    fireEvent.click(screen.getByRole('button', { name: /Ver asiento contable/i }));
    expect(screen.getByTestId('asiento-contable-preview')).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText(/Pagar ahora/i));
    fireEvent.change(screen.getByLabelText(/Referencia bancaria/i), {
      target: { value: 'TRF-5566' },
    });

    fireEvent.click(screen.getByRole('button', { name: /Registrar y pagar/i }));

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(/OP-2026-00001/);
    });
  });

  it('allows inline creation of a new proveedor without leaving the screen', async () => {
    render(
      <EkklesiaRegisterExpenseContent
        navigate={vi.fn()}
        actor={{ userId: 'u-tes', roles: ['tesorero'], ongId: 'ong-sim' }}
      />,
    );

    expect(await screen.findByRole('heading', { name: /^Registrar gasto$/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Nuevo proveedor\/beneficiario/i }));
    expect(screen.getByTestId('quick-tercero-panel')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/^Nombre \*/i), {
      target: { value: 'Distribuidora Bethel' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Guardar proveedor/i }));

    await waitFor(() => {
      expect(screen.queryByTestId('quick-tercero-panel')).not.toBeInTheDocument();
    });
    expect(screen.getByPlaceholderText(/Buscar por nombre/i)).toHaveValue('Distribuidora Bethel');
  });
});
