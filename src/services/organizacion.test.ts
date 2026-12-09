import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const config = vi.hoisted(() => ({
  url: 'https://placeholder-url.supabase.co',
  anonKey: 'placeholder-anon-key',
  isSimulationMode: true,
}));
const supabase = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock('../supabaseConfig', () => ({ supabaseConfig: config }));
vi.mock('../supabaseClient', () => ({ supabase }));

import {
  SIN_PERMISO_ORGANIGRAMA,
  crearOrganizacion,
  organizacionApi,
  puedeEditarEstructura,
  type TipoUnidad,
  type Unidad,
} from './organizacion';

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

// ── Editing the Unidades (#93): sub-Unidades, names and Tipos ─────────────────────────
const ADMINISTRADOR = { roles: ['admin_iglesia'] };
const SECRETARIO = { roles: ['secretario'] };
const MINISTERIO = 'demo-tipo-ministerio';

const TIPOS: TipoUnidad[] = [
  { id: 't-min', nombre: 'Ministerio', orden: 1, activo: true },
  { id: 't-con', nombre: 'Consejo', orden: 2, activo: false },
];
const UNIDADES: Unidad[] = [
  {
    id: 'u-raiz',
    nombre: 'Iglesia Bautista Emanuel',
    tipoId: null,
    parentId: null,
    archivada: false,
  },
  { id: 'u-jov', nombre: 'Jóvenes', tipoId: 't-min', parentId: 'u-raiz', archivada: false },
  { id: 'u-anc', nombre: 'Ancianos', tipoId: 't-con', parentId: 'u-raiz', archivada: false },
];

