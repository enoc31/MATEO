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
    iniciarSesionSimulada({ rol: 'tesorero', roles: ['tesorero', 'secretario'], ong_id: 'ong-1' });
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
});
