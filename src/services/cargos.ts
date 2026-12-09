import { supabase } from '../supabaseClient';
import { supabaseConfig } from '../supabaseConfig';
import {
  ASIGNACIONES_READ_ALL_ROLES,
  ORG_EDIT_ROLES,
  hasAnyRole,
  type RoleHolder,
} from '../utils/rolePermissions';
import { nombreDeAutor, nombresDeAutores } from './autores';
import { demoCargos } from './cargosDemo';
import { condicionDe, type Condicion } from './condicion';
import { UNIDAD_NO_ENCONTRADA, type IglesiaRef, type Organizacion } from './organizacion';

/**
 * Cargos (#96), part of the Módulo Organización: the catalog of an Iglesia's
 * Cargos and who serves where. Like the rest of the module, it hides whether
 * the data comes from Supabase or from the simulation.
 */

export interface Cargo {
  id: string;
  nombre: string;
  /** A Cargo de liderazgo shows its Persona as a leader of the Unidad. */
  liderazgo: boolean;
  orden: number;
  activo: boolean;
}

/** A Cargo a Persona has, or had, in a Unidad. It is never deleted: it ends. */
export interface Asignacion {
  id: string;
  personaId: string;
  unidadId: string;
  cargoId: string;
  /** YYYY-MM-DD. */
  desde: string;
  /** YYYY-MM-DD; null while the Cargo is active. */
  hasta: string | null;
}

/** An assignment with the names of the Usuarios who gave it and ended it. */
export interface AsignacionConAutores extends Asignacion {
  asignadoPor: string | null;
  terminadoPor: string | null;
}

/** One line of a Unidad's history of Cargos. */
export interface CargoEnHistorial extends AsignacionConAutores {
  personaNombre: string;
}

/** What the Organigrama shows of a Persona with a Cargo. */
export interface PersonaCargo {
  id: string;
  nombre: string;
  condicion: Condicion;
  fotoUrl: string | null;
}

/** A Persona as the search of the whole Iglesia gives it: id, name and Condición only. */
export interface PersonaBuscada {
  id: string;
  nombre: string;
  condicion: Condicion;
}

/** A Cargo to give: to whom, where and which. */
export interface NuevaAsignacion {
  persona: PersonaBuscada;
  unidadId: string;
  cargoId: string;
}

/** What one Usuario knows of an Iglesia's Cargos. */
export interface DatosDeCargos {
  catalogo: readonly Cargo[];
  /** The active Cargos this Usuario may read: all, or only those of leadership. */
  activas: readonly Asignacion[];
  personas: readonly PersonaCargo[];
  /** Personas with an active Cargo per Unidad, also the ones this Usuario may not read. */
  conteo: Readonly<Record<string, number>>;
}

/** The queries over an Iglesia's Cargos. */
export interface CargosDeIglesia {
  readonly datos: DatosDeCargos;
  /** The catalog, in its order. */
  readonly catalogo: readonly Cargo[];
  cargo(id: string): Cargo | undefined;
  persona(id: string): PersonaCargo | undefined;
  /** The active Cargos de liderazgo of the Unidad, by Cargo and name. Every Usuario reads them. */
  lideres(unidadId: string): Asignacion[];
  /** Every active Cargo of the Unidad this Usuario may read, by Cargo and name. */
  integrantes(unidadId: string): Asignacion[];
  /** How many Personas have a Cargo in the Unidad. */
  personasConCargo(unidadId: string): number;
  /** The Persona's active Cargo in the Unidad: at most one. */
  cargoActivo(personaId: string, unidadId: string): Asignacion | undefined;
}

/** Who gives or ends a Cargo, as the screen knows them. */
export type ActorCargos = RoleHolder & { nombre: string };

export const SIN_PERMISO_CARGOS =
  'Solo el Administrador o el Secretario asignan y terminan Cargos.';
export const CARGO_YA_TERMINADO = 'Ese Cargo ya terminó o no es de tu Iglesia.';
const PERSONA_NO_ENCONTRADA = 'No encontramos a esa Persona en tu Iglesia.';
const PERSONA_INACTIVA = 'Una Persona Inactiva no recibe Cargos nuevos.';

/** The shortest text the search of Personas looks for, as in the database. */
export const BUSQUEDA_MINIMA = 2;
/** The most Personas the search gives back, as in the database. */
export const BUSQUEDA_MAXIMA = 20;

