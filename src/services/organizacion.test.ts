import { afterEach, describe, expect, it, vi } from 'vitest';

const config = vi.hoisted(() => ({
  url: 'https://placeholder-url.supabase.co',
  anonKey: 'placeholder-anon-key',
  isSimulationMode: true,
}));
const supabase = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock('../supabaseConfig', () => ({ supabaseConfig: config }));
vi.mock('../supabaseClient', () => ({ supabase }));

import { crearOrganizacion, organizacionApi, type Unidad } from './organizacion';

const IGLESIA = { id: 'iglesia-demo', nombre: 'Iglesia Bautista Emanuel' };
const nombres = (unidades: Unidad[]) => unidades.map((u) => u.nombre);

describe('Módulo Organización in the simulation', () => {
  it('starts at the root, named after the Iglesia and shown as «Iglesia»', async () => {
    const org = await organizacionApi.cargar(IGLESIA);

    expect(org.raiz.nombre).toBe('Iglesia Bautista Emanuel');
    expect(org.raiz.parentId).toBeNull();
    expect(org.tipoNombre(org.raiz)).toBe('Iglesia');
  });

  it('lists the sub-Unidades ordered by Tipo and name, without the archived ones', async () => {
    const org = await organizacionApi.cargar(IGLESIA);

    const hijos = org.hijos(org.raiz.id, false);

    expect(nombres(hijos).slice(0, 3)).toEqual([
      'Ministerio de Alabanza',
      'Ministerio de Caballeros',
      'Ministerio de Damas',
    ]);
    expect(nombres(hijos)).toContain('Consejo de Ancianos');
    expect(nombres(hijos)).toContain('Comité de Finanzas');
    expect(nombres(hijos)).not.toContain('Comité Pro-Templo');
    expect(hijos.every((u) => !u.archivada)).toBe(true);
  });

  it('adds the archived sub-Unidades at the end when asked', async () => {
    const org = await organizacionApi.cargar(IGLESIA);

    const hijos = org.hijos(org.raiz.id, true);

    expect(hijos.at(-1)).toMatchObject({ nombre: 'Comité Pro-Templo', archivada: true });
    expect(hijos).toHaveLength(org.hijos(org.raiz.id, false).length + 1);
  });

  it('has Ministerios with sub-ministerios', async () => {
    const org = await organizacionApi.cargar(IGLESIA);
    const jovenes = org.hijos(org.raiz.id, false).find((u) => u.nombre === 'Ministerio de Jóvenes');

    expect(nombres(org.hijos(jovenes?.id ?? '', false))).toEqual([
      'Adolescentes',
      'Jóvenes Adultos',
    ]);
  });

  it('walks the path from the root down to a Unidad', async () => {
    const org = await organizacionApi.cargar(IGLESIA);

    expect(nombres(org.ruta('demo-u-discipulado'))).toEqual([
      'Iglesia Bautista Emanuel',
      'Ministerio de Jóvenes',
      'Adolescentes',
      'Discipulado de Adolescentes',
    ]);
    expect(org.ruta(org.raiz.id)).toEqual([org.raiz]);
    expect(org.ruta('no-existe')).toEqual([]);
  });

  it('names the Tipo de unidad of each Unidad', async () => {
    const org = await organizacionApi.cargar(IGLESIA);

    expect(org.tipoNombre(org.unidad('demo-u-finanzas') as Unidad)).toBe('Comité');
    expect(org.tipoNombre(org.unidad('demo-u-ancianos') as Unidad)).toBe('Consejo');
  });
});

describe('crearOrganizacion', () => {
  it('says so when the Iglesia has no root', () => {
    expect(() => crearOrganizacion([], [])).toThrow('todavía no tiene su Organigrama');
  });

  it('lists the Tipos de unidad in their order', () => {
    const raiz: Unidad = {
      id: 'r',
      nombre: 'Iglesia',
      tipoId: null,
      parentId: null,
      archivada: false,
    };
    const org = crearOrganizacion(
      [raiz],
      [
        { id: 't3', nombre: 'Comité', orden: 3, activo: true },
        { id: 't1', nombre: 'Ministerio', orden: 1, activo: true },
        { id: 't2', nombre: 'Consejo', orden: 2, activo: true },
      ],
    );
    expect(org.tipos.map((t) => t.nombre)).toEqual(['Ministerio', 'Consejo', 'Comité']);
  });
});

describe('Módulo Organización with Supabase', () => {
  afterEach(() => {
    config.isSimulationMode = true;
    supabase.from.mockReset();
  });

  it('gives a plain message, without the database error, when it cannot load', async () => {
    config.isSimulationMode = false;
    const failure = { message: 'permission denied for table unidades' };
    supabase.from.mockReturnValue({
      select: () => ({ eq: () => Promise.resolve({ data: null, error: failure }) }),
    });

    const carga = organizacionApi.cargar(IGLESIA);

    await expect(carga).rejects.toThrow(
      'No se pudo cargar el Organigrama. Revisa tu conexión e inténtalo de nuevo.',
    );
    await expect(carga).rejects.toMatchObject({ cause: failure });
  });
});
