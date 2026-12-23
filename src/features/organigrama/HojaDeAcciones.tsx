import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronRight, X } from 'lucide-react';
import type { Organizacion, Unidad } from '../../services/organizacion';
import { accionesDeUnidad, notaDeAcciones } from './accionesDeUnidad';
import type { CargosEnPantalla } from './CargosDeUnidad';
import { FalloDelPaso } from './falloDelPaso';
import { useRetenerAtras } from './historialDeNiveles';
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
  /** A step was not saved, and the sheet is no longer there to say why. */
  onFalloSinHoja: (mensaje: string) => void;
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
  onFalloSinHoja,
  onAbrir,
}: HojaDeAccionesProps) {
  const hojaRef = useRef<HTMLDivElement>(null);
  const tituloRef = useRef<HTMLHeadingElement>(null);
  const tituloId = useId();
  const [paso, setPaso] = useState(pasoInicial);
  // While a change is being saved the sheet stays open, so its result is seen.
  const [guardando, setGuardando] = useState(false);
  // Whether the step has something written, and what asked to leave it.
  const [escrito, setEscrito] = useState(false);
  const [descartando, setDescartando] = useState<'fondo' | 'atras' | null>(null);
  const campoRef = useRef<HTMLElement | null>(null);
  const acceso = { editor, cargos };
  const nota = notaDeAcciones(unidad, acceso);

  // A step goes back to where it was opened: the list, or the screen.
  const volver = () => {
    setEscrito(false);
    setDescartando(null);
    if (pasoInicial) onClose();
    else setPaso(null);
  };
  const preguntar = (origen: 'fondo' | 'atras') => {
    if (guardando || descartando) return;
    campoRef.current = document.activeElement as HTMLElement | null;
    setDescartando(origen);
  };
  const seguir = () => {
    setDescartando(null);
    // The step is hidden until this render is done.
    requestAnimationFrame(() => campoRef.current?.focus());
  };
  useRetenerAtras(escrito || guardando, () => preguntar('atras'));
  const salir = () => {
    if (guardando) return;
    if (descartando) {
      seguir();
      return;
    }
    if (paso) volver();
    else onClose();
  };
  useDialogo(hojaRef, salir);

  // The title takes the focus on opening and back at the list; a step focuses its own field.
  useEffect(() => {
    if (!paso) tituloRef.current?.focus({ preventScroll: true });
  }, [paso]);

  const alFallar = (mensaje: string) => {
    if (!hojaRef.current) onFalloSinHoja(mensaje);
  };

  return createPortal(
    <div
      className="org-modal-fondo org-modal-fondo--hoja"
      onMouseDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (escrito) preguntar('fondo');
        else salir();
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

        {descartando && (
          <Descartar onSeguir={seguir} onDescartar={descartando === 'atras' ? onClose : volver} />
        )}
        {paso ? (
          // Hidden, not removed, while it asks: what is written stays.
          <div hidden={descartando !== null} onChange={() => setEscrito(true)}>
            <FalloDelPaso.Provider value={alFallar}>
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
            </FalloDelPaso.Provider>
          </div>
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

/** Asks before losing what is written in a step. */
function Descartar({ onSeguir, onDescartar }: { onSeguir: () => void; onDescartar: () => void }) {
  const id = useId();
  const seguirRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    seguirRef.current?.focus();
  }, []);
  return (
    <section className="org-modal-body" aria-labelledby={id}>
      <h3 id={id}>¿Descartar lo que escribiste?</h3>
      <div className="org-modal-acciones">
        <button
          ref={seguirRef}
          type="button"
          className="btn btn-primary"
          aria-describedby={id}
          onClick={onSeguir}
        >
          Seguir escribiendo
        </button>
        <button type="button" className="btn btn-soft-danger" onClick={onDescartar}>
          Descartar
        </button>
      </div>
    </section>
  );
}
