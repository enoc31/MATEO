import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import type { CargosDeIglesia } from '../../services/cargos';
import type { Organizacion } from '../../services/organizacion';
import { LIDERAZGO_DA_ACCESO, avisoDeLiderazgo, loTienen } from './cargosTexto';
import { ListaDeCatalogo, type EditorDeCatalogo } from './ListaDeCatalogo';
import { useDialogo } from './useDialogo';
import { usePestanas } from './usePestanas';
import { usosDeCatalogos } from './usosDeCatalogos';

/** The two catalogs on screen; the Cargos are null when they could not be read. */
export interface CatalogosEnPantalla {
  tipos: EditorDeCatalogo;
  cargos: EditorDeCatalogo | null;
}

interface CatalogosDialogProps {
  catalogos: CatalogosEnPantalla;
  /** The Organigrama and the Cargos on screen: where each element is used. */
  org: Organizacion;
  cargos: CargosDeIglesia | null;
  onClose: () => void;
}

type Pestana = 'tipos' | 'cargos';
const PESTANAS: readonly Pestana[] = ['tipos', 'cargos'];
const TITULOS: Record<Pestana, string> = { tipos: 'Tipos de unidad', cargos: 'Cargos' };

/**
 * «Catálogos del Organigrama» (#100): the Administrador and the Secretario keep
 * the Tipos de unidad and the Cargos of their Iglesia, one tab each.
 */
export function CatalogosDialog({ catalogos, org, cargos, onClose }: CatalogosDialogProps) {
  const [pestana, setPestana] = useState<Pestana>('tipos');
  // While a change is being saved the dialog stays open, so its result is seen.
  const [guardando, setGuardando] = useState(false);
  const dialogoRef = useRef<HTMLDivElement>(null);
  const tituloRef = useRef<HTMLHeadingElement>(null);
  const id = useId();
  const salir = () => {
    if (!guardando) onClose();
  };
  useDialogo(dialogoRef, salir);
  const pestanas = usePestanas(PESTANAS, pestana, setPestana);
  const usos = usosDeCatalogos(org, cargos);

  // The title takes the focus on opening, so a screen reader starts in the dialog.
  useEffect(() => {
    tituloRef.current?.focus({ preventScroll: true });
  }, []);

  const usoDeTipo = (tipoId: string) => {
    const n = usos.unidadesConTipo(tipoId);
    return n === 0 ? null : `En ${n === 1 ? '1 Unidad' : `${n} Unidades`}`;
  };
  const usoDeCargo = (cargoId: string) => {
    const n = usos.personasConCargo(cargoId);
    return n === 0 ? null : loTienen(n);
  };

  return createPortal(
    <div
      className="org-modal-fondo"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) salir();
      }}
    >
      <div
        ref={dialogoRef}
        className="org-modal org-catalogos"
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-titulo`}
      >
        <header className="org-modal-head">
          <div>
            <p className="org-modal-tipo">Estructura y Ministerios</p>
            <h2 id={`${id}-titulo`} ref={tituloRef} tabIndex={-1}>
              Catálogos del Organigrama
            </h2>
          </div>
          <button
            type="button"
            className="org-modal-cerrar"
            aria-label="Cerrar"
            disabled={guardando}
            onClick={onClose}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </header>

        <div className="org-modal-body">
          <div
            className="org-tabs"
            role="tablist"
            aria-label="Catálogos"
            onKeyDown={pestanas.onKeyDown}
          >
            {PESTANAS.map((p) => (
              <button
                key={p}
                ref={pestanas.refDe(p)}
                type="button"
                role="tab"
                id={`${id}-tab-${p}`}
                className={pestana === p ? 'is-on' : undefined}
                aria-selected={pestana === p}
                aria-controls={`${id}-panel-${p}`}
                tabIndex={pestana === p ? 0 : -1}
                onClick={() => setPestana(p)}
              >
                {TITULOS[p]}
              </button>
            ))}
          </div>

          <p className="org-modal-nota">
            Lo que está en uso no se borra: se renombra o se desactiva. Lo desactivado ya no se
            ofrece para usos nuevos, pero se sigue viendo donde ya se usa.
          </p>

          {PESTANAS.map((p) => (
            <div
              key={p}
              role="tabpanel"
              id={`${id}-panel-${p}`}
              aria-labelledby={`${id}-tab-${p}`}
              hidden={pestana !== p}
            >
              {p === 'tipos' ? (
                <ListaDeCatalogo
                  editor={catalogos.tipos}
                  titulo={TITULOS.tipos}
                  uso={usoDeTipo}
                  onGuardando={setGuardando}
                />
              ) : catalogos.cargos ? (
                <ListaDeCatalogo
                  editor={catalogos.cargos}
                  titulo={TITULOS.cargos}
                  uso={usoDeCargo}
                  liderazgo={{
                    aviso: (cargo) => avisoDeLiderazgo(cargo, usos.personasConCargo(cargo.id)),
                    avisoAlCrear: LIDERAZGO_DA_ACCESO,
                  }}
                  onGuardando={setGuardando}
                />
              ) : (
                <p className="org-modal-error">
                  No pudimos cargar los Cargos de la Iglesia. Recarga la página para cambiar su
                  catálogo.
                </p>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>,
    document.body,
  );
}
