import { describe, expect, it } from 'vitest';
import { crearOrganizacion, type TipoUnidad, type Unidad } from '../../services/organizacion';
import { tipoMeta, tonoClase, unidadLabel } from './chartUi';

const tipo = (id: string, nombre: string, orden: number): TipoUnidad => ({
  id,
  nombre,
  orden,
  activo: true,
});
const unidad = (id: string, tipoId: string | null): Unidad => ({
  id,
  nombre: id,
  tipoId,
  parentId: tipoId === null ? null : 'raiz',
  archivada: false,
});

const TIPOS = [1, 2, 3, 4, 5].map((n) => tipo(`t${n}`, `Tipo ${n}`, n));
const org = crearOrganizacion(
  [unidad('raiz', null), unidad('a', 't1'), unidad('b', 't4'), unidad('c', 't5')],
  TIPOS,
);

describe('tonoClase', () => {
  it('gives the root its own colour', () => {
    expect(tonoClase(org, org.raiz)).toBe('org-box--raiz');
  });

  it('follows the Tipo’s place in the catalogue, not its name, and cycles', () => {
    expect(tonoClase(org, unidad('a', 't1'))).toBe('org-box--tono-1');
    expect(tonoClase(org, unidad('b', 't4'))).toBe('org-box--tono-4');
    expect(tonoClase(org, unidad('c', 't5'))).toBe('org-box--tono-1');
  });

  it('keeps the colour when the Iglesia renames a Tipo', () => {
    const renombrado = crearOrganizacion(
      [unidad('raiz', null), unidad('a', 't1')],
      [tipo('t1', 'Área', 1)],
    );
    expect(tonoClase(renombrado, unidad('a', 't1'))).toBe('org-box--tono-1');
  });
});

describe('tipoMeta and unidadLabel', () => {
  it('mark the archived Unidades', () => {
    expect(tipoMeta('Comité', false)).toBe('Comité');
    expect(tipoMeta('Comité', true)).toBe('Comité · archivada');
    expect(unidadLabel('Pro-Templo', 'Comité', true)).toBe('Pro-Templo, Comité, archivada');
  });
});
