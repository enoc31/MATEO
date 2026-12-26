import { supabase } from '../supabaseClient';
import { supabaseConfig } from '../supabaseConfig';
import {
  cargarAlcance,
  crearAlcance,
  daCargos,
  type Alcance,
  type UsuarioDeIglesia,
} from './alcance';
import { nombreDeAutor, nombresDeAutores } from './autores';
import {
  conCargosTerminados,
  guardarCargosDemo,
  hoyEnLaIglesia,
  leerCargosDemo,
} from './cargosDemo';
import { anotarAltaDemo, condicionDe, type Condicion } from './condicion';
import {
  UNIDAD_NO_ENCONTRADA,
  mensajeDeRechazo,
  organizacionApi,
  type IglesiaRef,
  type Organizacion,
} from './organizacion';
import { fuenteDePersonas } from './fuentes';
import { todasLasFilas } from './paginas';
import { PERSONAS_DEMO_KEY, nuevaPersonaDemo, registrarPersonaDemo } from './personasDemo';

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

/** A Persona this Usuario sees, as the Organigrama shows her. */
export interface PersonaCargo {
  id: string;
  nombre: string;
  condicion: Condicion;
  fotoUrl: string | null;
}

/**
 * Whoever has a Cargo this Usuario reads. Outside their Alcance, who leads has
 * only a name and a photo (#103): her Condición is null.
 */
export type PersonaNombrada = Omit<PersonaCargo, 'condicion'> & { condicion: Condicion | null };

/** A Persona as the search of the whole Iglesia gives it: id, name and Condición only. */
export interface PersonaBuscada {
  id: string;
  nombre: string;
  condicion: Condicion;
}

/**
 * An active Cargo of a Persona, named: what ends today if the Persona becomes
 * Inactiva, and what the directory shows of her (#99).
 */
export interface CargoDePersona {
  id: string;
  cargo: string;
  /** What the catalog of the Iglesia says of that Cargo, never its name (#157). */
  liderazgo: boolean;
  unidad: string;
  /** The directory links to the Organigrama opened on it. */
  unidadId: string;
}

/** A Cargo to give: to whom, where and which. */
export interface NuevaAsignacion {
  persona: PersonaBuscada;
  unidadId: string;
  cargoId: string;
}

/** A Persona who is not in the Iglesia yet: the minimum the directory asks to register her. */
export interface NuevoVisitante {
  nombre: string;
  apellido: string;
  /** As a date field gives it: yyyy-mm-dd. */
  fechaNacimiento: string;
}

/** A Cargo for a Persona registered with it, as Visitante (#98). */
export interface VisitanteConCargo {
  visitante: NuevoVisitante;
  unidadId: string;
  cargoId: string;
}

/** What one Usuario knows of an Iglesia's Cargos. */
export interface DatosDeCargos {
  catalogo: readonly Cargo[];
  /** The active Cargos this Usuario may read: those in their Alcance, and who leads every Unidad. */
  activas: readonly Asignacion[];
  personas: readonly PersonaNombrada[];
  /** The Unidades this Usuario reads and where they give Cargos (#102). */
  alcance: Alcance;
}

/** The queries over an Iglesia's Cargos. */
export interface CargosDeIglesia {
  readonly datos: DatosDeCargos;
  /** The Unidades this Usuario reads and where they give Cargos (#102). */
  readonly alcance: Alcance;
  /** The catalog, in its order. */
  readonly catalogo: readonly Cargo[];
  cargo(id: string): Cargo | undefined;
  persona(id: string): PersonaNombrada | undefined;
  /** The Persona's name, also when the Usuario cannot read it. */
  nombreDePersona(personaId: string): string;
  /** The Cargo's name, also when it is not in the catalog. */
  nombreDeCargo(cargoId: string): string;
  /** The active Cargos de liderazgo of the Unidad, by Cargo and name. Every Usuario reads them. */
  lideres(unidadId: string): Asignacion[];
  /** Every active Cargo of the Unidad this Usuario may read, by Cargo and name. */
  integrantes(unidadId: string): Asignacion[];
  /**
   * How many Personas have a Cargo in the Unidad, or null when this Usuario
   * may not see them all: the Unidad is outside their Alcance.
   */
  personasConCargo(unidadId: string): number | null;
  /** The Persona's active Cargo in the Unidad: at most one. */
  cargoActivo(personaId: string, unidadId: string): Asignacion | undefined;
  /**
   * The Personas this Usuario sees (#99), by name. The Roles globales see
   * every Persona of the Iglesia, with a Cargo or without one, Inactivas too;
   * the others, those with an active Cargo in their Alcance (#102).
   */
  personasVisibles(): PersonaCargo[];
  /** The Persona's active Cargos this Usuario may read, in the catalog's order. */
  cargosDePersona(personaId: string): Asignacion[];
  /** Whether this Usuario may end that Cargo, or replace it with another one (#102). */
  puedeTerminar(asignacion: Asignacion): boolean;
}