/** The Administrador and the Secretario give and end Cargos, until the Alcance (#102). */
export function puedeAsignarCargos(actor: RoleHolder | null | undefined): boolean {
  return hasAnyRole(actor, ORG_EDIT_ROLES);
}

/** The global Roles read every Cargo; the others, only those of leadership (#102 widens it). */
export function leeTodosLosCargos(lector: RoleHolder | null | undefined): boolean {
  return hasAnyRole(lector, ASIGNACIONES_READ_ALL_ROLES);
}

/** Builds the queries over what a Usuario knows of an Iglesia's Cargos. */
export function crearCargos(datos: DatosDeCargos): CargosDeIglesia {
  const catalogo = [...datos.catalogo].sort(
    (a, b) => a.orden - b.orden || a.nombre.localeCompare(b.nombre, 'es'),
  );
  const cargoPorId = new Map(catalogo.map((c) => [c.id, c]));
  const personaPorId = new Map(datos.personas.map((p) => [p.id, p]));
  const orden = (a: Asignacion) => cargoPorId.get(a.cargoId)?.orden ?? Number.MAX_SAFE_INTEGER;
  const nombre = (a: Asignacion) => personaPorId.get(a.personaId)?.nombre ?? '';
  const integrantes = (unidadId: string) =>
    datos.activas
      .filter((a) => a.unidadId === unidadId)
      .sort((a, b) => orden(a) - orden(b) || nombre(a).localeCompare(nombre(b), 'es'));

  return {
    datos,
    catalogo,
    cargo: (id) => cargoPorId.get(id),
    persona: (id) => personaPorId.get(id),
    lideres: (unidadId) =>
      integrantes(unidadId).filter((a) => cargoPorId.get(a.cargoId)?.liderazgo),
    integrantes,
    personasConCargo: (unidadId) => datos.conteo[unidadId] ?? 0,
    cargoActivo: (personaId, unidadId) =>
      datos.activas.find((a) => a.personaId === personaId && a.unidadId === unidadId),
  };
}

/** The Cargos that can be given now, in their order. */
export function cargosActivos(cargos: CargosDeIglesia): Cargo[] {
  return cargos.catalogo.filter((c) => c.activo);
}

/** Why the Cargo cannot be given, or null when it can. The rules of the database. */
export function validarAsignacion(
  org: Organizacion,
  cargos: CargosDeIglesia,
  nueva: NuevaAsignacion,
): string | null {
  if (nueva.persona.condicion === 'inactivo') return PERSONA_INACTIVA;
  const unidad = org.unidad(nueva.unidadId);
  if (!unidad) return UNIDAD_NO_ENCONTRADA;
  if (unidad.archivada) return 'Una Unidad archivada no admite Cargos nuevos.';
  if (!cargos.cargo(nueva.cargoId)?.activo) return 'Elige un Cargo activo del catálogo.';
  return null;
}

/**
 * What the form says before saving: a Cargo de liderazgo for someone who is
 * not a Miembro formal is allowed, with a warning; and the Cargo the Persona
 * has in the Unidad, which ends today when the new one is saved.
 */
export interface AvisosDeAsignacion {
  liderazgoSinMiembroFormal: boolean;
  reemplaza: Asignacion | null;
}

export function avisosDeAsignacion(
  cargos: CargosDeIglesia,
  nueva: NuevaAsignacion,
): AvisosDeAsignacion {
  const actual = cargos.cargoActivo(nueva.persona.id, nueva.unidadId);
  return {
    liderazgoSinMiembroFormal:
      Boolean(cargos.cargo(nueva.cargoId)?.liderazgo) &&
      nueva.persona.condicion !== 'miembro_formal',
    reemplaza: actual && actual.cargoId !== nueva.cargoId ? actual : null,
  };
}

/** Today as YYYY-MM-DD, in this browser's time zone. */
function hoy(): string {
  return new Date().toLocaleDateString('en-CA');
}

const SIN_TILDE: Record<string, string> = {
  á: 'a',
  é: 'e',
  í: 'i',
  ó: 'o',
  ú: 'u',
  ü: 'u',
  ñ: 'n',
};

