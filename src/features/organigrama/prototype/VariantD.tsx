'use client';

// PROTOTYPE — Variant D · "Menú + organigrama" (user's pick after round 1: B plus A's tree).
// Left: a navigator with two tabs, Unidades (collapsible tree) and Personas (who serves where).
// Right: the visual box-and-line chart from B. Both sides share one expanded/collapsed state:
// picking a Unidad in the tree opens its path in the chart and centres it; picking a Persona
// highlights every Unidad where they hold an active Cargo. Clicking a box opens B's modal.

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronRight, Maximize2, Minus, Plus, Search } from 'lucide-react';
import { useOrg, type Unidad } from './orgStore';
import { Avatar, AvatarStack, CondicionBadge, ConvencionNote, NoAlcanceNotice } from './shared';
import { UnidadModal, type Step } from './VariantB';

export const name = 'Menú + organigrama';

type Tab = 'unidades' | 'personas';

export function VariantD() {
  const org = useOrg();
  const roots = org.raicesAlcance;
  const [tab, setTab] = useState<Tab>('unidades');
  const [expanded, setExpanded] = useState<Set<string>>(new Set(['u-root', 'u-jov']));
  const [showArchived, setShowArchived] = useState(false);
  const [zoom, setZoom] = useState(0.85);
  const [query, setQuery] = useState('');
  const [personaQuery, setPersonaQuery] = useState('');
  const [focusUnit, setFocusUnit] = useState<string | null>(null);
  const [focusPersona, setFocusPersona] = useState<string | null>(null);
  const [scrollTarget, setScrollTarget] = useState<{ id: string; n: number } | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [step, setStep] = useState<Step>('detail');
  const canvasRef = useRef<HTMLDivElement>(null);
  // Decision (round 2): everyone sees the whole structure; people and editing stay
  // limited to the Alcance. So the tree and chart always start at the Iglesia root.
  const treeRoots = ['u-root'];
  const firstAlcance = roots[0];

  // Centre the chart when the viewer changes: on the root for Administración,
  // on the Líder's own Unidad for a Líder.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const box =
      org.viewAs === 'lider' && firstAlcance
        ? canvas.querySelector<HTMLElement>(`[data-unidad="${firstAlcance}"]`)
        : null;
    if (box) centerOn(canvas, box, 'auto');
    else canvas.scrollLeft = (canvas.scrollWidth - canvas.clientWidth) / 2;
  }, [org.viewAs, firstAlcance]);

  // After revealing a Unidad, scroll its box into the middle of the canvas.
  useEffect(() => {
    if (!scrollTarget) return;
    const canvas = canvasRef.current;
    const box = canvas?.querySelector<HTMLElement>(`[data-unidad="${scrollTarget.id}"]`);
    if (canvas && box) centerOn(canvas, box, 'smooth');
  }, [scrollTarget]);

  if (roots.length === 0) {
    return (
      <div className="orgD">
        <NoAlcanceNotice />
      </div>
    );
  }

  const reveal = (ids: string[]) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      for (const id of ids) for (const a of org.ruta(id).slice(0, -1)) next.add(a.id);
      return next;
    });
    if (ids.length > 0) setScrollTarget((prev) => ({ id: ids[0], n: (prev?.n ?? 0) + 1 }));
  };

  const selectUnit = (id: string) => {
    setFocusUnit(id);
    setFocusPersona(null);
    reveal([id]);
  };

  const cargosDe = (personaId: string) =>
    org.state.asignaciones.filter(
      (a) => a.personaId === personaId && a.hasta === null && org.alcance.has(a.unidadId),
    );

  const selectPersona = (id: string) => {
    setFocusPersona(id);
    setFocusUnit(null);
    reveal(cargosDe(id).map((a) => a.unidadId));
  };

  const toggle = (id: string) =>
    setExpanded((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const openModal = (id: string) => {
    setOpenId(id);
    setStep('detail');
  };

  // Unidad id -> Cargo name, for the highlighted Persona.
  const personaCargos = new Map(
    focusPersona
      ? cargosDe(focusPersona).map((a) => [a.unidadId, org.cargo(a.cargoId).nombre] as const)
      : [],
  );

  /* ---------- left: Unidades tree ---------- */
  const q = query.trim().toLowerCase();
  const matches = (u: Unidad): boolean =>
    !q ||
    u.nombre.toLowerCase().includes(q) ||
    org.hijos(u.id, showArchived).some((h) => matches(h));

  const renderRow = (u: Unidad, depth: number): ReactNode => {
    if (!matches(u)) return null;
    const kids = org.hijos(u.id, showArchived);
    const open = expanded.has(u.id) || q.length > 0;
    const lideres = org.lideres(u.id).map((a) => a.personaId);
    return (
      <li key={u.id}>
        <div
          className={`orgA-row ${u.id === focusUnit ? 'is-selected' : ''} ${u.archivada ? 'is-archived' : ''} ${personaCargos.has(u.id) ? 'is-person' : ''} ${org.alcance.has(u.id) ? '' : 'is-outside'}`}
          style={{ paddingLeft: 4 + depth * 16 }}
        >
          {kids.length > 0 ? (
            <button
              type="button"
              className="orgA-chev"
              aria-label={open ? 'Contraer' : 'Expandir'}
              aria-expanded={open}
              onClick={() => toggle(u.id)}
            >
              {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
            </button>
          ) : (
            <span className="orgA-chev-spacer" />
          )}
          <button type="button" className="orgA-row-main" onClick={() => selectUnit(u.id)}>
            <span className="orgA-row-name">{u.nombre}</span>
            <span className="orgA-row-meta">
              {org.tipoNombre(u)}
              {org.alcance.has(u.id)
                ? ` · ${org.activas(u.id).length} personas`
                : ' · fuera de tu Alcance'}
              {u.archivada && ' · archivada'}
            </span>
          </button>
          {lideres.length > 0 && <AvatarStack ids={lideres} max={2} size={22} />}
        </div>
        {open && kids.length > 0 && <ul>{kids.map((k) => renderRow(k, depth + 1))}</ul>}
      </li>
    );
  };

  /* ---------- left: Personas list ---------- */
  const pq = personaQuery.trim().toLowerCase();
  const personas = org
    .personasVisibles()
    .filter((p) => !pq || p.nombre.toLowerCase().includes(pq))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  const fp = focusPersona ? org.persona(focusPersona) : null;

  /* ---------- right: chart ---------- */
  const renderBox = (u: Unidad): ReactNode => {
    const kids = org.hijos(u.id, showArchived);
    const isOpen = expanded.has(u.id);
    const lideres = org.lideres(u.id).map((a) => a.personaId);
    const tipo = org.tipoNombre(u).toLowerCase();
    const cargoPersona = personaCargos.get(u.id);
    return (
      <li key={u.id}>
        <div
          data-unidad={u.id}
          className={`orgB-box orgB-box--${tipo} ${u.archivada ? 'is-archived' : ''} ${u.id === focusUnit ? 'is-focus' : ''} ${cargoPersona ? 'is-person' : ''} ${org.alcance.has(u.id) ? '' : 'is-outside'}`}
        >
          {cargoPersona && <span className="orgD-badge">{cargoPersona}</span>}
          <button
            type="button"
            className="orgB-box-main"
            onClick={() => {
              setFocusUnit(u.id);
              openModal(u.id);
            }}
          >
            <span className="orgB-box-type">
              {org.tipoNombre(u)}
              {u.archivada && ' · archivada'}
            </span>
            <span className="orgB-box-name">{u.nombre}</span>
            {lideres.length > 0 ? (
              <span className="orgB-box-leaders">
                <AvatarStack ids={lideres} max={3} size={24} />
                <span className="orgB-box-leader-names">
                  {lideres
                    .slice(0, 2)
                    .map((id) => org.persona(id).nombre.split(' ')[0])
                    .join(' · ')}
                  {lideres.length > 2 && ` +${lideres.length - 2}`}
                </span>
              </span>
            ) : (
              <span className="orgB-box-leaders orgp-muted">Sin líder</span>
            )}
            <span className="orgB-box-count">
              {org.alcance.has(u.id)
                ? `${org.activas(u.id).length} personas`
                : 'Fuera de tu Alcance'}
            </span>
          </button>
          {kids.length > 0 && (
            <button
              type="button"
              className="orgB-box-toggle"
              aria-expanded={isOpen}
              aria-label={isOpen ? 'Ocultar sub-unidades' : `Mostrar ${kids.length} sub-unidades`}
              onClick={() => toggle(u.id)}
            >
              {isOpen ? '−' : `+${kids.length}`}
            </button>
          )}
        </div>
        {kids.length > 0 && isOpen && <ul>{kids.map((k) => renderBox(k))}</ul>}
      </li>
    );
  };

  const allIds = org.state.unidades.map((u) => u.id);

  return (
    <div className="orgD">
      <header className="orgB-head">
        <div>
          <h1>Estructura y Ministerios</h1>
          <p>
            {org.viewAs === 'admin'
              ? `Organigrama de ${org.unidad('u-root').nombre}`
              : `Tu Alcance: ${roots
                  .map((r) =>
                    org
                      .ruta(r)
                      .map((x) => x.nombre)
                      .join(' › '),
                  )
                  .join(', ')}`}
          </p>
        </div>
      </header>

      <div className="orgD-body">
        <aside className="orgD-side card" aria-label="Navegador del Organigrama">
          <div className="orgD-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'unidades'}
              className={tab === 'unidades' ? 'is-on' : ''}
              onClick={() => setTab('unidades')}
            >
              Unidades
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'personas'}
              className={tab === 'personas' ? 'is-on' : ''}
              onClick={() => setTab('personas')}
            >
              Personas
            </button>
          </div>

          {tab === 'unidades' && (
            <div className="orgD-pane">
              <div className="orgA-search">
                <Search size={16} />
                <input
                  placeholder="Buscar Unidad…"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  aria-label="Buscar Unidad"
                />
              </div>
              <ul className="orgA-treelist orgD-tree">
                {treeRoots.map((r) => renderRow(org.unidad(r), 0))}
              </ul>
            </div>
          )}

          {tab === 'personas' && (
            <div className="orgD-pane">
              <div className="orgA-search">
                <Search size={16} />
                <input
                  placeholder="Buscar Persona…"
                  value={personaQuery}
                  onChange={(e) => setPersonaQuery(e.target.value)}
                  aria-label="Buscar Persona"
                />
              </div>
              {fp && (
                <div className="orgD-person-card">
                  <div className="orgD-person-head">
                    <Avatar nombre={fp.nombre} size={40} />
                    <div>
                      <strong>{fp.nombre}</strong>
                      <CondicionBadge condicion={fp.condicion} />
                    </div>
                    <button
                      type="button"
                      className="btn-text"
                      aria-label="Quitar selección"
                      onClick={() => setFocusPersona(null)}
                    >
                      ✕
                    </button>
                  </div>
                  {cargosDe(fp.id).length === 0 ? (
                    <p className="orgp-muted">Sin Cargos activos.</p>
                  ) : (
                    <ul className="orgD-person-cargos">
                      {cargosDe(fp.id).map((a) => (
                        <li key={a.id}>
                          <button
                            type="button"
                            className="btn-text"
                            onClick={() => selectUnit(a.unidadId)}
                          >
                            <strong>{org.cargo(a.cargoId).nombre}</strong> en{' '}
                            {org.unidad(a.unidadId).nombre}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
              <ul className="orgD-people">
                {personas.map((p) => {
                  const n = cargosDe(p.id).length;
                  return (
                    <li key={p.id}>
                      <button
                        type="button"
                        className={p.id === focusPersona ? 'is-selected' : ''}
                        onClick={() => selectPersona(p.id)}
                      >
                        <Avatar nombre={p.nombre} size={28} />
                        <span className="orgD-people-name">
                          {p.nombre}
                          <small>{n === 0 ? 'Sin Cargo' : `${n} Cargo${n === 1 ? '' : 's'}`}</small>
                        </span>
                        <CondicionBadge condicion={p.condicion} />
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </aside>

        <section className="orgD-main" aria-label="Organigrama">
          <div className="orgB-tools orgD-tools" role="toolbar" aria-label="Vista">
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => setExpanded(new Set(allIds))}
            >
              Expandir todo
            </button>
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => setExpanded(new Set(treeRoots))}
            >
              Contraer
            </button>
            <label className="orgB-check">
              <input
                type="checkbox"
                checked={showArchived}
                onChange={(e) => setShowArchived(e.target.checked)}
              />
              Archivadas
            </label>
            <span className="orgB-zoom">
              <button
                type="button"
                aria-label="Alejar"
                onClick={() => setZoom((z) => Math.max(0.4, z - 0.15))}
              >
                <Minus size={16} />
              </button>
              <span>{Math.round(zoom * 100)}%</span>
              <button
                type="button"
                aria-label="Acercar"
                onClick={() => setZoom((z) => Math.min(1.4, z + 0.15))}
              >
                <Plus size={16} />
              </button>
              <button type="button" aria-label="Restablecer zoom" onClick={() => setZoom(0.85)}>
                <Maximize2 size={14} />
              </button>
            </span>
          </div>
          <div className="orgB-canvas orgD-canvas" ref={canvasRef}>
            <div className="orgB-zoomer" style={{ zoom }}>
              <div className="orgB-conv">
                <ConvencionNote />
                <span className="orgB-conv-line" aria-hidden="true" />
              </div>
              <div className="orgB-tree">
                <ul>{treeRoots.map((r) => renderBox(org.unidad(r)))}</ul>
              </div>
            </div>
          </div>
        </section>
      </div>

      {openId && (
        <UnidadModal
          unidadId={openId}
          step={step}
          setStep={setStep}
          onClose={() => setOpenId(null)}
          onOpen={(id) => {
            openModal(id);
            selectUnit(id);
          }}
        />
      )}
    </div>
  );
}

/** Scroll only the canvas so `box` sits in its middle (scrollIntoView would also move the page). */
function centerOn(canvas: HTMLElement, box: HTMLElement, behavior: ScrollBehavior) {
  const c = canvas.getBoundingClientRect();
  const b = box.getBoundingClientRect();
  canvas.scrollTo({
    left: canvas.scrollLeft + (b.left - c.left) - (c.width - b.width) / 2,
    top: canvas.scrollTop + (b.top - c.top) - (c.height - b.height) / 2,
    behavior,
  });
}
