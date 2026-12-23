import { supabase } from '../supabaseClient';
import { supabaseConfig } from '../supabaseConfig';
import { ORG_EDIT_ROLES, hasAnyRole, type RoleHolder } from '../utils/rolePermissions';
import { terminarCargosDeUnidadDemo } from './cargosDemo';
import { demoOrganizacion } from './organizacionDemo';

/**
 * Módulo Organización (#91): the Organigrama of an Iglesia. It lives in the
 * shared services layer because the Organigrama and the directory both use it,
 * and it hides whether the data comes from Supabase or from the simulation.
 */

export interface TipoUnidad {
  id: string;
  nombre: string;
  orden: number;
  activo: boolean;
}

export interface Unidad {
  id: string;
  nombre: string;
  /** Null only in the root. */
  tipoId: string | null;
  /** Null only in the root. */
  parentId: string | null;
  archivada: boolean;
}

/** How the root is labelled where other Unidades show their Tipo de unidad. */
export const ETIQUETA_RAIZ = 'Iglesia';

export interface Organizacion {
  readonly raiz: Unidad;
  readonly unidades: readonly Unidad[];
  /** The Iglesia's Tipos de unidad, in their order. */
  readonly tipos: readonly TipoUnidad[];
  unidad(id: string): Unidad | undefined;
  /** Direct sub-Unidades, ordered by Tipo and name; archived ones last, and only when asked. */
  hijos(unidadId: string, incluirArchivadas: boolean): Unidad[];
  /** From the root down to the Unidad, both included. Empty if the Unidad does not exist. */
  ruta(unidadId: string): Unidad[];
  /** The Tipo de unidad's name, or «Iglesia» for the root. */
  tipoNombre(unidad: Unidad): string;
}

export interface IglesiaRef {
  id: string;
  nombre: string;
}

/** Who asks for a change, as the screen knows them: their Roles de sistema. */
export type ActorOrganizacion = RoleHolder;

/** Who archives a Unidad: their name ends its Cargos in the simulation. */
export type ActorArchivo = ActorOrganizacion & { nombre: string };

/** A sub-Unidad to add: its name, its Tipo de unidad and the Unidad it hangs from. */
export interface NuevaSubunidad {
  padreId: string;
  nombre: string;
  tipoId: string;
}

export const SIN_PERMISO_ORGANIGRAMA =
  'Solo el Administrador o el Secretario cambian las Unidades del Organigrama.';

/** The Iglesia an organization is, or null: only Iglesias have an Organigrama and Cargos. */
export function iglesiaDe(
  ong: { id?: string; nombre: string; tipo_organizacion?: string } | null | undefined,
): IglesiaRef | null {
  return ong?.tipo_organizacion === 'ekklesia' && ong.id
    ? { id: ong.id, nombre: ong.nombre }
    : null;
}

export const UNIDAD_NO_ENCONTRADA = 'No encontramos esa Unidad en el Organigrama de tu Iglesia.';

const PARAMETRO_UNIDAD = 'unidad';

/** The Organigrama opened on a Unidad: how other screens link to it, by URL (#99). */
export function urlDeUnidad(unidadId: string): string {
  return `/app/estructura?${PARAMETRO_UNIDAD}=${encodeURIComponent(unidadId)}`;
}

/** The Unidad an address of the Organigrama asks to open («?unidad=…»), or null. */
export function unidadDeLaUrl(search: string): string | null {
  return new URLSearchParams(search).get(PARAMETRO_UNIDAD) || null;
}
/** The longest name of a Unidad, as the database allows it. */
export const NOMBRE_MAXIMO_UNIDAD = 120;

/** An archived Unidad is read, never edited (#102). The message of the database. */
const ARCHIVADA_NO_SE_EDITA =
  'Una Unidad archivada no se edita: conserva su nombre, su Tipo y su lugar.';

