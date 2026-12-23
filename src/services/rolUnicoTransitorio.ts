import { supabase } from '../supabaseClient';
import type { UserRole } from '../context/AuthContext';

/**
 * Transitional (#89): the app may reach a base that still lacks the role
 * commands or the platform's read of usuario_roles. There the single role
 * (usuarios_perfiles.rol) still works. Delete this file, and its uses, together
 * with that column.
 */

/** PostgREST does not know the command: its migration is not applied yet. */
export function comandoAusente(error: { code?: string }): boolean {
  return error.code === 'PGRST202';
}

/** Writes the single role; the base then leaves the Usuario with exactly that role. */
export async function escribirRolUnico(
  usuarioId: string,
  cambios: { rol: UserRole; ong_id?: string },
): Promise<void> {
  const { data, error } = await supabase
    .from('usuarios_perfiles')
    .update(cambios)
    .eq('id', usuarioId)
    .select('id');
  if (error) throw error;
  if (!data?.length) throw new Error('The single role was not written: no row allowed by RLS.');
}

/** The roles of a listed Usuario; the platform cannot read other tenants' rows before the migration. */
export function rolesDeFila(
  filas: ReadonlyArray<{ rol: UserRole }> | null | undefined,
  rolUnico: UserRole | undefined,
): UserRole[] {
  if (filas?.length) return filas.map((fila) => fila.rol);
  return rolUnico ? [rolUnico] : [];
}
