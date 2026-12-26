import { supabase } from '../supabaseClient';
import { supabaseConfig } from '../supabaseConfig';
import {
  GLOBAL_ROLES,
  ORG_EDIT_ROLES,
  SCOPED_ROLES,
  hasAnyRole,
  hasRole,
} from '../utils/rolePermissions';
import type { Cargo } from './cargos';
import { leerCargosDemo } from './cargosDemo';
import type { IglesiaRef, Organizacion, Unidad } from './organizacion';
import { personaVinculadaDemo } from './personasDemo';

/**
 * Alcance (#102, ADR 0005), part of the Módulo Organización: the Unidades each
 * Rol de sistema of a Usuario acts on. The database decides; these are the same
 * rules, for the screen and for Modo Demostración.
 *
 * What a Usuario reads is the union of their roles. Where they give and end
 * Cargos comes only from the roles that may, each in its own Alcance: whoever
 * is Tesorero and Líder reads the whole Iglesia and writes only below the
 * Unidades they lead.
 */

/** What a Pastor or a Líder de ministerio who leads no Unidad is told, and what to ask for. */
export const SIN_ALCANCE =
  'Todavía no tienes Alcance. Tu Usuario no tiene un Cargo de liderazgo activo en ninguna Unidad. Pide a Secretaría que te asigne uno para ver tu ministerio.';

/** Who reads or acts, as the screen knows them. */
export interface UsuarioDeIglesia {
  id: string;
  roles: readonly string[];
}

/** A Usuario reading their Iglesia. */
export interface LectorDeIglesia {
  iglesia: IglesiaRef;
  usuario: UsuarioDeIglesia;
}

export interface DatosDeAlcance {
  roles: readonly string[];
  /** The Unidades where their Persona has an active Cargo de liderazgo. */
  lideradas: readonly string[];
}

export interface Alcance {
  readonly datos: DatosDeAlcance;
  /** The Unidades whose integrantes and history they read, archived ones included. */
  readonly alcance: ReadonlySet<string>;
  /**
   * The Unidades of one of their roles; none if they do not hold it. Sensitive
   * data asks this one (#103): the union of the roles would open too much.
   */
  alcanceDeRol(rol: string): ReadonlySet<string>;
  /** The topmost Unidades of the Alcance, in the order of the tree. */
  readonly raicesAlcance: readonly string[];
  /** Whether a Rol global gives them the whole Iglesia. */
  readonly esGlobal: boolean;
  /** A Pastor or Líder de ministerio, without a Rol global, who leads no Unidad. */
  readonly sinAlcance: boolean;
  /** Whether they give Cargos in the Unidad: in the Alcance of a role that may, not archived. */
  puedeAsignarEn(unidadId: string): boolean;
  /** Whether they give that Cargo at all: one of leadership, only Administrador and Secretario. */
  puedeAsignarCargo(cargo: Pick<Cargo, 'liderazgo'>): boolean;
}

/** The Alcance of a Usuario in an Organigrama. When the Organigrama changes, build it again. */
export function crearAlcance(org: Organizacion, datos: DatosDeAlcance): Alcance {
  const esGlobal = hasAnyRole(datos, GLOBAL_ROLES);
  const editaTodo = hasAnyRole(datos, ORG_EDIT_ROLES);
  const conLiderazgo = hasAnyRole(datos, SCOPED_ROLES);

  const suyas = new Set<string>();
  const incluirRama = (unidad: Unidad) => {
    if (suyas.has(unidad.id)) return;
    suyas.add(unidad.id);
    org.hijos(unidad.id, true).forEach(incluirRama);
  };
  if (conLiderazgo) {
    for (const id of datos.lideradas) {
      const unidad = org.unidad(id);
      if (unidad) incluirRama(unidad);
    }
  }

  const todas = new Set(org.unidades.map((u) => u.id));
  const ninguna = new Set<string>();
  const alcanceDeRol = (rol: string) => {
    if (!hasRole(datos, rol)) return ninguna;
    if (hasAnyRole({ roles: [rol] }, GLOBAL_ROLES)) return todas;
    return hasAnyRole({ roles: [rol] }, SCOPED_ROLES) ? suyas : ninguna;
  };

  const alcance = esGlobal ? todas : suyas;
  const raicesBajo = (unidad: Unidad): string[] =>
    alcance.has(unidad.id) ? [unidad.id] : org.hijos(unidad.id, true).flatMap(raicesBajo);

  return {
    datos,
    alcance,
    alcanceDeRol,
    raicesAlcance: alcance.size === 0 ? [] : raicesBajo(org.raiz),
    esGlobal,
    sinAlcance: conLiderazgo && !esGlobal && suyas.size === 0,
    puedeAsignarEn: (unidadId) => {
      const unidad = org.unidad(unidadId);
      return Boolean(unidad && !unidad.archivada && (editaTodo || suyas.has(unidadId)));
    },
    puedeAsignarCargo: (cargo) => editaTodo || (conLiderazgo && !cargo.liderazgo),
  };
}

/** Whether they give or end Cargos anywhere, by their roles. */
export function daCargos(usuario: Pick<UsuarioDeIglesia, 'roles'>): boolean {
  return hasAnyRole(usuario, ORG_EDIT_ROLES) || hasAnyRole(usuario, SCOPED_ROLES);
}

/** The Unidades the Usuario leads today, in the demo. */
export function lideradasDemo(iglesiaId: string, usuarioId: string): string[] {
  const personaId = personaVinculadaDemo(iglesiaId, usuarioId);
  if (!personaId) return [];
  const { catalogo, asignaciones } = leerCargosDemo(iglesiaId);
  const liderazgo = new Set(catalogo.filter((c) => c.liderazgo).map((c) => c.id));
  return asignaciones
    .filter((a) => a.personaId === personaId && a.hasta === null && liderazgo.has(a.cargoId))
    .map((a) => a.unidadId);
}

/**
 * The Alcance of the Usuario who is signed in. In Supabase the session says
 * who that is; `usuario.id` is for Modo Demostración.
 */
export async function cargarAlcance(
  iglesia: IglesiaRef,
  org: Organizacion,
  usuario: UsuarioDeIglesia,
): Promise<Alcance> {
  const { id, roles } = usuario;
  // Only a Pastor or a Líder de ministerio has an Alcance by what they lead.
  if (!hasAnyRole(usuario, SCOPED_ROLES)) return crearAlcance(org, { roles, lideradas: [] });
  if (supabaseConfig.isSimulationMode) {
    return crearAlcance(org, { roles, lideradas: lideradasDemo(iglesia.id, id) });
  }
  const { data, error } = await supabase.rpc('unidades_lideradas');
  if (error) {
    throw new Error('No se pudo leer tu Alcance. Revisa tu conexión e inténtalo de nuevo.', {
      cause: error,
    });
  }
  return crearAlcance(org, { roles, lideradas: (data ?? []) as string[] });
}
