import { useEffect, useState } from 'react';
import { cargosApi, type CargoDePersona } from '../../services/cargos';
import type { IglesiaRef } from '../../services/organizacion';
import type { RoleHolder } from '../../utils/rolePermissions';

export type CargosDelDirectorio =
  | { estado: 'cargando' }
  | { estado: 'listo'; porPersona: ReadonlyMap<string, CargoDePersona[]> }
  | { estado: 'error' };

type Leidos = Exclude<CargosDelDirectorio, { estado: 'cargando' }>;

/**
 * The active Cargos of every Persona of the directory (#99), as the Usuario
 * may read them. Read again whenever the directory is, since ending a
 * Persona's Condición can end her Cargos. Null outside an Iglesia.
 */
export function useCargosDelDirectorio(
  iglesia: IglesiaRef | null,
  lector: RoleHolder | null,
  directorio: unknown,
): CargosDelDirectorio | null {
  // Primitives, so a new Iglesia or profile object with the same data reads nothing again.
  const iglesiaId = iglesia?.id ?? null;
  const iglesiaNombre = iglesia?.nombre ?? '';
  const roles = lector?.roles.join(',') ?? null;
  const clave = iglesiaId && roles !== null ? `${iglesiaId}/${roles}` : null;
  const [leidos, setLeidos] = useState<{ clave: string; resultado: Leidos } | null>(null);

  useEffect(() => {
    if (!clave || !iglesiaId || roles === null) return undefined;
    let vigente = true;
    cargosApi
      .activosPorPersona({ id: iglesiaId, nombre: iglesiaNombre }, { roles: roles.split(',') })
      .then(
        (porPersona) => {
          if (vigente) setLeidos({ clave, resultado: { estado: 'listo', porPersona } });
        },
        (error: unknown) => {
          console.warn('No se pudieron leer los Cargos del directorio:', error);
          if (vigente) setLeidos({ clave, resultado: { estado: 'error' } });
        },
      );
    return () => {
      vigente = false;
    };
  }, [clave, directorio, iglesiaId, iglesiaNombre, roles]);

  if (!clave) return null;
  // While the directory reloads, the Cargos read before for this Iglesia stay on screen.
  return leidos?.clave === clave ? leidos.resultado : { estado: 'cargando' };
}
