import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import {
  NOMBRE_MAXIMO_UNIDAD,
  destinosDeMovimiento,
  tiposActivos,
  validarNombreUnidad,
  validarSubunidad,
  validarMovimiento,
  validarTipoUnidad,
  type NuevaSubunidad,
  type Organizacion,
  type Unidad,
} from '../../services/organizacion';
import { CargosDeUnidad, type CargosEnPantalla } from './CargosDeUnidad';
import { FormArchivar } from './FormArchivar';
import { FormCargo, FormTerminarCargo } from './FormCargo';
import { tipoMeta } from './chartUi';
import { PasoFormulario, type SalidaDelPaso } from './PasoFormulario';
import { useDialogo } from './useDialogo';

/**
 * The commands on the Unidades the screen offers to the Administrador and the
 * Secretario. Each one resolves with the Organigrama after the change.
 */
export interface EditorOrganigrama {
  agregarSubunidad(nueva: NuevaSubunidad): Promise<Organizacion>;
  renombrar(unidadId: string, nombre: string): Promise<Organizacion>;
  cambiarTipo(unidadId: string, tipoId: string): Promise<Organizacion>;
  /** Moves the Unidad, with its whole branch, below another one (#94). */
  moverUnidad(unidadId: string, destinoId: string): Promise<Organizacion>;
  /** Archives the Unidad; its active Cargos end today (#97). */
  archivar(unidadId: string): Promise<Organizacion>;
}

type Paso =
  'detalle' | 'agregar' | 'renombrar' | 'tipo' | 'mover' | 'archivar' | 'cargo' | 'terminar';

interface Vista {
  unidadId: string;
  paso: Paso;
  /** What the last change did, shown back at the detail. */
  aviso: string | null;
  /** The Cargo the step «terminar» ends. */
  asignacionId: string | null;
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
  const [vista, setVista] = useState<Vista>({
    unidadId,
    paso: 'detalle',
    aviso: null,
    asignacionId: null,
  });
  // While a change is being saved the dialog stays open, so its result is seen.
  const [guardando, setGuardando] = useState(false);

  // Another Unidad opens at its detail.
  const { paso, aviso, asignacionId } =
    vista.unidadId === unidadId
      ? vista
      : { paso: 'detalle' as const, aviso: null, asignacionId: null };
  const irA = (
    siguiente: Paso,
    avisoNuevo: string | null = null,
    asignacionNueva: string | null = null,
  ) => setVista({ unidadId, paso: siguiente, aviso: avisoNuevo, asignacionId: asignacionNueva });

  // Escape or the backdrop: a step goes back to the detail, the detail closes.
  const salir = () => {
    if (guardando) return;
    if (paso === 'detalle') onClose();
    else irA('detalle');
  };
  useDialogo(dialogoRef, salir);

  // The title takes the focus on opening, on another Unidad and back at the detail.
  useEffect(() => {
    if (paso === 'detalle') tituloRef.current?.focus({ preventScroll: true });
  }, [unidadId, paso]);

  const unidad = org.unidad(unidadId);
  if (!unidad) return null;
  const esRaiz = unidad.parentId === null;
  const ancestros = org.ruta(unidad.id).slice(0, -1);
  const subunidades = org.hijos(unidad.id, mostrarArchivadas);
  // Every step goes back to the detail: with what it did, or cancelled.
  const salida: SalidaDelPaso = {
    onListo: (texto: string) => irA('detalle', texto),
    onCancelar: () => irA('detalle'),
    onGuardando: setGuardando,
  };
  const comunesDelPaso: PasoProps | null = editor && { editor, ...salida };
  // Archived, the Unidad hides unless «Archivadas» is on: then the dialog goes
  // on at its Unidad superior, saying so, framed in the Organigrama as it is now.
  const alArchivar = (texto: string, archivada: Organizacion) => {
    if (mostrarArchivadas) {
      irA('detalle', texto);
      return;
    }
    const superiorId = unidad.parentId ?? unidad.id;
    setVista({ unidadId: superiorId, paso: 'detalle', aviso: texto, asignacionId: null });
    onOpen(superiorId, archivada);
  };
  const editorCargos = cargos?.editor ?? null;
  const alcance = cargos?.datos.alcance;
  const asignaAqui = Boolean(editorCargos && alcance?.puedeAsignarEn(unidad.id));
  // Archived, it takes no Cargos from anyone: whoever reads it is told so.
  const notaDeCargos = Boolean(editorCargos && alcance?.alcance.has(unidad.id));
  const comunesDeCargo = cargos &&
    editorCargos && { datos: cargos.datos, editor: editorCargos, unidad, ...salida };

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
              aria-describedby={paso === 'detalle' && aviso ? `${tituloId}-aviso` : undefined}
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

