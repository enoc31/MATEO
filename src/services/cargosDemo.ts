import { getCaracasDateParts } from '../utils/formatters';
import type { AsignacionConAutores, Cargo } from './cargos';

/**
 * Modo Demostración of the Cargos (#96): the template of the demonstration
 * Iglesia and the copy kept in this browser. The Unidades are those of
 * organizacionDemo.ts and the Personas those of personasDemo.ts, by id.
 */

/** The Cargos of an Iglesia as the demo keeps them, authors by name. */
export interface CargosGuardados {
  catalogo: Cargo[];
  asignaciones: AsignacionConAutores[];
}

const CATALOGO: Cargo[] = [
  { id: 'demo-cargo-pastor', nombre: 'Pastor', liderazgo: true, orden: 1, activo: true },
  { id: 'demo-cargo-copastor', nombre: 'Copastor', liderazgo: true, orden: 2, activo: true },
  { id: 'demo-cargo-lider', nombre: 'Líder', liderazgo: true, orden: 3, activo: true },
  { id: 'demo-cargo-colider', nombre: 'Colíder', liderazgo: true, orden: 4, activo: true },
  { id: 'demo-cargo-anciano', nombre: 'Anciano', liderazgo: false, orden: 5, activo: true },
  { id: 'demo-cargo-diacono', nombre: 'Diácono', liderazgo: false, orden: 6, activo: true },
  { id: 'demo-cargo-miembro', nombre: 'Miembro', liderazgo: false, orden: 7, activo: true },
];

const AUTOR = 'Secretaría de la Iglesia';

type DemoCargo = [
  persona: number,
  unidadId: string,
  cargo: string,
  desde: string,
  hasta: string | null,
];

// Pedro and Lucía are Miembros formales; Andrés and Carmen, Congregantes;
// Javier and Sofía, Visitantes; Miguel and Rosa, Inactivos.
const ASIGNACIONES: DemoCargo[] = [
  [1, 'demo-u-raiz', 'pastor', '2019-03-10', null],
  [2, 'demo-u-raiz', 'copastor', '2021-01-17', null],
  [1, 'demo-u-ancianos', 'anciano', '2019-03-10', null],
  [3, 'demo-u-diaconos', 'diacono', '2024-06-02', null],
  [3, 'demo-u-jovenes', 'lider', '2025-02-09', null],
  [4, 'demo-u-jovenes', 'colider', '2025-02-09', null],
  [5, 'demo-u-jovenes', 'miembro', '2026-01-11', null],
  [6, 'demo-u-jovenes', 'miembro', '2026-03-08', null],
  [4, 'demo-u-alabanza', 'lider', '2023-09-03', null],
  [2, 'demo-u-damas', 'lider', '2022-05-01', null],
  [7, 'demo-u-caballeros', 'lider', '2022-02-06', '2026-04-19'],
  [8, 'demo-u-coro', 'miembro', '2021-08-15', '2026-02-22'],
];

function plantilla(): CargosGuardados {
  return {
    catalogo: CATALOGO.map((c) => ({ ...c })),
    asignaciones: ASIGNACIONES.map(([persona, unidadId, cargo, desde, hasta], i) => ({
      id: `demo-asignacion-${i + 1}`,
      personaId: `demo-persona-${persona}`,
      unidadId,
      cargoId: `demo-cargo-${cargo}`,
      desde,
      hasta,
      asignadoPor: AUTOR,
      terminadoPor: hasta ? AUTOR : null,
    })),
  };
}

// Versioned: a new template replaces the copies saved by older versions.
const demoKey = (iglesiaId: string) => `mateo_cargos_v1_${iglesiaId}`;

/** Today in Venezuela, as the database dates a Cargo. */
export function hoyEnLaIglesia(): string {
  return getCaracasDateParts().dateString;
}

/** The Cargos kept in this browser, or the template the first time. */
export function leerCargosDemo(iglesiaId: string): CargosGuardados {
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
  return plantilla();
}

export function guardarCargosDemo(iglesiaId: string, datos: CargosGuardados): void {
  try {
    localStorage.setItem(demoKey(iglesiaId), JSON.stringify(datos));
  } catch (error) {
    throw new Error(
      'No se pudo guardar el Cargo en este navegador. Libera espacio e inténtalo de nuevo.',
      { cause: error },
    );
  }
}

/**
 * The demo's catalog of Cargos (#100): saved with its assignments, and in use
 * while any assignment, active or ended, has the Cargo.
 */
export const catalogoDeCargosDemo = {
  guardar(iglesiaId: string, catalogo: readonly Cargo[]): void {
    guardarCargosDemo(iglesiaId, { ...leerCargosDemo(iglesiaId), catalogo: [...catalogo] });
  },
  enUso(iglesiaId: string, cargoId: string): boolean {
    return leerCargosDemo(iglesiaId).asignaciones.some((a) => a.cargoId === cargoId);
  },
};

/** The assignments with the active ones that match ended today, by the author. */
export function conCargosTerminados(
  asignaciones: readonly AsignacionConAutores[],
  terminar: (a: AsignacionConAutores) => boolean,
  autor: string,
): AsignacionConAutores[] {
  const hoy = hoyEnLaIglesia();
  return asignaciones.map((a) =>
    a.hasta === null && terminar(a) ? { ...a, hasta: hoy, terminadoPor: autor } : a,
  );
}

/**
 * A Persona who becomes Inactiva leaves all their Cargos today, with whoever
 * changed the Condición as the author: what the database does with a trigger.
 */
export function terminarCargosDePersonaDemo(
  iglesiaId: string,
  personaId: string,
  autor: string,
): void {
  terminarCargosDemo(iglesiaId, (a) => a.personaId === personaId, autor);
}

/**
 * An archived Unidad keeps none of its Cargos: they end today, with whoever
 * archived it as the author (#97), as the database does.
 */
export function terminarCargosDeUnidadDemo(
  iglesiaId: string,
  unidadId: string,
  autor: string,
): void {
  terminarCargosDemo(iglesiaId, (a) => a.unidadId === unidadId, autor);
}

function terminarCargosDemo(
  iglesiaId: string,
  terminan: (a: AsignacionConAutores) => boolean,
  autor: string,
): void {
  const guardados = leerCargosDemo(iglesiaId);
  if (!guardados.asignaciones.some((a) => terminan(a) && a.hasta === null)) return;
  guardarCargosDemo(iglesiaId, {
    ...guardados,
    asignaciones: conCargosTerminados(guardados.asignaciones, terminan, autor),
  });
}
