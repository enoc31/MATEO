import { supabase } from '../supabaseClient';
import { supabaseConfig } from '../supabaseConfig';
import { demoOrganizacion } from './organizacionDemo';

/**
 * Módulo Organización (#91): the Organigrama of an Iglesia. It lives in the
 * shared services layer because the Organigrama and the directory both use it,
 * and it hides whether the data comes from Supabase or from the simulation.
 */

export interface TipoUnidad {
  id: string;
  nombre: string;
  orden: number;
  activo: boolean;
}

export interface Unidad {
  id: string;
  nombre: string;
  /** Null only in the root. */
  tipoId: string | null;
  /** Null only in the root. */
  parentId: string | null;
  archivada: boolean;
}

/** How the root is labelled where other Unidades show their Tipo de unidad. */
export const ETIQUETA_RAIZ = 'Iglesia';

export interface Organizacion {
  readonly raiz: Unidad;
  readonly unidades: readonly Unidad[];
  /** The Iglesia's Tipos de unidad, in their order. */
  readonly tipos: readonly TipoUnidad[];
  unidad(id: string): Unidad | undefined;
  /** Direct sub-Unidades, ordered by Tipo and name; archived ones last, and only when asked. */
  hijos(unidadId: string, incluirArchivadas: boolean): Unidad[];
  /** From the root down to the Unidad, both included. Empty if the Unidad does not exist. */
  ruta(unidadId: string): Unidad[];
  /** The Tipo de unidad's name, or «Iglesia» for the root. */
  tipoNombre(unidad: Unidad): string;
}

export interface IglesiaRef {
  id: string;
  nombre: string;
}

/** Builds the queries over one Iglesia's Unidades and Tipos de unidad. */
export function crearOrganizacion(
  unidades: readonly Unidad[],
  tipos: readonly TipoUnidad[],
): Organizacion {
  const raiz = unidades.find((u) => u.parentId === null);
  if (!raiz) {
    throw new Error('La Iglesia todavía no tiene su Organigrama. Contacta a soporte.');
  }

  const porId = new Map(unidades.map((u) => [u.id, u]));
  const tipoPorId = new Map(tipos.map((t) => [t.id, t]));
  const hijosPorPadre = new Map<string, Unidad[]>();
  for (const u of unidades) {
    if (u.parentId === null) continue;
    const hermanos = hijosPorPadre.get(u.parentId) ?? [];
    hermanos.push(u);
    hijosPorPadre.set(u.parentId, hermanos);
  }

  const ordenTipo = (u: Unidad): number =>
    (u.tipoId ? tipoPorId.get(u.tipoId)?.orden : undefined) ?? Number.MAX_SAFE_INTEGER;
  for (const hermanos of hijosPorPadre.values()) {
    hermanos.sort(
      (a, b) =>
        Number(a.archivada) - Number(b.archivada) ||
        ordenTipo(a) - ordenTipo(b) ||
        a.nombre.localeCompare(b.nombre, 'es'),
    );
  }

  return {
    raiz,
    unidades,
    tipos: [...tipos].sort((a, b) => a.orden - b.orden || a.nombre.localeCompare(b.nombre, 'es')),
    unidad: (id) => porId.get(id),
    hijos: (unidadId, incluirArchivadas) =>
      (hijosPorPadre.get(unidadId) ?? []).filter((u) => incluirArchivadas || !u.archivada),
    ruta: (unidadId) => {
      const camino: Unidad[] = [];
      const vistos = new Set<string>();
      let actual = porId.get(unidadId);
      while (actual && !vistos.has(actual.id)) {
        vistos.add(actual.id);
        camino.unshift(actual);
        actual = actual.parentId ? porId.get(actual.parentId) : undefined;
      }
      return camino;
    },
    tipoNombre: (unidad) =>
      unidad.tipoId === null ? ETIQUETA_RAIZ : (tipoPorId.get(unidad.tipoId)?.nombre ?? 'Sin tipo'),
  };
}

interface UnidadRow {
  id: string;
  nombre: string;
  tipo_unidad_id: string | null;
  unidad_superior_id: string | null;
  archivada_at: string | null;
}

export const organizacionApi = {
  /** The Organigrama of an Iglesia. RLS lets any Usuario of the Iglesia read it. */
  async cargar(iglesia: IglesiaRef): Promise<Organizacion> {
    if (supabaseConfig.isSimulationMode) {
      const demo = demoOrganizacion(iglesia.nombre);
      return crearOrganizacion(demo.unidades, demo.tipos);
    }

    const [unidadesRes, tiposRes] = await Promise.all([
      supabase
        .from('unidades')
        .select('id, nombre, tipo_unidad_id, unidad_superior_id, archivada_at')
        .eq('ong_id', iglesia.id),
      supabase.from('tipos_unidad').select('id, nombre, orden, activo').eq('ong_id', iglesia.id),
    ]);
    const error = unidadesRes.error ?? tiposRes.error;
    if (error) {
      throw new Error(
        'No se pudo cargar el Organigrama. Revisa tu conexión e inténtalo de nuevo.',
        {
          cause: error,
        },
      );
    }

    const unidades: Unidad[] = ((unidadesRes.data ?? []) as UnidadRow[]).map((row) => ({
      id: row.id,
      nombre: row.nombre,
      tipoId: row.tipo_unidad_id,
      parentId: row.unidad_superior_id,
      archivada: row.archivada_at !== null,
    }));
    const tipos = (tiposRes.data ?? []) as TipoUnidad[];
    return crearOrganizacion(unidades, tipos);
  },
};