/** Who gives or ends a Cargo, as the screen knows them. */
export type ActorCargos = UsuarioDeIglesia & { nombre: string };

export const SIN_PERMISO_CARGOS = 'Tu Rol de sistema no permite asignar ni terminar Cargos.';
export const FUERA_DE_ALCANCE = 'Esa Unidad está fuera de tu Alcance.';
export const LIDERAZGO_RESERVADO =
  'Solo Administración asigna, reemplaza o termina Cargos de liderazgo.';
export const CARGO_YA_TERMINADO = 'Ese Cargo ya terminó o no es de tu Iglesia.';
const PERSONA_NO_ENCONTRADA = 'No encontramos a esa Persona en tu Iglesia.';
const PERSONA_INACTIVA = 'Una Persona Inactiva no recibe Cargos nuevos.';

/** The shortest text the search of Personas looks for, as in the database. */
export const BUSQUEDA_MINIMA = 2;
/** The most Personas the search gives back, as in the database. */
export const BUSQUEDA_MAXIMA = 20;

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
  // Built once: the navigator asks for every Persona on every keystroke.
  const porPersona = new Map<string, Asignacion[]>();
  for (const a of datos.activas) {
    porPersona.set(a.personaId, [...(porPersona.get(a.personaId) ?? []), a]);
  }
  for (const suyas of porPersona.values()) suyas.sort((a, b) => orden(a) - orden(b));
  const { alcance } = datos;
  const visibles = datos.personas
    .filter(
      (p): p is PersonaCargo =>
        p.condicion !== null &&
        (alcance.esGlobal ||
          Boolean(porPersona.get(p.id)?.some((a) => alcance.alcance.has(a.unidadId)))),
    )
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));

  return {
    datos,
    alcance,
    catalogo,
    cargo: (id) => cargoPorId.get(id),
    persona: (id) => personaPorId.get(id),
    nombreDePersona: (id) => personaPorId.get(id)?.nombre ?? PERSONA_SIN_NOMBRE,
    nombreDeCargo: (id) => cargoPorId.get(id)?.nombre ?? CARGO_SIN_NOMBRE,
    lideres: (unidadId) =>
      integrantes(unidadId).filter((a) => cargoPorId.get(a.cargoId)?.liderazgo),
    integrantes,
    personasConCargo: (unidadId) =>
      alcance.alcance.has(unidadId) ? integrantes(unidadId).length : null,
    cargoActivo: (personaId, unidadId) =>
      datos.activas.find((a) => a.personaId === personaId && a.unidadId === unidadId),
    personasVisibles: () => [...visibles],
    cargosDePersona: (personaId) => [...(porPersona.get(personaId) ?? [])],
    puedeTerminar: (a) =>
      alcance.puedeAsignarEn(a.unidadId) &&
      alcance.puedeAsignarCargo({ liderazgo: cargoPorId.get(a.cargoId)?.liderazgo ?? true }),
  };
}

/** The Cargos that can be given now, in their order. */
export function cargosActivos(cargos: CargosDeIglesia): Cargo[] {
  return cargos.catalogo.filter((c) => c.activo);
}

/** The same Cargos once the Organigrama changed: the Alcance follows it. */
export function conOrganigrama(cargos: CargosDeIglesia, org: Organizacion): CargosDeIglesia {
  const { datos } = cargos;
  return crearCargos({ ...datos, alcance: crearAlcance(org, cargos.alcance.datos) });
}

