import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const config = vi.hoisted(() => ({
  url: 'https://placeholder-url.supabase.co',
  anonKey: 'placeholder-anon-key',
  isSimulationMode: true,
}));
const supabase = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }));
vi.mock('../supabaseConfig', () => ({ supabaseConfig: config }));
vi.mock('../supabaseClient', () => ({ supabase }));

import { cargosApi, type Cargo } from './cargos';
import {
  SIN_PERMISO_CATALOGOS,
  catalogosApi,
  enOrden,
  puedeEditarCatalogos,
  validarNombreDeCatalogo,
} from './catalogos';
import { organizacionApi, tiposActivos, type TipoUnidad } from './organizacion';
import { SIMULATED_IGLESIA } from './simulatedTenants';

const IGLESIA = { id: SIMULATED_IGLESIA.id, nombre: SIMULATED_IGLESIA.nombre };
const SECRETARIO = { id: 'u-marta', roles: ['secretario'] };
const ADMINISTRADOR = { roles: ['admin_iglesia'] };
const PASTOR = { roles: ['pastor'] };

const nombres = (elementos: readonly { nombre: string }[]) => elementos.map((e) => e.nombre);

async function tiposDemo(): Promise<TipoUnidad[]> {
  return [...(await organizacionApi.cargar(IGLESIA)).tipos];
}

async function cargosDemo(): Promise<Cargo[]> {
  return [
    ...(await cargosApi.cargar(IGLESIA, await organizacionApi.cargar(IGLESIA), SECRETARIO))
      .catalogo,
  ];
}

describe('Who keeps the catalogs', () => {
  it('is the Administrador and the Secretario, and nobody else', () => {
    expect(puedeEditarCatalogos(ADMINISTRADOR)).toBe(true);
    expect(puedeEditarCatalogos(SECRETARIO)).toBe(true);
    expect(puedeEditarCatalogos(PASTOR)).toBe(false);
    expect(puedeEditarCatalogos({ roles: ['tesorero', 'auditor'] })).toBe(false);
    expect(puedeEditarCatalogos(null)).toBe(false);
  });
});

describe('The name of an element', () => {
  const tipos: TipoUnidad[] = [
    { id: 't-1', nombre: 'Ministerio', orden: 1, activo: true },
    { id: 't-2', nombre: 'Comité', orden: 2, activo: false },
  ];

  it('is written, fits, and is not another element’s, whatever its case or accents', () => {
    expect(validarNombreDeCatalogo('Tipo de unidad', tipos, '   ')).toBe(
      'Escribe el nombre del Tipo de unidad.',
    );
    expect(validarNombreDeCatalogo('Tipo de unidad', tipos, 'x'.repeat(61))).toBe(
      'El nombre de un Tipo de unidad admite hasta 60 caracteres.',
    );
    expect(validarNombreDeCatalogo('Tipo de unidad', tipos, ' comite ')).toBe(
      'Ya hay un Tipo de unidad «Comité».',
    );
    expect(validarNombreDeCatalogo('Tipo de unidad', tipos, 'Célula')).toBeNull();
  });

  it('may stay the same when the element is renamed', () => {
    expect(validarNombreDeCatalogo('Tipo de unidad', tipos, 'MINISTERIO', 't-1')).toBeNull();
  });
});

