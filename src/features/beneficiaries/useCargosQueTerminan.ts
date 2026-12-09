import { useEffect, useState } from 'react';
import { cargosApi, type CargoDePersona } from '../../services/cargos';
import type { IglesiaRef } from '../../services/organizacion';

export type CargosQueTerminan =
  { estado: 'cargando' } | { estado: 'listo'; cargos: CargoDePersona[] } | { estado: 'error' };

type Leidos = Exclude<CargosQueTerminan, { estado: 'cargando' }>;

/**
 * The active Cargos of a Persona, read only when she is about to become
 * Inactiva (#96): saving ends them today. Null when there is nothing to read.
 */
export function useCargosQueTerminan(
  iglesia: IglesiaRef | null,
  personaId: string,
  consultar: boolean,
): CargosQueTerminan | null {
  // Primitives, so a new Iglesia object with the same data reads nothing again.
  const iglesiaId = iglesia?.id ?? null;
  const iglesiaNombre = iglesia?.nombre ?? '';
  const clave = iglesiaId && consultar ? `${iglesiaId}/${personaId}` : null;
  const [leidos, setLeidos] = useState<{ clave: string; resultado: Leidos } | null>(null);

  useEffect(() => {
    if (!clave || !iglesiaId) return undefined;
    let vigente = true;
    cargosApi.activosDePersona({ id: iglesiaId, nombre: iglesiaNombre }, personaId).then(
      (cargos) => {
        if (vigente) setLeidos({ clave, resultado: { estado: 'listo', cargos } });
      },
      (error: unknown) => {
        console.warn('No se pudieron leer los Cargos de la Persona:', error);
        if (vigente) setLeidos({ clave, resultado: { estado: 'error' } });
      },
    );
    return () => {
      vigente = false;
    };
  }, [clave, iglesiaId, iglesiaNombre, personaId]);

  if (!clave) return null;
  return leidos?.clave === clave ? leidos.resultado : { estado: 'cargando' };
}

/** What the success message adds about the Cargos once the Persona is Inactiva. */
export function cargosTerminados(lectura: CargosQueTerminan | null): string {
  if (lectura === null) return '';
  if (lectura.estado === 'listo') {
    return lectura.cargos.length > 0 ? ' Sus Cargos activos terminaron hoy.' : '';
  }
  return ' Si tenía Cargos activos, terminaron hoy.';
}
