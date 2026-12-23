import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Library, Minus, Plus, Scan } from 'lucide-react';
import {
  Background,
  BackgroundVariant,
  MiniMap,
  ReactFlow,
  getViewportForBounds,
  useReactFlow,
  useViewport,
  type Edge,
  type NodeOrigin,
  type NodeTypes,
  type ReactFlowInstance,
  type Rect,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import './Organigrama.css';
import type { Convencion } from '../../services/convencion';
import type { Organizacion } from '../../services/organizacion';
import type { CargosEnPantalla } from './CargosDeUnidad';
import { CatalogosDialog, type CatalogosEnPantalla } from './CatalogosDialog';
import { SIN_ALCANCE } from './cargosTexto';
import { ChartUiContext, type ChartUi } from './chartUi';
import { ConvencionNodeView } from './ConvencionNodeView';
import { boundsOf, layoutOrg, type OrgLayout, type OrgNode } from './orgLayout';
import { UnidadNodeView } from './UnidadNodeView';
import type { EditorOrganigrama } from './PasoDeUnidad';
import { UnidadDetalle } from './UnidadDetalle';
import { OrgNavigator, type Pestana } from './OrgNavigator';
import { PersonasNavigator } from './PersonasNavigator';
import { UnidadesNavigator } from './UnidadesNavigator';

type Flow = ReactFlowInstance<OrgNode, Edge>;

const NODE_TYPES: NodeTypes = { unidad: UnidadNodeView, convencion: ConvencionNodeView };
// Node positions are the box's horizontal centre and top edge.
const NODE_ORIGIN: NodeOrigin = [0.5, 0];
const START_ZOOM = 0.85;
// Screen y of the framed box: leaves room above it.
const FRAME_TOP = 48;
const MIN_ZOOM = 0.15;
const MAX_ZOOM = 2;

/** Animation length, or none when the person asks the system for reduced motion. */
function animationMs(ms: number): number {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : ms;
}

/*
 * React Flow's own fitView waits for a round trip of the nodes through
 * onNodesChange, which this read-only chart never makes. Fitting and framing
 * are computed from the layout positions instead.
 */

/** Puts a box at the top centre of the canvas, so what hangs from it has room below. */
function frameAtTop(rf: Flow, canvas: HTMLElement | null, layout: OrgLayout, id: string) {
  const p = layout.pos.get(id);
  if (!p || !canvas) return;
  void rf.setViewport({
    x: canvas.clientWidth / 2 - p.x * START_ZOOM,
    y: FRAME_TOP - p.y * START_ZOOM,
    zoom: START_ZOOM,
  });
}

/** The zoom range and the margin used to frame a part of the chart. */
interface FrameZoom {
  min: number;
  max: number;
  padding: Parameters<typeof getViewportForBounds>[5];
}

/** Fits a rectangle of the chart in the canvas, between the given zooms. */
function frameRect(rf: Flow, canvas: HTMLElement | null, rect: Rect | null, zoom: FrameZoom) {
  if (!canvas || !rect) return;
  const viewport = getViewportForBounds(
    rect,
    canvas.clientWidth,
    canvas.clientHeight,
    zoom.min,
    zoom.max,
    zoom.padding,
  );
  void rf.setViewport(viewport, { duration: animationMs(350) });
}

/** «Ajustar todo»: every visible Unidad, never closer than 100 %. */
const FIT_ALL: FrameZoom = { min: MIN_ZOOM, max: 1, padding: '6%' };
/** The Unidades of a Persona, together, with room for the badges over the boxes. */
const FIT_PERSONA: FrameZoom = { min: MIN_ZOOM, max: 1, padding: '12%' };

/** Own component, so only the label re-renders on every pan or zoom frame. */
function ZoomLabel() {
  const { zoom } = useViewport();
  return <span aria-live="off">{Math.round(zoom * 100)}%</span>;
}

/** The Organigrama, variant D: the navigator on the left and the chart on the right. */
interface OrganigramaViewProps {
  org: Organizacion;
  /** The Convención of the Iglesia, shown above the root; null when it has none. */
  convencion: Convencion | null;
  /** Why the Convención is missing when it could not be read, or null. */
  avisoConvencion: string | null;
  /** The Cargos of the Iglesia (#96); null when they could not be read. */
  cargos: CargosEnPantalla | null;
  /** Why the Cargos are missing when they could not be read, or null. */
  avisoCargos: string | null;
  /** The structure commands, for the Administrador and the Secretario; null for the rest. */
  editor: EditorOrganigrama | null;
  /** The Unidad the address asks to open (#99): its detail opens on entry, its box framed. */
  unidadInicial?: string | null;
  /** The catalogs (#100), for the Administrador and the Secretario; null for the rest. */
  catalogos?: CatalogosEnPantalla | null;
}

export const OrganigramaView: React.FC<OrganigramaViewProps> = ({
  org,
  convencion,
  avisoConvencion,
  cargos,
  avisoCargos,
  editor,
  unidadInicial = null,
  catalogos = null,
}) => {
  const [catalogosAbiertos, setCatalogosAbiertos] = useState(false);
  const rf = useReactFlow<OrgNode, Edge>();
  // A Unidad linked from another screen opens on entry, if it is still there and not archived.
  const [entrada] = useState(() => {
    const linkeada = unidadInicial ? org.unidad(unidadInicial) : undefined;
    return linkeada && !linkeada.archivada ? linkeada.id : null;
  });
  // Whoever sees only what they lead enters at the first Unidad of their Alcance (#102).
  const [primera] = useState(() => {
    const id = cargos?.datos.alcance.raicesAlcance[0];
    return id && id !== org.raiz.id ? id : null;
  });
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => {
    const caminoA = (id: string) => org.ruta(id).map((u) => u.id);
    return new Set([
      org.raiz.id,
      ...(entrada ? caminoA(entrada).slice(0, -1) : primera ? caminoA(primera) : []),
    ]);
  });
  const [showArchived, setShowArchived] = useState(false);
  const [focusUnit, setFocusUnit] = useState<string | null>(entrada);
  const [detalle, setDetalle] = useState<string | null>(entrada);
  // The Persona chosen in the navigator (#99): her Unidades are highlighted.
  const [personaElegida, setPersonaElegida] = useState<string | null>(null);
  const [flowReady, setFlowReady] = useState(false);
  const canvasRef = useRef<HTMLDivElement>(null);
  const framedOnEntry = useRef(false);

  const layout = useMemo(
    () => layoutOrg(org, expanded, showArchived, convencion),
    [org, expanded, showArchived, convencion],
  );

  // On entry, a box sits at the top centre: the first Unidad of the Alcance, or
  // the topmost one, the Convención or else the root.
  useEffect(() => {
    if (!flowReady || framedOnEntry.current) return;
    framedOnEntry.current = true;
    if (entrada) {
      // Centred, close enough to read it, as when it is chosen in the navigator.
      const box = layout.nodes.filter((n) => n.id === entrada);
      const zoom = { min: START_ZOOM, max: START_ZOOM, padding: 0 };
      frameRect(rf, canvasRef.current, boundsOf(box), zoom);
      return;
    }
    frameAtTop(rf, canvasRef.current, layout, primera ?? layout.cimaId);
  }, [entrada, flowReady, layout, primera, rf]);

  const toggle = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  // Positions are computed, not measured, so the next layout can be framed at once.
  /** Focuses the box of a Unidad and opens its detail. */
  const abrirDetalle = (id: string) => {
    setFocusUnit(id);
    setDetalle(id);
  };

  /** Shows Unidades of that Organigrama: their paths expanded, their boxes framed together. */
  const mostrarUnidades = (
    organizacion: Organizacion,
    ids: ReadonlySet<string>,
    encuadre: FrameZoom,
  ) => {
    const next = new Set(expanded);
    for (const id of ids) {
      for (const ancestro of organizacion.ruta(id).slice(0, -1)) next.add(ancestro.id);
    }
    setExpanded(next);
    const boxes = layoutOrg(organizacion, next, showArchived, convencion).nodes.filter((n) =>
      ids.has(n.id),
    );
    frameRect(rf, canvasRef.current, boundsOf(boxes), encuadre);
  };

  /** Opens a Unidad of that Organigrama: its path expanded, its box focused and framed. */
  const enfocarEn = (organizacion: Organizacion, id: string) => {
    abrirDetalle(id);
    // Centred, at the current zoom or close enough to read it.
    const zoom = Math.max(rf.getZoom(), START_ZOOM);
    mostrarUnidades(organizacion, new Set([id]), { min: zoom, max: zoom, padding: 0 });
  };

  const selectUnit = (id: string) => enfocarEn(org, id);

  const cerrarDetalle = () => {
    // The detail opened from an address had no opener: the focus goes to its box.
    if (detalle && detalle === entrada) {
      canvasRef.current
        ?.querySelector<HTMLElement>(`[data-unidad-id="${detalle}"] .org-box-main`)
        ?.focus({ preventScroll: true });
    }
    setDetalle(null);
  };

  const cargosDeIglesia = cargos?.datos ?? null;
  const cargosElegidos =
    personaElegida && cargosDeIglesia ? cargosDeIglesia.cargosDePersona(personaElegida) : [];
  // No longer listed, she is no longer chosen, so a new Cargo does not light her up again.
  if (
    personaElegida &&
    cargosDeIglesia &&
    !cargosDeIglesia.personasVisibles().some((p) => p.id === personaElegida)
  ) {
    setPersonaElegida(null);
  }
  const resaltadas = new Map(
    cargosElegidos.map(
      (a) => [a.unidadId, cargosDeIglesia?.nombreDeCargo(a.cargoId) ?? ''] as const,
    ),
  );

  /** Highlights the Unidades of a Persona: their paths expanded, all of them framed at once. */
  const elegirPersona = (personaId: string | null) => {
    setPersonaElegida(personaId);
    if (!personaId || !cargosDeIglesia) return;
    const suyas = new Set(cargosDeIglesia.cargosDePersona(personaId).map((a) => a.unidadId));
    if (suyas.size > 0) mostrarUnidades(org, suyas, FIT_PERSONA);
  };

  const alCambiarPestana = (pestana: Pestana) => {
    if (pestana !== 'personas') setPersonaElegida(null);
  };

  const chartUi: ChartUi = {
    org,
    cargos: cargosDeIglesia,
    focusUnit,
    expanded,
    showArchived,
    resaltadas,
    personaResaltada: personaElegida
      ? (cargosDeIglesia?.nombreDePersona(personaElegida) ?? null)
      : null,
    toggle,
    abrir: abrirDetalle,
  };

  // A new sub-Unidad shows up at once: its Unidad superior opens in the chart.
  const editorQueExpande: EditorOrganigrama | null = editor && {
    ...editor,
    agregarSubunidad: async (nueva) => {
      const cambiada = await editor.agregarSubunidad(nueva);
      setExpanded((prev) => new Set(prev).add(nueva.padreId));
      return cambiada;
    },
    // The moved Unidad is framed where it landed, its new path open (#94).
    moverUnidad: async (unidadId, destinoId) => {
      const movida = await editor.moverUnidad(unidadId, destinoId);
      enfocarEn(movida, unidadId);
      return movida;
    },
  };

  const minimapColor = (n: OrgNode) => {
    if (n.id === focusUnit) return 'var(--primary)';
    return resaltadas.has(n.id) ? 'var(--org-persona)' : 'var(--org-minimap-node)';
  };

  return (
    <div className="org-page">
      <header className="org-head">
        <div className="org-head-fila">
          <div>
            <h1>Estructura y Ministerios</h1>
            <p>Organigrama de {org.raiz.nombre}</p>
          </div>
          {catalogos && (
            <button
              type="button"
              className="btn btn-outline"
              aria-haspopup="dialog"
              onClick={() => setCatalogosAbiertos(true)}
            >
              <Library size={16} aria-hidden="true" />
              Catálogos
            </button>
          )}
        </div>
        {avisoConvencion && (
          <p className="org-aviso" role="status">
            {avisoConvencion}
          </p>
        )}
        {avisoCargos && (
          <p className="org-aviso" role="status">
            {avisoCargos}
          </p>
        )}
        {cargos?.datos.alcance.sinAlcance && (
          <p className="org-aviso" role="status">
            {SIN_ALCANCE}
          </p>
        )}
      </header>

      <div className="org-body">
        <OrgNavigator
          paneles={{
            unidades: (
              <UnidadesNavigator
                org={org}
                cargos={cargosDeIglesia}
                expanded={expanded}
                showArchived={showArchived}
                focusUnit={focusUnit}
                onToggle={toggle}
                onSelect={selectUnit}
              />
            ),
            personas: (
              <PersonasNavigator
                org={org}
                cargos={cargosDeIglesia}
                elegida={personaElegida}
                onElegir={elegirPersona}
                onAbrirUnidad={selectUnit}
              />
            ),
          }}
          onCambiarPestana={alCambiarPestana}
        />

        <section className="org-main" aria-label="Organigrama">
          <div className="org-tools" role="toolbar" aria-label="Vista del organigrama">
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => setExpanded(new Set(org.unidades.map((u) => u.id)))}
            >
              Expandir todo
            </button>
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => setExpanded(new Set([org.raiz.id]))}
            >
              Contraer
            </button>
            <label className="org-check">
              <input
                type="checkbox"
                checked={showArchived}
                onChange={(e) => setShowArchived(e.target.checked)}
              />
              Archivadas
            </label>
            <span className="org-zoom">
              <button
                type="button"
                aria-label="Alejar"
                onClick={() => void rf.zoomOut({ duration: animationMs(200) })}
              >
                <Minus size={16} aria-hidden="true" />
              </button>
              <ZoomLabel />
              <button
                type="button"
                aria-label="Acercar"
                onClick={() => void rf.zoomIn({ duration: animationMs(200) })}
              >
                <Plus size={16} aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label="Ajustar todo a la pantalla"
                title="Ajustar todo a la pantalla"
                onClick={() => frameRect(rf, canvasRef.current, boundsOf(layout.nodes), FIT_ALL)}
              >
                <Scan size={15} aria-hidden="true" />
              </button>
            </span>
          </div>
          <div className="org-canvas" ref={canvasRef}>
            <ChartUiContext.Provider value={chartUi}>
              <ReactFlow<OrgNode, Edge>
                nodes={layout.nodes}
                edges={layout.edges}
                nodeTypes={NODE_TYPES}
                nodeOrigin={NODE_ORIGIN}
                onInit={() => setFlowReady(true)}
                nodesDraggable={false}
                nodesConnectable={false}
                nodesFocusable={false}
                edgesFocusable={false}
                elementsSelectable={false}
                zoomOnDoubleClick={false}
                minZoom={MIN_ZOOM}
                maxZoom={MAX_ZOOM}
                attributionPosition="bottom-left"
              >
                <Background
                  variant={BackgroundVariant.Dots}
                  gap={22}
                  size={1.5}
                  color="var(--org-dots)"
                />
                <MiniMap<OrgNode>
                  className="org-minimap"
                  position="bottom-right"
                  pannable
                  zoomable
                  nodeColor={minimapColor}
                  nodeStrokeWidth={0}
                  nodeBorderRadius={8}
                  maskColor="var(--org-minimap-mask)"
                  ariaLabel="Minimapa del organigrama"
                />
              </ReactFlow>
            </ChartUiContext.Provider>
            <span className="org-hint" aria-hidden="true">
              Arrastra para moverte · rueda o pellizco para zoom
            </span>
          </div>
        </section>
      </div>
      {detalle && (
        <UnidadDetalle
          org={org}
          unidadId={detalle}
          cargos={cargos}
          editor={editorQueExpande}
          mostrarArchivadas={showArchived}
          onClose={cerrarDetalle}
          onOpen={(id, actual = org) => enfocarEn(actual, id)}
        />
      )}
      {catalogos && catalogosAbiertos && (
        <CatalogosDialog
          catalogos={catalogos}
          org={org}
          cargos={cargosDeIglesia}
          onClose={() => setCatalogosAbiertos(false)}
        />
      )}
    </div>
  );
};