describe('Unidades del Organigrama in the simulation', () => {
  beforeEach(() => localStorage.clear());

  it('lets only the Administrador and the Secretario change the structure', () => {
    expect(puedeEditarEstructura({ roles: ['admin_iglesia'] })).toBe(true);
    expect(puedeEditarEstructura({ roles: ['administrador'] })).toBe(true);
    expect(puedeEditarEstructura({ roles: ['pastor', 'secretario'] })).toBe(true);
    for (const rol of ['pastor', 'lider_ministerio', 'tesorero', 'auditor_iglesia']) {
      expect(puedeEditarEstructura({ roles: [rol] })).toBe(false);
    }
    expect(puedeEditarEstructura(null)).toBe(false);
  });

  it('adds a sub-Unidad below a Unidad that is not archived, and keeps it', async () => {
    const org = await organizacionApi.cargar(IGLESIA);

    const nueva = await organizacionApi.agregarSubunidad(
      IGLESIA,
      org,
      { padreId: 'demo-u-coro', nombre: '  Coro de Niños ', tipoId: MINISTERIO },
      SECRETARIO,
    );

    expect(nombres(nueva.hijos('demo-u-coro', false))).toEqual(['Coro de Niños']);
    const recargada = await organizacionApi.cargar(IGLESIA);
    expect(nombres(recargada.hijos('demo-u-coro', false))).toEqual(['Coro de Niños']);
  });

  it('refuses a sub-Unidad below an archived Unidad, with an inactive Tipo or without a name', async () => {
    const demo = await organizacionApi.cargar(IGLESIA);
    const agregar = (org: typeof demo, padreId: string, nombre: string, tipoId: string) =>
      organizacionApi.agregarSubunidad(IGLESIA, org, { padreId, nombre, tipoId }, ADMINISTRADOR);

    await expect(agregar(demo, 'demo-u-pro-templo', 'Obras', MINISTERIO)).rejects.toThrow(
      'Una Unidad archivada no admite sub-Unidades nuevas.',
    );
    await expect(agregar(demo, demo.raiz.id, '   ', MINISTERIO)).rejects.toThrow(
      'Escribe el nombre de la Unidad.',
    );
    await expect(agregar(demo, demo.raiz.id, 'x'.repeat(121), MINISTERIO)).rejects.toThrow(
      'El nombre de una Unidad admite hasta 120 caracteres.',
    );
    const conInactivo = crearOrganizacion(UNIDADES, TIPOS);
    await expect(agregar(conInactivo, 'u-raiz', 'Consejo nuevo', 't-con')).rejects.toThrow(
      'Elige un Tipo de unidad activo.',
    );
    expect(localStorage.length).toBe(0);
  });

  it('renames a Unidad and changes its Tipo; the root keeps the Iglesia’s name and has no Tipo', async () => {
    const org = await organizacionApi.cargar(IGLESIA);

    const renombrada = await organizacionApi.renombrar(
      IGLESIA,
      org,
      'demo-u-coro',
      ' Coro Unido ',
      ADMINISTRADOR,
    );
    const otroTipo = await organizacionApi.cambiarTipo(
      IGLESIA,
      renombrada,
      'demo-u-coro',
      'demo-tipo-comite',
      SECRETARIO,
    );

    const coro = (await organizacionApi.cargar(IGLESIA)).unidad('demo-u-coro');
    expect(coro).toMatchObject({ nombre: 'Coro Unido', tipoId: 'demo-tipo-comite' });
    expect(otroTipo.tipoNombre(otroTipo.unidad('demo-u-coro') as Unidad)).toBe('Comité');
    await expect(
      organizacionApi.renombrar(IGLESIA, org, org.raiz.id, 'Otra', ADMINISTRADOR),
    ).rejects.toThrow(
      'La raíz lleva el nombre de la Iglesia: cámbialo en el Perfil de la Iglesia.',
    );
    await expect(
      organizacionApi.cambiarTipo(IGLESIA, org, org.raiz.id, MINISTERIO, ADMINISTRADOR),
    ).rejects.toThrow('La raíz no tiene Tipo de unidad.');
    await expect(
      organizacionApi.cambiarTipo(
        IGLESIA,
        crearOrganizacion(UNIDADES, TIPOS),
        'u-jov',
        't-con',
        ADMINISTRADOR,
      ),
    ).rejects.toThrow('Elige un Tipo de unidad activo.');
  });

  it('refuses every structure change to the other Roles de sistema', async () => {
    const org = await organizacionApi.cargar(IGLESIA);
    for (const rol of ['pastor', 'lider_ministerio', 'tesorero', 'auditor_iglesia']) {
      const actor = { roles: [rol] };
      await expect(
        organizacionApi.agregarSubunidad(
          IGLESIA,
          org,
          { padreId: org.raiz.id, nombre: 'Nueva', tipoId: MINISTERIO },
          actor,
        ),
      ).rejects.toThrow(SIN_PERMISO_ORGANIGRAMA);
      await expect(
        organizacionApi.renombrar(IGLESIA, org, 'demo-u-coro', 'Otro', actor),
      ).rejects.toThrow(SIN_PERMISO_ORGANIGRAMA);
      await expect(
        organizacionApi.cambiarTipo(IGLESIA, org, 'demo-u-coro', 'demo-tipo-comite', actor),
      ).rejects.toThrow(SIN_PERMISO_ORGANIGRAMA);
    }
    expect(localStorage.length).toBe(0);
  });

  it('names the root after the Iglesia also when its Organigrama was changed', async () => {
    const org = await organizacionApi.cargar(IGLESIA);
    await organizacionApi.agregarSubunidad(
      IGLESIA,
      org,
      { padreId: org.raiz.id, nombre: 'Nuevo Ministerio', tipoId: MINISTERIO },
      ADMINISTRADOR,
    );

    const renombrada = await organizacionApi.cargar({ ...IGLESIA, nombre: 'Iglesia Emanuel' });

    expect(renombrada.raiz.nombre).toBe('Iglesia Emanuel');
    expect(nombres(renombrada.hijos(renombrada.raiz.id, false))).toContain('Nuevo Ministerio');
  });
});