/** The Administrador and the Secretario add sub-Unidades, rename Unidades and change their Tipo. */
export function puedeEditarEstructura(usuario: ActorOrganizacion | null | undefined): boolean {
  return hasAnyRole(usuario, ORG_EDIT_ROLES);
}

/** The Tipos de unidad a Unidad can take now, in their order. */
export function tiposActivos(org: Organizacion): TipoUnidad[] {
  return org.tipos.filter((t) => t.activo);
}

/** Why a name cannot be a Unidad's, or null when it can. */
export function validarNombreUnidad(nombre: string): string | null {
  const limpio = nombre.trim();
  if (!limpio) return 'Escribe el nombre de la Unidad.';
  if (limpio.length > NOMBRE_MAXIMO_UNIDAD) {
    return `El nombre de una Unidad admite hasta ${NOMBRE_MAXIMO_UNIDAD} caracteres.`;
  }
  return null;
}

/** Why a Unidad cannot take that Tipo de unidad, or null when it can: it must be active. */
export function validarTipoUnidad(org: Organizacion, tipoId: string): string | null {
  return org.tipos.some((t) => t.id === tipoId && t.activo)
    ? null
    : 'Elige un Tipo de unidad activo.';
}

/** The rules of adding a sub-Unidad, the same the database applies. */
export function validarSubunidad(org: Organizacion, nueva: NuevaSubunidad): string | null {
  const padre = org.unidad(nueva.padreId);
  if (!padre) return UNIDAD_NO_ENCONTRADA;
  if (padre.archivada) return 'Una Unidad archivada no admite sub-Unidades nuevas.';
  return validarNombreUnidad(nueva.nombre) ?? validarTipoUnidad(org, nueva.tipoId);
}

/** The Unidad a change applies to, or why it may not apply. */
type Revision = { unidad: Unidad; rechazo: null } | { unidad: null; rechazo: string };

const rechazada = (mensaje: string): Revision => ({ unidad: null, rechazo: mensaje });

/**
 * The rules of a move, in the order the database checks them: the Unidad and
 * its destination are in the Iglesia, neither is archived, the root does not
 * move, and no Unidad lands inside its own branch.
 */
function revisarMovimiento(org: Organizacion, unidadId: string, destinoId: string): Revision {
  const unidad = org.unidad(unidadId);
  if (!unidad) return rechazada(UNIDAD_NO_ENCONTRADA);
  const destino = org.unidad(destinoId);
  if (!destino) return rechazada('Elige una Unidad superior del Organigrama de tu Iglesia.');
  if (unidad.archivada) return rechazada(ARCHIVADA_NO_SE_EDITA);
  if (destino.archivada) return rechazada('Una Unidad archivada no admite sub-Unidades nuevas.');
  if (unidad.parentId === null) return rechazada('La raíz de la Iglesia no se mueve.');
  if (org.ruta(destino.id).some((u) => u.id === unidad.id)) {
    return rechazada('Una Unidad no puede quedar dentro de sí misma ni de sus sub-unidades.');
  }
  return { unidad, rechazo: null };
}

/** Why the Unidad cannot move below that one, or null when it can. The rules of the database. */
export function validarMovimiento(
  org: Organizacion,
  unidadId: string,
  destinoId: string,
): string | null {
  return revisarMovimiento(org, unidadId, destinoId).rechazo;
}

/** The rules of archiving (#97), as the database checks them. */
function revisarArchivo(org: Organizacion, unidadId: string): Revision {
  const unidad = org.unidad(unidadId);
  if (!unidad) return rechazada(UNIDAD_NO_ENCONTRADA);
  if (unidad.parentId === null) return rechazada('La raíz del Organigrama no se archiva.');
  if (unidad.archivada) return rechazada('Esa Unidad ya está archivada.');
  if (org.hijos(unidad.id, false).length > 0) {
    return rechazada(
      `No se puede archivar «${unidad.nombre}» mientras tenga sub-Unidades activas: archívalas o muévelas primero.`,
    );
  }
  return { unidad, rechazo: null };
}