/** Case and accents do not matter in the search, as in the database. */
function paraBuscar(texto: string): string {
  return texto.toLocaleLowerCase('es').replace(/[áéíóúüñ]/g, (c) => SIN_TILDE[c]);
}

/** The Cargos with one more assignment, which replaces the Persona's Cargo in that Unidad. */
function conAsignacion(
  cargos: CargosDeIglesia,
  nueva: Asignacion,
  persona: PersonaCargo,
): CargosDeIglesia {
  const { datos } = cargos;
  const reemplazada = cargos.cargoActivo(nueva.personaId, nueva.unidadId);
  return crearCargos({
    ...datos,
    activas: [...datos.activas.filter((a) => a.id !== reemplazada?.id), nueva],
    personas: [...datos.personas.filter((p) => p.id !== persona.id), persona],
    conteo: reemplazada
      ? datos.conteo
      : { ...datos.conteo, [nueva.unidadId]: (datos.conteo[nueva.unidadId] ?? 0) + 1 },
  });
}

/** The Cargos without an assignment that ended. */
function sinAsignacion(cargos: CargosDeIglesia, terminada: Asignacion): CargosDeIglesia {
  const { datos } = cargos;
  return crearCargos({
    ...datos,
    activas: datos.activas.filter((a) => a.id !== terminada.id),
    conteo: {
      ...datos.conteo,
      [terminada.unidadId]: Math.max(0, (datos.conteo[terminada.unidadId] ?? 0) - 1),
    },
  });
}

/**
 * The message for a refused write. The rules of the Cargos raise their message
 * with HINT 'organigrama'; RLS refuses with 42501; anything else gets a generic one.
 */
function mensajeDeEscritura(error: { code?: string; message?: string; hint?: string | null }) {
  if (error.hint === 'organigrama' && error.message) return error.message;
  if (error.code === '42501') return SIN_PERMISO_CARGOS;
  return 'No se pudo guardar el Cargo. Inténtalo de nuevo.';
}

// ── Modo Demostración: the Cargos of the demo Iglesia, kept in this browser ──
const demoKey = (iglesiaId: string) => `mateo_cargos_v1_${iglesiaId}`;
/** The directory of Modo Demostración, kept by api.ts. */
const DIRECTORIO_KEY = 'cnbv_beneficiaries';

interface CargosGuardados {
  catalogo: Cargo[];
  asignaciones: AsignacionConAutores[];
}

interface PersonaDelDirectorio {
  id: string;
  nombre: string;
  apellido: string;
  ong_id?: string;
  condicion?: Condicion | null;
  foto_url?: string | null;
}

function leerDemo(iglesiaId: string): CargosGuardados {
  const guardado = localStorage.getItem(demoKey(iglesiaId));
  if (guardado) {
    try {
      const datos = JSON.parse(guardado) as Partial<CargosGuardados>;
      if (Array.isArray(datos.catalogo) && Array.isArray(datos.asignaciones)) {
        return { catalogo: datos.catalogo, asignaciones: datos.asignaciones };
      }
    } catch (error) {
      console.warn('The saved demo Cargos are unreadable; starting from the template.', error);
    }
  }
  return demoCargos();
}

function guardarDemo(iglesiaId: string, datos: CargosGuardados) {
  try {
    localStorage.setItem(demoKey(iglesiaId), JSON.stringify(datos));
  } catch (error) {
    throw new Error(
      'No se pudo guardar el Cargo en este navegador. Libera espacio e inténtalo de nuevo.',
      { cause: error },
    );
  }
}

function directorioDemo(iglesiaId: string): PersonaDelDirectorio[] {
  const raw = localStorage.getItem(DIRECTORIO_KEY);
  const personas: unknown = raw ? JSON.parse(raw) : [];
  return Array.isArray(personas)
    ? (personas as PersonaDelDirectorio[]).filter((p) => p.ong_id === iglesiaId)
    : [];
}

const nombreCompleto = (p: { nombre: string; apellido: string }) =>
  `${p.nombre} ${p.apellido}`.trim();

function sinAutores({ id, personaId, unidadId, cargoId, desde, hasta }: Asignacion): Asignacion {
  return { id, personaId, unidadId, cargoId, desde, hasta };
}

