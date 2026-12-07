import type { SupabaseClient } from '@supabase/supabase-js';
import { resolveUserRoles } from '../utils/rolePermissions';

/** A row of usuario_roles as a Usuario can read it under RLS. */
interface UsuarioRolRow<R extends string> {
  rol: R;
}

/**
 * Reads the Roles de sistema of a Usuario from the role table (ADR 0005). While
 * the single role exists it is always included; if the table cannot be read,
 * the single role alone keeps today's behaviour.
 */
export async function loadUserRoles<R extends string>(
  client: SupabaseClient,
  usuarioId: string,
  singleRole: R,
): Promise<R[]> {
  const { data, error } = await client
    .from('usuario_roles')
    .select('rol')
    .eq('usuario_id', usuarioId);
  if (error) {
    console.warn('No se pudieron leer los roles del Usuario; se usa su rol único.', error);
    return resolveUserRoles(singleRole, null);
  }
  const rows: UsuarioRolRow<R>[] | null = data;
  return resolveUserRoles(singleRole, rows);
}