/** Why the Unidad cannot be archived, or null when it can. */
export function validarArchivo(org: Organizacion, unidadId: string): string | null {
  return revisarArchivo(org, unidadId).rechazo;
}

/**
 * Where a Unidad can move, in the order of the tree: every Unidad the rules
 * allow, but the one it already hangs from.
 */
export function destinosDeMovimiento(org: Organizacion, unidadId: string): Unidad[] {
  const actual = org.unidad(unidadId)?.parentId;
  const enOrden = (u: Unidad): Unidad[] => [u, ...org.hijos(u.id, true).flatMap(enOrden)];
  return enOrden(org.raiz).filter(
    (d) => d.id !== actual && validarMovimiento(org, unidadId, d.id) === null,
  );
}

/**
 * The Unidad to rename or retype. An archived one allows neither, and the root
 * neither: for the root it throws `mensajeSiEsRaiz`.
 */
function unidadEditable(org: Organizacion, unidadId: string, mensajeSiEsRaiz: string): Unidad {
  const unidad = org.unidad(unidadId);
  if (!unidad) throw new Error(UNIDAD_NO_ENCONTRADA);
  if (unidad.parentId === null) throw new Error(mensajeSiEsRaiz);
  if (unidad.archivada) throw new Error(ARCHIVADA_NO_SE_EDITA);
  return unidad;
}

/** The Unidades with one of them replaced. */
function conUnidad(unidades: readonly Unidad[], cambiada: Unidad): Unidad[] {
  return unidades.map((u) => (u.id === cambiada.id ? cambiada : u));
}

function asegurarPermiso(actor: ActorOrganizacion): void {
  if (!puedeEditarEstructura(actor)) throw new Error(SIN_PERMISO_ORGANIGRAMA);
}

/**
 * The message for a refused write. The rules of the Organigrama and its Cargos
 * raise their message with HINT 'organigrama' (check_violation, no_data_found
 * for a row that is not there, or insufficient_privilege outside the Alcance);
 * any other missing permission is 42501; the rest gets a generic message.
 */
export function mensajeDeRechazo(
  error: { code?: string; message?: string; hint?: string | null },
  mensajes: { sinPermiso: string; generico: string },
): string {
  if (error.hint === 'organigrama' && error.message) return error.message;
  if (error.code === '42501') return mensajes.sinPermiso;
  return mensajes.generico;
}

function mensajeDeEscritura(error: { code?: string; message?: string; hint?: string | null }) {
  return mensajeDeRechazo(error, {
    sinPermiso: SIN_PERMISO_ORGANIGRAMA,
    generico: 'No se pudo guardar el cambio en el Organigrama. Inténtalo de nuevo.',
  });
}

/** The columns of a Tipo de unidad, as the module reads it. */
export const TIPO_COLUMNAS = 'id, nombre, orden, activo';

// ── Modo Demostración: the Organigrama of the demo Iglesia, kept in this browser ──
// Versioned: a new demo Organigrama replaces the copies saved by older versions.
const demoKey = (iglesiaId: string) => `mateo_organigrama_v1_${iglesiaId}`;

interface OrganigramaGuardado {
  unidades: Unidad[];
  tipos: TipoUnidad[];
}

function leerDemo(iglesia: IglesiaRef): OrganigramaGuardado {
  const guardado = localStorage.getItem(demoKey(iglesia.id));
  if (guardado) {
    try {
      const datos = JSON.parse(guardado) as Partial<OrganigramaGuardado>;
      if (Array.isArray(datos.unidades) && Array.isArray(datos.tipos)) {
        // The root always carries the Iglesia's name.
        const unidades = datos.unidades.map((u) =>
          u.parentId === null ? { ...u, nombre: iglesia.nombre } : u,
        );
        return { unidades, tipos: datos.tipos };
      }
    } catch (error) {
      console.warn('The saved demo Organigrama is unreadable; starting from the template.', error);
    }
  }
  return demoOrganizacion(iglesia.nombre);
}

