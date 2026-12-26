import { useEffect, useState } from 'react';
import type { UsuarioDeIglesia } from '../../services/alcance';
import { cargosApi, type CargoDePersona } from '../../services/cargos';
import type { IglesiaRef } from '../../services/organizacion';
import { GLOBAL_ROLES, hasAnyRole } from '../../utils/rolePermissions';

export type CargosDelDirectorio =
  | { estado: 'cargando' }
  | {
      estado: 'listo';
      porPersona: ReadonlyMap<string, CargoDePersona[]>;
      /** Without a Rol global, a Usuario reads the Cargos in their Alcance and who leads (#102). */
      soloAlcance: boolean;
    }
  | { estado: 'error' };

type Leidos = Exclude<CargosDelDirectorio, { estado: 'cargando' }>;

/**
 * The active Cargos of every Persona of the directory (#99), as the Usuario
 * may read them. `lectura` is the directory as last read: a new one reads the
 * Cargos again, since ending a Persona's Condición can end her Cargos. Null
 * outside an Iglesia.
 */
export function useCargosDelDirectorio(
  iglesia: IglesiaRef | null,
  lector: UsuarioDeIglesia | null,
  lectura: unknown,
): CargosDelDirectorio | null {
  // Primitives, so a new Iglesia or profile object with the same data reads nothing again.
  const iglesiaId = iglesia?.id ?? null;
  const iglesiaNombre = iglesia?.nombre ?? '';
  const usuarioId = lector?.id ?? '';
  const roles = lector ? lector.roles.join(',') : null;
  const clave = iglesiaId && roles !== null ? `${iglesiaId}/${usuarioId}/${roles}` : null;
  const [leidos, setLeidos] = useState<{ clave: string; resultado: Leidos } | null>(null);

  useEffect(() => {
    if (!clave || !iglesiaId || roles === null) return undefined;
    const quien = { id: usuarioId, roles: roles.split(',').filter(Boolean) };
    let vigente = true;
    cargosApi.activosPorPersona({ id: iglesiaId, nombre: iglesiaNombre }, quien).then(
      (porPersona) => {
        if (!vigente) return;
        const soloAlcance = !hasAnyRole(quien, GLOBAL_ROLES);
        setLeidos({ clave, resultado: { estado: 'listo', porPersona, soloAlcance } });
      },
      (error: unknown) => {
        console.warn('No se pudieron leer los Cargos del directorio:', error);
        if (vigente) setLeidos({ clave, resultado: { estado: 'error' } });
      },
    );
    return () => {
      vigente = false;
    };
  }, [clave, iglesiaId, iglesiaNombre, lectura, roles, usuarioId]);

  if (!clave) return null;
  // While the directory reloads, the Cargos read before for this Iglesia stay on screen.
  return leidos?.clave === clave ? leidos.resultado : { estado: 'cargando' };
}
