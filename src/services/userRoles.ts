import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Reads the Roles de sistema of a Usuario from the role table (ADR 0005), as
 * RLS lets the caller see them. Rejects when the table cannot be read: a caller
 * must never go on with roles it only supposes.
 */
export async function loadUserRoles<R extends string>(
  client: SupabaseClient,
  usuarioId: string,
): Promise<R[]> {
  const { data, error } = await client
    .from('usuario_roles')
    .select('rol')
    .eq('usuario_id', usuarioId);
  if (error) throw new Error('No se pudieron leer los roles del Usuario.', { cause: error });
  const rows: { rol: R }[] = data ?? [];
  return rows.map((row) => row.rol);
}