/** Why the Cargo cannot be given, or null when it can. The rules of the database. */
export function validarAsignacion(
  org: Organizacion,
  cargos: CargosDeIglesia,
  nueva: NuevaAsignacion,
): string | null {
  if (nueva.persona.condicion === 'inactivo') return PERSONA_INACTIVA;
  const rechazo = validarUnidadYCargo(org, cargos, nueva.unidadId, nueva.cargoId);
  if (rechazo) return rechazo;
  const actual = cargos.cargoActivo(nueva.persona.id, nueva.unidadId);
  return actual && !cargos.puedeTerminar(actual) ? LIDERAZGO_RESERVADO : null;
}

/**
 * Where and which Cargo: a Unidad of the Iglesia, in the Alcance and not
 * archived, and an active Cargo that this Usuario may give.
 */
function validarUnidadYCargo(
  org: Organizacion,
  cargos: CargosDeIglesia,
  unidadId: string,
  cargoId: string,
): string | null {
  const unidad = org.unidad(unidadId);
  if (!unidad) return UNIDAD_NO_ENCONTRADA;
  if (unidad.archivada) return 'Una Unidad archivada no admite Cargos nuevos.';
  const { alcance } = cargos;
  if (!alcance.puedeAsignarEn(unidadId)) return FUERA_DE_ALCANCE;
  const cargo = cargos.cargo(cargoId);
  if (!cargo?.activo) return 'Elige un Cargo activo del catálogo.';
  return alcance.puedeAsignarCargo(cargo) ? null : LIDERAZGO_RESERVADO;
}

const FECHA_ISO = /^\d{4}-\d{2}-\d{2}$/;

/** A day that exists, as yyyy-mm-dd: not 2001-02-30. */
function esFechaReal(fecha: string): boolean {
  if (!FECHA_ISO.test(fecha)) return false;
  const dia = new Date(`${fecha}T00:00:00Z`);
  return !Number.isNaN(dia.getTime()) && dia.toISOString().slice(0, 10) === fecha;
}

/** What the directory asks of a new Persona, as the database checks it (#98). */
export function validarVisitante(visitante: NuevoVisitante): string | null {
  if (!visitante.nombre.trim() || !visitante.apellido.trim()) {
    return 'Escribe el nombre y el apellido del Visitante.';
  }
  if (!esFechaReal(visitante.fechaNacimiento)) {
    return 'Escribe la fecha de nacimiento del Visitante.';
  }
  if (visitante.fechaNacimiento > hoyEnLaIglesia()) {
    return 'La fecha de nacimiento no puede ser futura.';
  }
  return null;
}

