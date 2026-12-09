import { describe, expect, it } from 'vitest';
import { crearOrganizacion, type TipoUnidad, type Unidad } from '../../services/organizacion';
import { ARCHIVED_EDGE_STYLE, boundsOf, layoutOrg, NODE_H, NODE_W, ROOT_W } from './orgLayout';

const tipos: TipoUnidad[] = [{ id: 't', nombre: 'Ministerio', orden: 1, activo: true }];
const unidad = (id: string, parentId: string | null, archivada = false): Unidad => ({
  id,
  nombre: id,
  tipoId: parentId ? 't' : null,
  parentId,
  archivada,
});
const org = crearOrganizacion(
  [
    unidad('raiz', null),
    unidad('a', 'raiz'),
    unidad('b', 'raiz'),
    unidad('a1', 'a'),
    unidad('viejo', 'raiz', true),
  ],
  tipos,
);

describe('layoutOrg', () => {
  it('draws only the expanded branches', () => {
    const collapsed = layoutOrg(org, new Set(['raiz']), false);
    const expanded = layoutOrg(org, new Set(['raiz', 'a']), false);

    expect(collapsed.nodes.map((n) => n.id).sort()).toEqual(['a', 'b', 'raiz']);
    expect(expanded.nodes.map((n) => n.id)).toContain('a1');
  });

  it('keeps one line per box below the root, with declared sizes and handles', () => {
    const layout = layoutOrg(org, new Set(['raiz', 'a']), true);

    expect(layout.edges).toHaveLength(layout.nodes.length - 1);
    for (const n of layout.nodes) {
      expect(n.width).toBe(n.id === 'raiz' ? ROOT_W : NODE_W);
      expect(n.height).toBe(NODE_H);
      expect(n.handles?.map((h) => h.type).sort()).toEqual(['source', 'target']);
      expect(n.style).toMatchObject({ pointerEvents: 'all' });
    }
  });

  it('shows archived Unidades only when asked, joined with a dashed line', () => {
    expect(layoutOrg(org, new Set(['raiz']), false).pos.has('viejo')).toBe(false);

    const layout = layoutOrg(org, new Set(['raiz']), true);

    expect(layout.edges.find((e) => e.target === 'viejo')?.style).toEqual(ARCHIVED_EDGE_STYLE);
  });

  it('puts children below their parent and the root at the top', () => {
    const layout = layoutOrg(org, new Set(['raiz', 'a']), false);
    const y = (id: string) => layout.pos.get(id)?.y ?? NaN;

    expect(y('raiz')).toBe(0);
    expect(y('a')).toBeGreaterThan(y('raiz'));
    expect(y('a1')).toBeGreaterThan(y('a'));
  });
});

describe('boundsOf', () => {
  it('covers every box, from the left edge of the first to the bottom of the lowest', () => {
    const layout = layoutOrg(org, new Set(['raiz', 'a']), false);
    const rect = boundsOf(layout.nodes);
    const xs = layout.nodes.map((n) => n.position.x);

    expect(rect).not.toBeNull();
    expect(rect?.x).toBe(Math.min(...xs) - NODE_W / 2);
    expect(rect?.height).toBe(Math.max(...layout.nodes.map((n) => n.position.y)) + NODE_H);
    expect(boundsOf([])).toBeNull();
  });
});