        {paso === 'detalle' && (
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

            {(editor || notaDeCargos) && unidad.archivada && (
              <p className="org-modal-nota">{notaDeArchivada(Boolean(editor), notaDeCargos)}</p>
            )}
            {(editor || asignaAqui) && (
              <div className="org-modal-acciones">
                {asignaAqui && (
                  <button type="button" className="btn btn-primary" onClick={() => irA('cargo')}>
                    Asignar Cargo
                  </button>
                )}
                {editor && !unidad.archivada && (
                  <button
                    type="button"
                    className={asignaAqui ? 'btn btn-outline' : 'btn btn-primary'}
                    onClick={() => irA('agregar')}
                  >
                    Agregar sub-Unidad
                  </button>
                )}
                {editor && !esRaiz && (
                  <>
                    <button
                      type="button"
                      className="btn btn-outline"
                      onClick={() => irA('renombrar')}
                    >
                      Renombrar
                    </button>
                    <button type="button" className="btn btn-outline" onClick={() => irA('tipo')}>
                      Cambiar Tipo
                    </button>
                    <button type="button" className="btn btn-outline" onClick={() => irA('mover')}>
                      Mover
                    </button>
                    {!unidad.archivada && (
                      <button
                        type="button"
                        className="btn btn-outline"
                        onClick={() => irA('archivar')}
                      >
                        Archivar
                      </button>
                    )}
                  </>
                )}
              </div>
            )}
            {editor && esRaiz && (
              <p className="org-modal-nota">
                La raíz lleva el nombre de la Iglesia: se cambia en el Perfil de la Iglesia.
              </p>
            )}

            {cargos && (
              <CargosDeUnidad
                cargos={cargos}
                unidadId={unidad.id}
                idBase={tituloId}
                onTerminar={editorCargos && ((id) => irA('terminar', null, id))}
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

        {comunesDelPaso && paso === 'agregar' && (
          <FormSubunidad {...comunesDelPaso} org={org} padre={unidad} />
        )}
        {comunesDelPaso && paso === 'renombrar' && (
          <FormNombre {...comunesDelPaso} unidad={unidad} />
        )}
        {comunesDelPaso && paso === 'tipo' && (
          <FormTipo {...comunesDelPaso} org={org} unidad={unidad} />
        )}
        {comunesDelPaso && paso === 'mover' && (
          <FormMover {...comunesDelPaso} org={org} unidad={unidad} />
        )}
        {comunesDelPaso && paso === 'archivar' && (
          <FormArchivar
            onCancelar={salida.onCancelar}
            onGuardando={salida.onGuardando}
            onArchivada={alArchivar}
            org={org}
            unidad={unidad}
            cargos={cargos?.datos ?? null}
            archivar={comunesDelPaso.editor.archivar}
            onAbrir={onOpen}
          />
        )}
        {comunesDeCargo && paso === 'cargo' && <FormCargo {...comunesDeCargo} org={org} />}
        {comunesDeCargo && paso === 'terminar' && asignacionId && (
          <FormTerminarCargo {...comunesDeCargo} asignacionId={asignacionId} />
        )}
      </div>
    </div>,
    document.body,
  );
}

/** Focuses the element once, when its step opens. */
function useFocoInicial<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    ref.current?.focus();
  }, []);
  return ref;
}

