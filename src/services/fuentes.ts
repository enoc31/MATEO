import {
  APORTES_CON_CEDULA_ROLES,
  FICHA_COMPLETA_ROLES,
  FICHA_LIMITADA_ROLES,
  hasAnyRole,
  hasRole,
  type RoleHolder,
} from '../utils/rolePermissions';

/**
 * Where each Usuario reads and writes the Personas, and reads the
 * contributions. RLS filters rows and not columns, so whoever may not see all of
 * them reads another relation, with the same columns. The database decides what each one gives; asking the wrong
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

/** `ingresos_sin_cedula`: every income, with the Personas of the Alcance of the Pastor. */
export type FuenteDeIngresos = 'donaciones' | 'ingresos_sin_cedula';

/** Whether they read the contributions of their Iglesia only as Pastor. */
export function leeAportesSinCedula(
  usuario: RoleHolder | null | undefined,
  enIglesia: boolean,
): boolean {
  return enIglesia && hasRole(usuario, 'pastor') && !hasAnyRole(usuario, APORTES_CON_CEDULA_ROLES);
}

export function fuenteDeIngresos(
  usuario: RoleHolder | null | undefined,
  enIglesia: boolean,
): FuenteDeIngresos {
  return leeAportesSinCedula(usuario, enIglesia) ? 'ingresos_sin_cedula' : 'donaciones';
}
