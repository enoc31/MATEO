import { describe, it, expect, vi, beforeEach } from 'vitest';

const config = vi.hoisted(() => ({ isSimulationMode: true }));
const rpc = vi.hoisted(() => vi.fn());

vi.mock('../supabaseConfig', () => ({ supabaseConfig: config }));
vi.mock('../supabaseClient', () => ({ supabase: { rpc } }));

import {
  ROLES_DE_IGLESIA,
  QUITARSE_ADMINISTRADOR,
  SIN_PERMISO_ROLES,
  rolesOfrecidos,
  rolesUsuarioApi,
  validarRoles,
  type UsuarioConRoles,
} from './rolesUsuarioApi';
import { EKKLESIA_ROLE_OPTIONS } from '../utils/rolePermissions';

const ADMIN = { roles: ['admin_iglesia' as const] };
const TESORERO: UsuarioConRoles = { id: 'u-1', rol: 'tesorero', roles: ['tesorero'] };

const guardarPerfil = (perfil: Record<string, unknown>) =>
  localStorage.setItem('cnbv_profiles', JSON.stringify({ 'u-1': perfil }));
const perfilGuardado = () => JSON.parse(localStorage.getItem('cnbv_profiles') ?? '{}')['u-1'];

describe('The roles a Usuario of an Iglesia may hold', () => {
  it('are the roles the Iglesia offers today', () => {
    expect([...ROLES_DE_IGLESIA]).toEqual(EKKLESIA_ROLE_OPTIONS.map((option) => option.value));
  });

  it('include the legacy administrador only where it is held', () => {
    expect(rolesOfrecidos(TESORERO)).toEqual([...ROLES_DE_IGLESIA]);
    expect(rolesOfrecidos({ id: 'u-2', rol: 'administrador', roles: ['administrador'] })[0]).toBe(
      'administrador',
    );
  });

  it('are at least one, all of them from the Iglesia', () => {
    expect(validarRoles(TESORERO, [])).toBe('Un Usuario conserva siempre al menos un rol.');
    expect(validarRoles(TESORERO, ['tesorero', 'director'])).toBe(
      'Elige solo roles de la Iglesia.',
    );
    expect(validarRoles(TESORERO, ['administrador'])).toBe('Elige solo roles de la Iglesia.');
    expect(validarRoles(TESORERO, ['tesorero', 'pastor'])).toBeNull();
  });
});

describe('Changing the roles in the simulation', () => {
  beforeEach(() => {
    config.isSimulationMode = true;
    localStorage.clear();
    rpc.mockReset();
  });

  it('keeps every role and the single role among them', async () => {
    guardarPerfil({ id: 'u-1', rol: 'tesorero' });

    await expect(
      rolesUsuarioApi.cambiar(TESORERO, ['secretario', 'tesorero'], ADMIN),
    ).resolves.toEqual(['tesorero', 'secretario']);
    expect(perfilGuardado()).toMatchObject({ rol: 'tesorero', roles: ['tesorero', 'secretario'] });
  });

  it('moves the single role to the first role kept when it goes', async () => {
    guardarPerfil({ id: 'u-1', rol: 'tesorero', roles: ['tesorero', 'secretario'] });

    await rolesUsuarioApi.cambiar(
      { id: 'u-1', rol: 'tesorero', roles: ['tesorero', 'secretario'] },
      ['secretario', 'pastor'],
      ADMIN,
    );
    expect(perfilGuardado()).toMatchObject({ rol: 'pastor', roles: ['pastor', 'secretario'] });
  });

  it('refuses a Usuario left without roles, and anyone but the Administrador', async () => {
    guardarPerfil({ id: 'u-1', rol: 'tesorero' });

    await expect(rolesUsuarioApi.cambiar(TESORERO, [], ADMIN)).rejects.toThrow(
      'Un Usuario conserva siempre al menos un rol.',
    );
    for (const rol of ['secretario', 'pastor', 'tesorero', 'auditor_iglesia'] as const) {
      await expect(
        rolesUsuarioApi.cambiar(TESORERO, ['tesorero', 'pastor'], { roles: [rol] }),
      ).rejects.toThrow(SIN_PERMISO_ROLES);
    }
    expect(perfilGuardado()).toEqual({ id: 'u-1', rol: 'tesorero' });
  });
});

describe('The Administrador and their own roles', () => {
  beforeEach(() => {
    config.isSimulationMode = true;
    localStorage.clear();
  });

  it('cannot take away their own Administrador role, but may add others', async () => {
    guardarPerfil({ id: 'u-1', rol: 'admin_iglesia' });
    const yo = { id: 'u-1', roles: ['admin_iglesia' as const] };
    const usuario: UsuarioConRoles = { id: 'u-1', rol: 'admin_iglesia', roles: ['admin_iglesia'] };

    await expect(rolesUsuarioApi.cambiar(usuario, ['tesorero'], yo)).rejects.toThrow(
      QUITARSE_ADMINISTRADOR,
    );
    await expect(
      rolesUsuarioApi.cambiar(usuario, ['admin_iglesia', 'tesorero'], yo),
    ).resolves.toEqual(['admin_iglesia', 'tesorero']);
  });
});

describe('Changing the roles with Supabase', () => {
  beforeEach(() => {
    config.isSimulationMode = false;
    rpc.mockReset();
  });

  it('sends the whole set at once and resolves with what the base kept', async () => {
    rpc.mockResolvedValue({ data: ['tesorero', 'pastor'], error: null });

    await expect(rolesUsuarioApi.cambiar(TESORERO, ['pastor', 'tesorero'], ADMIN)).resolves.toEqual(
      ['tesorero', 'pastor'],
    );
    expect(rpc).toHaveBeenCalledWith('cambiar_roles_usuario', {
      p_usuario_id: 'u-1',
      p_roles: ['tesorero', 'pastor'],
    });
  });

  it("shows the base's own message for a rule of the roles, and a safe one otherwise", async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    rpc.mockResolvedValueOnce({
      data: null,
      error: { message: 'No encontramos ese Usuario en tu Iglesia.', hint: 'roles' },
    });
    await expect(rolesUsuarioApi.cambiar(TESORERO, ['tesorero'], ADMIN)).rejects.toThrow(
      'No encontramos ese Usuario en tu Iglesia.',
    );

    rpc.mockResolvedValueOnce({
      data: null,
      error: { message: 'connection reset', hint: null },
    });
    await expect(rolesUsuarioApi.cambiar(TESORERO, ['tesorero'], ADMIN)).rejects.toThrow(
      'No se pudieron guardar los roles del Usuario. Intenta de nuevo.',
    );
  });
});
