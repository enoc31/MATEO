import type { CargosDeIglesia } from '../../services/cargos';

/** The leaders a box shows by name; the rest are counted as «+N». */
export const LIDERES_EN_CAJA = 2;

/** What a box or a row says instead of its Personas, outside the Alcance (#102). */
export const FUERA_DE_TU_ALCANCE = 'Fuera de tu Alcance';

/** What the detail of a Unidad outside the Alcance says instead of its integrantes. */
export const INTEGRANTES_FUERA_DE_ALCANCE =
  'Esta Unidad está fuera de tu Alcance: ves su estructura y sus líderes, pero no a sus integrantes.';

/** What a Pastor or a Líder de ministerio who leads no Unidad is told, and what to ask for. */
export const SIN_ALCANCE =
  'Todavía no tienes Alcance. Tu Usuario no tiene un Cargo de liderazgo activo en ninguna Unidad. Pide a Secretaría que te asigne uno para ver tu ministerio.';

/** Why the Cargos de liderazgo are blocked for a Pastor or a Líder de ministerio. */
export const LIDERAZGO_BLOQUEADO = 'Solo Administración asigna Cargos de liderazgo';

/** What a Cargo de liderazgo gives to whoever has it: the Alcance, which is access to data. */
export const LIDERAZGO_DA_ACCESO =
  'Un Cargo de liderazgo da acceso a datos: los Usuarios Pastor o Líder de ministerio que lo tengan ven a los integrantes y el historial de su Unidad y de todas las que cuelgan de ella, y asignan Cargos en ellas.';

/** «AR» for Andrés Rojas: the first letters of the first two words. */
export function iniciales(nombre: string): string {
  return nombre
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((palabra) => palabra[0].toLocaleUpperCase('es'))
    .join('');
}

/** «4 Personas», «1 Persona» or «Sin Personas». */
export function textoPersonas(cuantas: number): string {
  if (cuantas === 0) return 'Sin Personas';
  return cuantas === 1 ? '1 Persona' : `${cuantas} Personas`;
}

/** «4 Personas», or «Fuera de tu Alcance» when this Usuario may not see them. */
export function personasDeUnidad(cargos: CargosDeIglesia, unidadId: string): string {
  const cuantas = cargos.personasConCargo(unidadId);
  return cuantas === null ? FUERA_DE_TU_ALCANCE : textoPersonas(cuantas);
}

/** «Lo tiene 1 Persona» or «Lo tienen 3 Personas»: who holds a Cargo. */
export function loTienen(personas: number): string {
  return `Lo ${tienen(personas)}`;
}

function tienen(personas: number): string {
  return `${personas === 1 ? 'tiene' : 'tienen'} ${textoPersonas(personas)}`;
}

/** «2 Cargos», «1 Cargo» or «Sin Cargos». */
export function textoCargos(cuantos: number): string {
  if (cuantos === 0) return 'Sin Cargos';
  return cuantos === 1 ? '1 Cargo' : `${cuantos} Cargos`;
}

/** «Líderes: Andrés Rojas, Carmen Díaz», «Líder: Ana Pérez» or «Sin líder». */
function textoLideres(cargos: CargosDeIglesia, unidadId: string): string {
  const nombres = cargos.lideres(unidadId).map((a) => cargos.nombreDePersona(a.personaId));
  if (nombres.length === 0) return 'Sin líder';
  return `${nombres.length === 1 ? 'Líder' : 'Líderes'}: ${nombres.join(', ')}`;
}

/** What a box or a row says of its Cargos to a screen reader: every leader, and the Personas. */
export function resumenCargos(cargos: CargosDeIglesia, unidadId: string): string {
  const lideres = `${textoLideres(cargos, unidadId)}.`;
  return `${lideres} ${personasDeUnidad(cargos, unidadId)}.`;
}

/**
 * What changing the mark of leadership of a Cargo (#100) does. Marking always
 * warns, because it gives access to data (#102); taking the mark away, only
 * when someone has the Cargo.
 */
export function avisoDeLiderazgo(
  cargo: { nombre: string; liderazgo?: boolean },
  personas: number,
): string | null {
  if (personas === 0) return cargo.liderazgo ? null : LIDERAZGO_DA_ACCESO;
  const quienes = `Hoy lo ${tienen(personas)}.`;
  return cargo.liderazgo
    ? `${quienes} Si «${cargo.nombre}» deja de ser de liderazgo, ya no se verán como líderes de sus Unidades en el Organigrama, y los que sean Usuarios Pastor o Líder de ministerio perderán el acceso a los datos que ese Cargo les da.`
    : `${quienes} Si «${cargo.nombre}» pasa a ser de liderazgo, se verán como líderes de sus Unidades en todo el Organigrama. ${LIDERAZGO_DA_ACCESO}`;
}
