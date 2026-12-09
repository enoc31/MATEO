import { Position, type Edge, type Node, type NodeHandle, type Rect } from '@xyflow/react';
import { hierarchy, tree } from 'd3-hierarchy';
import type { Convencion } from '../../services/convencion';
import type { Organizacion, Unidad } from '../../services/organizacion';

/*
 * d3-hierarchy computes where every box goes; React Flow only draws, pans and
 * zooms. Nodes are re-created on every layout change and this chart never
 * hands them back through onNodesChange, so React Flow cannot measure them:
 * every node declares its size and its connection handles here.
 */

export const NODE_W = 200;
export const ROOT_W = 232;
export const NODE_H = 148;
const GAP_X = 28;
const GAP_Y = 64;

export type UnidadNode = Node<{ unidadId: string }, 'unidad'>;
/** The Convención above the root (#92): reference data, not a Unidad. */
export type ConvencionNode = Node<{ convencion: Convencion }, 'convencion'>;
export type OrgNode = UnidadNode | ConvencionNode;

/** Id of the Convención's box; Unidades have UUIDs, so it never clashes. */
export const CONVENCION_ID = 'convencion';

/** Position of a box: its horizontal centre and its top edge (see NODE_ORIGIN). */
export interface Point {
  x: number;
  y: number;
}

export interface OrgLayout {
  nodes: OrgNode[];
  edges: Edge[];
  /** Where every box is, the Convención's included. */
  pos: Map<string, Point>;
  /** The topmost box, framed on entry: the Convención, or else the root. */
  cimaId: string;
}

// Colours are the chart's tokens in Organigrama.css.
export const EDGE_STYLE = { stroke: 'var(--org-edge)', strokeWidth: 2 };
export const ARCHIVED_EDGE_STYLE = {
  stroke: 'var(--org-edge-archived)',
  strokeWidth: 2,
  strokeDasharray: '6 5',
};
/** The Convención hangs above the root by a dotted line: it is not part of the tree. */
export const CONVENCION_EDGE_STYLE = {
  stroke: 'var(--org-text-soft)',
  strokeWidth: 2,
  strokeDasharray: '1 7',
  strokeLinecap: 'round',
} as const;
// Nodes are neither selectable nor draggable, so React Flow gives them
// pointer-events: none; the box's own buttons need the clicks back.
const NODE_STYLE = { pointerEvents: 'all' } as const;

function handles(width: number): NodeHandle[] {
  const x = width / 2 - 0.5;
  return [
    { type: 'source', position: Position.Bottom, x, y: NODE_H - 1, width: 1, height: 1 },
    { type: 'target', position: Position.Top, x, y: 0, width: 1, height: 1 },
  ];
}

/**
 * Lays out the visible part of the tree: children only under expanded
 * Unidades, and the Convención, if any, above the root.
 */
export function layoutOrg(
  org: Organizacion,
  expanded: ReadonlySet<string>,
  showArchived: boolean,
  convencion: Convencion | null,
): OrgLayout {
  const laidOut = tree<Unidad>()
    .nodeSize([NODE_W + GAP_X, NODE_H + GAP_Y])
    .separation((a, b) => (a.parent === b.parent ? 1 : 1.2))(
    hierarchy(org.raiz, (u) => (expanded.has(u.id) ? org.hijos(u.id, showArchived) : [])),
  );

  const nodes: OrgNode[] = [];
  const edges: Edge[] = [];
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
      handles: handles(width),
      style: NODE_STYLE,
    });
    if (d.parent) {
      edges.push({
        id: `e-${d.parent.data.id}-${u.id}`,
        source: d.parent.data.id,
        target: u.id,
        type: 'smoothstep',
        style: u.archivada ? ARCHIVED_EDGE_STYLE : EDGE_STYLE,
      });
    }
  }
  if (!convencion) return { nodes, edges, pos, cimaId: org.raiz.id };
  ponerConvencion(convencion, org.raiz.id, { nodes, edges, pos });
  return { nodes, edges, pos, cimaId: CONVENCION_ID };
}

/** The Convención's box, centred above the root (at x 0, y 0), and its dotted line. */
function ponerConvencion(
  convencion: Convencion,
  raizId: string,
  layout: Omit<OrgLayout, 'cimaId'>,
): void {
  const p = { x: 0, y: -(NODE_H + GAP_Y) };
  layout.pos.set(CONVENCION_ID, p);
  // No pointer events: it opens nothing, and dragging on it pans the chart.
  layout.nodes.push({
    id: CONVENCION_ID,
    type: 'convencion',
    data: { convencion },
    position: p,
    width: ROOT_W,
    height: NODE_H,
    handles: handles(ROOT_W).filter((h) => h.type === 'source'),
  });
  layout.edges.push({
    id: `e-${CONVENCION_ID}`,
    source: CONVENCION_ID,
    target: raizId,
    type: 'straight',
    style: CONVENCION_EDGE_STYLE,
  });
}

/** Bounding box of the given nodes (positions are centre-x / top-y). */
export function boundsOf(nodes: readonly OrgNode[]): Rect | null {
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
