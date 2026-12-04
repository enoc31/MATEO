'use client';

// PROTOTYPE — Variant D · "Menú + organigrama" (user's pick after round 1: B plus A's tree).
// Left: a navigator with two tabs, Unidades (collapsible tree) and Personas (who serves where).
// Right: the box-and-line chart. Both sides share one expanded/collapsed state: picking a
// Unidad in the tree opens its path in the chart and frames it; picking a Persona highlights
// every Unidad where they hold an active Cargo. Clicking a box opens B's modal.
// Round 3 tried react-zoom-pan-pinch; round 4 (user's call) draws the chart with React Flow
// (see OrgFlow.tsx): drag to move, wheel or pinch to zoom, "Ajustar" to fit, a mini map.

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronRight, Minus, Plus, Scan, Search } from 'lucide-react';
import {
  Background,
  BackgroundVariant,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  getViewportForBounds,
  useReactFlow,
  useViewport,
  type Edge,
  type NodeOrigin,
  type ReactFlowInstance,
  type Rect,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { useOrg, type Unidad } from './orgStore';
import { Avatar, AvatarStack, CondicionBadge, NoAlcanceNotice } from './shared';
import { UnidadModal, type Step } from './VariantB';
import {
  ChartUiContext,
  NODE_H,
  layoutOrg,
  orgNodeTypes,
  type ChartUi,
  type OrgLayout,
  type OrgNode,
  type Point,
} from './OrgFlow';

export const name = 'Menú + organigrama';

type Tab = 'unidades' | 'personas';
type Flow = ReactFlowInstance<OrgNode, Edge>;

const ROOT_ID = 'u-root';
const START_ZOOM = 0.85;
// Screen y for the framed box: leaves room above it for the Convención note or the parent line.
const FRAME_TOP = 132;
// Node positions are the box's horizontal centre and top edge.
const NODE_ORIGIN: NodeOrigin = [0.5, 0];

/** Puts a Unidad at the top centre of the canvas, so its branch has room below. */
function frameAtTop(rf: Flow, canvas: HTMLElement | null, layout: OrgLayout, id: string) {
  const p = layout.pos.get(id);
  if (!p || !canvas) return;
  void rf.setViewport({
    x: canvas.clientWidth / 2 - p.x * START_ZOOM,
    y: FRAME_TOP - p.y * START_ZOOM,
    zoom: START_ZOOM,
  });
}

/** Bounding box of the given nodes (their positions are centre-x / top-y). */
function boundsOf(nodes: OrgNode[]): Rect | null {
  if (nodes.length === 0) return null;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const n of nodes) {
    const w = n.width ?? 0;
    x0 = Math.min(x0, n.position.x - w / 2);
    x1 = Math.max(x1, n.position.x + w / 2);
    y0 = Math.min(y0, n.position.y);
    y1 = Math.max(y1, n.position.y + (n.height ?? 0));
  }
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

// React Flow's own fitView waits for a nodes round-trip (onNodesChange), which this
// read-only chart doesn't have, so fitting is computed from the layout instead.
function frameRect(
  rf: Flow,
  canvas: HTMLElement | null,
  rect: Rect | null,
  zoom: { min: number; max: number },
  padding: `${number}%`,
) {
  if (!canvas || !rect) return;
  const viewport = getViewportForBounds(
    rect,
    canvas.clientWidth,
    canvas.clientHeight,
    zoom.min,
    zoom.max,
    padding,
  );
  void rf.setViewport(viewport, { duration: 350 });
}

/** Pans (and zooms out if needed) so every given Unidad is in view. */
function frameUnits(rf: Flow, canvas: HTMLElement | null, layout: OrgLayout, ids: string[]) {
  const pts = ids.map((id) => layout.pos.get(id)).filter((p): p is Point => p !== undefined);
  if (pts.length === 0 || !canvas) return;
  if (pts.length === 1) {
    void rf.setCenter(pts[0].x, pts[0].y + NODE_H / 2, {
      zoom: Math.max(rf.getZoom(), 0.8),
      duration: 350,
    });
    return;
  }
  const targets = layout.nodes.filter((n) => ids.includes(n.id));
  frameRect(rf, canvas, boundsOf(targets), { min: 0.3, max: 0.9 }, '12%');
}

/** Own component so only the label re-renders on every pan/zoom frame. */
function ZoomLabel() {
  const { zoom } = useViewport();
  return <span>{Math.round(zoom * 100)}%</span>;
}

export function VariantD() {
  return (
    <ReactFlowProvider>
      <VariantDView />
    </ReactFlowProvider>
  );
}

function VariantDView() {
  const org = useOrg();
  const rf = useReactFlow<OrgNode, Edge>();
  const roots = org.raicesAlcance;
  const [tab, setTab] = useState<Tab>('unidades');
  const [expanded, setExpanded] = useState<Set<string>>(new Set([ROOT_ID, 'u-jov']));
  const [showArchived, setShowArchived] = useState(false);
  const [query, setQuery] = useState('');
  const [personaQuery, setPersonaQuery] = useState('');
  const [focusUnit, setFocusUnit] = useState<string | null>(null);
  const [focusPersona, setFocusPersona] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [step, setStep] = useState<Step>('detail');
  const [flowReady, setFlowReady] = useState(false);
  const canvasRef = useRef<HTMLDivElement>(null);
  const framedFor = useRef<string | null>(null);
  // Decision (round 2): everyone sees the whole structure; people and editing stay
  // limited to the Alcance. So the tree and chart always start at the Iglesia root.
  const treeRoots = [ROOT_ID];
  const firstAlcance = roots[0];

  const layout = useMemo(
    () => layoutOrg(org, ROOT_ID, expanded, showArchived),
    [org, expanded, showArchived],
  );

  // Frame the starting point once per viewer: the root for Administración, the Líder's
  // own Unidad for a Líder.
  useEffect(() => {
    if (!flowReady) return;
    const target = org.viewAs === 'lider' && firstAlcance ? firstAlcance : ROOT_ID;
    const key = `${org.viewAs}:${target}`;
    if (framedFor.current === key) return;
    framedFor.current = key;
    frameAtTop(rf, canvasRef.current, layout, layout.pos.has(target) ? target : ROOT_ID);
  }, [flowReady, org.viewAs, firstAlcance, layout, rf]);

  if (roots.length === 0) {
    return (
      <div className="orgD">
        <NoAlcanceNotice />
      </div>
    );
  }

  // Positions are computed, not measured, so the next layout can be framed right away.
  const reveal = (ids: string[]) => {
    const next = new Set(expanded);
    for (const id of ids) for (const a of org.ruta(id).slice(0, -1)) next.add(a.id);
    setExpanded(next);
    frameUnits(rf, canvasRef.current, layoutOrg(org, ROOT_ID, next, showArchived), ids);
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
  const allIds = org.state.unidades.map((u) => u.id);

  const chartUi: ChartUi = {
    focusUnit,
    personaCargos,
    expanded,
    showArchived,
    toggle,
    open: (id) => {
      setFocusUnit(id);
      openModal(id);
    },
  };

  const minimapColor = (n: OrgNode) => {
    if (n.type === 'convencion') return '#e2e8f0';
    if (personaCargos.has(n.id)) return '#f59e0b';
    if (n.id === focusUnit) return '#1b5cb6';
    return org.alcance.has(n.id) ? '#9db8e0' : '#cbd5e1';
  };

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
                onClick={() => void rf.zoomOut({ duration: 200 })}
              >
                <Minus size={16} />
              </button>
              <ZoomLabel />
              <button
                type="button"
                aria-label="Acercar"
                onClick={() => void rf.zoomIn({ duration: 200 })}
              >
                <Plus size={16} />
              </button>
              <button
                type="button"
                aria-label="Ajustar todo a la pantalla"
                title="Ajustar todo a la pantalla"
                onClick={() =>
                  frameRect(
                    rf,
                    canvasRef.current,
                    boundsOf(layout.nodes),
                    { min: 0.15, max: 1 },
                    '6%',
                  )
                }
              >
                <Scan size={15} />
              </button>
            </span>
          </div>
          <div className="orgD-canvas" ref={canvasRef}>
            <ChartUiContext.Provider value={chartUi}>
              <ReactFlow
                nodes={layout.nodes}
                edges={layout.edges}
                nodeTypes={orgNodeTypes}
                nodeOrigin={NODE_ORIGIN}
                onInit={() => setFlowReady(true)}
                nodesDraggable={false}
                nodesConnectable={false}
                nodesFocusable={false}
                edgesFocusable={false}
                elementsSelectable={false}
                zoomOnDoubleClick={false}
                minZoom={0.15}
                maxZoom={2}
                attributionPosition="bottom-left"
              >
                <Background variant={BackgroundVariant.Dots} gap={22} size={1.5} color="#d3dce8" />
                <MiniMap<OrgNode>
                  className="orgF-minimap"
                  position="top-right"
                  pannable
                  zoomable
                  nodeColor={minimapColor}
                  nodeStrokeWidth={0}
                  nodeBorderRadius={8}
                  maskColor="rgba(241, 245, 249, 0.75)"
                  ariaLabel="Minimapa del organigrama"
                />
              </ReactFlow>
            </ChartUiContext.Provider>
            <span className="orgD-hint" aria-hidden="true">
              Arrastra para moverte · rueda o pellizco para zoom
            </span>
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
