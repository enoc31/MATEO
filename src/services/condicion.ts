import { supabase } from '../supabaseClient';
import { supabaseConfig } from '../supabaseConfig';
import { CONDICION_MANAGE_ROLES, hasAnyRole } from '../utils/rolePermissions';
import { nombreDeAutor, nombresDeAutores } from './autores';
import { terminarCargosDePersonaDemo } from './cargosDemo';
import { PERSONAS_DEMO_KEY } from './personasDemo';

/**
 * Condición de membresía (#95) of an Iglesia's Persona: its rules, the
 * command that changes it and its history. It hides whether the data comes
 * from Supabase or from Modo Demostración.
 */

export type Condicion = 'visitante' | 'congregante' | 'miembro_formal' | 'inactivo';
export type MotivoInactividad = 'trasladado' | 'fallecido' | 'apartado' | 'otro';

export const CONDICIONES: readonly Condicion[] = [
  'visitante',
  'congregante',
  'miembro_formal',
  'inactivo',
];

export const MOTIVOS_INACTIVIDAD: readonly MotivoInactividad[] = [
  'trasladado',
  'fallecido',
  'apartado',
  'otro',
];

export const CONDICION_ETIQUETA: Record<Condicion, string> = {
  visitante: 'Visitante',
  congregante: 'Congregante',
  miembro_formal: 'Miembro formal',
  inactivo: 'Inactivo',
};

export const MOTIVO_ETIQUETA: Record<MotivoInactividad, string> = {
  trasladado: 'Trasladado',
  fallecido: 'Fallecido',
  apartado: 'Apartado',
  otro: 'Otro motivo',
};

/** A Persona without a Condición yet is a Visitante, as in the database. */
export const CONDICION_INICIAL: Condicion = 'visitante';

/** A directory filter: one Condición, or all of them. */
export type FiltroCondicion = Condicion | 'todos';

export const SIN_PERMISO_CONDICION = 'Solo el Administrador o el Secretario cambian la Condición.';
const PERSONA_NO_ENCONTRADA = 'No encontramos a esa Persona en tu Iglesia.';

/** The Condición of a Persona, Visitante when it has none yet. */
export function condicionDe(persona: { condicion?: Condicion | null }): Condicion {
  return persona.condicion ?? CONDICION_INICIAL;
}

/** «Miembro formal», or «Inactivo · Trasladado» with its motivo. */
export function condicionTexto(
  condicion: Condicion | undefined,
  motivo: MotivoInactividad | null | undefined,
): string {
  const actual = condicionDe({ condicion });
  const etiqueta = CONDICION_ETIQUETA[actual];
  return actual === 'inactivo' && motivo ? `${etiqueta} · ${MOTIVO_ETIQUETA[motivo]}` : etiqueta;
}

/** Why a Condición cannot be saved, or null when it can. */
export function validarCondicion({ condicion, motivo }: NuevaCondicion): string | null {
  if (condicion === 'inactivo' && !motivo) return 'Indica por qué la Persona queda Inactiva.';
  if (condicion !== 'inactivo' && motivo) {
    return 'El motivo solo se indica cuando la Persona queda Inactiva.';
  }
  return null;
}

/** Only the Administrador and the Secretario give or change a Condición. */
export function puedeGestionarCondicion(
  usuario: { roles: readonly string[] } | null | undefined,
): boolean {
  return hasAnyRole(usuario, CONDICION_MANAGE_ROLES);
}

export interface NuevaCondicion {
  condicion: Condicion;
  motivo: MotivoInactividad | null;
}

/** Who changes a Condición, as the screen knows them. */
export interface ActorCondicion {
  nombre: string;
  roles: readonly string[];
}

/** The Persona as the directory has it. */
export interface PersonaCondicion {
  id: string;
  ong_id?: string;
  condicion?: Condicion;
  motivo_inactividad?: MotivoInactividad | null;
  created_at: string;
}

export interface CambioCondicion {
  id: string;
  condicion: Condicion;
  motivo: MotivoInactividad | null;
  desde: string;
  /** Null for the first Condición, set by the data transition or a public registration. */
  autorNombre: string | null;
}

/** The Personas of Modo Demostración, kept by api.ts under this key. */
const PERSONAS_KEY = PERSONAS_DEMO_KEY;
const HISTORIAL_KEY = 'mateo_condicion_historial_v1';

interface StoredCambio {
  id: string;
  persona_id: string;
  condicion: Condicion;
  motivo: MotivoInactividad | null;
  desde: string;
  autor_nombre: string | null;
}

interface HistorialRow {
  id: string;
  condicion: Condicion;
  motivo_inactividad: MotivoInactividad | null;
  desde: string;
  autor: string | null;
}

function readJson<T>(key: string): T[] {
  const raw = localStorage.getItem(key);
  if (!raw) return [];
  const parsed: unknown = JSON.parse(raw);
  return Array.isArray(parsed) ? (parsed as T[]) : [];
}

function cambioInicial(persona: PersonaCondicion): StoredCambio {
  return {
    id: `cond-inicial-${persona.id}`,
    persona_id: persona.id,
    condicion: condicionDe(persona),
    motivo: persona.motivo_inactividad ?? null,
    desde: persona.created_at,
    autor_nombre: null,
  };
}

