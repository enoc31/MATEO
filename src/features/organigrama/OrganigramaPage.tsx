import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ReactFlowProvider } from '@xyflow/react';
import { useAuth } from '../../context/AuthContext';
import { daCargos, type Alcance, type UsuarioDeIglesia } from '../../services/alcance';
import {
  cargosApi,
  conOrganigrama,
  crearCargos,
  sinCargosEnUnidad,
  type ActorCargos,
  type Cargo,
  type CargosDeIglesia,
  type PersonaBuscada,
} from '../../services/cargos';
import { catalogosApi, puedeEditarCatalogos } from '../../services/catalogos';
import { cargarConvencion, type Convencion } from '../../services/convencion';
import {
  crearOrganizacion,
  iglesiaDe,
  organizacionApi,
  puedeEditarEstructura,
  unidadDeLaUrl,
  type ActorArchivo,
  type IglesiaRef,
  type Organizacion,
  type TipoUnidad,
} from '../../services/organizacion';
import type { CatalogosEnPantalla } from './CatalogosDialog';
import type { EditorDeCargos } from './CargosDeUnidad';
import { OrganigramaPorNiveles } from './OrganigramaPorNiveles';
import { OrganigramaView } from './OrganigramaView';
import type { EditorOrganigrama } from './PasoDeUnidad';
import { useEsMovil } from './useEsMovil';

type Carga =
  | { estado: 'cargando' }
  | { estado: 'error'; mensaje: string }
  | {
      estado: 'listo';
      org: Organizacion;
      convencion: Convencion | null;
      avisoConvencion: string | null;
      cargos: CargosDeIglesia | null;
      avisoCargos: string | null;
    };

type LecturaConvencion = Pick<
  Extract<Carga, { estado: 'listo' }>,
  'convencion' | 'avisoConvencion'
>;

/** The Convención is reference data: if it cannot be read, the Organigrama shows without it. */
async function leerConvencion(iglesiaId: string): Promise<LecturaConvencion> {
  try {
    return { convencion: await cargarConvencion(iglesiaId), avisoConvencion: null };
  } catch (err) {
    console.warn('No se pudo cargar la Convención:', err);
    return {
      convencion: null,
      avisoConvencion:
        'No pudimos cargar la Convención de la Iglesia. El Organigrama se muestra sin ella.',
    };
  }
}

type LecturaCargos = Pick<Extract<Carga, { estado: 'listo' }>, 'cargos' | 'avisoCargos'>;

/** Without its Cargos the Organigrama still shows its Unidades, and says so. */
async function leerCargos(
  iglesia: IglesiaRef,
  org: Organizacion,
  lector: UsuarioDeIglesia,
): Promise<LecturaCargos> {
  try {
    return { cargos: await cargosApi.cargar(iglesia, org, lector), avisoCargos: null };
  } catch (err) {
    console.warn('No se pudieron cargar los Cargos:', err);
    return {
      cargos: null,
      avisoCargos:
        'No pudimos cargar los Cargos de la Iglesia. El Organigrama se muestra sin líderes ni Personas.',
    };
  }
}

/**
 * The commands on the Unidades of the Organigrama on screen; each change
 * replaces it. Archiving also ends the Unidad's Cargos.
 */
function crearEditor(
  iglesia: IglesiaRef,
  org: Organizacion,
  actor: ActorArchivo,
  onCambio: (org: Organizacion) => void,
  onCargosTerminados: (unidadId: string) => void,
): EditorOrganigrama {
  const aplicar = async (cambio: Promise<Organizacion>) => {
    const nueva = await cambio;
    onCambio(nueva);
    return nueva;
  };
  return {
    agregarSubunidad: (nueva) =>
      aplicar(organizacionApi.agregarSubunidad(iglesia, org, nueva, actor)),
    renombrar: (unidadId, nombre) =>
      aplicar(organizacionApi.renombrar(iglesia, org, unidadId, nombre, actor)),
    cambiarTipo: (unidadId, tipoId) =>
      aplicar(organizacionApi.cambiarTipo(iglesia, org, unidadId, tipoId, actor)),
    moverUnidad: (unidadId, destinoId) =>
      aplicar(organizacionApi.moverUnidad(iglesia, org, unidadId, destinoId, actor)),
    archivar: async (unidadId) => {
      const archivada = await aplicar(organizacionApi.archivar(iglesia, org, unidadId, actor));
      onCargosTerminados(unidadId);
      return archivada;
    },
  };
}

