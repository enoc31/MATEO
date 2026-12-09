import { supabase } from '../supabaseClient';
import { supabaseConfig } from '../supabaseConfig';
import type { UserRole } from '../context/AuthContext';
import { ADMIN_ROLES, hasAnyRole, type RoleHolder } from '../utils/rolePermissions';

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

/** A Usuario of the Iglesia whose roles change. */
export interface UsuarioConRoles {
  id: string;
  /** Single role, kept while the expand–contract to several roles is in progress. */
  rol: UserRole;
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

type PerfilesSimulados = Record<string, { rol: UserRole; roles?: UserRole[] }>;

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

export const rolesUsuarioApi = {
  /**
   * Leaves the Usuario of the Iglesia with exactly these roles and resolves with
   * them. If the single role goes, the first one kept takes its place. Only the
   * Administrador of the Iglesia may (RLS).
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
      const perfiles = leerPerfiles();
      const perfil = perfiles[usuario.id];
      if (!perfil) throw new Error('No encontramos ese Usuario en tu Iglesia.');
      const rol = elegidos.includes(perfil.rol) ? perfil.rol : elegidos[0];
      perfiles[usuario.id] = { ...perfil, rol, roles: elegidos };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(perfiles));
      return elegidos;
    }

    const { data, error } = await supabase.rpc('cambiar_roles_usuario', {
      p_usuario_id: usuario.id,
      p_roles: elegidos,
    });
    if (error) {
      console.error('No se pudieron guardar los roles del Usuario.', error);
      throw new Error(
        error.hint === 'roles'
          ? error.message
          : 'No se pudieron guardar los roles del Usuario. Intenta de nuevo.',
      );
    }
    const guardados: UserRole[] | null = data;
    return guardados ?? elegidos;
  },
};