/**
 * Keeps the first Condición of a Persona registered in Modo Demostración, with
 * who registered her, as the database does (#98). Returns how to take it back.
 */
export function anotarAltaDemo(persona: PersonaCondicion, autorNombre: string): () => void {
  const antes = localStorage.getItem(HISTORIAL_KEY);
  try {
    const historial = readJson<StoredCambio>(HISTORIAL_KEY);
    historial.push({ ...cambioInicial(persona), autor_nombre: autorNombre });
    localStorage.setItem(HISTORIAL_KEY, JSON.stringify(historial));
  } catch (error) {
    throw new Error(
      'No se pudo guardar la Condición en este navegador. Libera espacio e inténtalo de nuevo.',
      { cause: error },
    );
  }
  return () => {
    if (antes === null) localStorage.removeItem(HISTORIAL_KEY);
    else localStorage.setItem(HISTORIAL_KEY, antes);
  };
}

function mensajeDeError(error: { code?: string; message?: string }): string {
  switch (error.code) {
    case '42501':
      return SIN_PERMISO_CONDICION;
    case 'P0002':
      return PERSONA_NO_ENCONTRADA;
    case '23514':
      return error.message ?? 'Revisa la Condición y su motivo.';
    default:
      return 'No se pudo cambiar la Condición. Inténtalo de nuevo.';
  }
}

export const condicionApi = {
  /** Changes the Condición; the change and its history row are saved together. */
  async cambiar(personaId: string, nueva: NuevaCondicion, actor: ActorCondicion): Promise<void> {
    if (!puedeGestionarCondicion(actor)) throw new Error(SIN_PERMISO_CONDICION);
    const rechazo = validarCondicion(nueva);
    if (rechazo) throw new Error(rechazo);

    if (supabaseConfig.isSimulationMode) {
      const personas = readJson<PersonaCondicion>(PERSONAS_KEY);
      const persona = personas.find((p) => p.id === personaId);
      if (!persona) throw new Error(PERSONA_NO_ENCONTRADA);
      if (
        condicionDe(persona) === nueva.condicion &&
        (persona.motivo_inactividad ?? null) === nueva.motivo
      ) {
        return;
      }
      const historial = readJson<StoredCambio>(HISTORIAL_KEY);
      if (!historial.some((c) => c.persona_id === personaId)) {
        historial.push(cambioInicial(persona));
      }
      const eraActiva = condicionDe(persona) !== 'inactivo';
      persona.condicion = nueva.condicion;
      persona.motivo_inactividad = nueva.motivo;
      historial.push({
        id: `cond-${Date.now()}-${historial.length}`,
        persona_id: personaId,
        condicion: nueva.condicion,
        motivo: nueva.motivo,
        desde: new Date().toISOString(),
        autor_nombre: actor.nombre,
      });
      localStorage.setItem(PERSONAS_KEY, JSON.stringify(personas));
      localStorage.setItem(HISTORIAL_KEY, JSON.stringify(historial));
      // As the database does: an Inactiva Persona leaves all their Cargos today.
      if (nueva.condicion === 'inactivo' && eraActiva && persona.ong_id) {
        terminarCargosDePersonaDemo(persona.ong_id, personaId, actor.nombre);
      }
      return;
    }

    const { error } = await supabase.rpc('cambiar_condicion', {
      p_persona_id: personaId,
      p_condicion: nueva.condicion,
      p_motivo: nueva.motivo,
    });
    if (error) throw new Error(mensajeDeError(error), { cause: error });
  },

  /** Every Condición of the Persona, newest first. Only Administrador and Secretario read it. */
  async historial(persona: PersonaCondicion): Promise<CambioCondicion[]> {
    if (supabaseConfig.isSimulationMode) {
      const propios = readJson<StoredCambio>(HISTORIAL_KEY).filter(
        (c) => c.persona_id === persona.id,
      );
      // Until its first change, a Persona's history is the Condición it was registered with.
      const cambios = propios.length > 0 ? propios : [cambioInicial(persona)];
      return cambios
        .map((c) => ({
          id: c.id,
          condicion: c.condicion,
          motivo: c.motivo,
          desde: c.desde,
          autorNombre: c.autor_nombre,
        }))
        .sort((a, b) => b.desde.localeCompare(a.desde));
    }

    const { data, error } = await supabase
      .from('condicion_historial')
      .select('id, condicion, motivo_inactividad, desde, autor')
      .eq('persona_id', persona.id)
      .order('desde', { ascending: false });
    if (error) {
      throw new Error('No se pudo cargar el historial de la Condición.', { cause: error });
    }
    const filas = (data ?? []) as HistorialRow[];

    const nombres = await nombresDeAutores(filas.map((f) => f.autor));

    return filas.map((f) => ({
      id: f.id,
      condicion: f.condicion,
      motivo: f.motivo_inactividad,
      desde: f.desde,
      autorNombre: nombreDeAutor(nombres, f.autor),
    }));
  },
};