function guardarDemo(
  iglesia: IglesiaRef,
  unidades: readonly Unidad[],
  tipos: readonly TipoUnidad[],
) {
  try {
    localStorage.setItem(demoKey(iglesia.id), JSON.stringify({ unidades, tipos }));
  } catch (error) {
    throw new Error(
      'No se pudo guardar el cambio en este navegador. Libera espacio e inténtalo de nuevo.',
      {
        cause: error,
      },
    );
  }
}

/** A new id for a Unidad of the demo, also where crypto.randomUUID is missing. */
function nuevoIdDemo(): string {
  const aleatorio =
    typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  return `demo-u-${aleatorio}`;
}

/**
 * The demo's Tipos de unidad, for their catalog (#100): saved with the
 * Organigrama, and in use while any Unidad, archived or not, has one.
 */
export const tiposDeUnidadDemo = {
  guardar(iglesia: IglesiaRef, tipos: readonly TipoUnidad[]): void {
    guardarDemo(iglesia, leerDemo(iglesia).unidades, tipos);
  },
  enUso(iglesia: IglesiaRef, tipoId: string): boolean {
    return leerDemo(iglesia).unidades.some((u) => u.tipoId === tipoId);
  },
};

/** Builds the queries over one Iglesia's Unidades and Tipos de unidad. */
export function crearOrganizacion(
  unidades: readonly Unidad[],
  tipos: readonly TipoUnidad[],
): Organizacion {
  const raiz = unidades.find((u) => u.parentId === null);
  if (!raiz) {
    throw new Error('La Iglesia todavía no tiene su Organigrama. Contacta a soporte.');
  }

  const porId = new Map(unidades.map((u) => [u.id, u]));
  const tipoPorId = new Map(tipos.map((t) => [t.id, t]));
  const hijosPorPadre = new Map<string, Unidad[]>();
  for (const u of unidades) {
    if (u.parentId === null) continue;
    const hermanos = hijosPorPadre.get(u.parentId) ?? [];
    hermanos.push(u);
    hijosPorPadre.set(u.parentId, hermanos);
  }

  const ordenTipo = (u: Unidad): number =>
    (u.tipoId ? tipoPorId.get(u.tipoId)?.orden : undefined) ?? Number.MAX_SAFE_INTEGER;
  for (const hermanos of hijosPorPadre.values()) {
    hermanos.sort(
      (a, b) =>
        Number(a.archivada) - Number(b.archivada) ||
        ordenTipo(a) - ordenTipo(b) ||
        a.nombre.localeCompare(b.nombre, 'es'),
    );
  }

  return {
    raiz,
    unidades,
    tipos: [...tipos].sort((a, b) => a.orden - b.orden || a.nombre.localeCompare(b.nombre, 'es')),
    unidad: (id) => porId.get(id),
    hijos: (unidadId, incluirArchivadas) =>
      (hijosPorPadre.get(unidadId) ?? []).filter((u) => incluirArchivadas || !u.archivada),
    ruta: (unidadId) => {
      const camino: Unidad[] = [];
      const vistos = new Set<string>();
      let actual = porId.get(unidadId);
      while (actual && !vistos.has(actual.id)) {
        vistos.add(actual.id);
        camino.unshift(actual);
        actual = actual.parentId ? porId.get(actual.parentId) : undefined;
      }
      return camino;
    },
    tipoNombre: (unidad) =>
      unidad.tipoId === null ? ETIQUETA_RAIZ : (tipoPorId.get(unidad.tipoId)?.nombre ?? 'Sin tipo'),
  };
}

interface UnidadRow {
  id: string;
  nombre: string;
  tipo_unidad_id: string | null;
  unidad_superior_id: string | null;
  archivada_at: string | null;
}

const UNIDAD_COLUMNAS = 'id, nombre, tipo_unidad_id, unidad_superior_id, archivada_at';

