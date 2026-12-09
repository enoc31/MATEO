import React, { useId, useState } from 'react';
import { Search, X } from 'lucide-react';
import type { CargosDeIglesia, PersonaCargo } from '../../services/cargos';
import { CONDICION_ETIQUETA } from '../../services/condicion';
import type { Organizacion } from '../../services/organizacion';
import { textoCargos } from './cargosTexto';

interface PersonasNavigatorProps {
  org: Organizacion;
  /** The Cargos of the Iglesia (#96); null when they could not be read. */
  cargos: CargosDeIglesia | null;
  /** The Persona whose Unidades the chart highlights, or null. */
  elegida: string | null;
  onElegir: (personaId: string | null) => void;
  /** Opens the detail of a Unidad, framed in the chart. */
  onAbrirUnidad: (unidadId: string) => void;
}

/**
 * The Personas tab of the navigator (#99): who serves, by name, with her
 * Condición and how many Cargos she has. Choosing one highlights her Unidades
 * in the chart, and her card lists her Cargos, each opening its Unidad.
 */
export const PersonasNavigator: React.FC<PersonasNavigatorProps> = ({
  org,
  cargos,
  elegida,
  onElegir,
  onAbrirUnidad,
}) => {
  const [query, setQuery] = useState('');
  if (!cargos) {
    return <p className="org-empty">Sin los Cargos no se puede ver quién sirve en cada Unidad.</p>;
  }

  const personas = cargos.personasVisibles();
  const q = query.trim().toLocaleLowerCase('es');
  const encontradas = q
    ? personas.filter((p) => p.nombre.toLocaleLowerCase('es').includes(q))
    : personas;
  const persona = personas.find((p) => p.id === elegida);
  const unidadesResaltadas = persona ? cargos.cargosDePersona(persona.id).length : 0;

  return (
    <>
      {persona && (
        <TarjetaDePersona
          org={org}
          cargos={cargos}
          persona={persona}
          onCerrar={() => onElegir(null)}
          onAbrirUnidad={onAbrirUnidad}
        />
      )}
      <p className="org-sr" role="status">
        {persona
          ? `${persona.nombre}: ${unidadesResaltadas === 1 ? '1 Unidad resaltada' : `${unidadesResaltadas} Unidades resaltadas`} en el organigrama.`
          : ''}
      </p>
      <div className="org-search">
        <Search size={16} aria-hidden="true" />
        <input
          type="search"
          placeholder="Buscar Persona…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Buscar Persona"
        />
      </div>
      {!cargos.datos.leeTodas && (
        <p className="org-empty">Por ahora ves a quienes tienen un Cargo de liderazgo.</p>
      )}
      {encontradas.length > 0 ? (
        <ul className="org-personas" aria-label="Personas que sirven">
          {encontradas.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                className={`org-persona ${p.id === elegida ? 'is-selected' : ''}`}
                aria-pressed={p.id === elegida}
                onClick={() => onElegir(p.id === elegida ? null : p.id)}
              >
                <span className="org-persona-nombre">{p.nombre}</span>
                <span className="org-persona-meta">
                  <span className="org-condicion">{CONDICION_ETIQUETA[p.condicion]}</span>
                  {textoCargos(cargos.cargosDePersona(p.id).length)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="org-empty">
          {q ? 'Ninguna Persona se llama así.' : 'Nadie tiene un Cargo activo todavía.'}
        </p>
      )}
    </>
  );
};

/** The Persona chosen: her Condición and her Cargos, each a link to its Unidad. */
function TarjetaDePersona({
  org,
  cargos,
  persona,
  onCerrar,
  onAbrirUnidad,
}: {
  org: Organizacion;
  cargos: CargosDeIglesia;
  persona: PersonaCargo;
  onCerrar: () => void;
  onAbrirUnidad: (unidadId: string) => void;
}) {
  const tituloId = useId();
  return (
    <section className="org-persona-tarjeta" aria-labelledby={tituloId}>
      <div className="org-persona-tarjeta-cabeza">
        <h2 id={tituloId}>{persona.nombre}</h2>
        <button
          type="button"
          className="org-persona-cerrar"
          aria-label={`Dejar de resaltar a ${persona.nombre}`}
          title="Dejar de resaltar"
          onClick={onCerrar}
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      <span className="org-condicion">{CONDICION_ETIQUETA[persona.condicion]}</span>
      <ul aria-label={`Cargos de ${persona.nombre}`}>
        {cargos.cargosDePersona(persona.id).map((a) => (
          <li key={a.id}>
            <button
              type="button"
              className="org-modal-enlace"
              onClick={() => onAbrirUnidad(a.unidadId)}
            >
              {cargos.nombreDeCargo(a.cargoId)} en {org.unidad(a.unidadId)?.nombre ?? 'una Unidad'}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