/** Why the new Visitante cannot get that Cargo, or null when she can. */
export function validarVisitanteConCargo(
  org: Organizacion,
  cargos: CargosDeIglesia,
  nueva: VisitanteConCargo,
): string | null {
  return (
    validarVisitante(nueva.visitante) ??
    validarUnidadYCargo(org, cargos, nueva.unidadId, nueva.cargoId)
  );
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

/**
 * What the form says before registering a new Visitante with a Cargo (#98):
 * she enters as Visitante, so a Cargo de liderazgo always warns.
 */
export function avisosDeVisitanteConCargo(
  cargos: CargosDeIglesia,
  cargoId: string,
): Pick<AvisosDeAsignacion, 'liderazgoSinMiembroFormal'> {
  return { liderazgoSinMiembroFormal: Boolean(cargos.cargo(cargoId)?.liderazgo) };
}

/** The Cargos on screen once a Unidad is archived (#97): its active Cargos ended. */
export function sinCargosEnUnidad(cargos: CargosDeIglesia, unidadId: string): CargosDeIglesia {
  const { datos } = cargos;
  return crearCargos({ ...datos, activas: datos.activas.filter((a) => a.unidadId !== unidadId) });
}

/** The assignments a Usuario may read: those in their Alcance, and who leads every Unidad today. */
function legibles<A extends Asignacion>(
  asignaciones: readonly A[],
  catalogo: readonly Cargo[],
  { alcance }: Alcance,
): A[] {
  const liderazgo = new Set(catalogo.filter((c) => c.liderazgo).map((c) => c.id));
  return asignaciones.filter(
    (a) => alcance.has(a.unidadId) || (a.hasta === null && liderazgo.has(a.cargoId)),
  );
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

/** «Nombre Apellido», as the Organigrama names a Persona. */
export const nombreCompleto = (p: { nombre: string; apellido: string }) =>
  `${p.nombre} ${p.apellido}`.trim();

/** How a Cargo or a Unidad is named when its name cannot be read. */
const CARGO_SIN_NOMBRE = 'Cargo';
const UNIDAD_SIN_NOMBRE = 'Unidad';

/** How a Persona the Usuario cannot read is named. */
const PERSONA_SIN_NOMBRE = 'Persona de la Iglesia';

/** A Persona's Cargos by Unidad, then by Cargo. */
const ordenadosPorUnidad = (cargos: readonly CargoDePersona[]) =>
  [...cargos].sort(
    (a, b) => a.unidad.localeCompare(b.unidad, 'es') || a.cargo.localeCompare(b.cargo, 'es'),
  );

/** The message for a refused write of a Cargo. */
function mensajeDeEscritura(error: { code?: string; message?: string; hint?: string | null }) {
  return mensajeDeRechazo(error, {
    sinPermiso: SIN_PERMISO_CARGOS,
    generico: 'No se pudo guardar el Cargo. Inténtalo de nuevo.',
  });
}

// ── Modo Demostración ──
interface PersonaDemo {
  id: string;
  nombre: string;
  apellido: string;
  ong_id?: string;
  condicion?: Condicion | null;
  foto_url?: string | null;
}

/** The Personas of the Iglesia in the demo directory; none if it cannot be read. */
function directorioDemo(iglesiaId: string): PersonaDemo[] {
  try {
    const personas: unknown = JSON.parse(localStorage.getItem(PERSONAS_DEMO_KEY) ?? '[]');
    return Array.isArray(personas)
      ? (personas as PersonaDemo[]).filter((p) => p.ong_id === iglesiaId)
      : [];
  } catch (error) {
    console.warn('The demo directory is unreadable; the Cargos show without names.', error);
    return [];
  }
}

function datosDemo(iglesiaId: string, alcance: Alcance): DatosDeCargos {
  const { catalogo, asignaciones } = leerCargosDemo(iglesiaId);
  const activas = legibles(
    asignaciones.filter((a) => a.hasta === null),
    catalogo,
    alcance,
  ).map(({ id, personaId, unidadId, cargoId, desde, hasta }) => ({
    id,
    personaId,
    unidadId,
    cargoId,
    desde,
    hasta,
  }));
  const conCargo = new Set(activas.map((a) => a.personaId));
  const enAlcance = new Set(
    activas.filter((a) => alcance.alcance.has(a.unidadId)).map((a) => a.personaId),
  );
  return {
    catalogo,
    activas,
    // The Roles globales see the whole directory (#99); the others, who serves.
    personas: directorioDemo(iglesiaId)
      .filter((p) => alcance.esGlobal || conCargo.has(p.id))
      .map((p) => ({
        id: p.id,
        nombre: nombreCompleto(p),
        condicion: alcance.esGlobal || enAlcance.has(p.id) ? condicionDe(p) : null,
        fotoUrl: p.foto_url ?? null,
      })),
    alcance,
  };
}

/** Gives a Cargo in the demo, ending the one the Persona had in that Unidad. */
function asignarDemo(
  iglesiaId: string,
  personaId: string,
  unidadId: string,
  cargoId: string,
  autor: string,
): void {
  const guardados = leerCargosDemo(iglesiaId);
  const asignaciones = conCargosTerminados(
    guardados.asignaciones,
    (a) => a.personaId === personaId && a.unidadId === unidadId,
    autor,
  );
  asignaciones.push({
    id: nuevoIdDemo(),
    personaId,
    unidadId,
    cargoId,
    desde: hoyEnLaIglesia(),
    hasta: null,
    asignadoPor: autor,
    terminadoPor: null,
  });
  guardarCargosDemo(iglesiaId, { ...guardados, asignaciones });
}

/**
 * Registers a Visitante in the demo directory, with her first Condición, and
 * gives her the Cargo. If any step cannot be saved, the steps before it are
 * taken back: as in the database, nobody stays registered without her Cargo.
 */
function registrarVisitanteDemo(iglesiaId: string, nueva: VisitanteConCargo, autor: string): void {
  const persona = nuevaPersonaDemo(iglesiaId, nueva.visitante);
  const deshacer: (() => void)[] = [];
  try {
    deshacer.push(registrarPersonaDemo(persona));
    deshacer.push(anotarAltaDemo(persona, autor));
    asignarDemo(iglesiaId, persona.id, nueva.unidadId, nueva.cargoId, autor);
  } catch (error) {
    for (const paso of deshacer.reverse()) {
      try {
        paso();
      } catch (fallo) {
        console.warn('The demo could not take back a step of registering a Visitante.', fallo);
      }
    }
    throw error;
  }
}

/** A new id for an assignment of the demo, also where crypto.randomUUID is missing. */
function nuevoIdDemo(): string {
  const aleatorio =
    typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  return `demo-asignacion-${aleatorio}`;
}

// ── Supabase ──
/** The columns of a Cargo of the catalog, as the module reads it. */
export const CARGO_COLUMNAS = 'id, nombre, es_liderazgo, orden, activo';

export interface FilaCargo {
  id: string;
  nombre: string;
  es_liderazgo: boolean;
  orden: number;
  activo: boolean;
}

interface FilaAsignacion {
  id: string;
  persona_id: string;
  unidad_id: string;
  cargo_id: string;
  desde: string;
  hasta: string | null;
}

interface FilaPersona {
  id: string;
  nombre: string;
  apellido: string;
  condicion: Condicion | null;
  foto_url: string | null;
}

/** A row of personas_con_cargo(). */
interface FilaNombrada {
  id: string;
  nombre: string;
  condicion: Condicion | null;
  foto_url: string | null;
}

/**
 * Who has a Cargo this Usuario reads: the active ones or, with a Unidad, all
 * those of its history. The table would give only the Personas whose file they
 * read (#103), without who leads outside their Alcance.
 */
const leerNombradas = (unidadId: string | null = null) =>
  todasLasFilas<FilaNombrada>((desde, hasta) =>
    supabase.rpc('personas_con_cargo', { p_unidad_id: unidadId }).order('id').range(desde, hasta),
  );

interface FilaCargoDePersona {
  id: string;
  persona_id: string;
  unidad_id: string;
  cargo: { nombre: string; es_liderazgo: boolean } | null;
  unidad: { nombre: string } | null;
}

// The foreign keys carry the Iglesia too, so PostgREST is told which one names each.
const CARGO_DE_PERSONA_COLUMNAS =
  'id, persona_id, unidad_id, cargo:cargos!asignaciones_cargo_cargo_misma_iglesia(nombre, es_liderazgo), unidad:unidades!asignaciones_cargo_unidad_misma_iglesia(nombre)';

const deFilaCargoDePersona = (f: FilaCargoDePersona): CargoDePersona => ({
  id: f.id,
  cargo: f.cargo?.nombre ?? CARGO_SIN_NOMBRE,
  liderazgo: f.cargo?.es_liderazgo ?? false,
  unidad: f.unidad?.nombre ?? UNIDAD_SIN_NOMBRE,
  unidadId: f.unidad_id,
});

/** An active Cargo, named, with whose it is. */
interface CargoConPersona {
  personaId: string;
  cargo: CargoDePersona;
}

/** The active Cargos of the demo, named: all of them, or those the reader may read. */
async function activosDemo(
  iglesia: IglesiaRef,
  lector: UsuarioDeIglesia | null,
): Promise<CargoConPersona[]> {
  const { catalogo, asignaciones } = leerCargosDemo(iglesia.id);
  const org = await organizacionApi.cargar(iglesia);
  const activas = asignaciones.filter((a) => a.hasta === null);
  const leidas = lector
    ? legibles(activas, catalogo, await cargarAlcance(iglesia, org, lector))
    : activas;
  return leidas.map((a) => {
    const cargo = catalogo.find((c) => c.id === a.cargoId);
    return {
      personaId: a.personaId,
      cargo: {
        id: a.id,
        cargo: cargo?.nombre ?? CARGO_SIN_NOMBRE,
        liderazgo: cargo?.liderazgo ?? false,
        unidad: org.unidad(a.unidadId)?.nombre ?? UNIDAD_SIN_NOMBRE,
        unidadId: a.unidadId,
      },
    };
  });
}

interface FilaHistorial extends FilaAsignacion {
  creado_por: string | null;
  terminado_por: string | null;
}

const ASIGNACION_COLUMNAS = 'id, persona_id, unidad_id, cargo_id, desde, hasta';

function deFilaAsignacion(row: FilaAsignacion): Asignacion {
  return {
    id: row.id,
    personaId: row.persona_id,
    unidadId: row.unidad_id,
    cargoId: row.cargo_id,
    desde: row.desde,
    hasta: row.hasta,
  };
}

export function deFilaCargo(row: FilaCargo): Cargo {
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
  });
}