function datosDemo(iglesiaId: string, lector: RoleHolder): DatosDeCargos {
  const { catalogo, asignaciones } = leerDemo(iglesiaId);
  const liderazgo = new Set(catalogo.filter((c) => c.liderazgo).map((c) => c.id));
  const activas = asignaciones.filter((a) => a.hasta === null);
  const conteo: Record<string, number> = {};
  for (const a of activas) conteo[a.unidadId] = (conteo[a.unidadId] ?? 0) + 1;

  const legibles = leeTodosLosCargos(lector)
    ? activas
    : activas.filter((a) => liderazgo.has(a.cargoId));
  const conCargo = new Set(legibles.map((a) => a.personaId));
  return {
    catalogo,
    activas: legibles.map(sinAutores),
    personas: directorioDemo(iglesiaId)
      .filter((p) => conCargo.has(p.id))
      .map((p) => ({
        id: p.id,
        nombre: nombreCompleto(p),
        condicion: condicionDe(p),
        fotoUrl: p.foto_url ?? null,
      })),
    conteo,
  };
}

/** A new id for an assignment of the demo, also where crypto.randomUUID is missing. */
function nuevoIdDemo(): string {
  const aleatorio =
    typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  return `demo-asignacion-${aleatorio}`;
}

/**
 * In Modo Demostración, a Persona who becomes Inactiva leaves all their Cargos
 * today, with whoever changed the Condición as the author: what the database
 * does with a trigger.
 */
export function terminarCargosDePersonaDemo(
  iglesiaId: string,
  personaId: string,
  autor: string,
): void {
  const guardados = leerDemo(iglesiaId);
  const fin = hoy();
  let termino = false;
  const asignaciones = guardados.asignaciones.map((a) => {
    if (a.personaId !== personaId || a.hasta !== null) return a;
    termino = true;
    return { ...a, hasta: fin, terminadoPor: autor };
  });
  if (termino) guardarDemo(iglesiaId, { ...guardados, asignaciones });
}

// ── Supabase ──
interface CargoRow {
  id: string;
  nombre: string;
  es_liderazgo: boolean;
  orden: number;
  activo: boolean;
}

interface AsignacionRow {
  id: string;
  persona_id: string;
  unidad_id: string;
  cargo_id: string;
  desde: string;
  hasta: string | null;
}

interface PersonaEmbebida {
  nombre: string;
  apellido: string;
  condicion: Condicion | null;
  foto_url: string | null;
}

interface ActivaRow extends AsignacionRow {
  persona: PersonaEmbebida | null;
}

interface HistorialRow extends AsignacionRow {
  creado_por: string | null;
  terminado_por: string | null;
  persona: Pick<PersonaEmbebida, 'nombre' | 'apellido'> | null;
}

const ASIGNACION_COLUMNAS = 'id, persona_id, unidad_id, cargo_id, desde, hasta';
/** How a Persona the Usuario cannot read is named. */
const PERSONA_SIN_NOMBRE = 'Persona de la Iglesia';

function deFila(row: AsignacionRow): Asignacion {
  return {
    id: row.id,
    personaId: row.persona_id,
    unidadId: row.unidad_id,
    cargoId: row.cargo_id,
    desde: row.desde,
    hasta: row.hasta,
  };
}

function deCargoRow(row: CargoRow): Cargo {
  return {
    id: row.id,
    nombre: row.nombre,
    liderazgo: row.es_liderazgo,
    orden: row.orden,
    activo: row.activo,
  };
}

/** Active first, then by when they ended and began, newest first. */
function ordenDeHistorial(a: Asignacion, b: Asignacion): number {
  return (
    (b.hasta ?? '9999-12-31').localeCompare(a.hasta ?? '9999-12-31') ||
    b.desde.localeCompare(a.desde)
  );
}

