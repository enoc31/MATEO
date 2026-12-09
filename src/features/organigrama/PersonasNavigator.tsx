import React, { useId, useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { CargosDeIglesia, PersonaCargo } from '../../services/cargos';
import { CONDICION_ETIQUETA } from '../../services/condicion';
import type { Organizacion } from '../../services/organizacion';
import { textoCargos } from './cargosTexto';
import { BuscadorDelNavegador } from './OrgNavigator';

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
 * The Personas tab of the navigator (#99): the Personas the Usuario sees, by
 * name, with her Condición and how many Cargos she has. Choosing one
 * highlights her Unidades in the chart, and her card, under the list so the
 * list does not move, names her Cargos, each opening its Unidad.
 */
export const PersonasNavigator: React.FC<PersonasNavigatorProps> = ({
  org,
  cargos,
  elegida,
  onElegir,
  onAbrirUnidad,
}) => {
  const [query, setQuery] = useState('');
  const filas = useRef(new Map<string, HTMLButtonElement>());
  const busquedaRef = useRef<HTMLInputElement>(null);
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
  const anuncio = !persona
    ? ''
    : unidadesResaltadas === 0
      ? `${persona.nombre} no tiene Cargos activos: ninguna Unidad resaltada.`
      : `${persona.nombre}: ${unidadesResaltadas === 1 ? '1 Unidad resaltada' : `${unidadesResaltadas} Unidades resaltadas`} en el organigrama.`;

  /** The card goes away: the focus goes back to her row, or to the search when she is not listed. */
  const cerrarTarjeta = () => {
    const fila = persona ? filas.current.get(persona.id) : undefined;
    (fila ?? busquedaRef.current)?.focus();
    onElegir(null);
  };

  return (
    <>
      <BuscadorDelNavegador
        etiqueta="Buscar Persona"
        valor={query}
        onCambio={setQuery}
        inputRef={busquedaRef}
      />
      {!cargos.datos.leeTodas && (
        <p className="org-empty">Por ahora ves a quienes tienen un Cargo de liderazgo.</p>
      )}
      {encontradas.length > 0 ? (
        <ul className="org-personas" aria-label="Personas">
          {encontradas.map((p) => (
            <li key={p.id}>
              <button
                ref={(boton) => {
                  if (boton) filas.current.set(p.id, boton);
                  else filas.current.delete(p.id);
                }}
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
          {q
            ? 'Ninguna Persona se llama así.'
            : cargos.datos.leeTodas
              ? 'La Iglesia todavía no tiene Personas en su directorio.'
              : 'Nadie tiene un Cargo de liderazgo todavía.'}
        </p>
      )}
      <p className="org-sr" role="status">
        {anuncio}
      </p>
      {persona && (
        <TarjetaDePersona
          org={org}
          cargos={cargos}
          persona={persona}
          onCerrar={cerrarTarjeta}
          onAbrirUnidad={onAbrirUnidad}
        />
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
  const suyos = cargos.cargosDePersona(persona.id);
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
      {suyos.length === 0 ? (
        <p className="org-persona-sin-cargos">Sin Cargos activos.</p>
      ) : (
        <ul aria-label={`Cargos de ${persona.nombre}`}>
          {suyos.map((a) => (
            <li key={a.id}>
              <button
                type="button"
                className="org-persona-cargo"
                onClick={() => onAbrirUnidad(a.unidadId)}
              >
                {cargos.nombreDeCargo(a.cargoId)} en{' '}
                {org.unidad(a.unidadId)?.nombre ?? 'una Unidad'}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
