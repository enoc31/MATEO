import { useId, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { avisoDeLiderazgo, textoPersonas } from './cargosTexto';
import { ListaDeCatalogo, type EditorDeCatalogo } from './ListaDeCatalogo';
import { useDialogo } from './useDialogo';

/** The two catalogs on screen; the Cargos are null when they could not be read. */
export interface CatalogosEnPantalla {
  tipos: EditorDeCatalogo;
  cargos: EditorDeCatalogo | null;
}

interface CatalogosDialogProps {
  catalogos: CatalogosEnPantalla;
  /** How many Unidades, archived or not, have the Tipo de unidad. */
  unidadesConTipo: (tipoId: string) => number;
  /** How many Personas have the Cargo today. */
  personasConCargo: (cargoId: string) => number;
  onClose: () => void;
}

type Pestana = 'tipos' | 'cargos';
const PESTANAS: readonly Pestana[] = ['tipos', 'cargos'];
const TITULOS: Record<Pestana, string> = { tipos: 'Tipos de unidad', cargos: 'Cargos' };

/**
 * «Catálogos del Organigrama» (#100): the Administrador and the Secretario keep
 * the Tipos de unidad and the Cargos of their Iglesia, one tab each.
 */
export function CatalogosDialog({
  catalogos,
  unidadesConTipo,
  personasConCargo,
  onClose,
}: CatalogosDialogProps) {
  const [pestana, setPestana] = useState<Pestana>('tipos');
  const dialogoRef = useRef<HTMLDivElement>(null);
  const tabsRef = useRef<Record<Pestana, HTMLButtonElement | null>>({ tipos: null, cargos: null });
  const id = useId();
  useDialogo(dialogoRef, onClose);

  const elegir = (siguiente: Pestana) => {
    setPestana(siguiente);
    tabsRef.current[siguiente]?.focus();
  };

  const alTeclear = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = PESTANAS.indexOf(pestana);
    const siguiente: Record<string, Pestana | undefined> = {
      ArrowRight: PESTANAS[(i + 1) % PESTANAS.length],
      ArrowLeft: PESTANAS[(i - 1 + PESTANAS.length) % PESTANAS.length],
      Home: PESTANAS[0],
      End: PESTANAS[PESTANAS.length - 1],
    };
    const destino = siguiente[e.key];
    if (!destino) return;
    e.preventDefault();
    elegir(destino);
  };

  const usoDeTipo = (tipoId: string) => {
    const n = unidadesConTipo(tipoId);
    return n === 0 ? null : `En ${n === 1 ? '1 Unidad' : `${n} Unidades`}`;
  };
  const usoDeCargo = (cargoId: string) => {
    const n = personasConCargo(cargoId);
    return n === 0 ? null : `Lo ${n === 1 ? 'tiene' : 'tienen'} ${textoPersonas(n)}`;
  };

  return createPortal(
    <div
      className="org-modal-fondo"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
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
            <h2 id={`${id}-titulo`}>Catálogos del Organigrama</h2>
          </div>
          <button type="button" className="org-modal-cerrar" aria-label="Cerrar" onClick={onClose}>
            <X size={20} aria-hidden="true" />
          </button>
        </header>

        <div className="org-modal-body">
          <div className="org-tabs" role="tablist" aria-label="Catálogos" onKeyDown={alTeclear}>
            {PESTANAS.map((p) => (
              <button
                key={p}
                ref={(el) => {
                  tabsRef.current[p] = el;
                }}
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
            ofrece {pestana === 'tipos' ? 'a las Unidades nuevas' : 'al asignar Cargos'}, pero se
            sigue viendo donde ya se usa.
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
                  conLiderazgo={false}
                  uso={usoDeTipo}
                />
              ) : catalogos.cargos ? (
                <ListaDeCatalogo
                  editor={catalogos.cargos}
                  titulo={TITULOS.cargos}
                  conLiderazgo
                  uso={usoDeCargo}
                  avisoDeLiderazgo={(cargo) => avisoDeLiderazgo(cargo, personasConCargo(cargo.id))}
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
