import React, { useCallback, useEffect, useState } from 'react';
import { ReactFlowProvider } from '@xyflow/react';
import { useAuth } from '../../context/AuthContext';
import { cargarConvencion, type Convencion } from '../../services/convencion';
import {
  organizacionApi,
  puedeEditarEstructura,
  type ActorOrganizacion,
  type IglesiaRef,
  type Organizacion,
} from '../../services/organizacion';
import { OrganigramaView } from './OrganigramaView';
import type { EditorOrganigrama } from './UnidadDetalle';

type Carga =
  | { estado: 'cargando' }
  | { estado: 'error'; mensaje: string }
  | {
      estado: 'listo';
      org: Organizacion;
      convencion: Convencion | null;
      avisoConvencion: string | null;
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

/** The commands on the Unidades of the Organigrama on screen; each change replaces it. */
function crearEditor(
  iglesia: IglesiaRef,
  org: Organizacion,
  actor: ActorOrganizacion,
  onCambio: (org: Organizacion) => void,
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
  };
}

/**
 * «Estructura y Ministerios»: the Iglesia's Organigrama (#91). The Administrador
 * and the Secretario also change its structure from the detail of a Unidad (#93).
 */
export const OrganigramaPage: React.FC = () => {
  const { activeOng, profile } = useAuth();
  const iglesiaId = activeOng?.tipo_organizacion === 'ekklesia' ? activeOng.id : undefined;
  const iglesiaNombre = activeOng?.nombre ?? '';
  const [carga, setCarga] = useState<Carga>({ estado: 'cargando' });

  const cargar = useCallback(async () => {
    if (!iglesiaId) return;
    setCarga({ estado: 'cargando' });
    try {
      const [org, lectura] = await Promise.all([
        organizacionApi.cargar({ id: iglesiaId, nombre: iglesiaNombre }),
        leerConvencion(iglesiaId),
      ]);
      setCarga({ estado: 'listo', org, ...lectura });
    } catch (err) {
      setCarga({
        estado: 'error',
        mensaje: err instanceof Error ? err.message : 'No se pudo cargar el Organigrama.',
      });
    }
  }, [iglesiaId, iglesiaNombre]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  if (!iglesiaId) {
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

  const editor =
    profile && puedeEditarEstructura(profile)
      ? crearEditor({ id: iglesiaId, nombre: iglesiaNombre }, carga.org, profile, (org) =>
          setCarga({ ...carga, org }),
        )
      : null;

  return (
    <ReactFlowProvider>
      <OrganigramaView
        org={carga.org}
        convencion={carga.convencion}
        avisoConvencion={carga.avisoConvencion}
        editor={editor}
      />
    </ReactFlowProvider>
  );
};