describe('The catalogs in the simulation', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('creates a Tipo de unidad last, and the Organigrama offers it', async () => {
    const tipos = await catalogosApi.tipos.crear(
      IGLESIA,
      await tiposDemo(),
      { nombre: '  Célula ' },
      SECRETARIO,
    );

    expect(nombres(tipos)).toEqual(['Ministerio', 'Consejo', 'Comité', 'Célula']);
    expect(nombres(tiposActivos(await organizacionApi.cargar(IGLESIA)))).toContain('Célula');
  });

  it('creates a Cargo de liderazgo, kept with the other Cargos', async () => {
    await catalogosApi.cargos.crear(
      IGLESIA,
      await cargosDemo(),
      { nombre: 'Maestro', liderazgo: true },
      ADMINISTRADOR,
    );

    const maestro = (await cargosDemo()).find((c) => c.nombre === 'Maestro');
    expect(maestro).toMatchObject({ liderazgo: true, activo: true, orden: 8 });
  });

  it('refuses a name another element has', async () => {
    await expect(
      catalogosApi.cargos.crear(
        IGLESIA,
        await cargosDemo(),
        { nombre: 'lider', liderazgo: false },
        SECRETARIO,
      ),
    ).rejects.toThrow('Ya hay un Cargo «Líder».');
  });

  it('lets no other Role change a catalog', async () => {
    const tipos = await tiposDemo();
    await expect(
      catalogosApi.tipos.crear(IGLESIA, tipos, { nombre: 'Célula' }, PASTOR),
    ).rejects.toThrow(SIN_PERMISO_CATALOGOS);
    await expect(
      catalogosApi.tipos.cambiar(IGLESIA, tipos, tipos[0].id, { activo: false }, PASTOR),
    ).rejects.toThrow(SIN_PERMISO_CATALOGOS);
    await expect(catalogosApi.tipos.borrar(IGLESIA, tipos, tipos[2].id, PASTOR)).rejects.toThrow(
      SIN_PERMISO_CATALOGOS,
    );
    expect(await tiposDemo()).toEqual(tipos);
  });

  it('changes only what is given: an undefined value leaves it as it is', async () => {
    const tipos = await tiposDemo();

    await catalogosApi.tipos.cambiar(
      IGLESIA,
      tipos,
      tipos[1].id,
      { nombre: undefined, activo: false },
      SECRETARIO,
    );

    expect((await tiposDemo())[1]).toEqual({ ...tipos[1], activo: false });
  });

  it('renames and deactivates a Tipo in use: its Unidades keep showing it, new ones are not offered it', async () => {
    const tipos = await tiposDemo();
    const ministerio = tipos.find((t) => t.nombre === 'Ministerio');
    if (!ministerio) throw new Error('The demo has no Ministerio');

    await catalogosApi.tipos.cambiar(
      IGLESIA,
      tipos,
      ministerio.id,
      { nombre: 'Ministerio general', activo: false },
      SECRETARIO,
    );

    const org = await organizacionApi.cargar(IGLESIA);
    const jovenes = org.unidad('demo-u-jovenes');
    if (!jovenes) throw new Error('The demo has no Jóvenes');
    expect(org.tipoNombre(jovenes)).toBe('Ministerio general');
    expect(nombres(tiposActivos(org))).not.toContain('Ministerio general');
  });

  it('deactivates a Cargo in use and marks it of leadership: the Cargos given keep it', async () => {
    const catalogo = await cargosDemo();

    await catalogosApi.cargos.cambiar(
      IGLESIA,
      catalogo,
      'demo-cargo-miembro',
      { activo: false },
      SECRETARIO,
    );
    await catalogosApi.cargos.cambiar(
      IGLESIA,
      await cargosDemo(),
      'demo-cargo-anciano',
      { liderazgo: true },
      SECRETARIO,
    );

    const cargos = await cargosApi.cargar(
      IGLESIA,
      await organizacionApi.cargar(IGLESIA),
      SECRETARIO,
    );
    expect(cargos.cargo('demo-cargo-miembro')).toMatchObject({ activo: false });
    expect(
      cargos.integrantes('demo-u-jovenes').some((a) => a.cargoId === 'demo-cargo-miembro'),
    ).toBe(true);
    // A Cargo de liderazgo shows its Persona as a leader of the Unidad.
    expect(cargos.lideres('demo-u-ancianos')).toHaveLength(1);
  });

  it('moves an element one place, and does nothing past either end', async () => {
    const tipos = await tiposDemo();
    const comite = tipos[2];

    const subido = await catalogosApi.tipos.mover(IGLESIA, tipos, comite.id, -1, SECRETARIO);
    expect(nombres(subido)).toEqual(['Ministerio', 'Comité', 'Consejo']);
    expect(subido.map((t) => t.orden)).toEqual([1, 2, 3]);
    expect(nombres(await tiposDemo())).toEqual(['Ministerio', 'Comité', 'Consejo']);

    const primero = await catalogosApi.tipos.mover(IGLESIA, subido, subido[0].id, -1, SECRETARIO);
    expect(nombres(primero)).toEqual(['Ministerio', 'Comité', 'Consejo']);
  });

  it('deletes what was never used, but not what is in use, active or ended', async () => {
    const tipos = await catalogosApi.tipos.crear(
      IGLESIA,
      await tiposDemo(),
      { nombre: 'Célula' },
      SECRETARIO,
    );
    const celula = tipos.find((t) => t.nombre === 'Célula');
    if (!celula) throw new Error('Célula was not created');

    expect(nombres(await catalogosApi.tipos.borrar(IGLESIA, tipos, celula.id, SECRETARIO))).toEqual(
      ['Ministerio', 'Consejo', 'Comité'],
    );
    await expect(
      catalogosApi.tipos.borrar(IGLESIA, await tiposDemo(), tipos[0].id, SECRETARIO),
    ).rejects.toThrow(
      'El Tipo de unidad «Ministerio» está en uso: no se puede borrar. Puedes renombrarlo o desactivarlo.',
    );
    // Nobody is Miembro any more, but the Coro had one: the history keeps the Cargo.
    let cargos = await cargosApi.cargar(IGLESIA, await organizacionApi.cargar(IGLESIA), SECRETARIO);
    for (const id of ['demo-asignacion-7', 'demo-asignacion-8']) {
      cargos = await cargosApi.terminar(
        IGLESIA,
        await organizacionApi.cargar(IGLESIA),
        cargos,
        id,
        {
          nombre: 'Marta Ruiz',
          ...SECRETARIO,
        },
      );
    }
    expect(cargos.datos.activas.some((a) => a.cargoId === 'demo-cargo-miembro')).toBe(false);
    await expect(
      catalogosApi.cargos.borrar(IGLESIA, [...cargos.catalogo], 'demo-cargo-miembro', SECRETARIO),
    ).rejects.toThrow(
      'El Cargo «Miembro» está en uso: no se puede borrar. Puedes renombrarlo o desactivarlo.',
    );
  });
});

