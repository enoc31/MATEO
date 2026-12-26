import { SIMULATED_IGLESIA } from './simulatedTenants';

/**
 * Modo Demostración of «Pendiente de revisar» (#104): the cases the transition
 * left in the demonstration Iglesia, and the copy kept in this browser. The
 * Personas are those of personasDemo.ts, by id.
 */

/** What the Persona had before the transition, as pendientes_revision keeps it (#95, #105). */
export interface DatosAnteriores {
  estado?: string | null;
  cargo_eclesiastico?: string | null;
  /** Only when the cargo changed after the transition: the one she had then. */
  cargo_eclesiastico_previo?: string | null;
}

export type MotivoRevision =
  'confirmar_condicion' | 'confirmar_motivo_inactividad' | 'asignar_cargo';

export interface PendienteDemo {
  id: string;
  persona_id: string;
  motivo: MotivoRevision;
  datos_anteriores: DatosAnteriores;
  revisado_at: string | null;
}

const CARMEN = { estado: 'Líder', cargo_eclesiastico: 'MAESTRO DE ESCUELA DOMINICAL' };

const PLANTILLA: PendienteDemo[] = [
  {
    id: 'demo-pendiente-1',
    persona_id: 'demo-persona-3',
    motivo: 'confirmar_condicion',
    datos_anteriores: { estado: 'Bautizado' },
    revisado_at: null,
  },
  {
    id: 'demo-pendiente-2',
    persona_id: 'demo-persona-4',
    motivo: 'confirmar_condicion',
    datos_anteriores: CARMEN,
    revisado_at: null,
  },
  {
    id: 'demo-pendiente-3',
    persona_id: 'demo-persona-4',
    motivo: 'asignar_cargo',
    datos_anteriores: CARMEN,
    revisado_at: null,
  },
];

const demoKey = (iglesiaId: string) => `mateo_pendientes_revision_v1_${iglesiaId}`;

/** The cases kept in this browser, or the template of the demonstration Iglesia the first time. */
export function leerPendientesDemo(iglesiaId: string): PendienteDemo[] {
  const guardado = localStorage.getItem(demoKey(iglesiaId));
  if (guardado) {
    try {
      const casos: unknown = JSON.parse(guardado);
      if (Array.isArray(casos)) return casos as PendienteDemo[];
    } catch (error) {
      console.warn('The saved demo cases are unreadable; starting from the template.', error);
    }
  }
  return iglesiaId === SIMULATED_IGLESIA.id ? PLANTILLA.map((p) => ({ ...p })) : [];
}

export function guardarPendientesDemo(iglesiaId: string, casos: readonly PendienteDemo[]): void {
  try {
    localStorage.setItem(demoKey(iglesiaId), JSON.stringify(casos));
  } catch (error) {
    throw new Error(
      'No se pudo guardar la revisión en este navegador. Libera espacio e inténtalo de nuevo.',
      { cause: error },
    );
  }
}
