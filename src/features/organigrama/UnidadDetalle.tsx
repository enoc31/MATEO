import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import type { Organizacion } from '../../services/organizacion';
import { accionesDeUnidad, notaDeAcciones } from './accionesDeUnidad';
import { CargosDeUnidad, type CargosEnPantalla } from './CargosDeUnidad';
import { tipoMeta } from './chartUi';
import { PasoDeUnidad, type EditorOrganigrama, type Paso } from './PasoDeUnidad';
import type { SalidaDelPaso } from './PasoFormulario';
import { useDialogo } from './useDialogo';

interface Vista {
  unidadId: string;
  /** The step on screen; null at the detail. */
  paso: Paso | null;
  /** What the last change did, shown back at the detail. */
  aviso: string | null;
}

interface UnidadDetalleProps {
  org: Organizacion;
  unidadId: string;
  /** The Cargos of the Iglesia (#96); null when they could not be read. */
  cargos: CargosEnPantalla | null;
  /** Null for whoever only reads the Organigrama. */
  editor: EditorOrganigrama | null;
  /** The archived sub-Unidades are listed only with «Archivadas», as in the chart. */
  mostrarArchivadas: boolean;
  onClose: () => void;
  /** Opens a Unidad; after a change, of the Organigrama as it is now. */
  onOpen: (unidadId: string, org?: Organizacion) => void;
}

/**
 * The detail of a Unidad (#93): its Tipo, its path from the root and its
 * sub-Unidades as links. The Administrador and the Secretario also add
 * sub-Unidades, rename it and change its Tipo, as steps inside the dialog.
 * Cargos are given and ended by whoever may, within their Alcance (#102).
 */
export function UnidadDetalle({
  org,
  unidadId,
  cargos,
  editor,
  mostrarArchivadas,
  onClose,
  onOpen,
}: UnidadDetalleProps) {
  const dialogoRef = useRef<HTMLDivElement>(null);
  const tituloRef = useRef<HTMLHeadingElement>(null);
  const tituloId = useId();
  const [vista, setVista] = useState<Vista>({ unidadId, paso: null, aviso: null });
  // While a change is being saved the dialog stays open, so its result is seen.
  const [guardando, setGuardando] = useState(false);

  // Another Unidad opens at its detail.
  const { paso, aviso } = vista.unidadId === unidadId ? vista : { paso: null, aviso: null };
  const abrirPaso = (siguiente: Paso) => setVista({ unidadId, paso: siguiente, aviso: null });
  const volver = (avisoNuevo: string | null = null) =>
    setVista({ unidadId, paso: null, aviso: avisoNuevo });

  // Escape or the backdrop: a step goes back to the detail, the detail closes.
  const salir = () => {
    if (guardando) return;
    if (paso) volver();
    else onClose();
  };
  useDialogo(dialogoRef, salir);

  // The title takes the focus on opening, on another Unidad and back at the detail.
  useEffect(() => {
    if (!paso) tituloRef.current?.focus({ preventScroll: true });
  }, [unidadId, paso]);

  const unidad = org.unidad(unidadId);
  if (!unidad) return null;
  const ancestros = org.ruta(unidad.id).slice(0, -1);
  const subunidades = org.hijos(unidad.id, mostrarArchivadas);
  // Every step goes back to the detail: with what it did, or cancelled.
  const salida: SalidaDelPaso = {
    onListo: volver,
    onCancelar: () => volver(),
    onGuardando: setGuardando,
  };
  // Archived, the Unidad hides unless «Archivadas» is on: then the dialog goes
  // on at its Unidad superior, saying so, framed in the Organigrama as it is now.
  const alArchivar = (texto: string, archivada: Organizacion) => {
    if (mostrarArchivadas) {
      volver(texto);
      return;
    }
    const superiorId = unidad.parentId ?? unidad.id;
    setVista({ unidadId: superiorId, paso: null, aviso: texto });
    onOpen(superiorId, archivada);
  };
  const acceso = { editor, cargos };
  const acciones = accionesDeUnidad(unidad, acceso);
  const nota = notaDeAcciones(unidad, acceso);

  return createPortal(
    <div
      className="org-modal-fondo"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) salir();
      }}
    >
      <div
        ref={dialogoRef}
        className="org-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={tituloId}
      >
        <header className="org-modal-head">
          <div>
            <p className="org-modal-tipo">{tipoMeta(org.tipoNombre(unidad), unidad.archivada)}</p>
            <h2
              id={tituloId}
              ref={tituloRef}
              tabIndex={-1}
              aria-describedby={!paso && aviso ? `${tituloId}-aviso` : undefined}
            >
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

        {!paso && (
          <div className="org-modal-body">
            <nav className="org-modal-ruta" aria-label="Ruta desde la raíz">
              {ancestros.length === 0 ? (
                <span>Raíz del Organigrama</span>
              ) : (
                <ol>
                  {ancestros.map((a) => (
                    <li key={a.id}>
                      <button
                        type="button"
                        className="org-modal-enlace"
                        onClick={() => onOpen(a.id)}
                      >
                        {a.nombre}
                      </button>
                    </li>
                  ))}
                </ol>
              )}
            </nav>

            {aviso && (
              // Also the title's description: it takes the focus as the aviso appears.
              <p id={`${tituloId}-aviso`} className="org-modal-aviso" role="status">
                {aviso}
              </p>
            )}

            {acciones.length > 0 && (
              <div className="org-modal-acciones">
                {acciones.map(({ id, texto }, i) => (
                  <button
                    key={id}
                    type="button"
                    className={i === 0 ? 'btn btn-primary' : 'btn btn-outline'}
                    onClick={() => abrirPaso({ accion: id })}
                  >
                    {texto}
                  </button>
                ))}
              </div>
            )}
            {nota && <p className="org-modal-nota">{nota}</p>}

            {cargos && (
              <CargosDeUnidad
                cargos={cargos}
                unidadId={unidad.id}
                idBase={tituloId}
                onTerminar={
                  cargos.editor &&
                  ((asignacionId) => abrirPaso({ accion: 'terminar', asignacionId }))
                }
              />
            )}

            <section aria-labelledby={`${tituloId}-sub`}>
              <h3 id={`${tituloId}-sub`}>Sub-Unidades</h3>
              {subunidades.length === 0 ? (
                <p className="org-modal-nota">Ninguna.</p>
              ) : (
                <ul className="org-modal-subunidades">
                  {subunidades.map((h) => (
                    <li key={h.id}>
                      <button
                        type="button"
                        className="org-modal-enlace"
                        onClick={() => onOpen(h.id)}
                      >
                        {h.nombre}
                      </button>
                      <span className="org-modal-nota">
                        {tipoMeta(org.tipoNombre(h), h.archivada)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}

        {paso && (
          <PasoDeUnidad
            {...salida}
            paso={paso}
            org={org}
            unidad={unidad}
            editor={editor}
            cargos={cargos}
            onArchivada={alArchivar}
            onAbrir={onOpen}
          />
        )}
      </div>
    </div>,
    document.body,
  );
}