/**
 * The Alcance to give or end a Cargo with. In the demo it is read again, as the
 * database does: a Líder whose Cargo ended meanwhile no longer gives any.
 */
async function alcanceParaDarCargos(
  iglesia: IglesiaRef,
  org: Organizacion,
  cargos: CargosDeIglesia,
  actor: ActorCargos,
): Promise<Alcance> {
  if (!daCargos(actor)) throw new Error(SIN_PERMISO_CARGOS);
  return supabaseConfig.isSimulationMode ? cargarAlcance(iglesia, org, actor) : cargos.alcance;
}

export const cargosApi = {
  /** The catalog and the active Cargos the Usuario may read. RLS decides what each one reads. */
  async cargar(
    iglesia: IglesiaRef,
    org: Organizacion,
    lector: UsuarioDeIglesia,
  ): Promise<CargosDeIglesia> {
    const alcance = await cargarAlcance(iglesia, org, lector);
    if (supabaseConfig.isSimulationMode) return crearCargos(datosDemo(iglesia.id, alcance));

    const [catalogoRes, activasRes, personasRes] = await Promise.all([
      supabase.from('cargos').select(CARGO_COLUMNAS).eq('ong_id', iglesia.id),
      todasLasFilas<FilaAsignacion>((desde, hasta) =>
        supabase
          .from('asignaciones_cargo')
          .select(ASIGNACION_COLUMNAS)
          .eq('ong_id', iglesia.id)
          .is('hasta', null)
          .order('id')
          .range(desde, hasta),
      ),
      // The Roles globales see every Persona of the Iglesia, with a Cargo or not (#99).
      alcance.esGlobal
        ? todasLasFilas<FilaPersona>((desde, hasta) =>
            supabase
              .from(fuenteDePersonas(lector, true))
              .select('id, nombre, apellido, condicion, foto_url')
              .eq('ong_id', iglesia.id)
              .order('id')
              .range(desde, hasta),
          ).then(({ filas, error }) => ({
            filas: filas.map((p) => ({
              ...p,
              nombre: nombreCompleto(p),
              condicion: condicionDe(p),
            })),
            error,
          }))
        : leerNombradas(),
    ]);
    const error = catalogoRes.error ?? activasRes.error ?? personasRes.error;
    if (error) {
      throw new Error(
        'No se pudieron cargar los Cargos. Revisa tu conexión e inténtalo de nuevo.',
        {
          cause: error,
        },
      );
    }

    return crearCargos({
      catalogo: ((catalogoRes.data ?? []) as FilaCargo[]).map(deFilaCargo),
      activas: activasRes.filas.map(deFilaAsignacion),
      personas: personasRes.filas.map(({ id, nombre, condicion, foto_url }) => ({
        id,
        nombre,
        condicion,
        fotoUrl: foto_url,
      })),
      alcance,
    });
  },

  /** Every Cargo the Unidad has had that the Usuario may read: active first, then newest first. */
  async historial(
    iglesia: IglesiaRef,
    unidadId: string,
    alcance: Alcance,
  ): Promise<CargoEnHistorial[]> {
    if (supabaseConfig.isSimulationMode) {
      const { catalogo, asignaciones } = leerCargosDemo(iglesia.id);
      const nombres = new Map(directorioDemo(iglesia.id).map((p) => [p.id, nombreCompleto(p)]));
      return legibles(
        asignaciones.filter((a) => a.unidadId === unidadId),
        catalogo,
        alcance,
      )
        .map((a) => ({ ...a, personaNombre: nombres.get(a.personaId) ?? PERSONA_SIN_NOMBRE }))
        .sort(ordenDeHistorial);
    }

    const [{ data, error: errorDeCargos }, personasRes] = await Promise.all([
      supabase
        .from('asignaciones_cargo')
        .select(`${ASIGNACION_COLUMNAS}, creado_por, terminado_por`)
        .eq('ong_id', iglesia.id)
        .eq('unidad_id', unidadId),
      leerNombradas(unidadId),
    ]);
    const error = errorDeCargos ?? personasRes.error;
    if (error) {
      throw new Error('No se pudo cargar el historial de Cargos de la Unidad.', { cause: error });
    }
    const filas = (data ?? []) as unknown as FilaHistorial[];
    const nombres = new Map(personasRes.filas.map((p) => [p.id, p.nombre]));
    const autores = await nombresDeAutores(filas.flatMap((f) => [f.creado_por, f.terminado_por]));
    return filas
      .map((f) => ({
        ...deFilaAsignacion(f),
        personaNombre: nombres.get(f.persona_id) ?? PERSONA_SIN_NOMBRE,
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
    const alcance = await alcanceParaDarCargos(iglesia, org, cargos, actor);
    const rechazo = validarAsignacion(org, crearCargos({ ...cargos.datos, alcance }), nueva);
    if (rechazo) throw new Error(rechazo);
    if (cargos.cargoActivo(nueva.persona.id, nueva.unidadId)?.cargoId === nueva.cargoId) {
      return cargos;
    }

    if (supabaseConfig.isSimulationMode) {
      const persona = directorioDemo(iglesia.id).find((p) => p.id === nueva.persona.id);
      if (!persona) throw new Error(PERSONA_NO_ENCONTRADA);
      if (condicionDe(persona) === 'inactivo') throw new Error(PERSONA_INACTIVA);
      asignarDemo(iglesia.id, nueva.persona.id, nueva.unidadId, nueva.cargoId, actor.nombre);
      return crearCargos(datosDemo(iglesia.id, await cargarAlcance(iglesia, org, actor)));
    }

    const { data, error } = await supabase
      .rpc('asignar_cargo', {
        p_persona_id: nueva.persona.id,
        p_unidad_id: nueva.unidadId,
        p_cargo_id: nueva.cargoId,
      })
      .single<FilaAsignacion>();
    if (error) throw new Error(mensajeDeEscritura(error), { cause: error });
    return conAsignacion(cargos, deFilaAsignacion(data), {
      ...nueva.persona,
      fotoUrl: cargos.persona(nueva.persona.id)?.fotoUrl ?? null,
    });
  },

  /**
   * Registers a Persona who is not in the Iglesia yet, as Visitante, and gives
   * her the Cargo, in one step (#98): if the Cargo is refused, she is not
   * registered either.
   */
  async registrarVisitante(
    iglesia: IglesiaRef,
    org: Organizacion,
    cargos: CargosDeIglesia,
    nueva: VisitanteConCargo,
    actor: ActorCargos,
  ): Promise<CargosDeIglesia> {
    const alcance = await alcanceParaDarCargos(iglesia, org, cargos, actor);
    const rechazo = validarVisitanteConCargo(org, crearCargos({ ...cargos.datos, alcance }), nueva);
    if (rechazo) throw new Error(rechazo);
    const visitante = {
      ...nueva.visitante,
      nombre: nueva.visitante.nombre.trim(),
      apellido: nueva.visitante.apellido.trim(),
    };

    if (supabaseConfig.isSimulationMode) {
      registrarVisitanteDemo(iglesia.id, { ...nueva, visitante }, actor.nombre);
      return crearCargos(datosDemo(iglesia.id, await cargarAlcance(iglesia, org, actor)));
    }

    const { nombre, apellido, fechaNacimiento } = visitante;
    const { data, error } = await supabase
      .rpc('registrar_visitante_con_cargo', {
        p_nombre: nombre,
        p_apellido: apellido,
        p_fecha_nacimiento: fechaNacimiento,
        p_unidad_id: nueva.unidadId,
        p_cargo_id: nueva.cargoId,
      })
      .single<FilaAsignacion>();
    if (error) throw new Error(mensajeDeEscritura(error), { cause: error });
    const asignacion = deFilaAsignacion(data);
    return conAsignacion(cargos, asignacion, {
      id: asignacion.personaId,
      nombre: nombreCompleto(visitante),
      condicion: 'visitante',
      fotoUrl: null,
    });
  },

  /** Ends an active Cargo today, keeping who ended it. */
  async terminar(
    iglesia: IglesiaRef,
    org: Organizacion,
    cargos: CargosDeIglesia,
    asignacionId: string,
    actor: ActorCargos,
  ): Promise<CargosDeIglesia> {
    const alcance = await alcanceParaDarCargos(iglesia, org, cargos, actor);
    const asignacion = cargos.datos.activas.find((a) => a.id === asignacionId);
    if (!asignacion) throw new Error(CARGO_YA_TERMINADO);
    if (!crearCargos({ ...cargos.datos, alcance }).puedeTerminar(asignacion)) {
      throw new Error(
        alcance.puedeAsignarEn(asignacion.unidadId) ? LIDERAZGO_RESERVADO : FUERA_DE_ALCANCE,
      );
    }

    if (supabaseConfig.isSimulationMode) {
      const guardados = leerCargosDemo(iglesia.id);
      if (!guardados.asignaciones.some((a) => a.id === asignacionId && a.hasta === null)) {
        throw new Error(CARGO_YA_TERMINADO);
      }
      guardarCargosDemo(iglesia.id, {
        ...guardados,
        asignaciones: conCargosTerminados(
          guardados.asignaciones,
          (a) => a.id === asignacionId,
          actor.nombre,
        ),
      });
      return crearCargos(datosDemo(iglesia.id, await cargarAlcance(iglesia, org, actor)));
    }

    const { error } = await supabase
      .rpc('terminar_cargo', { p_asignacion_id: asignacionId })
      .single<FilaAsignacion>();
    if (error) throw new Error(mensajeDeEscritura(error), { cause: error });
    return crearCargos({
      ...cargos.datos,
      activas: cargos.datos.activas.filter((a) => a.id !== asignacionId),
    });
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

  /**
   * The active Cargos of a Persona, with the names of the Cargo and the
   * Unidad: the Condición form says them before the Persona becomes Inactiva.
   * Only the Administrador and the Secretario change a Condición, and they read
   * every Cargo, so no reader is asked for; RLS still decides in Supabase.
   */
  async activosDePersona(iglesia: IglesiaRef, personaId: string): Promise<CargoDePersona[]> {
    if (supabaseConfig.isSimulationMode) {
      const activos = await activosDemo(iglesia, null);
      return ordenadosPorUnidad(
        activos.filter((a) => a.personaId === personaId).map((a) => a.cargo),
      );
    }

    const { data, error } = await supabase
      .from('asignaciones_cargo')
      .select(CARGO_DE_PERSONA_COLUMNAS)
      .eq('ong_id', iglesia.id)
      .eq('persona_id', personaId)
      .is('hasta', null);
    if (error) {
      throw new Error('No se pudieron leer los Cargos de la Persona.', { cause: error });
    }
    return ordenadosPorUnidad(
      ((data ?? []) as unknown as FilaCargoDePersona[]).map(deFilaCargoDePersona),
    );
  },

  /**
   * The active Cargos of every Persona of the Iglesia this Usuario may read,
   * by Persona and by Unidad: what the directory shows (#99). Personas
   * without Cargos are not in the map.
   */
  async activosPorPersona(
    iglesia: IglesiaRef,
    lector: UsuarioDeIglesia,
  ): Promise<Map<string, CargoDePersona[]>> {
    let activos: CargoConPersona[];
    if (supabaseConfig.isSimulationMode) {
      activos = await activosDemo(iglesia, lector);
    } else {
      // The database lets each Usuario read the Cargos they may.
      const { filas, error } = await todasLasFilas<FilaCargoDePersona>((desde, hasta) =>
        supabase
          .from('asignaciones_cargo')
          .select(CARGO_DE_PERSONA_COLUMNAS)
          .eq('ong_id', iglesia.id)
          .is('hasta', null)
          .order('id')
          .range(desde, hasta),
      );
      if (error) {
        throw new Error('No se pudieron leer los Cargos de las Personas.', { cause: error });
      }
      activos = filas.map((f) => ({ personaId: f.persona_id, cargo: deFilaCargoDePersona(f) }));
    }
    const porPersona = new Map<string, CargoDePersona[]>();
    for (const { personaId, cargo } of activos) {
      porPersona.set(personaId, [...(porPersona.get(personaId) ?? []), cargo]);
    }
    for (const [personaId, cargos] of porPersona) {
      porPersona.set(personaId, ordenadosPorUnidad(cargos));
    }
    return porPersona;
  },
};
