import { supabase } from '../supabaseClient';
import { supabaseConfig } from '../supabaseConfig';
import {
  CONDICION_MANAGE_ROLES,
  SCOPED_ROLES,
  hasAnyRole,
  rolesDelPerfil,
} from '../utils/rolePermissions';
import { lideradasDemo } from './alcance';
import type { Beneficiary, UserRole, UserWithOng } from './api';
import type { PersonaCondicion } from './condicion';
import type { IglesiaRef } from './organizacion';
import { todasLasFilas } from './paginas';
import {
  guardarPendientesDemo,
  leerPendientesDemo,
  type DatosAnteriores,
  type MotivoRevision,
} from './pendientesDemo';
import { PERSONAS_KEY } from './personas';

/**
 * «Pendiente de revisar» (#104): the Pastores and Líderes de ministerio without
 * Alcance, and the ambiguous cases of the Condición transition (#95). Only the
 * Administrador and the Secretario read it and resolve it; the database decides
 * the same. It hides whether the data comes from Supabase or from Modo
 * Demostración.
 */

export type { MotivoRevision };

/** A Pastor or Líder who leads no Unidad today, so that role gives them nothing. */
export interface LiderSinAlcance {
  usuarioId: string;
  nombre: string;
  email: string;
  /** Only Pastor and Líder de ministerio, not the other roles they may have. */
  roles: string[];
  /** Null while the Usuario has no Persona; otherwise she lacks a Cargo de liderazgo. */
  persona: { id: string; nombre: string } | null;
}

/** Everything left to review of a Persona. */
export interface CasoPendiente {
  /** Its records as they were read, to mark exactly what was on screen. */
  registros: { id: string; datos: DatosAnteriores }[];
  motivos: MotivoRevision[];
  persona: PersonaCondicion & { nombre: string };
  /** The old mixed state, or null when she had none. */
  estadoAnterior: string | null;
  /** The old cargo eclesiástico, the last one first when it changed. */
  cargosAnteriores: string[];
}

export interface Pendientes {
  sinAlcance: LiderSinAlcance[];
  casos: CasoPendiente[];
}

/** Who reviews, as the screen knows them. */
interface Revisor {
  roles: readonly string[];
}

export const SIN_PERMISO_REVISION =
  'Solo el Administrador o el Secretario revisan los casos pendientes.';
const NO_SE_PUDO_CARGAR =
  'No se pudo cargar «Pendiente de revisar». Revisa tu conexión e inténtalo de nuevo.';
const NO_SE_PUDO_MARCAR = 'No se pudo marcar el caso como revisado. Inténtalo de nuevo.';

/** The case has other data now: read the list again before marking it. */
export class CasoCambiado extends Error {}

/** Those who give a Condición review the list: the same rule as the database. */
export function puedeRevisarPendientes(usuario: Revisor | null | undefined): boolean {
  return hasAnyRole(usuario, CONDICION_MANAGE_ROLES);
}

type PersonaFila = Pick<
  Beneficiary,
  'id' | 'nombre' | 'apellido' | 'condicion' | 'motivo_inactividad' | 'created_at'
>;

interface PendienteFila {
  id: string;
  motivo: MotivoRevision;
  datos_anteriores: DatosAnteriores;
  persona: PersonaFila;
}

interface LiderFila {
  usuario_id: string;
  nombre: string | null;
  email: string | null;
  roles: string[];
  persona_id: string | null;
  persona_nombre: string | null;
}

const PERSONA_SIN_NOMBRE = 'Persona sin nombre';
const USUARIO_SIN_NOMBRE = 'Usuario de la Iglesia';

const nombreDe = (p: { nombre: string | null; apellido: string | null }) =>
  [p.nombre, p.apellido].filter(Boolean).join(' ').trim() || PERSONA_SIN_NOMBRE;

/** One case per Persona, by name. */
function enCasos(filas: readonly PendienteFila[]): CasoPendiente[] {
  const porPersona = new Map<string, PendienteFila[]>();
  for (const fila of filas) {
    porPersona.set(fila.persona.id, [...(porPersona.get(fila.persona.id) ?? []), fila]);
  }
  return [...porPersona.values()]
    .map((suyas) => {
      const { persona } = suyas[0];
      // The record of the cargo is the one kept up to date (#105); the others may be older.
      const datos = [...suyas]
        .sort((a, b) => Number(b.motivo === 'asignar_cargo') - Number(a.motivo === 'asignar_cargo'))
        .map((f) => f.datos_anteriores);
      const cargos = [
        ...datos.map((d) => d.cargo_eclesiastico),
        ...datos.map((d) => d.cargo_eclesiastico_previo),
      ];
      return {
        registros: suyas.map((f) => ({ id: f.id, datos: f.datos_anteriores })),
        motivos: suyas.map((f) => f.motivo),
        persona: { ...persona, nombre: nombreDe(persona) },
        estadoAnterior: datos.find((d) => d.estado)?.estado ?? null,
        cargosAnteriores: [...new Set(cargos.filter((c): c is string => Boolean(c)))],
      };
    })
    .sort((a, b) => a.persona.nombre.localeCompare(b.persona.nombre, 'es'));
}

