import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { ArrowDown, ArrowUp } from 'lucide-react';
import {
  NOMBRE_MAXIMO_CATALOGO,
  validarNombreDeCatalogo,
  type ElementoDeCatalogo,
} from '../../services/catalogos';

/** An element as the list shows it: a Cargo also carries its mark of leadership. */
export type ElementoEnPantalla = ElementoDeCatalogo & { liderazgo?: boolean };

/** What one element changes: its name, its state, or (a Cargo) its mark of leadership. */
export interface CambioEnPantalla {
  nombre?: string;
  activo?: boolean;
  liderazgo?: boolean;
}

/** The commands on one catalog on screen, bound to the Iglesia and to who changes it. */
export interface EditorDeCatalogo {
  /** «Tipo de unidad» or «Cargo». */
  elemento: string;
  /** In their order. */
  elementos: readonly ElementoEnPantalla[];
  crear(nombre: string, liderazgo: boolean): Promise<void>;
  cambiar(id: string, cambio: CambioEnPantalla): Promise<void>;
  mover(id: string, paso: -1 | 1): Promise<void>;
  borrar(id: string): Promise<void>;
}

/** The mark of leadership, for the Cargos. */
export interface MarcaDeLiderazgo {
  /** What changing it does, or null when it needs no warning. */
  aviso(elemento: ElementoEnPantalla): string | null;
  /** What the mark gives, said before creating an element with it. */
  avisoAlCrear: string;
}

interface ListaDeCatalogoProps {
  editor: EditorDeCatalogo;
  /** «Tipos de unidad» or «Cargos»: the list's name. */
  titulo: string;
  /** Where the screen sees it used, as «En 3 Unidades», or null. In use, it is not deleted. */
  uso: (id: string) => string | null;
  /** Given for the Cargos, whose elements carry the mark of leadership. */
  liderazgo?: MarcaDeLiderazgo;
  /** While a change is being saved, the dialog around stays open, so its result is seen. */
  onGuardando?: (guardando: boolean) => void;
}

type Panel = 'renombrar' | 'borrar' | 'liderazgo';

/** The panel open under a row: renaming, or confirming a deletion or a change of leadership. */
interface Abierto {
  id: string;
  panel: Panel;
}

/** What went wrong, under the row of its element or under the new element's form. */
interface Fallo {
  lugar: string;
  texto: string;
}

const NUEVO = 'nuevo';

/** A change to save, what to say when it is done, and where the focus goes after. */
interface Cambio {
  hacer: () => Promise<void>;
  hecho: string;
  /** Selectors of where the focus goes when it is done, and when it fails. */
  despues: string;
  siFalla: string;
  /** Whose row, or the new element's form, shows its error. */
  lugar: string;
  /** Done from an open panel, it closes it. */
  cierraPanel: boolean;
}

/**
 * One catalog of the Organigrama (#100): its elements in order, each one
 * renamed, moved, deactivated or reactivated, marked of leadership (a Cargo)
 * and, when nothing uses it, deleted; and a new one at the end.
 */
