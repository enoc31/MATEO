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
  | { estado: 'listo'; org: Organizacion; convencion: Convencion | null };

/** The structure commands on the Organigrama on screen; each change replaces it. */
function crearEditor(
  iglesia: IglesiaRef,
  org: Organizacion,
  actor: ActorOrganizacion,
  onCambio: (org: Organizacion) => void,
): EditorOrganigrama {
  return {
    agregarSubunidad: async (nueva) =>
      onCambio(await organizacionApi.agregarSubunidad(iglesia, org, nueva, actor)),
    renombrar: async (unidadId, nombre) =>
      onCambio(await organizacionApi.renombrar(iglesia, org, unidadId, nombre, actor)),
    cambiarTipo: async (unidadId, tipoId) =>
      onCambio(await organizacionApi.cambiarTipo(iglesia, org, unidadId, tipoId, actor)),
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
      const [org, convencion] = await Promise.all([
        organizacionApi.cargar({ id: iglesiaId, nombre: iglesiaNombre }),
        cargarConvencion(iglesiaId),
      ]);
      setCarga({ estado: 'listo', org, convencion });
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
          setCarga({ estado: 'listo', org, convencion: carga.convencion }),
        )
      : null;

  return (
    <ReactFlowProvider>
      <OrganigramaView org={carga.org} convencion={carga.convencion} editor={editor} />
    </ReactFlowProvider>
  );
};