interface PasoProps extends SalidaDelPaso {
  editor: EditorOrganigrama;
}

function FormSubunidad({
  org,
  padre,
  editor,
  onListo,
  onCancelar,
  onGuardando,
}: PasoProps & { org: Organizacion; padre: Unidad }) {
  const activos = tiposActivos(org);
  const [nombre, setNombre] = useState('');
  const [tipoId, setTipoId] = useState(activos[0]?.id ?? '');
  const nombreRef = useFocoInicial<HTMLInputElement>();
  const nueva = { padreId: padre.id, nombre, tipoId };

  return (
    <PasoFormulario
      etiqueta="Nueva sub-Unidad"
      textoEnviar="Agregar sub-Unidad"
      validar={() => validarSubunidad(org, nueva)}
      enviar={async () => {
        await editor.agregarSubunidad(nueva);
        onListo(`Sub-Unidad «${nombre.trim()}» agregada.`);
      }}
      onCancelar={onCancelar}
      onGuardando={onGuardando}
    >
      <p className="org-modal-nota">Bajo {padre.nombre}.</p>
      <label className="form-label" htmlFor="org-subunidad-nombre">
        Nombre
      </label>
      <input
        id="org-subunidad-nombre"
        ref={nombreRef}
        className="app-input"
        value={nombre}
        maxLength={NOMBRE_MAXIMO_UNIDAD}
        onChange={(e) => setNombre(e.target.value)}
      />
      {activos.length === 0 ? (
        <p className="org-modal-nota">No hay Tipos de unidad activos para elegir.</p>
      ) : (
        <>
          <label className="form-label" htmlFor="org-subunidad-tipo">
            Tipo de unidad
          </label>
          <select
            id="org-subunidad-tipo"
            className="app-input"
            value={tipoId}
            onChange={(e) => setTipoId(e.target.value)}
          >
            {activos.map((t) => (
              <option key={t.id} value={t.id}>
                {t.nombre}
              </option>
            ))}
          </select>
        </>
      )}
    </PasoFormulario>
  );
}

function FormNombre({
  unidad,
  editor,
  onListo,
  onCancelar,
  onGuardando,
}: PasoProps & { unidad: Unidad }) {
  const [nombre, setNombre] = useState(unidad.nombre);
  const nombreRef = useFocoInicial<HTMLInputElement>();

  return (
    <PasoFormulario
      etiqueta="Renombrar Unidad"
      textoEnviar="Guardar nombre"
      validar={() => validarNombreUnidad(nombre)}
      enviar={async () => {
        await editor.renombrar(unidad.id, nombre);
        onListo(`Unidad renombrada: «${nombre.trim()}».`);
      }}
      onCancelar={onCancelar}
      onGuardando={onGuardando}
    >
      <label className="form-label" htmlFor="org-unidad-nombre">
        Nombre
      </label>
      <input
        id="org-unidad-nombre"
        ref={nombreRef}
        className="app-input"
        value={nombre}
        maxLength={NOMBRE_MAXIMO_UNIDAD}
        onChange={(e) => setNombre(e.target.value)}
      />
    </PasoFormulario>
  );
}