export function ListaDeCatalogo({
  editor,
  titulo,
  uso,
  liderazgo,
  onGuardando,
}: ListaDeCatalogoProps) {
  const { elemento, elementos } = editor;
  const [abierto, setAbierto] = useState<Abierto | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [fallo, setFallo] = useState<Fallo | null>(null);
  const [hecho, setHecho] = useState<string | null>(null);
  const [nombre, setNombre] = useState('');
  const [nuevoNombre, setNuevoNombre] = useState('');
  const [nuevoLiderazgo, setNuevoLiderazgo] = useState(false);
  const raizRef = useRef<HTMLDivElement>(null);
  const focoPendiente = useRef<string | null>(null);
  const id = useId();
  const idNuevo = `${id}-nuevo`;
  const campoNuevo = `#${CSS.escape(idNuevo)}`;

  /** The focus goes there, a selector, once the screen shows what the Usuario did. */
  const enfocarDespues = (selector: string) => {
    focoPendiente.current = selector;
  };

  // Before painting: a keystroke right after the change must not find the focus lost.
  useLayoutEffect(() => {
    if (!focoPendiente.current) return;
    const destino = raizRef.current?.querySelector<HTMLElement>(focoPendiente.current);
    if (destino && !destino.hasAttribute('disabled')) {
      focoPendiente.current = null;
      destino.focus();
    }
  });

  /** The selector of one control of an element's row. */
  const control = (elementoId: string, nombreDelControl: string) =>
    `[data-elemento="${CSS.escape(elementoId)}"] [data-control="${nombreDelControl}"]`;

  const guardar = async (cambio: Cambio) => {
    setOcupado(true);
    onGuardando?.(true);
    setFallo(null);
    setHecho(null);
    try {
      await cambio.hacer();
      if (cambio.cierraPanel) setAbierto(null);
      setHecho(cambio.hecho);
      enfocarDespues(cambio.despues);
    } catch (err) {
      setFallo({
        lugar: cambio.lugar,
        texto: err instanceof Error ? err.message : 'No se pudo guardar el cambio en el catálogo.',
      });
      // The control was disabled while saving: the focus goes back to it.
      enfocarDespues(cambio.siFalla);
    } finally {
      setOcupado(false);
      onGuardando?.(false);
    }
  };

  const abrir = (siguiente: Abierto, nombreActual: string) => {
    setAbierto(siguiente);
    setNombre(nombreActual);
    setFallo(null);
    setHecho(null);
    enfocarDespues(control(siguiente.id, siguiente.panel === 'renombrar' ? 'nombre' : 'confirmar'));
  };

  const cerrarPanel = (actual: Abierto) => {
    setAbierto(null);
    setFallo(null);
    enfocarDespues(control(actual.id, actual.panel));
  };

  // Escape closes the open panel, not the whole dialog; while saving, it waits.
  const alTeclearEnPanel = (actual: Abierto) => (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    e.stopPropagation();
    if (!ocupado) cerrarPanel(actual);
  };

  const cambiarLiderazgo = (e: ElementoEnPantalla, desdePanel: boolean) =>
    guardar({
      hacer: () => editor.cambiar(e.id, { liderazgo: !e.liderazgo }),
      hecho: e.liderazgo
        ? `«${e.nombre}» ya no es de liderazgo.`
        : `«${e.nombre}» ahora es de liderazgo.`,
      despues: control(e.id, 'liderazgo'),
      siFalla: control(e.id, desdePanel ? 'confirmar' : 'liderazgo'),
      lugar: e.id,
      cierraPanel: desdePanel,
    });

  const mover = (e: ElementoEnPantalla, i: number, paso: -1 | 1) => {
    const lugar = i + paso;
    // At either end, the button that is left takes the focus.
    const llegaAlBorde = lugar === 0 || lugar === elementos.length - 1;
    const boton = paso === -1 ? 'subir' : 'bajar';
    const otro = paso === -1 ? 'bajar' : 'subir';
    return guardar({
      hacer: () => editor.mover(e.id, paso),
      hecho: `«${e.nombre}» ${paso === -1 ? 'subió' : 'bajó'} al lugar ${lugar + 1}.`,
      despues: control(e.id, llegaAlBorde ? otro : boton),
      siFalla: control(e.id, boton),
      lugar: e.id,
      cierraPanel: false,
    });
  };

  const crear = (ev: FormEvent) => {
    ev.preventDefault();
    const invalido = validarNombreDeCatalogo(elemento, elementos, nuevoNombre);
    if (invalido) {
      setFallo({ lugar: NUEVO, texto: invalido });
      enfocarDespues(campoNuevo);
      return;
    }
    const limpio = nuevoNombre.trim();
    void guardar({
      hacer: async () => {
        await editor.crear(limpio, nuevoLiderazgo);
        setNuevoNombre('');
        setNuevoLiderazgo(false);
      },
      hecho: `«${limpio}» se agregó al final del catálogo.`,
      despues: campoNuevo,
      siFalla: campoNuevo,
      lugar: NUEVO,
      cierraPanel: false,
    });
  };

  const fallaEn = (lugar: string) => (fallo?.lugar === lugar ? fallo.texto : null);
  const errorDelNuevo = fallaEn(NUEVO);

  return (
    <div className="org-catalogo" ref={raizRef}>
      <ul className="org-catalogo-lista" aria-label={titulo}>
        {elementos.map((e, i) => {
          const usado = uso(e.id);
          const panel = abierto?.id === e.id ? abierto : null;
          const error = fallaEn(e.id);
          const errorId = `${id}-${e.id}-error`;
          return (
            <li key={e.id} className="org-catalogo-fila" data-elemento={e.id}>
              <div className="org-catalogo-dato">
                <span className="org-catalogo-nombre">{e.nombre}</span>
                {!e.activo && <span className="org-catalogo-estado">Desactivado</span>}
                {liderazgo && e.liderazgo && (
                  <span className="org-catalogo-marca">De liderazgo</span>
                )}
                {usado && <span className="org-catalogo-uso">{usado}</span>}
              </div>

              <div
                className="org-catalogo-acciones"
                role="group"
                aria-label={`Cambiar ${e.nombre}`}
              >
                <button
                  type="button"
                  className="org-catalogo-icono"
                  data-control="subir"
                  aria-label={`Subir ${e.nombre}`}
                  disabled={ocupado || i === 0}
                  onClick={() => void mover(e, i, -1)}
                >
                  <ArrowUp size={16} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="org-catalogo-icono"
                  data-control="bajar"
                  aria-label={`Bajar ${e.nombre}`}
                  disabled={ocupado || i === elementos.length - 1}
                  onClick={() => void mover(e, i, 1)}
                >
                  <ArrowDown size={16} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="btn btn-outline"
                  data-control="renombrar"
                  aria-label={`Renombrar ${e.nombre}`}
                  aria-expanded={panel?.panel === 'renombrar'}
                  disabled={ocupado}
                  onClick={() => abrir({ id: e.id, panel: 'renombrar' }, e.nombre)}
                >
                  Renombrar
                </button>
                {liderazgo && (
                  <button
                    type="button"
                    className="btn btn-outline"
                    data-control="liderazgo"
                    aria-label={`${e.liderazgo ? 'Quitar liderazgo a' : 'Marcar de liderazgo a'} ${e.nombre}`}
                    aria-expanded={panel?.panel === 'liderazgo'}
                    disabled={ocupado}
                    onClick={() =>
                      liderazgo.aviso(e) === null
                        ? void cambiarLiderazgo(e, false)
                        : abrir({ id: e.id, panel: 'liderazgo' }, e.nombre)
                    }
                  >
                    {e.liderazgo ? 'Quitar liderazgo' : 'Marcar de liderazgo'}
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-outline"
                  data-control="activo"
                  aria-label={`${e.activo ? 'Desactivar' : 'Reactivar'} ${e.nombre}`}
                  disabled={ocupado}
                  onClick={() =>
                    void guardar({
                      hacer: () => editor.cambiar(e.id, { activo: !e.activo }),
                      hecho: e.activo
                        ? `«${e.nombre}» se desactivó: ya no se ofrece, pero se sigue viendo donde se usa.`
                        : `«${e.nombre}» se reactivó.`,
                      despues: control(e.id, 'activo'),
                      siFalla: control(e.id, 'activo'),
                      lugar: e.id,
                      cierraPanel: false,
                    })
                  }
                >
                  {e.activo ? 'Desactivar' : 'Reactivar'}
                </button>
                {!usado && (
                  <button
                    type="button"
                    className="btn btn-outline"
                    data-control="borrar"
                    aria-label={`Borrar ${e.nombre}`}
                    aria-expanded={panel?.panel === 'borrar'}
                    disabled={ocupado}
                    onClick={() => abrir({ id: e.id, panel: 'borrar' }, e.nombre)}
                  >
                    Borrar
                  </button>
                )}
              </div>

              {panel?.panel === 'renombrar' && (
                <form
                  className="org-catalogo-panel org-modal-form"
                  aria-label={`Renombrar ${e.nombre}`}
                  noValidate
                  onKeyDown={alTeclearEnPanel(panel)}
                  onSubmit={(ev) => {
                    ev.preventDefault();
                    const invalido = validarNombreDeCatalogo(elemento, elementos, nombre, e.id);
                    if (invalido) {
                      setFallo({ lugar: e.id, texto: invalido });
                      enfocarDespues(control(e.id, 'nombre'));
                      return;
                    }
                    const limpio = nombre.trim();
                    void guardar({
                      hacer: () => editor.cambiar(e.id, { nombre: limpio }),
                      hecho: `«${e.nombre}» ahora se llama «${limpio}».`,
                      despues: control(e.id, 'renombrar'),
                      siFalla: control(e.id, 'nombre'),
                      lugar: e.id,
                      cierraPanel: true,
                    });
                  }}
                >
                  <label className="form-label" htmlFor={`${id}-${e.id}-nombre`}>
                    Nuevo nombre
                  </label>
                  <input
                    id={`${id}-${e.id}-nombre`}
                    data-control="nombre"
                    className="app-input"
                    value={nombre}
                    maxLength={NOMBRE_MAXIMO_CATALOGO}
                    aria-invalid={error !== null}
                    aria-describedby={error ? errorId : undefined}
                    disabled={ocupado}
                    onChange={(ev) => setNombre(ev.target.value)}
                  />
                  <div className="org-modal-acciones">
                    <button type="submit" className="btn btn-primary" disabled={ocupado}>
                      {ocupado ? 'Guardando…' : 'Guardar nombre'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-outline"
                      disabled={ocupado}
                      onClick={() => cerrarPanel(panel)}
                    >
                      Cancelar
                    </button>
                  </div>
                </form>
              )}

              {panel && panel.panel !== 'renombrar' && (
                <Confirmacion
                  etiqueta={
                    panel.panel === 'borrar' ? `Borrar ${e.nombre}` : `Liderazgo de ${e.nombre}`
                  }
                  boton={
                    panel.panel === 'borrar'
                      ? `Borrar ${elemento}`
                      : e.liderazgo
                        ? 'Quitar liderazgo'
                        : 'Marcar de liderazgo'
                  }
                  ocupado={ocupado}
                  onTeclear={alTeclearEnPanel(panel)}
                  onConfirmar={() =>
                    panel.panel === 'borrar'
                      ? void guardar({
                          hacer: () => editor.borrar(e.id),
                          hecho: `«${e.nombre}» se borró del catálogo.`,
                          despues: campoNuevo,
                          siFalla: control(e.id, 'confirmar'),
                          lugar: e.id,
                          cierraPanel: true,
                        })
                      : void cambiarLiderazgo(e, true)
                  }
                  onCancelar={() => cerrarPanel(panel)}
                >
                  {panel.panel === 'borrar' ? (
                    <p className="org-modal-nota">
                      «{e.nombre}» se borrará para siempre. Si alguna vez se usó, no se puede
                      borrar: puedes renombrarlo o desactivarlo.
                    </p>
                  ) : (
                    <p className="org-modal-advertencia">{liderazgo?.aviso(e)}</p>
                  )}
                </Confirmacion>
              )}

              {error && (
                <p id={errorId} className="org-modal-error" role="alert">
                  {error}
                </p>
              )}
            </li>
          );
        })}
      </ul>

      <p className="org-catalogo-hecho" role="status">
        {hecho}
      </p>

      <form
        className="org-catalogo-nuevo org-modal-form"
        aria-label={`Agregar ${elemento}`}
        noValidate
        onSubmit={crear}
      >
        <label className="form-label" htmlFor={idNuevo}>
          Nuevo {elemento}
        </label>
        <input
          id={idNuevo}
          className="app-input"
          value={nuevoNombre}
          maxLength={NOMBRE_MAXIMO_CATALOGO}
          aria-invalid={errorDelNuevo !== null}
          aria-describedby={errorDelNuevo ? `${idNuevo}-error` : undefined}
          disabled={ocupado}
          onChange={(ev) => {
            setNuevoNombre(ev.target.value);
            if (errorDelNuevo) setFallo(null);
          }}
        />
        {liderazgo && (
          <label className="org-check">
            <input
              type="checkbox"
              checked={nuevoLiderazgo}
              disabled={ocupado}
              onChange={(ev) => setNuevoLiderazgo(ev.target.checked)}
            />
            De liderazgo
          </label>
        )}
        {/* Always there, so a screen reader hears the warning when it appears. */}
        {liderazgo && (
          <div aria-live="polite">
            {nuevoLiderazgo && <p className="org-modal-advertencia">{liderazgo.avisoAlCrear}</p>}
          </div>
        )}
        {errorDelNuevo && (
          <p id={`${idNuevo}-error`} className="org-modal-error" role="alert">
            {errorDelNuevo}
          </p>
        )}
        <div className="org-modal-acciones">
          <button type="submit" className="btn btn-primary" disabled={ocupado}>
            Agregar
          </button>
        </div>
      </form>
    </div>
  );
}

interface ConfirmacionProps {
  etiqueta: string;
  boton: string;
  ocupado: boolean;
  onTeclear: (e: KeyboardEvent) => void;
  onConfirmar: () => void;
  onCancelar: () => void;
  children: ReactNode;
}

/** A panel under a row that says what will happen, and asks before doing it. */
function Confirmacion({
  etiqueta,
  boton,
  ocupado,
  onTeclear,
  onConfirmar,
  onCancelar,
  children,
}: ConfirmacionProps) {
  return (
    <div className="org-catalogo-panel" role="group" aria-label={etiqueta} onKeyDown={onTeclear}>
      {children}
      <div className="org-modal-acciones">
        <button
          type="button"
          className="btn btn-primary"
          data-control="confirmar"
          disabled={ocupado}
          onClick={onConfirmar}
        >
          {boton}
        </button>
        <button type="button" className="btn btn-outline" disabled={ocupado} onClick={onCancelar}>
          Cancelar
        </button>
      </div>
    </div>
  );
}