/** The commands on the Cargos on screen (#96); each change replaces them. */
function crearEditorCargos(
  iglesia: IglesiaRef,
  org: Organizacion,
  cargos: CargosDeIglesia,
  actor: ActorCargos,
  buscarPersonas: (texto: string) => Promise<PersonaBuscada[]>,
  onCambio: (cargos: CargosDeIglesia) => void,
): EditorDeCargos {
  return {
    asignar: async (nueva) => onCambio(await cargosApi.asignar(iglesia, org, cargos, nueva, actor)),
    registrarVisitante: async (nueva) =>
      onCambio(await cargosApi.registrarVisitante(iglesia, org, cargos, nueva, actor)),
    terminar: async (asignacionId) =>
      onCambio(await cargosApi.terminar(iglesia, org, cargos, asignacionId, actor)),
    buscarPersonas,
  };
}

/**
 * The commands on the catalogs on screen (#100). A new catalog replaces the
 * Organigrama's Tipos de unidad or the Cargos', so every Unidad, leader and
 * form shows it at once.
 */
function crearEditorDeCatalogos(
  iglesia: IglesiaRef,
  org: Organizacion,
  cargos: CargosDeIglesia | null,
  actor: ActorCargos,
  onTipos: (tipos: TipoUnidad[]) => void,
  onCargos: (catalogo: Cargo[]) => void,
): CatalogosEnPantalla {
  const { tipos } = catalogosApi;
  const deCargos = catalogosApi.cargos;
  return {
    tipos: {
      elemento: tipos.elemento,
      elementos: org.tipos,
      crear: async (nombre) => onTipos(await tipos.crear(iglesia, org.tipos, { nombre }, actor)),
      cambiar: async (id, { nombre, activo }) =>
        onTipos(await tipos.cambiar(iglesia, org.tipos, id, { nombre, activo }, actor)),
      mover: async (id, paso) => onTipos(await tipos.mover(iglesia, org.tipos, id, paso, actor)),
      borrar: async (id) => onTipos(await tipos.borrar(iglesia, org.tipos, id, actor)),
    },
    cargos: cargos && {
      elemento: deCargos.elemento,
      elementos: cargos.catalogo,
      crear: async (nombre, liderazgo) =>
        onCargos(await deCargos.crear(iglesia, cargos.catalogo, { nombre, liderazgo }, actor)),
      cambiar: async (id, cambio) =>
        onCargos(await deCargos.cambiar(iglesia, cargos.catalogo, id, cambio, actor)),
      mover: async (id, paso) =>
        onCargos(await deCargos.mover(iglesia, cargos.catalogo, id, paso, actor)),
      borrar: async (id) => onCargos(await deCargos.borrar(iglesia, cargos.catalogo, id, actor)),
    },
  };
}

/**
 * «Estructura y Ministerios»: the Iglesia's Organigrama (#91). The Administrador
 * and the Secretario also change its structure from the detail of a Unidad (#93).
 */
interface OrganigramaPageProps {
  /** The address's query: «?unidad=…» opens that Unidad (#99). */
  search?: string;
}

