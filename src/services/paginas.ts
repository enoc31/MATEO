/**
 * Rows a request reads at most: the max_rows of PostgREST (supabase/config.toml,
 * and the hosted default). A whole Iglesia is read page by page.
 */
const FILAS_POR_PAGINA = 1000;

/** Every row a request gives, read page by page; the request orders them, so no page repeats one. */
export async function todasLasFilas<T>(
  pagina: (desde: number, hasta: number) => PromiseLike<{ data: unknown; error: unknown }>,
): Promise<{ filas: T[]; error: unknown }> {
  const filas: T[] = [];
  for (let desde = 0; ; desde += FILAS_POR_PAGINA) {
    const { data, error } = await pagina(desde, desde + FILAS_POR_PAGINA - 1);
    if (error) return { filas, error };
    const leidas = (data ?? []) as T[];
    filas.push(...leidas);
    if (leidas.length < FILAS_POR_PAGINA) return { filas, error: null };
  }
}