function FormTipo({
  org,
  unidad,
  editor,
  onListo,
  onCancelar,
  onGuardando,
}: PasoProps & { org: Organizacion; unidad: Unidad }) {
  const activos = tiposActivos(org);
  const actualActivo = activos.some((t) => t.id === unidad.tipoId);
  const [tipoId, setTipoId] = useState(actualActivo ? (unidad.tipoId ?? '') : '');
  const tipoRef = useFocoInicial<HTMLSelectElement>();

  return (
    <PasoFormulario
      etiqueta="Cambiar Tipo de unidad"
      textoEnviar="Guardar Tipo"
      validar={() => validarTipoUnidad(org, tipoId)}
      enviar={async () => {
        await editor.cambiarTipo(unidad.id, tipoId);
        const nuevo = activos.find((t) => t.id === tipoId)?.nombre ?? 'de otro Tipo';
        onListo(`${unidad.nombre} ahora es ${nuevo}.`);
      }}
      onCancelar={onCancelar}
      onGuardando={onGuardando}
    >
      <p className="org-modal-nota">Tipo actual: {org.tipoNombre(unidad)}.</p>
      <label className="form-label" htmlFor="org-unidad-tipo">
        Tipo de unidad
      </label>
      <select
        id="org-unidad-tipo"
        ref={tipoRef}
        className="app-input"
        value={tipoId}
        onChange={(e) => setTipoId(e.target.value)}
      >
        {!actualActivo && (
          <option value="" disabled>
            Elige un Tipo activo
          </option>
        )}
        {activos.map((t) => (
          <option key={t.id} value={t.id}>
            {t.nombre}
          </option>
        ))}
      </select>
    </PasoFormulario>
  );
}

/** What an archived Unidad no longer admits, of what this Usuario adds. */
function notaDeArchivada(subunidades: boolean, cargos: boolean): string {
  if (subunidades && cargos) return 'Unidad archivada: no admite sub-Unidades ni Cargos nuevos.';
  return subunidades
    ? 'Unidad archivada: no admite sub-Unidades nuevas.'
    : 'Unidad archivada: no admite Cargos nuevos.';
}

/** How a destination reads in the list: its path below the root, or the root's name. */
function rutaDeDestino(org: Organizacion, destino: Unidad): string {
  if (destino.parentId === null) return destino.nombre;
  return org
    .ruta(destino.id)
    .slice(1)
    .map((u) => u.nombre)
    .join(' › ');
}

function FormMover({
  org,
  unidad,
  editor,
  onListo,
  onCancelar,
  onGuardando,
}: PasoProps & { org: Organizacion; unidad: Unidad }) {
  // Only valid destinations: outside its own branch, not archived, not where it is.
  const destinos = destinosDeMovimiento(org, unidad.id);
  const [destinoId, setDestinoId] = useState('');
  const destinoRef = useFocoInicial<HTMLSelectElement>();
  const superior = unidad.parentId ? org.unidad(unidad.parentId) : undefined;
  const conRama = org.hijos(unidad.id, true).length > 0;

  return (
    <PasoFormulario
      etiqueta="Mover Unidad"
      textoEnviar="Mover"
      validar={() =>
        destinoId ? validarMovimiento(org, unidad.id, destinoId) : 'Elige la nueva Unidad superior.'
      }
      enviar={async () => {
        await editor.moverUnidad(unidad.id, destinoId);
        const destino = org.unidad(destinoId)?.nombre ?? 'otra Unidad';
        onListo(`${unidad.nombre} ahora está bajo ${destino}.`);
      }}
      onCancelar={onCancelar}
      onGuardando={onGuardando}
    >
      <p className="org-modal-nota">
        Ahora está bajo {superior?.nombre ?? 'la raíz'}.
        {conRama && ' Se mueve con todas sus sub-Unidades.'}
      </p>
      {destinos.length === 0 ? (
        <p className="org-modal-nota">No hay otra Unidad donde moverla.</p>
      ) : (
        <>
          <label className="form-label" htmlFor="org-mover-destino">
            Nueva Unidad superior
          </label>
          <select
            id="org-mover-destino"
            ref={destinoRef}
            className="app-input"
            value={destinoId}
            onChange={(e) => setDestinoId(e.target.value)}
          >
            <option value="" disabled>
              Elige una Unidad
            </option>
            {destinos.map((d) => (
              <option key={d.id} value={d.id}>
                {rutaDeDestino(org, d)}
              </option>
            ))}
          </select>
        </>
      )}
    </PasoFormulario>
  );
}
