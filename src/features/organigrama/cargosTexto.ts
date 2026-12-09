import { PERSONA_SIN_NOMBRE, type CargosDeIglesia } from '../../services/cargos';

/** The leaders a box shows by name; the rest are counted as «+N». */
export const LIDERES_EN_CAJA = 2;

/** «AR» for Andrés Rojas: the first letters of the first two words. */
export function iniciales(nombre: string): string {
  return nombre
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((palabra) => palabra[0].toLocaleUpperCase('es'))
    .join('');
}

/** The name of a Persona with a Cargo, also when the Usuario cannot read it. */
export function nombreDePersona(cargos: CargosDeIglesia, personaId: string): string {
  return cargos.persona(personaId)?.nombre ?? PERSONA_SIN_NOMBRE;
}

/** «4 Personas», «1 Persona», «Sin Personas», or «Fuera de tu Alcance» when they are not seen. */
export function textoPersonas(cuantas: number | null): string {
  if (cuantas === null) return 'Fuera de tu Alcance';
  if (cuantas === 0) return 'Sin Personas';
  return cuantas === 1 ? '1 Persona' : `${cuantas} Personas`;
}

/** «Andrés Rojas, Carmen Díaz y 1 más», or «Sin líder». */
export function textoLideres(cargos: CargosDeIglesia, unidadId: string, visibles: number): string {
  const lideres = cargos.lideres(unidadId);
  if (lideres.length === 0) return 'Sin líder';
  const nombres = lideres.slice(0, visibles).map((a) => nombreDePersona(cargos, a.personaId));
  const resto = lideres.length - nombres.length;
  return resto > 0 ? `${nombres.join(', ')} y ${resto} más` : nombres.join(', ');
}

/** What a box or a row says of its Cargos to a screen reader. */
export function resumenCargos(cargos: CargosDeIglesia, unidadId: string): string {
  const lideres = cargos.lideres(unidadId);
  const quienes =
    lideres.length === 0
      ? 'Sin líder'
      : `${lideres.length === 1 ? 'Líder' : 'Líderes'}: ${textoLideres(cargos, unidadId, lideres.length)}`;
  return `${quienes}. ${textoPersonas(cargos.personasConCargo(unidadId))}.`;
}

export const FUERA_DEL_ALCANCE =
  'Esta Unidad está fuera de tu Alcance: ves su estructura y sus líderes, pero no a sus integrantes.';

/** 09/12/2026 from 2026-12-09, without passing through a time zone. */
export function fechaCorta(iso: string): string {
  const [anio, mes, dia] = iso.split('-');
  return `${dia}/${mes}/${anio}`;
}
