import { supabase } from '../supabaseClient';
import { supabaseConfig } from '../supabaseConfig';
import type { UserRole } from '../context/AuthContext';
import {
  ADMIN_ROLES,
  hasAnyRole,
  ONG_ROLE_OPTIONS,
  type RoleHolder,
} from '../utils/rolePermissions';
import { comandoAusente, escribirRolUnico } from './rolUnicoTransitorio';
import { simulatedOrganizationFor } from './simulatedTenants';

/**
 * The Roles de sistema an Administrador gives in an Iglesia (#88), in the order
 * the database keeps them. The same list as `es_rol_de_iglesia` in the base.
 */
export const ROLES_DE_IGLESIA = [
  'admin_iglesia',
  'tesorero',
  'pastor',
  'lider_ministerio',
  'auditor_iglesia',
  'secretario',
] as const satisfies readonly UserRole[];

/** The legacy role of an Iglesia: it may be kept or removed where it is held, never given. */
const ROL_HEREDADO: UserRole = 'administrador';

/** Every role an Iglesia's Usuario may hold, in the order of the database enum. */
const ORDEN_DE_ROLES: readonly UserRole[] = [ROL_HEREDADO, ...ROLES_DE_IGLESIA];

export const SIN_PERMISO_ROLES =
  'Solo el Administrador de la Iglesia cambia los roles de un Usuario.';
export const SIN_PERMISO_ROL_ONG = 'Solo el Administrador de la ONG cambia el rol de un Usuario.';
export const SIN_PERMISO_PLATAFORMA =
  'Solo un super admin cambia los roles y la organización de un Usuario.';
export const UN_SOLO_ROL_EN_ONG =
  'En una ONG cada Usuario tiene un solo rol. Elige con cuál se queda.';
const NO_GUARDADO = 'No se pudieron guardar los roles del Usuario. Intenta de nuevo.';

/** A Usuario of the Iglesia whose roles change. */
export interface UsuarioConRoles {
  id: string;
  roles: readonly UserRole[];
}

/** The roles a Usuario may be left with in an Iglesia: the Iglesia's, plus the legacy one if held. */
export function rolesOfrecidos(usuario: UsuarioConRoles): UserRole[] {
  return ORDEN_DE_ROLES.filter(
    (rol) => rol !== ROL_HEREDADO || usuario.roles.includes(ROL_HEREDADO),
  );
}

/** Why the Usuario cannot be left with these roles, or null when they can. The rules of the database. */
export function validarRoles(
  usuario: UsuarioConRoles,
  roles: readonly UserRole[],
  esUnoMismo = false,
): string | null {
  if (roles.length === 0) return 'Un Usuario conserva siempre al menos un rol.';
  const ofrecidos = rolesOfrecidos(usuario);
  if (roles.some((rol) => !ofrecidos.includes(rol))) return 'Elige solo roles de la Iglesia.';
  if (esUnoMismo && rolesPropiosDeAdministrador(usuario).some((rol) => !roles.includes(rol))) {
    return QUITARSE_ADMINISTRADOR;
  }
  return null;
}

export const QUITARSE_ADMINISTRADOR =
  'No puedes quitarte el rol de Administrador: pídeselo a otro Administrador.';

/** The Administrador roles the Usuario holds: they cannot take them away from themself. */
export function rolesPropiosDeAdministrador(usuario: UsuarioConRoles): UserRole[] {
  return usuario.roles.filter((rol) => (ADMIN_ROLES as readonly string[]).includes(rol));
}

const STORAGE_KEY = 'cnbv_profiles';

/** Profiles saved before several roles existed have a single `rol`. */
type PerfilesSimulados = Record<
  string,
  { rol?: UserRole; roles?: UserRole[]; ong_id?: string | null }
>;

function leerPerfiles(): PerfilesSimulados {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as PerfilesSimulados) : {};
  } catch (err) {
    console.warn('Perfiles simulados ilegibles; no se guardan los roles.', err);
    return {};
  }
}

/** Saves the roles, and the tenant when given, of a simulated Usuario. */
function guardarSimulados(usuarioId: string, roles: UserRole[], ongId?: string): UserRole[] {
  const perfiles = leerPerfiles();
  if (!perfiles[usuarioId]) throw new Error('No encontramos ese Usuario.');
  const perfil = { ...perfiles[usuarioId], roles, ...(ongId ? { ong_id: ongId } : {}) };
  delete perfil.rol;
  perfiles[usuarioId] = perfil;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(perfiles));
  return roles;
}

