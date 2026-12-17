import React, { useId, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronRight, Search } from 'lucide-react';
import type { CargosDeIglesia } from '../../services/cargos';
import type { Organizacion, Unidad } from '../../services/organizacion';
import { AvataresDeLideres } from './Avatares';
import { resumenCargos, textoPersonas } from './cargosTexto';
import { tipoMeta, unidadLabel } from './chartUi';

/** The leaders' avatars a row of the navigator shows. */
const AVATARES_EN_FILA = 3;

interface UnidadesNavigatorProps {
  org: Organizacion;
  /** The Cargos of the Iglesia (#96); null when they could not be read. */
  cargos: CargosDeIglesia | null;
  expanded: ReadonlySet<string>;
  showArchived: boolean;
  focusUnit: string | null;
  onToggle: (unidadId: string) => void;
  onSelect: (unidadId: string) => void;
}

/**
 * Left navigator of the Organigrama: the tree of Unidades with a search box.
 * It shares with the chart which branches are expanded.
 */
export const UnidadesNavigator: React.FC<UnidadesNavigatorProps> = ({
  org,
  cargos,
  expanded,
  showArchived,
  focusUnit,
  onToggle,
  onSelect,
}) => {
  const [query, setQuery] = useState('');
  const resumenId = useId();
  /** « · 4 Personas», when the Usuario sees them. */
  const personasDe = (unidadId: string) => {
    const cuantas = cargos?.personasConCargo(unidadId);
    return cuantas === undefined || cuantas === null ? '' : ` · ${textoPersonas(cuantas)}`;
  };
  const q = query.trim().toLocaleLowerCase('es');
  // While searching, every match shows its path, so branches cannot be folded.
  const searching = q.length > 0;

  const matches = (u: Unidad): boolean =>
    !q ||
    u.nombre.toLocaleLowerCase('es').includes(q) ||
    org.hijos(u.id, showArchived).some(matches);

  const renderRow = (u: Unidad, depth: number): ReactNode => {
    if (!matches(u)) return null;
    const kids = org.hijos(u.id, showArchived);
    const open = searching || expanded.has(u.id);
    const selected = u.id === focusUnit;
    return (
      <li key={u.id}>
        <div
          className={`org-row ${selected ? 'is-selected' : ''} ${u.archivada ? 'is-archived' : ''}`}
          style={{ paddingLeft: 4 + depth * 16 }}
        >
          {kids.length > 0 && !searching ? (
            <button
              type="button"
              className="org-row-chev"
              aria-label={open ? `Contraer ${u.nombre}` : `Expandir ${u.nombre}`}
              aria-expanded={open}
              onClick={() => onToggle(u.id)}
            >
              {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
            </button>
          ) : (
            <span className="org-row-chev-spacer" aria-hidden="true" />
          )}
          <button
            type="button"
            className="org-row-main"
            aria-label={unidadLabel(u.nombre, org.tipoNombre(u), u.archivada)}
            aria-describedby={cargos ? `${resumenId}-${u.id}` : undefined}
            aria-current={selected ? 'true' : undefined}
            onClick={() => onSelect(u.id)}
          >
            <span className="org-row-name">{u.nombre}</span>
            <span className="org-row-meta">
              {tipoMeta(org.tipoNombre(u), u.archivada)}
              {personasDe(u.id)}
            </span>
            {cargos && (
              <span id={`${resumenId}-${u.id}`} className="org-sr">
                {resumenCargos(cargos, u.id)}
              </span>
            )}
          </button>
          {cargos && (
            <AvataresDeLideres cargos={cargos} unidadId={u.id} maximo={AVATARES_EN_FILA} />
          )}
        </div>
        {open && kids.length > 0 && <ul>{kids.map((k) => renderRow(k, depth + 1))}</ul>}
      </li>
    );
  };

  const tree = renderRow(org.raiz, 0);

  return (
    <aside className="org-side card" aria-label="Navegador del Organigrama">
      <div className="org-tabs" role="tablist" aria-label="Navegador">
        <button
          type="button"
          role="tab"
          id="org-tab-unidades"
          aria-selected="true"
          aria-controls="org-pane-unidades"
          className="is-on"
        >
          Unidades
        </button>
      </div>
      <div
        className="org-pane"
        role="tabpanel"
        id="org-pane-unidades"
        aria-labelledby="org-tab-unidades"
      >
        <div className="org-search">
          <Search size={16} aria-hidden="true" />
          <input
            type="search"
            placeholder="Buscar Unidad…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Buscar Unidad"
          />
        </div>
        {tree ? (
          <ul className="org-tree">{tree}</ul>
        ) : (
          <p className="org-empty">Ninguna Unidad se llama así.</p>
        )}
      </div>
    </aside>
  );
};