function deFila(row: UnidadRow): Unidad {
  return {
    id: row.id,
    nombre: row.nombre,
    tipoId: row.tipo_unidad_id,
    parentId: row.unidad_superior_id,
    archivada: row.archivada_at !== null,
  };
}

/** Saves a renamed or retyped Unidad and returns the Organigrama with it. */
async function guardarCambio(
  iglesia: IglesiaRef,
  org: Organizacion,
  cambiada: Unidad,
  columnas: { nombre: string } | { tipo_unidad_id: string },
): Promise<Organizacion> {
  if (supabaseConfig.isSimulationMode) {
    const unidades = conUnidad(org.unidades, cambiada);
    guardarDemo(iglesia, unidades, org.tipos);
    return crearOrganizacion(unidades, org.tipos);
  }

  const { data, error } = await supabase
    .from('unidades')
    .update(columnas)
    .eq('id', cambiada.id)
    .eq('ong_id', iglesia.id)
    .select(UNIDAD_COLUMNAS)
    .maybeSingle<UnidadRow>();
  if (error) throw new Error(mensajeDeEscritura(error), { cause: error });
  // RLS hides the row from whoever may not change it: nothing was saved.
  if (!data) throw new Error(SIN_PERMISO_ORGANIGRAMA);
  return crearOrganizacion(conUnidad(org.unidades, deFila(data)), org.tipos);
}