/** The base explains the rules of the roles in its own words; anything else gets a safe message. */
function errorAlGuardar(error: { hint?: string | null; message?: string }): Error {
  console.error('No se pudieron guardar los roles del Usuario.', error);
  return new Error(error.hint === 'roles' && error.message ? error.message : NO_GUARDADO, {
    cause: error,
  });
}

/** Writes the single role while the base lacks the commands. */
async function guardarSinComando(
  usuarioId: string,
  cambios: { rol: UserRole; ong_id?: string },
): Promise<UserRole[]> {
  try {
    await escribirRolUnico(usuarioId, cambios);
  } catch (error) {
    throw errorAlGuardar(error instanceof Error ? { message: error.message } : {});
  }
  return [cambios.rol];
}

export const rolesUsuarioApi = {
  /**
   * Leaves the Usuario of the Iglesia with exactly these roles and resolves with
   * them. Only the Administrador of the Iglesia may (RLS).
   */
  async cambiar(
    usuario: UsuarioConRoles,
    roles: readonly UserRole[],
    actor: RoleHolder & { id?: string },
  ): Promise<UserRole[]> {
    if (!hasAnyRole(actor, ADMIN_ROLES)) throw new Error(SIN_PERMISO_ROLES);
    const rechazo = validarRoles(usuario, roles, actor.id === usuario.id);
    if (rechazo) throw new Error(rechazo);
    const elegidos = ORDEN_DE_ROLES.filter((rol) => roles.includes(rol));

    if (supabaseConfig.isSimulationMode) {
      return guardarSimulados(usuario.id, elegidos);
    }

    const { data, error } = await supabase.rpc('cambiar_roles_usuario', {
      p_usuario_id: usuario.id,
      p_roles: elegidos,
    });
    if (error) throw errorAlGuardar(error);
    const guardados: UserRole[] | null = data;
    return guardados ?? elegidos;
  },

  /** Leaves the Usuario of the ONG with exactly this role. Only its Administrador may. */
  async cambiarEnOng(usuarioId: string, rol: UserRole, actor: RoleHolder): Promise<UserRole[]> {
    if (!hasAnyRole(actor, ADMIN_ROLES)) throw new Error(SIN_PERMISO_ROL_ONG);
    if (!ONG_ROLE_OPTIONS.some((opcion) => opcion.value === rol)) {
      throw new Error('Elige un rol de la ONG.');
    }

    if (supabaseConfig.isSimulationMode) return guardarSimulados(usuarioId, [rol]);

    const { error } = await supabase.rpc('cambiar_rol_usuario_ong', {
      p_usuario_id: usuarioId,
      p_rol: rol,
    });
    if (!error) return [rol];
    if (comandoAusente(error)) return guardarSinComando(usuarioId, { rol });
    throw errorAlGuardar(error);
  },

  /**
   * The platform panel: leaves the Usuario with exactly these roles in this
   * tenant. Moving a Usuario keeps the roles given here; an ONG takes one.
   */
  async fijarAcceso(
    usuarioId: string,
    roles: readonly UserRole[],
    ongId: string | undefined,
    actor: RoleHolder,
  ): Promise<UserRole[]> {
    if (!hasAnyRole(actor, ['super_admin'])) throw new Error(SIN_PERMISO_PLATAFORMA);
    if (roles.length === 0) throw new Error('Un Usuario conserva siempre al menos un rol.');
    const elegidos = [...roles];

    if (supabaseConfig.isSimulationMode) {
      const destino = ongId ?? leerPerfiles()[usuarioId]?.ong_id;
      if (
        elegidos.length > 1 &&
        simulatedOrganizationFor(destino)?.tipo_organizacion !== 'ekklesia'
      ) {
        throw new Error(UN_SOLO_ROL_EN_ONG);
      }
      return guardarSimulados(usuarioId, elegidos, ongId);
    }

    const { error } = await supabase.rpc('fijar_acceso_usuario', {
      p_usuario_id: usuarioId,
      p_roles: elegidos,
      p_ong_id: ongId ?? null,
    });
    if (!error) return elegidos;
    // Without the command a single role is all that can be written: never drop the others.
    if (comandoAusente(error) && elegidos.length === 1) {
      return guardarSinComando(usuarioId, {
        rol: elegidos[0],
        ...(ongId ? { ong_id: ongId } : {}),
      });
    }
    throw errorAlGuardar(error);
  },
};
