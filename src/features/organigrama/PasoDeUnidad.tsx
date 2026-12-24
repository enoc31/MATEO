import { useEffect, useRef, useState } from 'react';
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
import type { Accion } from './accionesDeUnidad';
import type { CargosEnPantalla } from './CargosDeUnidad';
import { FormArchivar } from './FormArchivar';
import { FormCargo, FormTerminarCargo } from './FormCargo';
import { PasoFormulario, type SalidaDelPaso } from './PasoFormulario';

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

/** A step on a Unidad: one of its actions, or ending one of its Cargos. */
export type Paso = { accion: Accion } | { accion: 'terminar'; asignacionId: string };

interface PasoDeUnidadProps extends SalidaDelPaso {
  paso: Paso;
  org: Organizacion;
  unidad: Unidad;
  editor: EditorOrganigrama | null;
  cargos: CargosEnPantalla | null;
  /** Archived: what to say, and the Organigrama without it. */
  onArchivada: (aviso: string, archivada: Organizacion) => void;
  /** Opens another Unidad: the active sub-Unidades that block archiving. */
  onAbrir: (unidadId: string) => void;
}

/** The form of a step, the same in the detail of a Unidad and in the mobile sheet (#106). */
export function PasoDeUnidad({
  paso,
  org,
  unidad,
  editor,
  cargos,
  onArchivada,
  onAbrir,
  ...salida
}: PasoDeUnidadProps) {
  if (paso.accion === 'cargo' || paso.accion === 'terminar') {
    if (!cargos?.editor) return null;
    const comunes = { datos: cargos.datos, editor: cargos.editor, unidad, ...salida };
    return paso.accion === 'terminar' ? (
      <FormTerminarCargo {...comunes} asignacionId={paso.asignacionId} />
    ) : (
      <FormCargo {...comunes} org={org} />
    );
  }
  if (!editor) return null;
  const comunes = { editor, org, unidad, ...salida };
  switch (paso.accion) {
    case 'agregar':
      return <FormSubunidad {...comunes} />;
    case 'renombrar':
      return <FormNombre {...comunes} />;
    case 'tipo':
      return <FormTipo {...comunes} />;
    case 'mover':
      return <FormMover {...comunes} />;
    case 'archivar':
      return (
        <FormArchivar
          onCancelar={salida.onCancelar}
          onGuardando={salida.onGuardando}
          onArchivada={onArchivada}
          org={org}
          unidad={unidad}
          cargos={cargos?.datos ?? null}
          archivar={editor.archivar}
          onAbrir={onAbrir}
        />
      );
  }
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
  org: Organizacion;
  unidad: Unidad;
}

function FormSubunidad({
  org,
  unidad: padre,
  editor,
  onListo,
  onCancelar,
  onGuardando,
}: PasoProps) {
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

function FormNombre({ unidad, editor, onListo, onCancelar, onGuardando }: PasoProps) {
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

function FormTipo({ org, unidad, editor, onListo, onCancelar, onGuardando }: PasoProps) {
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

/** How a destination reads in the list: its path below the root, or the root's name. */
function rutaDeDestino(org: Organizacion, destino: Unidad): string {
  if (destino.parentId === null) return destino.nombre;
  return org
    .ruta(destino.id)
    .slice(1)
    .map((u) => u.nombre)
    .join(' › ');
}

function FormMover({ org, unidad, editor, onListo, onCancelar, onGuardando }: PasoProps) {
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
