import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';

const roles = vi.hoisted(() => vi.fn());
const perfil = vi.hoisted(() => ({ aprobado: true }));
const update = vi.hoisted(() => vi.fn());
const account = vi.hoisted(() => ({
  id: 'u-1',
  email: 'ana@example.com',
  user_metadata: { rol: 'super_admin', aprobado: true },
}));

vi.mock('../services/api', () => ({ isSimulationMode: false }));
vi.mock('../utils/bcvSync', () => ({ checkAndSyncBCVRate: () => Promise.resolve() }));
vi.mock('../supabaseClient', () => ({
  supabase: {
    auth: {
      getSession: () => Promise.resolve({ data: { session: { user: account } } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => undefined } } }),
    },
    from: (table: string) =>
      table === 'usuario_roles'
        ? { select: () => ({ eq: roles }) }
        : {
            update,
            select: () => ({
              eq: () => ({
                single: () =>
                  Promise.resolve({
                    data: { id: 'u-1', aprobado: perfil.aprobado, ong_id: null },
                    error: null,
                  }),
              }),
            }),
          },
  },
}));

import { AuthProvider, useAuth } from './AuthContext';

const Sesion = () => {
  const { profile, loading, authError } = useAuth();
  if (loading) return null;
  return (
    <>
      <p>roles: {profile ? profile.roles.join(',') : 'sin perfil'}</p>
      {profile && !profile.aprobado && <p>pendiente de aprobación</p>}
      {authError && <p role="alert">{authError}</p>}
    </>
  );
};

const abrirSesion = () =>
  render(
    <AuthProvider>
      <Sesion />
    </AuthProvider>,
  );

describe('The session with Supabase: roles come only from the role table', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    perfil.aprobado = true;
  });

  it('signing in does not approve the profile, and without approval no role counts', async () => {
    perfil.aprobado = false;
    roles.mockResolvedValue({ data: [{ rol: 'admin_iglesia' }], error: null });
    abrirSesion();
    expect(await screen.findByText('pendiente de aprobación')).toBeInTheDocument();
    expect(screen.getByText('roles:')).toBeInTheDocument();
    expect(update).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('ignores the role in the metadata of the account', async () => {
    roles.mockResolvedValue({ data: [{ rol: 'pastor' }, { rol: 'tesorero' }], error: null });
    abrirSesion();
    expect(await screen.findByText('roles: pastor,tesorero')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it.each([
    ['cannot be read', { data: null, error: { message: 'timeout' } }],
    ['has none of theirs', { data: [], error: null }],
  ])('shows an error, and no profile, when the table %s', async (_case, answer) => {
    roles.mockResolvedValue(answer);
    abrirSesion();
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByText('roles: sin perfil')).toBeInTheDocument();
  });
});