const enLider = (f: LiderFila): LiderSinAlcance => ({
  usuarioId: f.usuario_id,
  nombre: f.nombre?.trim() || USUARIO_SIN_NOMBRE,
  email: f.email ?? '',
  roles: f.roles,
  persona: f.persona_id
    ? { id: f.persona_id, nombre: f.persona_nombre ?? PERSONA_SIN_NOMBRE }
    : null,
});

function cargarDemo(iglesiaId: string): Pendientes {
  const personas = new Map(
    (JSON.parse(localStorage.getItem(PERSONAS_KEY) || '[]') as Beneficiary[])
      .filter((p) => p.ong_id === iglesiaId)
      .map((p) => [p.id, p]),
  );
  const perfiles = Object.values(
    JSON.parse(localStorage.getItem('cnbv_profiles') || '{}') as Record<string, UserWithOng>,
  );
  const sinAlcance = perfiles
    .filter((p) => p.ong_id === iglesiaId && p.aprobado)
    .map((p) => {
      const persona = p.persona_id ? personas.get(p.persona_id) : undefined;
      return enLider({
        usuario_id: p.id,
        nombre: p.nombre_completo,
        email: p.email,
        roles: rolesDelPerfil<UserRole>(p).filter((r) => hasAnyRole({ roles: [r] }, SCOPED_ROLES)),
        persona_id: persona?.id ?? null,
        persona_nombre: persona ? nombreDe(persona) : null,
      });
    })
    .filter((l) => l.roles.length > 0 && lideradasDemo(iglesiaId, l.usuarioId).length === 0)
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));

  // A Persona deleted from the directory takes her cases with her, as in the database.
  const casos = leerPendientesDemo(iglesiaId).flatMap((p) => {
    const persona = personas.get(p.persona_id);
    return persona && !p.revisado_at ? [{ ...p, persona }] : [];
  });
  return { sinAlcance, casos: enCasos(casos) };
}

export const pendientesApi = {
  /** The whole list, or an error: half of it would look like there is nothing left. */
  async cargar(iglesia: IglesiaRef, revisor: Revisor): Promise<Pendientes> {
    if (!puedeRevisarPendientes(revisor)) throw new Error(SIN_PERMISO_REVISION);
    if (supabaseConfig.isSimulationMode) return cargarDemo(iglesia.id);

    const [casos, lideres] = await Promise.all([
      todasLasFilas<PendienteFila>((desde, hasta) =>
        supabase
          .from('pendientes_revision')
          .select(
            'id, motivo, datos_anteriores, persona:persona_id(id, nombre, apellido, condicion, motivo_inactividad, created_at)',
          )
          .eq('ong_id', iglesia.id)
          .is('revisado_at', null)
          .order('id')
          .range(desde, hasta),
      ),
      supabase.rpc('lideres_sin_alcance'),
    ]);
    const error = casos.error ?? lideres.error;
    if (error) throw new Error(NO_SE_PUDO_CARGAR, { cause: error });
    return {
      sinAlcance: ((lideres.data ?? []) as LiderFila[]).map(enLider),
      casos: enCasos(casos.filas),
    };
  },

  /**
   * Takes a case off the list. Its Condición and its Cargos stay as they are.
   * Throws CasoCambiado when it is no longer what was read.
   */
  async marcarRevisado(
    iglesia: IglesiaRef,
    caso: Pick<CasoPendiente, 'registros'>,
    revisor: Revisor,
  ): Promise<void> {
    if (!puedeRevisarPendientes(revisor)) throw new Error(SIN_PERMISO_REVISION);
    if (supabaseConfig.isSimulationMode) {
      const ahora = new Date().toISOString();
      const vistos = new Set(caso.registros.map((r) => r.id));
      guardarPendientesDemo(
        iglesia.id,
        leerPendientesDemo(iglesia.id).map((p) =>
          vistos.has(p.id) ? { ...p, revisado_at: p.revisado_at ?? ahora } : p,
        ),
      );
      return;
    }
    const { error } = await supabase.rpc('marcar_pendientes_revisados', {
      p_casos: caso.registros,
    });
    if (error?.code === '55000') throw new CasoCambiado(error.message, { cause: error });
    if (error) {
      // The database explains these two in the Iglesia's words.
      const explicado = error.code === '42501' || error.code === 'P0002';
      throw new Error((explicado && error.message) || NO_SE_PUDO_MARCAR, { cause: error });
    }
  },
};
