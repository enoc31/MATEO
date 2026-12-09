import React, { useCallback, useEffect, useState } from 'react';
import { ReactFlowProvider } from '@xyflow/react';
import { useAuth } from '../../context/AuthContext';
import { organizacionApi, type Organizacion } from '../../services/organizacion';
import { OrganigramaView } from './OrganigramaView';

type Carga =
  | { estado: 'cargando' }
  | { estado: 'error'; mensaje: string }
  | { estado: 'listo'; org: Organizacion };

/** «Estructura y Ministerios»: the Iglesia's Organigrama, read only for now (#91). */
export const OrganigramaPage: React.FC = () => {
  const { activeOng } = useAuth();
  const iglesiaId = activeOng?.tipo_organizacion === 'ekklesia' ? activeOng.id : undefined;
  const iglesiaNombre = activeOng?.nombre ?? '';
  const [carga, setCarga] = useState<Carga>({ estado: 'cargando' });

  const cargar = useCallback(async () => {
    if (!iglesiaId) return;
    setCarga({ estado: 'cargando' });
    try {
      const org = await organizacionApi.cargar({ id: iglesiaId, nombre: iglesiaNombre });
      setCarga({ estado: 'listo', org });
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

  return (
    <ReactFlowProvider>
      <OrganigramaView org={carga.org} />
    </ReactFlowProvider>
  );
};