export const cargosApi = {
  /**
   * The catalog, the active Cargos the Usuario may read and how many Personas
   * have a Cargo in each Unidad. RLS decides what each Usuario reads.
   */
  async cargar(iglesia: IglesiaRef, lector: RoleHolder): Promise<CargosDeIglesia> {
    if (supabaseConfig.isSimulationMode) return crearCargos(datosDemo(iglesia.id, lector));

    const [catalogoRes, activasRes, conteoRes] = await Promise.all([
      supabase
        .from('cargos')
        .select('id, nombre, es_liderazgo, orden, activo')
        .eq('ong_id', iglesia.id),
      supabase
        .from('asignaciones_cargo')
        .select(`${ASIGNACION_COLUMNAS}, persona:persona_id(nombre, apellido, condicion, foto_url)`)
        .eq('ong_id', iglesia.id)
        .is('hasta', null),
      supabase.rpc('personas_con_cargo_por_unidad'),
    ]);
    const error = catalogoRes.error ?? activasRes.error ?? conteoRes.error;
    if (error) {
      throw new Error(
        'No se pudieron cargar los Cargos. Revisa tu conexión e inténtalo de nuevo.',
        {
          cause: error,
        },
      );
    }

    const filas = (activasRes.data ?? []) as unknown as ActivaRow[];
    const personas = new Map<string, PersonaCargo>();
    for (const fila of filas) {
      personas.set(fila.persona_id, {
        id: fila.persona_id,
        nombre: fila.persona ? nombreCompleto(fila.persona) : PERSONA_SIN_NOMBRE,
        condicion: condicionDe(fila.persona ?? {}),
        fotoUrl: fila.persona?.foto_url ?? null,
      });
    }
    const conteo: Record<string, number> = {};
    for (const c of (conteoRes.data ?? []) as { unidad_id: string; personas: number }[]) {
      conteo[c.unidad_id] = c.personas;
    }
    return crearCargos({
      catalogo: ((catalogoRes.data ?? []) as CargoRow[]).map(deCargoRow),
      activas: filas.map(deFila),
      personas: [...personas.values()],
      conteo,
    });
  },

  /** Every Cargo the Unidad has had that the Usuario may read: active first, then newest first. */
  async historial(
    iglesia: IglesiaRef,
    unidadId: string,
    lector: RoleHolder,
  ): Promise<CargoEnHistorial[]> {
    if (supabaseConfig.isSimulationMode) {
      const { catalogo, asignaciones } = leerDemo(iglesia.id);
      const liderazgo = new Set(catalogo.filter((c) => c.liderazgo).map((c) => c.id));
      const nombres = new Map(directorioDemo(iglesia.id).map((p) => [p.id, nombreCompleto(p)]));
      return asignaciones
        .filter((a) => a.unidadId === unidadId)
        .filter((a) => leeTodosLosCargos(lector) || liderazgo.has(a.cargoId))
        .map((a) => ({ ...a, personaNombre: nombres.get(a.personaId) ?? PERSONA_SIN_NOMBRE }))
        .sort(ordenDeHistorial);
    }

    const { data, error } = await supabase
      .from('asignaciones_cargo')
      .select(
        `${ASIGNACION_COLUMNAS}, creado_por, terminado_por, persona:persona_id(nombre, apellido)`,
      )
      .eq('ong_id', iglesia.id)
      .eq('unidad_id', unidadId);
    if (error) {
      throw new Error('No se pudo cargar el historial de Cargos de la Unidad.', { cause: error });
    }
    const filas = (data ?? []) as unknown as HistorialRow[];
    const autores = await nombresDeAutores(filas.flatMap((f) => [f.creado_por, f.terminado_por]));
    return filas
      .map((f) => ({
        ...deFila(f),
        personaNombre: f.persona ? nombreCompleto(f.persona) : PERSONA_SIN_NOMBRE,
        asignadoPor: nombreDeAutor(autores, f.creado_por),
        terminadoPor: nombreDeAutor(autores, f.terminado_por),
      }))
      .sort(ordenDeHistorial);
  },

  /**
   * Gives a Persona a Cargo in a Unidad. A Cargo they already have there ends
   * today and the new one starts, in one atomic command: if it fails, the
   * Cargo they had stays. The same Cargo again changes nothing.
   */
  async asignar(
    iglesia: IglesiaRef,
    org: Organizacion,
    cargos: CargosDeIglesia,
    nueva: NuevaAsignacion,
    actor: ActorCargos,
  ): Promise<CargosDeIglesia> {
    if (!puedeAsignarCargos(actor)) throw new Error(SIN_PERMISO_CARGOS);
    const rechazo = validarAsignacion(org, cargos, nueva);
    if (rechazo) throw new Error(rechazo);
    if (cargos.cargoActivo(nueva.persona.id, nueva.unidadId)?.cargoId === nueva.cargoId) {
      return cargos;
    }

    if (supabaseConfig.isSimulationMode) {
      const persona = directorioDemo(iglesia.id).find((p) => p.id === nueva.persona.id);
      if (!persona) throw new Error(PERSONA_NO_ENCONTRADA);
      if (condicionDe(persona) === 'inactivo') throw new Error(PERSONA_INACTIVA);
      const guardados = leerDemo(iglesia.id);
      const fecha = hoy();
      const asignaciones = guardados.asignaciones.map((a) =>
        a.personaId === nueva.persona.id && a.unidadId === nueva.unidadId && a.hasta === null
          ? { ...a, hasta: fecha, terminadoPor: actor.nombre }
          : a,
      );
      asignaciones.push({
        id: nuevoIdDemo(),
        personaId: nueva.persona.id,
        unidadId: nueva.unidadId,
        cargoId: nueva.cargoId,
        desde: fecha,
        hasta: null,
        asignadoPor: actor.nombre,
        terminadoPor: null,
      });
      guardarDemo(iglesia.id, { ...guardados, asignaciones });
      return crearCargos(datosDemo(iglesia.id, actor));
    }

    const { data, error } = await supabase
      .rpc('asignar_cargo', {
        p_persona_id: nueva.persona.id,
        p_unidad_id: nueva.unidadId,
        p_cargo_id: nueva.cargoId,
      })
      .single<AsignacionRow>();
    if (error) throw new Error(mensajeDeEscritura(error), { cause: error });
    return conAsignacion(cargos, deFila(data), {
      ...nueva.persona,
      fotoUrl: cargos.persona(nueva.persona.id)?.fotoUrl ?? null,
    });
  },

  /** Ends an active Cargo today, keeping who ended it. */
  async terminar(
    iglesia: IglesiaRef,
    cargos: CargosDeIglesia,
    asignacionId: string,
    actor: ActorCargos,
  ): Promise<CargosDeIglesia> {
    if (!puedeAsignarCargos(actor)) throw new Error(SIN_PERMISO_CARGOS);
    const asignacion = cargos.datos.activas.find((a) => a.id === asignacionId);
    if (!asignacion) throw new Error(CARGO_YA_TERMINADO);

    if (supabaseConfig.isSimulationMode) {
      const guardados = leerDemo(iglesia.id);
      if (!guardados.asignaciones.some((a) => a.id === asignacionId && a.hasta === null)) {
        throw new Error(CARGO_YA_TERMINADO);
      }
      const fecha = hoy();
      guardarDemo(iglesia.id, {
        ...guardados,
        asignaciones: guardados.asignaciones.map((a) =>
          a.id === asignacionId ? { ...a, hasta: fecha, terminadoPor: actor.nombre } : a,
        ),
      });
      return crearCargos(datosDemo(iglesia.id, actor));
    }

    const { error } = await supabase
      .rpc('terminar_cargo', { p_asignacion_id: asignacionId })
      .single<AsignacionRow>();
    if (error) throw new Error(mensajeDeEscritura(error), { cause: error });
    return sinAsignacion(cargos, asignacion);
  },

  /**
   * Personas of the whole Iglesia whose name has the text, without the
   * Inactivas: only id, name and Condición. Waits for two letters.
   */
  async buscarPersonas(iglesia: IglesiaRef, texto: string): Promise<PersonaBuscada[]> {
    const limpio = texto.trim();
    if (limpio.length < BUSQUEDA_MINIMA) return [];

    if (supabaseConfig.isSimulationMode) {
      const buscado = paraBuscar(limpio);
      return directorioDemo(iglesia.id)
        .filter((p) => condicionDe(p) !== 'inactivo')
        .filter((p) => paraBuscar(nombreCompleto(p)).includes(buscado))
        .sort(
          (a, b) =>
            a.nombre.localeCompare(b.nombre, 'es') ||
            a.apellido.localeCompare(b.apellido, 'es') ||
            a.id.localeCompare(b.id),
        )
        .slice(0, BUSQUEDA_MAXIMA)
        .map((p) => ({ id: p.id, nombre: nombreCompleto(p), condicion: condicionDe(p) }));
    }

    const { data, error } = await supabase.rpc('buscar_personas_iglesia', { p_texto: limpio });
    if (error) {
      throw new Error('No se pudo buscar en las Personas de la Iglesia. Inténtalo de nuevo.', {
        cause: error,
      });
    }
    return (data ?? []) as PersonaBuscada[];
  },
};
