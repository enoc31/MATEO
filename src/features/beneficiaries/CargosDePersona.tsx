import React from 'react';
import { urlDeUnidad } from '../../services/organizacion';
import type { CargosDelDirectorio } from './useCargosDelDirectorio';
import './CargosDePersona.css';

/**
 * The active Cargos of a Persona in the directory (#99), read only: each one
 * opens the Organigrama on its Unidad. Nothing outside an Iglesia.
 */
export const CargosDePersona: React.FC<{
  cargos: CargosDelDirectorio | null;
  personaId: string;
  nombre: string;
}> = ({ cargos, personaId, nombre }) => {
  if (cargos === null) return null;
  if (cargos.estado === 'cargando') {
    return <span className="cargos-persona-nota">Cargando Cargos…</span>;
  }
  if (cargos.estado === 'error') {
    return <span className="cargos-persona-nota">Cargos no disponibles</span>;
  }
  const suyos = cargos.porPersona.get(personaId) ?? [];
  if (suyos.length === 0) {
    // A Usuario who reads the Cargos de liderazgo only cannot tell that she has none.
    return (
      <span className="cargos-persona-nota">
        {cargos.soloLiderazgo ? 'Sin Cargos de liderazgo' : 'Sin Cargos'}
      </span>
    );
  }
  return (
    <ul className="cargos-persona" aria-label={`Cargos de ${nombre}`}>
      {suyos.map((c) => (
        <li key={c.id}>
          <a className="cargos-persona-enlace" href={urlDeUnidad(c.unidadId)}>
            {c.cargo} en {c.unidad}
          </a>
        </li>
      ))}
    </ul>
  );
};