export const OrganigramaPage: React.FC<OrganigramaPageProps> = ({ search = '' }) => {
  const esMovil = useEsMovil();
  const { activeOng, profile } = useAuth();
  const activa = iglesiaDe(activeOng);
  const iglesiaId = activa?.id;
  const iglesiaNombre = activa?.nombre ?? '';
  const [carga, setCarga] = useState<Carga>({ estado: 'cargando' });
  const iglesia = useMemo<IglesiaRef | null>(
    () => (iglesiaId ? { id: iglesiaId, nombre: iglesiaNombre } : null),
    [iglesiaId, iglesiaNombre],
  );
  // The roles as a value, so a new profile object with the same roles reads nothing again.
  const rolesClave = (profile?.roles ?? []).join(',');
  const usuarioId = profile?.id ?? '';
  const lector = useMemo<UsuarioDeIglesia>(
    () => ({ id: usuarioId, roles: rolesClave ? rolesClave.split(',') : [] }),
    [usuarioId, rolesClave],
  );

  const cargar = useCallback(async () => {
    if (!iglesia) return;
    setCarga({ estado: 'cargando' });
    try {
      // The Alcance is worked out on the Organigrama, so the Cargos wait for it.
      const leyendoOrg = organizacionApi.cargar(iglesia);
      const [org, lectura, lecturaCargos] = await Promise.all([
        leyendoOrg,
        leerConvencion(iglesia.id),
        leyendoOrg.then((organigrama) => leerCargos(iglesia, organigrama, lector)),
      ]);
      setCarga({ estado: 'listo', org, ...lectura, ...lecturaCargos });
    } catch (err) {
      setCarga({
        estado: 'error',
        mensaje: err instanceof Error ? err.message : 'No se pudo cargar el Organigrama.',
      });
    }
  }, [iglesia, lector]);

  const cargarHistorial = useCallback(
    (unidadId: string, alcance: Alcance) =>
      iglesia
        ? cargosApi.historial(iglesia, unidadId, alcance)
        : Promise.reject(new Error('El Organigrama está disponible para las Iglesias.')),
    [iglesia],
  );

  // Stable, so the search of the form does not start again on every render.
  const buscarPersonas = useCallback(
    (texto: string) =>
      iglesia ? cargosApi.buscarPersonas(iglesia, texto) : Promise.resolve<PersonaBuscada[]>([]),
    [iglesia],
  );

  useEffect(() => {
    void cargar();
  }, [cargar]);

  if (!iglesia) {
    return (
      <div className="card org-state">
        <h2>Estructura y Ministerios</h2>
        <p>El Organigrama está disponible para las Iglesias.</p>
      </div>
    );
  }

  if (carga.estado === 'cargando') {
    return (
      <div className="org-state" role="status">
        Cargando el Organigrama…
      </div>
    );
  }

  if (carga.estado === 'error') {
    return (
      <div className="org-state org-state--error" role="alert">
        <p>{carga.mensaje}</p>
        <button type="button" className="btn btn-primary" onClick={() => void cargar()}>
          Reintentar
        </button>
      </div>
    );
  }

  const actor = profile && {
    id: profile.id,
    nombre: profile.nombre_completo,
    roles: profile.roles,
  };
  const editor =
    actor && puedeEditarEstructura(actor)
      ? crearEditor(
          iglesia,
          carga.org,
          actor,
          // The Alcance follows the Organigrama: a new sub-Unidad is in it at once.
          (org) =>
            setCarga((antes) =>
              antes.estado === 'listo'
                ? { ...antes, org, cargos: antes.cargos && conOrganigrama(antes.cargos, org) }
                : antes,
            ),
          // Its Cargos ended with it: they leave the screen, as after ending one.
          (unidadId) =>
            setCarga((antes) =>
              antes.estado === 'listo' && antes.cargos
                ? { ...antes, cargos: sinCargosEnUnidad(antes.cargos, unidadId) }
                : antes,
            ),
        )
      : null;

  const { cargos } = carga;
  const editorCargos =
    actor && cargos && daCargos(actor)
      ? crearEditorCargos(iglesia, carga.org, cargos, actor, buscarPersonas, (nuevos) =>
          setCarga((antes) => (antes.estado === 'listo' ? { ...antes, cargos: nuevos } : antes)),
        )
      : null;

  const catalogos =
    actor && puedeEditarCatalogos(actor)
      ? crearEditorDeCatalogos(
          iglesia,
          carga.org,
          cargos,
          actor,
          (tipos) =>
            setCarga((antes) =>
              antes.estado === 'listo'
                ? { ...antes, org: crearOrganizacion(antes.org.unidades, tipos) }
                : antes,
            ),
          (catalogo) =>
            setCarga((antes) =>
              antes.estado === 'listo' && antes.cargos
                ? { ...antes, cargos: crearCargos({ ...antes.cargos.datos, catalogo }) }
                : antes,
            ),
        )
      : null;

  const pantalla = {
    org: carga.org,
    convencion: carga.convencion,
    cargos: cargos && { datos: cargos, historial: cargarHistorial, editor: editorCargos },
    avisos: [carga.avisoConvencion, carga.avisoCargos],
    editor,
    catalogos,
  };
  if (esMovil) return <OrganigramaPorNiveles {...pantalla} search={search} />;
  return (
    <ReactFlowProvider>
      <OrganigramaView {...pantalla} unidadInicial={unidadDeLaUrl(search)} />
    </ReactFlowProvider>
  );
};
