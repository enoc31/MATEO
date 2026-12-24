import { describe, it, expect, vi, beforeEach } from 'vitest';

const config = vi.hoisted(() => ({ isSimulationMode: true }));
const rpc = vi.hoisted(() => vi.fn());
const update = vi.hoisted(() => vi.fn());

vi.mock('../supabaseConfig', () => ({ supabaseConfig: config }));
vi.mock('../supabaseClient', () => ({
  supabase: {
    rpc,
    from: () => ({
      update: (cambios: unknown) => ({ eq: () => ({ select: () => update(cambios) }) }),
    }),
  },
}));

import {
  ROLES_DE_IGLESIA,
  QUITARSE_ADMINISTRADOR,
  SIN_PERMISO_PLATAFORMA,
  SIN_PERMISO_ROL_ONG,
  SIN_PERMISO_ROLES,
  UN_SOLO_ROL_EN_ONG,
  rolesOfrecidos,
  rolesUsuarioApi,
  validarRoles,
  type UsuarioConRoles,
} from './rolesUsuarioApi';
import type { UserRole } from '../context/AuthContext';
import { EKKLESIA_ROLE_OPTIONS } from '../utils/rolePermissions';
import { SIMULATED_IGLESIA, SIMULATED_ONG } from './simulatedTenants';

const ADMIN = { roles: ['admin_iglesia' as const] };
const TESORERO: UsuarioConRoles = { id: 'u-1', roles: ['tesorero'] };

const guardarPerfil = (perfil: Record<string, unknown>) =>
  localStorage.setItem('cnbv_profiles', JSON.stringify({ 'u-1': perfil }));
const perfilGuardado = () => JSON.parse(localStorage.getItem('cnbv_profiles') ?? '{}')['u-1'];

describe('The roles a Usuario of an Iglesia may hold', () => {
  it('are the roles the Iglesia offers today', () => {
    expect([...ROLES_DE_IGLESIA]).toEqual(EKKLESIA_ROLE_OPTIONS.map((option) => option.value));
  });

  it('include the legacy administrador only where it is held', () => {
    expect(rolesOfrecidos(TESORERO)).toEqual([...ROLES_DE_IGLESIA]);
    expect(rolesOfrecidos({ id: 'u-2', roles: ['administrador'] })[0]).toBe('administrador');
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

  it('keeps exactly the chosen roles, also in a profile saved with a single role', async () => {
    guardarPerfil({ id: 'u-1', rol: 'tesorero' });

    await expect(
      rolesUsuarioApi.cambiar(TESORERO, ['secretario', 'tesorero'], ADMIN),
    ).resolves.toEqual(['tesorero', 'secretario']);
    expect(perfilGuardado()).toEqual({ id: 'u-1', roles: ['tesorero', 'secretario'] });
  });

  it('leaves a Usuario of an ONG with one role, chosen by its Administrador', async () => {
    guardarPerfil({ id: 'u-1', roles: ['coordinador'] });
    const admin = { roles: ['administrador'] };

    await rolesUsuarioApi.cambiarEnOng('u-1', 'auditor', admin);
    expect(perfilGuardado()).toEqual({ id: 'u-1', roles: ['auditor'] });

    await expect(rolesUsuarioApi.cambiarEnOng('u-1', 'super_admin', admin)).rejects.toThrow();
    await expect(
      rolesUsuarioApi.cambiarEnOng('u-1', 'administrador', { roles: ['auditor'] }),
    ).rejects.toThrow(SIN_PERMISO_ROL_ONG);
    expect(perfilGuardado()).toEqual({ id: 'u-1', roles: ['auditor'] });
  });

  it('lets only the platform move a Usuario, with one role into an ONG', async () => {
    guardarPerfil({ id: 'u-1', roles: ['pastor', 'tesorero'], ong_id: SIMULATED_IGLESIA.id });
    const plataforma = { roles: ['super_admin'] };
    const mover = (roles: UserRole[], actor: { roles: string[] }) =>
      rolesUsuarioApi.fijarAcceso('u-1', roles, SIMULATED_ONG.id, actor);

    await expect(mover(['auditor'], { roles: ['administrador'] })).rejects.toThrow(
      SIN_PERMISO_PLATAFORMA,
    );
    await expect(mover(['pastor', 'tesorero'], plataforma)).rejects.toThrow(UN_SOLO_ROL_EN_ONG);
    await mover(['auditor'], plataforma);
    expect(perfilGuardado()).toEqual({ id: 'u-1', roles: ['auditor'], ong_id: SIMULATED_ONG.id });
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
    const usuario: UsuarioConRoles = { id: 'u-1', roles: ['admin_iglesia'] };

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
    update.mockReset();
  });

  describe('while the base lacks the new commands', () => {
    const PLATAFORMA = { roles: ['super_admin'] };
    beforeEach(() => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      rpc.mockResolvedValue({ data: null, error: { code: 'PGRST202', message: 'not found' } });
      update.mockResolvedValue({ data: [{ id: 'u-1' }], error: null });
    });

    it('writes the single role, with the tenant when it changes', async () => {
      await rolesUsuarioApi.cambiarEnOng('u-1', 'auditor', { roles: ['administrador'] });
      expect(update).toHaveBeenLastCalledWith({ rol: 'auditor' });
      await rolesUsuarioApi.fijarAcceso('u-1', ['director'], 'ong-2', PLATAFORMA);
      expect(update).toHaveBeenLastCalledWith({ rol: 'director', ong_id: 'ong-2' });
    });

    it('never drops roles it cannot write', async () => {
      await expect(
        rolesUsuarioApi.fijarAcceso('u-1', ['pastor', 'tesorero'], 'ong-2', PLATAFORMA),
      ).rejects.toThrow('No se pudieron guardar los roles');
      expect(update).not.toHaveBeenCalled();
    });

    it('does not report as saved a write that RLS ignored', async () => {
      update.mockResolvedValue({ data: [], error: null });
      await expect(
        rolesUsuarioApi.cambiarEnOng('u-1', 'auditor', { roles: ['administrador'] }),
      ).rejects.toThrow('No se pudieron guardar los roles');
    });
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
