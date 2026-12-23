import {
  FICHA_COMPLETA_ROLES,
  FICHA_LIMITADA_ROLES,
  hasAnyRole,
  type RoleHolder,
} from '../utils/rolePermissions';

/**
 * Where each Usuario reads and writes the Personas. RLS filters rows and not
 * columns, so whoever may not see all of a file reads another relation, with
 * the same columns. The database decides what each one gives; asking the wrong
 * one gives no rows, never too much.
 */

/** `fichas_limitadas`: every Persona of the Iglesia, without address nor health data. */
export type FuenteDePersonas = 'beneficiarios' | 'fichas_limitadas';

export function fuenteDePersonas(
  usuario: RoleHolder | null | undefined,
  enIglesia: boolean,
): FuenteDePersonas {
  return enIglesia &&
    hasAnyRole(usuario, FICHA_LIMITADA_ROLES) &&
    !hasAnyRole(usuario, FICHA_COMPLETA_ROLES)
    ? 'fichas_limitadas'
    : 'beneficiarios';
}
