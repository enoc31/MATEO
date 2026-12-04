'use client';

// PROTOTYPE — Round 4: Variant D's chart drawn with React Flow (@xyflow/react).
// d3-hierarchy computes a tidy-tree layout; React Flow only draws, pans and zooms.
// Every node has a fixed size and declared handles, so positions, edges, fit and the
// mini map never depend on DOM measurement (nodes are re-created on every layout change).

import { createContext, useContext } from 'react';
import {
  Handle,
  Position,
  type Edge,
  type Node,
  type NodeHandle,
  type NodeProps,
  type NodeTypes,
} from '@xyflow/react';
import { hierarchy, tree } from 'd3-hierarchy';
import { useOrg, type Unidad } from './orgStore';
import { AvatarStack, ConvencionNote } from './shared';

export const NODE_W = 200;
export const ROOT_W = 232;
export const NODE_H = 150;
const GAP_X = 28;
const GAP_Y = 72;
const CONV_ID = 'convencion';
const CONV_W = 300;
const CONV_H = 76;
const CONV_GAP = 40;

export type UnidadNode = Node<{ unidadId: string }, 'unidad'>;
export type ConvencionNode = Node<Record<string, never>, 'convencion'>;
export type OrgNode = UnidadNode | ConvencionNode;

export interface Point {
  /** Horizontal centre of the box. */
  x: number;
  /** Top edge of the box. */
  y: number;
}

export interface OrgLayout {
  nodes: OrgNode[];
  edges: Edge[];
  pos: Map<string, Point>;
}

type Org = ReturnType<typeof useOrg>;

const EDGE_STYLE = { stroke: '#cbd5e1', strokeWidth: 2 };
const DASHED_STYLE = { stroke: '#94a3b8', strokeWidth: 2, strokeDasharray: '6 5' };
const NODE_POINTER_STYLE = { pointerEvents: 'all' } as const;

function handles(width: number, height: number, withTarget: boolean): NodeHandle[] {
  const x = width / 2 - 0.5;
  const out: NodeHandle[] = [
    { type: 'source', position: Position.Bottom, x, y: height - 1, width: 1, height: 1 },
  ];
  if (withTarget)
    out.push({ type: 'target', position: Position.Top, x, y: 0, width: 1, height: 1 });
  return out;
}

/** Lays out the visible part of the tree (children only under expanded Unidades). */
export function layoutOrg(
  org: Org,
  rootId: string,
  expanded: Set<string>,
  showArchived: boolean,
): OrgLayout {
  const laidOut = tree<Unidad>()
    .nodeSize([NODE_W + GAP_X, NODE_H + GAP_Y])
    .separation((a, b) => (a.parent === b.parent ? 1 : 1.2))(
    hierarchy(org.unidad(rootId), (u) => (expanded.has(u.id) ? org.hijos(u.id, showArchived) : [])),
  );

  const nodes: OrgNode[] = [
    {
      id: CONV_ID,
      type: 'convencion',
      data: {},
      position: { x: 0, y: -(CONV_H + CONV_GAP) },
      width: CONV_W,
      height: CONV_H,
      handles: handles(CONV_W, CONV_H, false),
    },
  ];
  const edges: Edge[] = [
    {
      id: `e-${CONV_ID}`,
      source: CONV_ID,
      target: rootId,
      type: 'straight',
      style: DASHED_STYLE,
    },
  ];
  const pos = new Map<string, Point>();

  for (const d of laidOut.descendants()) {
    const u = d.data;
    const width = d.parent ? NODE_W : ROOT_W;
    pos.set(u.id, { x: d.x, y: d.y });
    nodes.push({
      id: u.id,
      type: 'unidad',
      data: { unidadId: u.id },
      position: { x: d.x, y: d.y },
      width,
      height: NODE_H,
      handles: handles(width, NODE_H, true),
      // Nodes are neither selectable nor draggable, so React Flow would set pointer-events:
      // none on them; the box's own buttons (open, expand) need the clicks.
      style: NODE_POINTER_STYLE,
    });
    if (d.parent)
      edges.push({
        id: `e-${d.parent.data.id}-${u.id}`,
        source: d.parent.data.id,
        target: u.id,
        type: 'smoothstep',
        style: u.archivada ? DASHED_STYLE : EDGE_STYLE,
      });
  }
  return { nodes, edges, pos };
}

/* ---------- node views ---------- */

export interface ChartUi {
  focusUnit: string | null;
  /** Unidad id -> Cargo name, for the highlighted Persona. */
  personaCargos: Map<string, string>;
  expanded: Set<string>;
  showArchived: boolean;
  toggle: (id: string) => void;
  open: (id: string) => void;
}

export const ChartUiContext = createContext<ChartUi | null>(null);

function useChartUi(): ChartUi {
  const ui = useContext(ChartUiContext);
  if (!ui) throw new Error('ChartUiContext is missing: render the chart inside its provider.');
  return ui;
}

function UnidadNodeView({ data }: NodeProps<UnidadNode>) {
  const org = useOrg();
  const ui = useChartUi();
  const u = org.unidad(data.unidadId);
  const kids = org.hijos(u.id, ui.showArchived);
  const isOpen = ui.expanded.has(u.id);
  const lideres = org.lideres(u.id).map((a) => a.personaId);
  const tipo = org.tipoNombre(u).toLowerCase();
  const cargoPersona = ui.personaCargos.get(u.id);
  const inAlcance = org.alcance.has(u.id);
  return (
    <div
      className={`orgB-box orgB-box--${tipo} orgF-box ${u.archivada ? 'is-archived' : ''} ${u.id === ui.focusUnit ? 'is-focus' : ''} ${cargoPersona ? 'is-person' : ''} ${inAlcance ? '' : 'is-outside'}`}
    >
      <Handle type="target" position={Position.Top} isConnectable={false} className="orgF-handle" />
      {cargoPersona && <span className="orgD-badge">{cargoPersona}</span>}
      <button type="button" className="orgB-box-main" onClick={() => ui.open(u.id)}>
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
          {inAlcance ? `${org.activas(u.id).length} personas` : 'Fuera de tu Alcance'}
        </span>
      </button>
      {kids.length > 0 && (
        <button
          type="button"
          className="orgB-box-toggle"
          aria-expanded={isOpen}
          aria-label={isOpen ? 'Ocultar sub-unidades' : `Mostrar ${kids.length} sub-unidades`}
          onClick={() => ui.toggle(u.id)}
        >
          {isOpen ? '−' : `+${kids.length}`}
        </button>
      )}
      <Handle
        type="source"
        position={Position.Bottom}
        isConnectable={false}
        className="orgF-handle"
      />
    </div>
  );
}

function ConvencionNodeView() {
  return (
    <div className="orgF-conv">
      <ConvencionNote />
      <Handle
        type="source"
        position={Position.Bottom}
        isConnectable={false}
        className="orgF-handle"
      />
    </div>
  );
}

export const orgNodeTypes: NodeTypes = {
  unidad: UnidadNodeView,
  convencion: ConvencionNodeView,
};