describe('The catalogs in Supabase', () => {
  const TIPOS: TipoUnidad[] = [
    { id: 't-1', nombre: 'Ministerio', orden: 1, activo: true },
    { id: 't-2', nombre: 'Consejo', orden: 2, activo: true },
    { id: 't-3', nombre: 'Comité', orden: 3, activo: true },
  ];

  beforeEach(() => {
    config.isSimulationMode = false;
    supabase.from.mockReset();
    supabase.rpc.mockReset();
  });
  afterEach(() => {
    config.isSimulationMode = true;
  });

  it('creates a Cargo last, with its mark of leadership', async () => {
    const single = vi.fn().mockResolvedValue({
      data: { id: 'c-9', nombre: 'Maestro', es_liderazgo: true, orden: 8, activo: true },
      error: null,
    });
    const insert = vi.fn().mockReturnValue({ select: () => ({ single }) });
    supabase.from.mockReturnValue({ insert });
    const catalogo: Cargo[] = [
      { id: 'c-1', nombre: 'Pastor', liderazgo: true, orden: 7, activo: true },
    ];

    const nuevos = await catalogosApi.cargos.crear(
      IGLESIA,
      catalogo,
      { nombre: ' Maestro ', liderazgo: true },
      SECRETARIO,
    );

    expect(supabase.from).toHaveBeenCalledWith('cargos');
    expect(insert).toHaveBeenCalledWith({
      nombre: 'Maestro',
      es_liderazgo: true,
      ong_id: IGLESIA.id,
      orden: 8,
    });
    expect(nombres(nuevos)).toEqual(['Pastor', 'Maestro']);
  });

  it('says which name is taken when the database refuses it', async () => {
    const single = vi
      .fn()
      .mockResolvedValue({ data: null, error: { code: '23505', message: 'dup' } });
    supabase.from.mockReturnValue({ insert: () => ({ select: () => ({ single }) }) });

    await expect(
      catalogosApi.tipos.crear(IGLESIA, TIPOS, { nombre: 'Célula' }, SECRETARIO),
    ).rejects.toThrow('Ya hay un Tipo de unidad «Célula».');
  });

  it('writes only what changes, and says when RLS kept it from saving', async () => {
    const maybeSingle = vi
      .fn()
      .mockResolvedValueOnce({
        data: { id: 't-3', nombre: 'Comité', orden: 3, activo: false },
        error: null,
      })
      .mockResolvedValueOnce({ data: null, error: null });
    const porIglesia = vi.fn().mockReturnValue({ select: () => ({ maybeSingle }) });
    const update = vi.fn().mockReturnValue({ eq: () => ({ eq: porIglesia }) });
    supabase.from.mockReturnValue({ update });

    const tipos = await catalogosApi.tipos.cambiar(
      IGLESIA,
      TIPOS,
      't-3',
      { activo: false },
      SECRETARIO,
    );

    expect(update).toHaveBeenCalledWith({ activo: false });
    expect(porIglesia).toHaveBeenCalledWith('ong_id', IGLESIA.id);
    expect(tipos[2]).toMatchObject({ nombre: 'Comité', activo: false });
    await expect(
      catalogosApi.tipos.cambiar(IGLESIA, TIPOS, 't-3', { nombre: 'Comisión' }, SECRETARIO),
    ).rejects.toThrow(
      'No se guardó: «Comité» ya no está en el catálogo o ya no puedes cambiarlo. Recarga la página.',
    );
  });

  it('orders the whole catalog in one command', async () => {
    supabase.rpc.mockResolvedValue({ data: null, error: null });

    const tipos = await catalogosApi.tipos.mover(IGLESIA, TIPOS, 't-1', 1, SECRETARIO);

    expect(supabase.rpc).toHaveBeenCalledWith('ordenar_catalogo', {
      p_catalogo: 'tipos_unidad',
      p_ids: ['t-2', 't-1', 't-3'],
      // The order the screen saw, so an order saved meanwhile is not undone.
      p_orden_visto: [2, 1, 3],
    });
    expect(tipos.map((t) => [t.id, t.orden])).toEqual([
      ['t-2', 1],
      ['t-1', 2],
      ['t-3', 3],
    ]);
  });

  it('passes on the message of a refused order', async () => {
    supabase.rpc.mockResolvedValue({
      data: null,
      error: {
        code: '23514',
        hint: 'organigrama',
        message:
          'El catálogo cambió mientras lo ordenabas. Recarga la página e inténtalo de nuevo.',
      },
    });

    await expect(catalogosApi.tipos.mover(IGLESIA, TIPOS, 't-2', -1, SECRETARIO)).rejects.toThrow(
      'El catálogo cambió mientras lo ordenabas.',
    );
  });

  it('deletes what was never used; the database refuses what is in use, with its message', async () => {
    const select = vi
      .fn()
      .mockResolvedValueOnce({ data: [{ id: 't-3' }], error: null })
      .mockResolvedValueOnce({
        data: null,
        error: {
          code: '23514',
          hint: 'organigrama',
          message:
            'El Tipo de unidad «Ministerio» está en uso: no se puede borrar. Puedes renombrarlo o desactivarlo.',
        },
      })
      .mockResolvedValueOnce({ data: [], error: null });
    const porIglesia = vi.fn().mockReturnValue({ select });
    supabase.from.mockReturnValue({ delete: () => ({ eq: () => ({ eq: porIglesia }) }) });

    expect(nombres(await catalogosApi.tipos.borrar(IGLESIA, TIPOS, 't-3', SECRETARIO))).toEqual([
      'Ministerio',
      'Consejo',
    ]);
    expect(porIglesia).toHaveBeenCalledWith('ong_id', IGLESIA.id);
    await expect(catalogosApi.tipos.borrar(IGLESIA, TIPOS, 't-1', SECRETARIO)).rejects.toThrow(
      'El Tipo de unidad «Ministerio» está en uso',
    );
    // Someone deleted it before, or RLS kept it: nothing was deleted.
    await expect(catalogosApi.tipos.borrar(IGLESIA, TIPOS, 't-2', SECRETARIO)).rejects.toThrow(
      'No se guardó: «Consejo» ya no está en el catálogo',
    );
  });

  it('keeps its order by orden, then by name', () => {
    expect(
      nombres(
        enOrden([
          { id: 'b', nombre: 'Comité', orden: 2, activo: true },
          { id: 'a', nombre: 'Consejo', orden: 1, activo: true },
          { id: 'c', nombre: 'Célula', orden: 2, activo: true },
        ]),
      ),
    ).toEqual(['Consejo', 'Célula', 'Comité']);
  });
});
