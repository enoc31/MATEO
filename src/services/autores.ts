import { supabase } from '../supabaseClient';

/** How a history names an author whose name it cannot read. */
export const AUTOR_SIN_NOMBRE = 'Usuario de la Iglesia';

/**
 * The names of the Usuarios who wrote some history rows, by id. Without them
 * the history still shows: an author whose name cannot be read is left out of
 * the map, and the caller names them «Usuario de la Iglesia».
 */
export async function nombresDeAutores(
  ids: ReadonlyArray<string | null>,
): Promise<Map<string, string>> {
  const unicos = [...new Set(ids.filter((id): id is string => !!id))];
  const nombres = new Map<string, string>();
  if (unicos.length === 0) return nombres;

  const { data, error } = await supabase
    .from('usuarios_perfiles')
    .select('id, nombre_completo')
    .in('id', unicos);
  if (error) console.warn('Could not read the names of the history authors:', error);
  for (const p of (data ?? []) as { id: string; nombre_completo: string | null }[]) {
    if (p.nombre_completo) nombres.set(p.id, p.nombre_completo);
  }
  return nombres;
}

/** The name of an author by id: null when there is none, «Usuario de la Iglesia» when unreadable. */
export function nombreDeAutor(nombres: Map<string, string>, id: string | null): string | null {
  return id ? (nombres.get(id) ?? AUTOR_SIN_NOMBRE) : null;
}
