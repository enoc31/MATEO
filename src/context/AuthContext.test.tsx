import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('../services/api', () => ({ isSimulationMode: true }));
vi.mock('../supabaseClient', () => ({ supabase: {} }));
vi.mock('../utils/bcvSync', () => ({ checkAndSyncBCVRate: () => Promise.resolve() }));

import { AuthProvider, useAuth } from './AuthContext';

const RolesDeLaSesion = () => {
  const { profile, loading } = useAuth();
  if (loading) return null;
  return <p>{profile ? profile.roles.join(',') : 'sin sesión'}</p>;
};

const iniciarSesionSimulada = (perfil: Record<string, unknown>) => {
  localStorage.setItem('cnbv_mock_session', JSON.stringify({ user: { id: 'u-1' } }));
  localStorage.setItem('cnbv_profiles', JSON.stringify({ 'u-1': { id: 'u-1', ...perfil } }));
};

describe('The simulated session', () => {
  beforeEach(() => localStorage.clear());

  it('reads every role the Administrador gave the Usuario (#88)', async () => {
    iniciarSesionSimulada({ roles: ['tesorero', 'secretario'], ong_id: 'ong-1' });
    render(
      <AuthProvider>
        <RolesDeLaSesion />
      </AuthProvider>,
    );

    expect(await screen.findByText('tesorero,secretario')).toBeInTheDocument();
  });

  it('keeps the single role for a profile saved before several roles existed', async () => {
    iniciarSesionSimulada({ rol: 'pastor', ong_id: 'ong-1' });
    render(
      <AuthProvider>
        <RolesDeLaSesion />
      </AuthProvider>,
    );

    expect(await screen.findByText('pastor')).toBeInTheDocument();
  });

  it('deletes the files of Personas that earlier versions left in the browser', async () => {
    sessionStorage.setItem('cache_members_ong-1', '[]');
    sessionStorage.setItem('cache_members_ong-1_u-1_pastor', '[]');
    sessionStorage.setItem('cnbv_active_jornada', 'j-1');
    render(
      <AuthProvider>
        <RolesDeLaSesion />
      </AuthProvider>,
    );

    expect(await screen.findByText('sin sesión')).toBeInTheDocument();
    expect(Object.keys(sessionStorage)).toEqual(['cnbv_active_jornada']);
  });
});