export const organizacionApi = {
  /** The Organigrama of an Iglesia. RLS lets any Usuario of the Iglesia read it. */
  async cargar(iglesia: IglesiaRef): Promise<Organizacion> {
    if (supabaseConfig.isSimulationMode) {
      const demo = leerDemo(iglesia);
      return crearOrganizacion(demo.unidades, demo.tipos);
    }

    const [unidadesRes, tiposRes] = await Promise.all([
      supabase.from('unidades').select(UNIDAD_COLUMNAS).eq('ong_id', iglesia.id),
      supabase.from('tipos_unidad').select(TIPO_COLUMNAS).eq('ong_id', iglesia.id),
    ]);
    const error = unidadesRes.error ?? tiposRes.error;
    if (error) {
      throw new Error(
        'No se pudo cargar el Organigrama. Revisa tu conexión e inténtalo de nuevo.',
        {
          cause: error,
        },
      );
    }

    const unidades = ((unidadesRes.data ?? []) as UnidadRow[]).map(deFila);
    const tipos = (tiposRes.data ?? []) as TipoUnidad[];
    return crearOrganizacion(unidades, tipos);
  },

  /** Adds a sub-Unidad below a Unidad that is not archived, and returns the new Organigrama. */
  async agregarSubunidad(
    iglesia: IglesiaRef,
    org: Organizacion,
    nueva: NuevaSubunidad,
    actor: ActorOrganizacion,
  ): Promise<Organizacion> {
    asegurarPermiso(actor);
    const rechazo = validarSubunidad(org, nueva);
    if (rechazo) throw new Error(rechazo);
    const nombre = nueva.nombre.trim();

    let unidad: Unidad;
    if (supabaseConfig.isSimulationMode) {
      unidad = {
        id: nuevoIdDemo(),
        nombre,
        tipoId: nueva.tipoId,
        parentId: nueva.padreId,
        archivada: false,
      };
      guardarDemo(iglesia, [...org.unidades, unidad], org.tipos);
    } else {
      const { data, error } = await supabase
        .from('unidades')
        .insert({
          ong_id: iglesia.id,
          nombre,
          tipo_unidad_id: nueva.tipoId,
          unidad_superior_id: nueva.padreId,
        })
        .select(UNIDAD_COLUMNAS)
        .single<UnidadRow>();
      if (error) throw new Error(mensajeDeEscritura(error), { cause: error });
      unidad = deFila(data);
    }
    return crearOrganizacion([...org.unidades, unidad], org.tipos);
  },

  /** Renames a Unidad. The root carries the Iglesia's name. */
  async renombrar(
    iglesia: IglesiaRef,
    org: Organizacion,
    unidadId: string,
    nombre: string,
    actor: ActorOrganizacion,
  ): Promise<Organizacion> {
    asegurarPermiso(actor);
    const unidad = unidadEditable(
      org,
      unidadId,
      'La raíz lleva el nombre de la Iglesia: cámbialo en el Perfil de la Iglesia.',
    );
    const rechazo = validarNombreUnidad(nombre);
    if (rechazo) throw new Error(rechazo);
    const limpio = nombre.trim();
    return guardarCambio(iglesia, org, { ...unidad, nombre: limpio }, { nombre: limpio });
  },

  /** Changes the Tipo de unidad of a Unidad to an active one. The root has none. */
  async cambiarTipo(
    iglesia: IglesiaRef,
    org: Organizacion,
    unidadId: string,
    tipoId: string,
    actor: ActorOrganizacion,
  ): Promise<Organizacion> {
    asegurarPermiso(actor);
    const unidad = unidadEditable(org, unidadId, 'La raíz no tiene Tipo de unidad.');
    const rechazo = validarTipoUnidad(org, tipoId);
    if (rechazo) throw new Error(rechazo);
    return guardarCambio(iglesia, org, { ...unidad, tipoId }, { tipo_unidad_id: tipoId });
  },

  /**
   * Moves a Unidad below another one; its whole branch moves with it. In the
   * database it is one atomic command (mover_unidad), one move at a time per
   * Iglesia. Moving it where it already is changes nothing.
   */
  async moverUnidad(
    iglesia: IglesiaRef,
    org: Organizacion,
    unidadId: string,
    destinoId: string,
    actor: ActorOrganizacion,
  ): Promise<Organizacion> {
    asegurarPermiso(actor);
    const { unidad, rechazo } = revisarMovimiento(org, unidadId, destinoId);
    if (rechazo !== null) throw new Error(rechazo);
    if (unidad.parentId === destinoId) return org;

    if (supabaseConfig.isSimulationMode) {
      const unidades = conUnidad(org.unidades, { ...unidad, parentId: destinoId });
      guardarDemo(iglesia, unidades, org.tipos);
      return crearOrganizacion(unidades, org.tipos);
    }

    const { data, error } = await supabase
      .rpc('mover_unidad', { p_unidad_id: unidadId, p_destino_id: destinoId })
      .single<UnidadRow>();
    if (error) throw new Error(mensajeDeEscritura(error), { cause: error });
    return crearOrganizacion(conUnidad(org.unidades, deFila(data)), org.tipos);
  },

  /**
   * Archives a Unidad without active sub-Unidades (#97); it is never deleted.
   * Its active Cargos end today, with whoever archives it as the author.
   */
  async archivar(
    iglesia: IglesiaRef,
    org: Organizacion,
    unidadId: string,
    actor: ActorArchivo,
  ): Promise<Organizacion> {
    asegurarPermiso(actor);
    const { unidad, rechazo } = revisarArchivo(org, unidadId);
    if (rechazo !== null) throw new Error(rechazo);

    if (supabaseConfig.isSimulationMode) {
      // Its Cargos end first: if saving stops halfway, no Cargo stays active
      // in an archived Unidad.
      terminarCargosDeUnidadDemo(iglesia.id, unidadId, actor.nombre);
      const unidades = conUnidad(org.unidades, { ...unidad, archivada: true });
      guardarDemo(iglesia, unidades, org.tipos);
      return crearOrganizacion(unidades, org.tipos);
    }

    const { data, error } = await supabase
      .rpc('archivar_unidad', { p_unidad_id: unidadId })
      .single<UnidadRow>();
    if (error) throw new Error(mensajeDeEscritura(error), { cause: error });
    return crearOrganizacion(conUnidad(org.unidades, deFila(data)), org.tipos);
  },
};
