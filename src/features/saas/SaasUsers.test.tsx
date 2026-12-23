import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const profile = vi.hoisted(() => ({ id: 'yo', roles: ['super_admin'] }));

vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ profile }) }));
vi.mock('../../services/api', () => ({ api: { getUsers: vi.fn(), getOngs: vi.fn() } }));
vi.mock('../../services/rolesUsuarioApi', () => ({ rolesUsuarioApi: { fijarAcceso: vi.fn() } }));

import { SaasUsers } from './SaasUsers';
import { api } from '../../services/api';
import { rolesUsuarioApi } from '../../services/rolesUsuarioApi';

describe('SaasUsers: editing the access of a Usuario', () => {
  beforeEach(() => {
    vi.mocked(api.getOngs).mockResolvedValue([
      { id: 'iglesia-a', nombre: 'Iglesia A' },
      { id: 'iglesia-b', nombre: 'Iglesia B' },
    ] as never);
    vi.mocked(api.getUsers).mockResolvedValue([
      {
        id: 'u-1',
        email: 'ana@example.com',
        nombre_completo: 'Ana Díaz',
        roles: ['pastor', 'tesorero'],
        aprobado: true,
        ong_id: 'iglesia-a',
        created_at: '2026-01-01T00:00:00.000Z',
      },
    ]);
  });

  it.each([
    ['keeps every role when only the tenant changes', null, ['pastor', 'tesorero']],
    ['leaves the role chosen', 'auditor', ['auditor']],
  ])('%s', async (_case, rol, roles) => {
    render(<SaasUsers />);
    const row = (await screen.findByText('Ana Díaz')).closest('tr');
    if (!row) throw new Error('The Usuario is not shown as a table row');

    fireEvent.click(within(row).getByRole('button', { name: 'Configurar' }));
    const [ong, role] = within(row).getAllByRole('combobox');
    fireEvent.change(ong, { target: { value: 'iglesia-b' } });
    if (rol) fireEvent.change(role, { target: { value: rol } });
    fireEvent.click(within(row).getByRole('button', { name: /Guardar/i }));

    await waitFor(() =>
      expect(rolesUsuarioApi.fijarAcceso).toHaveBeenLastCalledWith(
        'u-1',
        roles,
        'iglesia-b',
        profile,
      ),
    );
  });
});
