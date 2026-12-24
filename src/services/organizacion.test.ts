import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const config = vi.hoisted(() => ({
  url: 'https://placeholder-url.supabase.co',
  anonKey: 'placeholder-anon-key',
  isSimulationMode: true,
}));
const supabase = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }));
vi.mock('../supabaseConfig', () => ({ supabaseConfig: config }));
vi.mock('../supabaseClient', () => ({ supabase }));

import {
  SIN_PERMISO_ORGANIGRAMA,
  crearOrganizacion,
  destinosDeMovimiento,
  organizacionApi,
  puedeEditarEstructura,
  validarArchivo,
  unidadDeLaUrl,
  urlDeUnidad,
  validarMovimiento,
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

// ── Moving a Unidad (#94) ─────────────────────────────────────────────────────────────
// raíz ─┬─ Alabanza
//       ├─ Jóvenes ── Adolescentes ── Células
//       └─ Pro-Templo (archivada)
const ARBOL = crearOrganizacion(
  [
    ...UNIDADES.filter((u) => u.id === 'u-raiz' || u.id === 'u-jov'),
    { id: 'u-ado', nombre: 'Adolescentes', tipoId: 't-min', parentId: 'u-jov', archivada: false },
    { id: 'u-cel', nombre: 'Células', tipoId: 't-min', parentId: 'u-ado', archivada: false },
    { id: 'u-ala', nombre: 'Alabanza', tipoId: 't-min', parentId: 'u-raiz', archivada: false },
    { id: 'u-pro', nombre: 'Pro-Templo', tipoId: 't-min', parentId: 'u-raiz', archivada: true },
  ],
  TIPOS,
);
const ids = (unidades: Unidad[]) => unidades.map((u) => u.id);

describe('Moving a Unidad in the simulation', () => {
  beforeEach(() => localStorage.clear());

  it('offers every Unidad outside its own branch that is not archived, but the one it hangs from', () => {
    expect(ids(destinosDeMovimiento(ARBOL, 'u-ado'))).toEqual(['u-raiz', 'u-ala']);
    expect(ids(destinosDeMovimiento(ARBOL, 'u-jov'))).toEqual(['u-ala']);
    expect(destinosDeMovimiento(ARBOL, 'u-raiz')).toEqual([]);
  });

  it('refuses the root, its own branch, an archived Unidad and a Unidad it does not know', () => {
    expect(validarMovimiento(ARBOL, 'u-ado', 'u-ala')).toBeNull();
    expect(validarMovimiento(ARBOL, 'u-raiz', 'u-ala')).toBe('La raíz de la Iglesia no se mueve.');
    const dentro = 'Una Unidad no puede quedar dentro de sí misma ni de sus sub-unidades.';
    expect(validarMovimiento(ARBOL, 'u-jov', 'u-jov')).toBe(dentro);
    expect(validarMovimiento(ARBOL, 'u-jov', 'u-cel')).toBe(dentro);
    expect(validarMovimiento(ARBOL, 'u-ado', 'u-pro')).toBe(
      'Una Unidad archivada no admite sub-Unidades nuevas.',
    );
    expect(validarMovimiento(ARBOL, 'u-ado', 'otra-iglesia')).toBe(
      'Elige una Unidad superior del Organigrama de tu Iglesia.',
    );
    expect(validarMovimiento(ARBOL, 'no-existe', 'u-ala')).toBe(
      'No encontramos esa Unidad en el Organigrama de tu Iglesia.',
    );
  });

  it('moves a Unidad with its whole branch, and keeps it', async () => {
    const movida = await organizacionApi.moverUnidad(IGLESIA, ARBOL, 'u-ado', 'u-ala', SECRETARIO);

    expect(ids(movida.ruta('u-cel'))).toEqual(['u-raiz', 'u-ala', 'u-ado', 'u-cel']);
    expect(movida.hijos('u-jov', true)).toEqual([]);
    const guardada = await organizacionApi.cargar(IGLESIA);
    expect(ids(guardada.ruta('u-cel'))).toEqual(['u-raiz', 'u-ala', 'u-ado', 'u-cel']);
  });

  it('changes nothing when the Unidad already hangs from there', async () => {
    await expect(
      organizacionApi.moverUnidad(IGLESIA, ARBOL, 'u-ado', 'u-jov', ADMINISTRADOR),
    ).resolves.toBe(ARBOL);
  });

  it.each([
    ['renamed', () => organizacionApi.renombrar(IGLESIA, ARBOL, 'u-pro', 'Obras', SECRETARIO)],
    ['retyped', () => organizacionApi.cambiarTipo(IGLESIA, ARBOL, 'u-pro', 't-con', SECRETARIO)],
    ['moved', () => organizacionApi.moverUnidad(IGLESIA, ARBOL, 'u-pro', 'u-ala', SECRETARIO)],
  ])('an archived Unidad is not %s (#102)', async (_cambio, cambiar) => {
    await expect(cambiar()).rejects.toThrow(
      'Una Unidad archivada no se edita: conserva su nombre, su Tipo y su lugar.',
    );
  });

  it('refuses a move against the rules, and any move to the other Roles de sistema', async () => {
    await expect(
      organizacionApi.moverUnidad(IGLESIA, ARBOL, 'u-jov', 'u-cel', SECRETARIO),
    ).rejects.toThrow('Una Unidad no puede quedar dentro de sí misma ni de sus sub-unidades.');
    for (const rol of ['pastor', 'lider_ministerio', 'tesorero', 'auditor_iglesia']) {
      await expect(
        organizacionApi.moverUnidad(IGLESIA, ARBOL, 'u-ado', 'u-ala', { roles: [rol] }),
      ).rejects.toThrow(SIN_PERMISO_ORGANIGRAMA);
    }
  });
});

describe('Moving a Unidad with Supabase', () => {
  beforeEach(() => {
    config.isSimulationMode = false;
  });

  afterEach(() => {
    config.isSimulationMode = true;
    supabase.rpc.mockReset();
  });

  function rpcResponde(respuesta: { data: unknown; error: unknown }) {
    supabase.rpc.mockReturnValue({ single: () => Promise.resolve(respuesta) });
  }

  it('moves with the atomic command of the database, and shows the Unidad where it landed', async () => {
    rpcResponde({
      data: {
        id: 'u-ado',
        nombre: 'Adolescentes',
        tipo_unidad_id: 't-min',
        unidad_superior_id: 'u-ala',
        archivada_at: null,
      },
      error: null,
    });

    const movida = await organizacionApi.moverUnidad(
      IGLESIA,
      ARBOL,
      'u-ado',
      'u-ala',
      ADMINISTRADOR,
    );

    expect(supabase.rpc).toHaveBeenCalledWith('mover_unidad', {
      p_unidad_id: 'u-ado',
      p_destino_id: 'u-ala',
    });
    expect(ids(movida.ruta('u-cel'))).toEqual(['u-raiz', 'u-ala', 'u-ado', 'u-cel']);
  });

  it('explains a move the database refuses', async () => {
    const mover = () => organizacionApi.moverUnidad(IGLESIA, ARBOL, 'u-ado', 'u-ala', SECRETARIO);

    rpcResponde({
      data: null,
      error: {
        code: 'P0002',
        message: 'No encontramos esa Unidad en el Organigrama de tu Iglesia.',
        hint: 'organigrama',
      },
    });
    await expect(mover()).rejects.toThrow(
      'No encontramos esa Unidad en el Organigrama de tu Iglesia.',
    );

    rpcResponde({ data: null, error: { code: '42501', message: 'Solo el Administrador…' } });
    await expect(mover()).rejects.toThrow(SIN_PERMISO_ORGANIGRAMA);

    rpcResponde({
      data: null,
      error: { code: '57014', message: 'canceling statement due to lock timeout' },
    });
    await expect(mover()).rejects.toThrow(
      'No se pudo guardar el cambio en el Organigrama. Inténtalo de nuevo.',
    );
  });
});

describe('Archiving a Unidad in the simulation', () => {
  beforeEach(() => localStorage.clear());

  const SECRETARIA = { nombre: 'Marta Ruiz', roles: ['secretario'] };

  it('refuses the root, an archived Unidad, one with active sub-Unidades and one it does not know', () => {
    expect(validarArchivo(ARBOL, 'u-ala')).toBeNull();
    expect(validarArchivo(ARBOL, 'u-cel')).toBeNull();
    expect(validarArchivo(ARBOL, 'u-raiz')).toBe('La raíz del Organigrama no se archiva.');
    expect(validarArchivo(ARBOL, 'u-pro')).toBe('Esa Unidad ya está archivada.');
    expect(validarArchivo(ARBOL, 'u-jov')).toBe(
      'No se puede archivar «Jóvenes» mientras tenga sub-Unidades activas: archívalas o muévelas primero.',
    );
    expect(validarArchivo(ARBOL, 'no-existe')).toBe(
      'No encontramos esa Unidad en el Organigrama de tu Iglesia.',
    );
  });

  it('archives a Unidad, which then hides unless the archived ones are shown, and keeps it', async () => {
    const archivada = await organizacionApi.archivar(IGLESIA, ARBOL, 'u-ala', SECRETARIA);

    expect(archivada.unidad('u-ala')?.archivada).toBe(true);
    expect(ids(archivada.hijos('u-raiz', false))).not.toContain('u-ala');
    expect(ids(archivada.hijos('u-raiz', true))).toContain('u-ala');
    const guardada = await organizacionApi.cargar(IGLESIA);
    expect(guardada.unidad('u-ala')?.archivada).toBe(true);
  });

  it('a Unidad whose sub-Unidades are all archived is archived', async () => {
    const sinActivas = crearOrganizacion(
      ARBOL.unidades.map((u) => (u.id === 'u-cel' ? { ...u, archivada: true } : u)),
      ARBOL.tipos,
    );
    expect(validarArchivo(sinActivas, 'u-ado')).toBeNull();
  });

  it('refuses archiving against the rules, and any archiving to the other Roles de sistema', async () => {
    await expect(organizacionApi.archivar(IGLESIA, ARBOL, 'u-jov', SECRETARIA)).rejects.toThrow(
      'mientras tenga sub-Unidades activas',
    );
    for (const rol of ['pastor', 'lider_ministerio', 'tesorero', 'auditor_iglesia']) {
      await expect(
        organizacionApi.archivar(IGLESIA, ARBOL, 'u-ala', { nombre: 'Juan', roles: [rol] }),
      ).rejects.toThrow(SIN_PERMISO_ORGANIGRAMA);
    }
  });
});

describe('Archiving a Unidad with Supabase', () => {
  beforeEach(() => {
    config.isSimulationMode = false;
  });

  afterEach(() => {
    config.isSimulationMode = true;
    supabase.rpc.mockReset();
  });

  const ADMINISTRADORA = { nombre: 'Elena Mora', roles: ['admin_iglesia'] };

  it('archives with the atomic command of the database', async () => {
    supabase.rpc.mockReturnValue({
      single: () =>
        Promise.resolve({
          data: {
            id: 'u-ala',
            nombre: 'Alabanza',
            tipo_unidad_id: 't-min',
            unidad_superior_id: 'u-raiz',
            archivada_at: '2026-12-09T15:00:00Z',
          },
          error: null,
        }),
    });

    const archivada = await organizacionApi.archivar(IGLESIA, ARBOL, 'u-ala', ADMINISTRADORA);

    expect(supabase.rpc).toHaveBeenCalledWith('archivar_unidad', { p_unidad_id: 'u-ala' });
    expect(archivada.unidad('u-ala')?.archivada).toBe(true);
  });

  it('explains an archiving the database refuses', async () => {
    const mensaje =
      'No se puede archivar «Alabanza» mientras tenga sub-Unidades activas: archívalas o muévelas primero.';
    supabase.rpc.mockReturnValue({
      single: () =>
        Promise.resolve({
          data: null,
          error: { code: '23514', message: mensaje, hint: 'organigrama' },
        }),
    });

    await expect(organizacionApi.archivar(IGLESIA, ARBOL, 'u-ala', ADMINISTRADORA)).rejects.toThrow(
      mensaje,
    );
  });
});

describe('the address of the Organigrama opened on a Unidad (#99)', () => {
  it('goes there and back', () => {
    expect(urlDeUnidad('u 1/2')).toBe('/app/estructura?unidad=u%201%2F2');
    expect(unidadDeLaUrl('?unidad=u%201%2F2')).toBe('u 1/2');
    expect(unidadDeLaUrl('')).toBeNull();
    expect(unidadDeLaUrl('?unidad=')).toBeNull();
  });
});
