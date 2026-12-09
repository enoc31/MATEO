import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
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

interface ListaDeCatalogoProps {
  editor: EditorDeCatalogo;
  /** «Tipos de unidad» or «Cargos»: the list's name. */
  titulo: string;
  /** Whether its elements carry the mark of leadership: the Cargos. */
  conLiderazgo: boolean;
  /** Where the screen sees it used, as «En 3 Unidades», or null. In use, it is not deleted. */
  uso: (id: string) => string | null;
  /**
   * What changing its mark of leadership does to those who have it, or null
   * when nobody has it now: then nothing needs a warning.
   */
  avisoDeLiderazgo?: (elemento: ElementoEnPantalla) => string | null;
}

type Accion = { id: string; tipo: 'renombrar' | 'borrar' | 'liderazgo' };

/**
 * One catalog of the Organigrama (#100): its elements in order, each one
 * renamed, moved, deactivated or reactivated, marked of leadership (a Cargo)
 * and, when nothing uses it, deleted; and a new one at the end.
 */
export function ListaDeCatalogo({
  editor,
  titulo,
  conLiderazgo,
  uso,
  avisoDeLiderazgo = () => null,
}: ListaDeCatalogoProps) {
  const { elemento, elementos } = editor;
  const [accion, setAccion] = useState<Accion | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hecho, setHecho] = useState<string | null>(null);
  const [nombre, setNombre] = useState('');
  const [nuevoNombre, setNuevoNombre] = useState('');
  const [nuevoLiderazgo, setNuevoLiderazgo] = useState(false);
  const [errorNuevo, setErrorNuevo] = useState<string | null>(null);
  const raizRef = useRef<HTMLDivElement>(null);
  // Where the focus goes once the screen shows what the Usuario did: a selector.
  const foco = useRef<string | null>(null);
  const id = useId();
  const setFoco = (selector: string) => {
    foco.current = selector;
  };

  useEffect(() => {
    if (!foco.current) return;
    const destino = raizRef.current?.querySelector<HTMLElement>(foco.current);
    if (destino && !destino.hasAttribute('disabled')) {
      foco.current = null;
      destino.focus();
    }
  });

  const ejecutar = async (cambio: () => Promise<void>, texto: string, siguienteFoco: string) => {
    setOcupado(true);
    setError(null);
    setHecho(null);
    try {
      await cambio();
      setAccion(null);
      setHecho(texto);
      setFoco(siguienteFoco);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar el cambio en el catálogo.');
    } finally {
      setOcupado(false);
    }
  };

  const fila = (elementoId: string, control: string) =>
    `[data-elemento="${CSS.escape(elementoId)}"] [data-control="${control}"]`;

  const abrir = (siguiente: Accion, nombreActual: string) => {
    setAccion(siguiente);
    setNombre(nombreActual);
    setError(null);
    setHecho(null);
    setFoco(
      siguiente.tipo === 'renombrar'
        ? fila(siguiente.id, 'nombre')
        : fila(siguiente.id, 'confirmar'),
    );
  };

  const cancelar = (actual: Accion) => {
    setAccion(null);
    setError(null);
    setFoco(fila(actual.id, actual.tipo));
  };

  const crear = (e: FormEvent) => {
    e.preventDefault();
    const invalido = validarNombreDeCatalogo(elemento, elementos, nuevoNombre);
    setErrorNuevo(invalido);
    if (invalido) return;
    const limpio = nuevoNombre.trim();
    void ejecutar(
      async () => {
        await editor.crear(limpio, nuevoLiderazgo);
        setNuevoNombre('');
        setNuevoLiderazgo(false);
      },
      `«${limpio}» se agregó al final del catálogo.`,
      `#${CSS.escape(`${id}-nuevo`)}`,
    );
  };

  return (
    <div className="org-catalogo" ref={raizRef}>
      <ul className="org-catalogo-lista" aria-label={titulo}>
        {elementos.map((e, i) => {
          const usado = uso(e.id);
          const abierta = accion?.id === e.id ? accion : null;
          const errorId = `${id}-${e.id}-error`;
          return (
            <li key={e.id} className="org-catalogo-fila" data-elemento={e.id}>
              <div className="org-catalogo-dato">
                <span className="org-catalogo-nombre">{e.nombre}</span>
                {!e.activo && <span className="org-catalogo-estado">Desactivado</span>}
                {conLiderazgo && e.liderazgo && (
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
                  onClick={() =>
                    void ejecutar(
                      () => editor.mover(e.id, -1),
                      `«${e.nombre}» subió al lugar ${i}.`,
                      fila(e.id, i === 1 ? 'bajar' : 'subir'),
                    )
                  }
                >
                  <ArrowUp size={16} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="org-catalogo-icono"
                  data-control="bajar"
                  aria-label={`Bajar ${e.nombre}`}
                  disabled={ocupado || i === elementos.length - 1}
                  onClick={() =>
                    void ejecutar(
                      () => editor.mover(e.id, 1),
                      `«${e.nombre}» bajó al lugar ${i + 2}.`,
                      fila(e.id, i === elementos.length - 2 ? 'subir' : 'bajar'),
                    )
                  }
                >
                  <ArrowDown size={16} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="btn btn-outline"
                  data-control="renombrar"
                  aria-label={`Renombrar ${e.nombre}`}
                  disabled={ocupado}
                  aria-expanded={abierta?.tipo === 'renombrar'}
                  onClick={() => abrir({ id: e.id, tipo: 'renombrar' }, e.nombre)}
                >
                  Renombrar
                </button>
                {conLiderazgo && (
                  <button
                    type="button"
                    className="btn btn-outline"
                    data-control="liderazgo"
                    aria-label={`${e.liderazgo ? 'Quitar la marca de liderazgo a' : 'Marcar de liderazgo a'} ${e.nombre}`}
                    disabled={ocupado}
                    aria-expanded={abierta?.tipo === 'liderazgo'}
                    onClick={() => {
                      if (avisoDeLiderazgo(e) !== null) {
                        abrir({ id: e.id, tipo: 'liderazgo' }, e.nombre);
                        return;
                      }
                      void ejecutar(
                        () => editor.cambiar(e.id, { liderazgo: !e.liderazgo }),
                        e.liderazgo
                          ? `«${e.nombre}» ya no es de liderazgo.`
                          : `«${e.nombre}» ahora es de liderazgo.`,
                        fila(e.id, 'liderazgo'),
                      );
                    }}
                  >
                    {e.liderazgo ? 'Quitar liderazgo' : 'De liderazgo'}
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-outline"
                  data-control="activo"
                  aria-label={`${e.activo ? 'Desactivar' : 'Reactivar'} ${e.nombre}`}
                  disabled={ocupado}
                  onClick={() =>
                    void ejecutar(
                      () => editor.cambiar(e.id, { activo: !e.activo }),
                      e.activo
                        ? `«${e.nombre}» se desactivó: ya no se ofrece, pero se sigue viendo donde se usa.`
                        : `«${e.nombre}» se reactivó.`,
                      fila(e.id, 'activo'),
                    )
                  }
                >
                  {e.activo ? 'Desactivar' : 'Reactivar'}
                </button>
                {!usado && (
                  <button
                    type="button"
                    className="btn btn-outline org-catalogo-borrar"
                    data-control="borrar"
                    aria-label={`Borrar ${e.nombre}`}
                    disabled={ocupado}
                    aria-expanded={abierta?.tipo === 'borrar'}
                    onClick={() => abrir({ id: e.id, tipo: 'borrar' }, e.nombre)}
                  >
                    Borrar
                  </button>
                )}
              </div>

              {abierta?.tipo === 'renombrar' && (
                <form
                  className="org-catalogo-panel org-modal-form"
                  aria-label={`Renombrar ${e.nombre}`}
                  noValidate
                  onSubmit={(ev) => {
                    ev.preventDefault();
                    const invalido = validarNombreDeCatalogo(elemento, elementos, nombre, e.id);
                    if (invalido) {
                      setError(invalido);
                      return;
                    }
                    const limpio = nombre.trim();
                    void ejecutar(
                      () => editor.cambiar(e.id, { nombre: limpio }),
                      `«${e.nombre}» ahora se llama «${limpio}».`,
                      fila(e.id, 'renombrar'),
                    );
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
                      onClick={() => cancelar(abierta)}
                    >
                      Cancelar
                    </button>
                  </div>
                </form>
              )}

              {abierta && abierta.tipo !== 'renombrar' && (
                <div
                  className="org-catalogo-panel"
                  role="group"
                  aria-label={
                    abierta.tipo === 'borrar' ? `Borrar ${e.nombre}` : `Liderazgo de ${e.nombre}`
                  }
                >
                  {abierta.tipo === 'borrar' ? (
                    <p className="org-modal-nota">
                      «{e.nombre}» se borrará para siempre. Si alguna vez se usó, no se puede
                      borrar: puedes renombrarlo o desactivarlo.
                    </p>
                  ) : (
                    <p className="org-modal-advertencia">{avisoDeLiderazgo(e)}</p>
                  )}
                  <div className="org-modal-acciones">
                    <button
                      type="button"
                      className="btn btn-primary"
                      data-control="confirmar"
                      disabled={ocupado}
                      onClick={() =>
                        abierta.tipo === 'borrar'
                          ? void ejecutar(
                              () => editor.borrar(e.id),
                              `«${e.nombre}» se borró del catálogo.`,
                              `#${CSS.escape(`${id}-nuevo`)}`,
                            )
                          : void ejecutar(
                              () => editor.cambiar(e.id, { liderazgo: !e.liderazgo }),
                              e.liderazgo
                                ? `«${e.nombre}» ya no es de liderazgo.`
                                : `«${e.nombre}» ahora es de liderazgo.`,
                              fila(e.id, 'liderazgo'),
                            )
                      }
                    >
                      {abierta.tipo === 'borrar'
                        ? `Borrar ${elemento}`
                        : e.liderazgo
                          ? 'Quitar la marca'
                          : 'Marcar de liderazgo'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-outline"
                      disabled={ocupado}
                      onClick={() => cancelar(abierta)}
                    >
                      Cancelar
                    </button>
                  </div>
                </div>
              )}

              {abierta && error && (
                <p id={errorId} className="org-modal-error" role="alert">
                  {error}
                </p>
              )}
            </li>
          );
        })}
      </ul>

      {!accion && error && (
        <p className="org-modal-error" role="alert">
          {error}
        </p>
      )}
      <p className="org-catalogo-hecho" role="status">
        {hecho}
      </p>

      <form
        className="org-catalogo-nuevo org-modal-form"
        aria-label={`Agregar ${elemento}`}
        noValidate
        onSubmit={crear}
      >
        <label className="form-label" htmlFor={`${id}-nuevo`}>
          Nuevo {elemento}
        </label>
        <input
          id={`${id}-nuevo`}
          className="app-input"
          value={nuevoNombre}
          maxLength={NOMBRE_MAXIMO_CATALOGO}
          aria-invalid={errorNuevo !== null}
          aria-describedby={errorNuevo ? `${id}-nuevo-error` : undefined}
          disabled={ocupado}
          onChange={(ev) => {
            setNuevoNombre(ev.target.value);
            setErrorNuevo(null);
          }}
        />
        {conLiderazgo && (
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
        {errorNuevo && (
          <p id={`${id}-nuevo-error`} className="org-modal-error">
            {errorNuevo}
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