describe('Unidades del Organigrama with Supabase', () => {
  const org = crearOrganizacion(UNIDADES, TIPOS);

  beforeEach(() => {
    config.isSimulationMode = false;
  });

  afterEach(() => {
    config.isSimulationMode = true;
    supabase.from.mockReset();
  });

  function insertResponde(respuesta: { data: unknown; error: unknown }) {
    const insert = vi.fn(() => ({ select: () => ({ single: () => Promise.resolve(respuesta) }) }));
    supabase.from.mockReturnValue({ insert });
    return insert;
  }

  it('adds the sub-Unidad in the Iglesia, below its Unidad and with its Tipo', async () => {
    const insert = insertResponde({
      data: {
        id: 'u-new',
        nombre: 'Adolescentes',
        tipo_unidad_id: 't-min',
        unidad_superior_id: 'u-jov',
        archivada_at: null,
      },
      error: null,
    });

    const nueva = await organizacionApi.agregarSubunidad(
      IGLESIA,
      org,
      { padreId: 'u-jov', nombre: ' Adolescentes ', tipoId: 't-min' },
      SECRETARIO,
    );

    expect(supabase.from).toHaveBeenCalledWith('unidades');
    expect(insert).toHaveBeenCalledWith({
      ong_id: IGLESIA.id,
      nombre: 'Adolescentes',
      tipo_unidad_id: 't-min',
      unidad_superior_id: 'u-jov',
    });
    expect(nombres(nueva.hijos('u-jov', false))).toEqual(['Adolescentes']);
  });

  it('explains the refusals of the Organigrama’s rules, and gives a plain message for the rest', async () => {
    const agregar = () =>
      organizacionApi.agregarSubunidad(
        IGLESIA,
        org,
        { padreId: 'u-jov', nombre: 'Adolescentes', tipoId: 't-min' },
        SECRETARIO,
      );

    insertResponde({
      data: null,
      error: {
        code: '23514',
        message: 'Una Unidad archivada no admite sub-Unidades nuevas.',
        hint: 'organigrama',
      },
    });
    await expect(agregar()).rejects.toThrow('Una Unidad archivada no admite sub-Unidades nuevas.');

    insertResponde({
      data: null,
      error: { code: '42501', message: 'new row violates row-level security' },
    });
    await expect(agregar()).rejects.toThrow(SIN_PERMISO_ORGANIGRAMA);

    insertResponde({
      data: null,
      error: {
        code: '23514',
        message:
          'new row for relation "unidades" violates check constraint "unidades_nombre_valido"',
      },
    });
    await expect(agregar()).rejects.toThrow(
      'No se pudo guardar el cambio en el Organigrama. Inténtalo de nuevo.',
    );
  });

  it('renames in the Iglesia, and says so when nothing was saved', async () => {
    const update = vi.fn();
    const respuestas = [
      {
        data: {
          id: 'u-jov',
          nombre: 'Juventud',
          tipo_unidad_id: 't-min',
          unidad_superior_id: 'u-raiz',
          archivada_at: null,
        },
        error: null,
      },
      { data: null, error: null },
    ];
    const eqOng = vi.fn(() => ({
      select: () => ({ maybeSingle: () => Promise.resolve(respuestas.shift()) }),
    }));
    update.mockReturnValue({ eq: () => ({ eq: eqOng }) });
    supabase.from.mockReturnValue({ update });

    const renombrada = await organizacionApi.renombrar(
      IGLESIA,
      org,
      'u-jov',
      'Juventud',
      SECRETARIO,
    );

    expect(update).toHaveBeenCalledWith({ nombre: 'Juventud' });
    expect(eqOng).toHaveBeenCalledWith('ong_id', IGLESIA.id);
    expect(renombrada.unidad('u-jov')?.nombre).toBe('Juventud');
    await expect(
      organizacionApi.cambiarTipo(IGLESIA, org, 'u-jov', 't-min', SECRETARIO),
    ).rejects.toThrow(SIN_PERMISO_ORGANIGRAMA);
  });
});
