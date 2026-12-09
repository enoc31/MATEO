import type { AsignacionConAutores, Cargo } from './cargos';

/**
 * The Cargos of the demonstration Iglesia (#96): the template catalog and who
 * serves where. The Unidades are those of organizacionDemo.ts and the Personas
 * those of personasDemo.ts, by id.
 */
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

export function demoCargos(): { catalogo: Cargo[]; asignaciones: AsignacionConAutores[] } {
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
