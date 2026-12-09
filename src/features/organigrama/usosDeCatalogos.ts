import type { CargosDeIglesia } from '../../services/cargos';
import type { Organizacion } from '../../services/organizacion';

/** Where the screen sees each element of the catalogs used (#100). */
export interface UsosDeCatalogos {
  /** How many Unidades, archived or not, have the Tipo de unidad. */
  unidadesConTipo(tipoId: string): number;
  /** How many Personas have the Cargo today. */
  personasConCargo(cargoId: string): number;
}

export function usosDeCatalogos(
  org: Organizacion,
  cargos: CargosDeIglesia | null,
): UsosDeCatalogos {
  return {
    unidadesConTipo: (tipoId) => org.unidades.filter((u) => u.tipoId === tipoId).length,
    personasConCargo: (cargoId) =>
      new Set(
        (cargos?.datos.activas ?? []).filter((a) => a.cargoId === cargoId).map((a) => a.personaId),
      ).size,
  };
}
