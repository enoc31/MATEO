import { describe, expect, it, vi } from 'vitest';

vi.mock('../../supabaseClient', () => ({ supabase: {} }));

import { crearAlcance } from '../../services/alcance';
import { crearOrganizacion, type Unidad } from '../../services/organizacion';
import { accionesDeUnidad, notaDeAcciones } from './accionesDeUnidad';

const unidad = (id: string, parentId: string | null, archivada = false): Unidad => ({
  id,
  nombre: id,
  tipoId: parentId && 't',
  parentId,
  archivada,
});
const org = crearOrganizacion(
  [
    unidad('iglesia', null),
    unidad('jovenes', 'iglesia'),
    unidad('adolescentes', 'jovenes'),
    unidad('teatro', 'jovenes', true),
    unidad('damas', 'iglesia'),
  ],
  [{ id: 't', nombre: 'Ministerio', activo: true, orden: 1 }],
);

/** What the screen hands over for a Usuario with those roles, who leads Jóvenes. */
function acceso(roles: string[], { editaEstructura = false, daCargos = true } = {}) {
  return {
    editor: editaEstructura ? {} : null,
    cargos: {
      editor: daCargos ? {} : null,
      datos: { alcance: crearAlcance(org, { roles, lideradas: ['jovenes'] }) },
    },
  };
}
const SECRETARIO = acceso(['secretario'], { editaEstructura: true });
const LIDER = acceso(['lider_ministerio']);
const TESORERO = acceso(['tesorero'], { daCargos: false });

const de = (id: string) => {
  const encontrada = org.unidad(id);
  if (!encontrada) throw new Error(`No Unidad ${id}`);
  return encontrada;
};

describe('accionesDeUnidad', () => {
  it.each([
    [
      'Secretario',
      SECRETARIO,
      'damas',
      ['cargo', 'agregar', 'renombrar', 'tipo', 'mover', 'archivar'],
    ],
    ['Secretario', SECRETARIO, 'iglesia', ['cargo', 'agregar']],
    ['Secretario', SECRETARIO, 'teatro', []],
    ['Líder', LIDER, 'adolescentes', ['cargo']],
    ['Líder', LIDER, 'damas', []],
    ['Líder', LIDER, 'teatro', []],
    ['Tesorero', TESORERO, 'damas', []],
  ])('%s in %3$s: %4$j', (_rol, suAcceso, id, esperadas) => {
    expect(accionesDeUnidad(de(id), suAcceso).map((a) => a.id)).toEqual(esperadas);
  });

  it('without the Cargos, the structure can still be changed', () => {
    const ids = accionesDeUnidad(de('damas'), { editor: {}, cargos: null }).map((a) => a.id);
    expect(ids).toEqual(['agregar', 'renombrar', 'tipo', 'mover', 'archivar']);
  });

  it('only whoever could act on an archived Unidad is told why nothing is offered', () => {
    expect(notaDeAcciones(de('teatro'), SECRETARIO)).toMatch(/no editar/);
    expect(notaDeAcciones(de('teatro'), LIDER)).toMatch(/no admite Cargos/);
    expect(notaDeAcciones(de('teatro'), TESORERO)).toBeNull();
  });
});
