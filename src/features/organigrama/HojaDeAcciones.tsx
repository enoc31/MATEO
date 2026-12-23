import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronRight, X } from 'lucide-react';
import type { Organizacion, Unidad } from '../../services/organizacion';
import { accionesDeUnidad, notaDeAcciones } from './accionesDeUnidad';
import type { CargosEnPantalla } from './CargosDeUnidad';
import { PasoDeUnidad, type EditorOrganigrama, type Paso } from './PasoDeUnidad';
import { useDialogo } from './useDialogo';

interface HojaDeAccionesProps {
  org: Organizacion;
  unidad: Unidad;
  editor: EditorOrganigrama | null;
  cargos: CargosEnPantalla | null;
  /** Opens on this step, without the list of actions; null opens on the list. */
  pasoInicial: Paso | null;
  onClose: () => void;
  /** A step was done: which one, and what to say of it. */
  onListo: (paso: Paso, aviso: string) => void;
  onArchivada: (aviso: string) => void;
  onAbrir: (unidadId: string) => void;
}

/**
 * The mobile bottom sheet of a Unidad (#106): the actions the Usuario has on
 * it, and the step of the one chosen.
 */
export function HojaDeAcciones({
  org,
  unidad,
  editor,
  cargos,
  pasoInicial,
  onClose,
  onListo,
  onArchivada,
  onAbrir,
}: HojaDeAccionesProps) {
  const hojaRef = useRef<HTMLDivElement>(null);
  const tituloRef = useRef<HTMLHeadingElement>(null);
  const tituloId = useId();
  const [paso, setPaso] = useState(pasoInicial);
  // While a change is being saved the sheet stays open, so its result is seen.
  const [guardando, setGuardando] = useState(false);
  const acceso = { editor, cargos };
  const nota = notaDeAcciones(unidad, acceso);

  // A step goes back to where it was opened: the list, or the screen.
  const volver = () => (pasoInicial ? onClose() : setPaso(null));
  const salir = () => {
    if (guardando) return;
    if (paso) volver();
    else onClose();
  };
  useDialogo(hojaRef, salir);

  // The title takes the focus on opening and back at the list; a step focuses its own field.
  useEffect(() => {
    if (!paso) tituloRef.current?.focus({ preventScroll: true });
  }, [paso]);

  return createPortal(
    <div
      className="org-modal-fondo org-modal-fondo--hoja"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) salir();
      }}
    >
      <div
        ref={hojaRef}
        className="org-modal org-hoja"
        role="dialog"
        aria-modal="true"
        aria-labelledby={tituloId}
      >
        <header className="org-modal-head">
          <div>
            <p className="org-modal-tipo">Acciones</p>
            <h2 id={tituloId} ref={tituloRef} tabIndex={-1}>
              {unidad.nombre}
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

        {paso ? (
          <PasoDeUnidad
            paso={paso}
            org={org}
            unidad={unidad}
            editor={editor}
            cargos={cargos}
            onListo={(aviso) => onListo(paso, aviso)}
            onCancelar={volver}
            onGuardando={setGuardando}
            onArchivada={onArchivada}
            onAbrir={onAbrir}
          />
        ) : (
          <div className="org-modal-body">
            <ul className="org-hoja-acciones">
              {accionesDeUnidad(unidad, acceso).map(({ id, texto }) => (
                <li key={id}>
                  <button type="button" onClick={() => setPaso({ accion: id })}>
                    {texto}
                    <ChevronRight size={18} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
            {nota && <p className="org-modal-nota">{nota}</p>}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
