import { useState } from 'react';
import { Library } from 'lucide-react';
import type { CargosDeIglesia } from '../../services/cargos';
import type { Organizacion } from '../../services/organizacion';
import { CatalogosDialog, type CatalogosEnPantalla } from './CatalogosDialog';
import { SIN_ALCANCE } from '../../services/alcance';

interface CabeceraOrganigramaProps {
  org: Organizacion;
  cargos: CargosDeIglesia | null;
  /** What could not be read, if anything. */
  avisos: readonly (string | null)[];
  /** The catalogs (#100), for the Administrador and the Secretario; null for the rest. */
  catalogos: CatalogosEnPantalla | null;
}

/** The top of the Organigrama, on desktop and on mobile: its title, its catalogs and its notices. */
export function CabeceraOrganigrama({ org, cargos, avisos, catalogos }: CabeceraOrganigramaProps) {
  const [catalogosAbiertos, setCatalogosAbiertos] = useState(false);
  const visibles = [...avisos, cargos?.alcance.sinAlcance ? SIN_ALCANCE : null];
  return (
    <header className="org-head">
      <div className="org-head-fila">
        <div>
          <h1>Estructura y Ministerios</h1>
          <p>Organigrama de {org.raiz.nombre}</p>
        </div>
        {catalogos && (
          <button
            type="button"
            className="btn btn-outline"
            aria-haspopup="dialog"
            onClick={() => setCatalogosAbiertos(true)}
          >
            <Library size={16} aria-hidden="true" />
            Catálogos
          </button>
        )}
      </div>
      {visibles.map(
        (aviso) =>
          aviso && (
            <p key={aviso} className="org-aviso" role="status">
              {aviso}
            </p>
          ),
      )}
      {catalogos && catalogosAbiertos && (
        <CatalogosDialog
          catalogos={catalogos}
          org={org}
          cargos={cargos}
          onClose={() => setCatalogosAbiertos(false)}
        />
      )}
    </header>
  );
}
