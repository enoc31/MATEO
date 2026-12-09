import type { CargosDeIglesia } from '../../services/cargos';

/** The leaders a box shows by name; the rest are counted as «+N». */
export const LIDERES_EN_CAJA = 2;

/**
 * Until the Alcance exists (#102), only the Roles globales read the integrantes
 * and the history of a Unidad; Pastor and Líder de ministerio see this instead.
 */
export const INTEGRANTES_RESERVADOS =
  'Por ahora solo Administración, Secretaría, Tesorería y Auditoría ven los integrantes y el historial de las Unidades. Tú ves su estructura y sus líderes.';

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
  const personas = cargos.personasConCargo(unidadId);
  const lideres = `${textoLideres(cargos, unidadId)}.`;
  return personas === null ? lideres : `${lideres} ${textoPersonas(personas)}.`;
}

/**
 * What changing the mark of leadership of a Cargo (#100) does to those who have
 * it now, or null when nobody has it: then it needs no warning.
 */
export function avisoDeLiderazgo(
  cargo: { nombre: string; liderazgo?: boolean },
  personas: number,
): string | null {
  if (personas === 0) return null;
  const quienes = `Hoy lo ${tienen(personas)}.`;
  return cargo.liderazgo
    ? `${quienes} Si «${cargo.nombre}» deja de ser de liderazgo, ya no se verán como líderes de sus Unidades en el Organigrama, y los Usuarios que solo ven los Cargos de liderazgo dejarán de ver esos Cargos.`
    : `${quienes} Si «${cargo.nombre}» pasa a ser de liderazgo, se verán como líderes de sus Unidades en todo el Organigrama, también para los Usuarios que solo ven los Cargos de liderazgo.`;
}
