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
  CARGO_YA_TERMINADO,
  SIN_PERMISO_CARGOS,
  avisosDeAsignacion,
  avisosDeVisitanteConCargo,
  cargosActivos,
  cargosApi,
  crearCargos,
  puedeAsignarCargos,
  sinCargosEnUnidad,
  validarVisitante,
  validarAsignacion,
  type CargoDePersona,
  type CargosDeIglesia,
  type PersonaBuscada,
} from './cargos';
import { condicionApi } from './condicion';
import { organizacionApi, type Organizacion } from './organizacion';
import { personasDemoIglesia } from './personasDemo';
import { SIMULATED_IGLESIA } from './simulatedTenants';

const IGLESIA = { id: SIMULATED_IGLESIA.id, nombre: SIMULATED_IGLESIA.nombre };
const SECRETARIO = { nombre: 'Marta Ruiz', roles: ['secretario'] };
const ADMINISTRADOR = { nombre: 'Elena Mora', roles: ['admin_iglesia'] };
const PASTOR = { nombre: 'Juan Pérez', roles: ['pastor'] };
const JOVENES = 'demo-u-jovenes';
const LIDER = 'demo-cargo-lider';
const COLIDER = 'demo-cargo-colider';
const MIEMBRO = 'demo-cargo-miembro';
/** Today in Venezuela, where the Iglesias are. */
const hoy = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Caracas' });

/** The first Persona the search gives for the text. */
async function buscar(texto: string): Promise<PersonaBuscada> {
  const [persona] = await cargosApi.buscarPersonas(IGLESIA, texto);
  if (!persona) throw new Error(`No Persona for «${texto}»`);
  return persona;
}

function nombres(cargos: CargosDeIglesia, asignaciones: { personaId: string; cargoId: string }[]) {
  return asignaciones.map(
    (a) => `${cargos.persona(a.personaId)?.nombre} · ${cargos.cargo(a.cargoId)?.nombre}`,
  );
}

describe('Cargos in the simulation', () => {
  let org: Organizacion;

  beforeEach(async () => {
    localStorage.clear();
    localStorage.setItem('cnbv_beneficiaries', JSON.stringify(personasDemoIglesia()));
    org = await organizacionApi.cargar(IGLESIA);
  });

  it('shows the leaders of a Unidad by Cargo, and counts every Persona with a Cargo', async () => {
    const cargos = await cargosApi.cargar(IGLESIA, SECRETARIO);

    expect(nombres(cargos, cargos.lideres(JOVENES))).toEqual([
      'Andrés Rojas · Líder',
      'Carmen Díaz · Colíder',
    ]);
    expect(nombres(cargos, cargos.integrantes(JOVENES))).toEqual([
      'Andrés Rojas · Líder',
      'Carmen Díaz · Colíder',
      'Javier Torres · Miembro',
      'Sofía Herrera · Miembro',
    ]);
    expect(cargos.personasConCargo(JOVENES)).toBe(4);
    expect(cargos.lideres('demo-u-coro')).toEqual([]);
    expect(cargos.personasConCargo('demo-u-coro')).toBe(0);
  });

  it('lists every Persona of the Iglesia to a Rol global, by name, each with her Cargos in the catalog order', async () => {
    const cargos = await cargosApi.cargar(IGLESIA, SECRETARIO);
    const enUnidades = (personaId: string) =>
      cargos
        .cargosDePersona(personaId)
        .map((a) => `${cargos.nombreDeCargo(a.cargoId)} en ${a.unidadId}`);

    // Miguel and Rosa had Cargos that ended, and are Inactivas: they are listed too.
    expect(cargos.personasVisibles().map((p) => p.nombre)).toEqual([
      'Andrés Rojas',
      'Carmen Díaz',
      'Javier Torres',
      'Lucía Fernández',
      'Miguel Paredes',
      'Pedro Salazar',
      'Rosa Villalobos',
      'Sofía Herrera',
    ]);
    expect(enUnidades('demo-persona-1')).toEqual([
      'Pastor en demo-u-raiz',
      'Anciano en demo-u-ancianos',
    ]);
    expect(enUnidades('demo-persona-4')).toEqual([
      'Líder en demo-u-alabanza',
      'Colíder en demo-u-jovenes',
    ]);
    expect(enUnidades('demo-persona-7')).toEqual([]);
  });

  it('keeps listing a Persona whose last Cargo ended, without Cargos', async () => {
    const cargos = await cargosApi.cargar(IGLESIA, SECRETARIO);
    // As the screen keeps them once a Cargo ends: the Persona stays, her Cargo goes.
    const despues = crearCargos({
      ...cargos.datos,
      activas: cargos.datos.activas.filter((a) => a.personaId !== 'demo-persona-5'),
    });

    expect(despues.nombreDePersona('demo-persona-5')).toBe('Javier Torres');
    expect(despues.personasVisibles().map((p) => p.id)).toContain('demo-persona-5');
    expect(despues.cargosDePersona('demo-persona-5')).toEqual([]);
  });

  it('lets a Pastor read only the Cargos de liderazgo, without the number of Personas', async () => {
    const delPastor = await cargosApi.cargar(IGLESIA, PASTOR);
    const delTesorero = await cargosApi.cargar(IGLESIA, { roles: ['tesorero'] });

    expect(nombres(delPastor, delPastor.integrantes(JOVENES))).toEqual([
      'Andrés Rojas · Líder',
      'Carmen Díaz · Colíder',
    ]);
    expect(delPastor.personasConCargo(JOVENES)).toBeNull();
    // Until the Alcance (#102), the Personas a Pastor sees serving are the leaders.
    expect(delPastor.personasVisibles().map((p) => p.nombre)).toEqual([
      'Andrés Rojas',
      'Carmen Díaz',
      'Lucía Fernández',
      'Pedro Salazar',
    ]);
    expect(delPastor.cargosDePersona('demo-persona-1').map((a) => a.cargoId)).toEqual([
      'demo-cargo-pastor',
    ]);
    expect(delTesorero.integrantes(JOVENES)).toHaveLength(4);
    expect(
      (await cargosApi.historial(IGLESIA, 'demo-u-coro', PASTOR)).map((c) => c.personaNombre),
    ).toEqual([]);
    expect(
      (await cargosApi.historial(IGLESIA, 'demo-u-coro', SECRETARIO)).map((c) => c.personaNombre),
    ).toEqual(['Rosa Villalobos']);
  });

  it('replaces the Cargo a Persona has in the Unidad: the old one ends today, by the author', async () => {
    const cargos = await cargosApi.cargar(IGLESIA, SECRETARIO);
    const javier = await buscar('torres');

    const nuevos = await cargosApi.asignar(
      IGLESIA,
      org,
      cargos,
      { persona: javier, unidadId: JOVENES, cargoId: COLIDER },
      SECRETARIO,
    );

    expect(nuevos.cargoActivo(javier.id, JOVENES)?.cargoId).toBe(COLIDER);
    expect(nuevos.integrantes(JOVENES).filter((a) => a.personaId === javier.id)).toHaveLength(1);
    expect(nuevos.personasConCargo(JOVENES)).toBe(4);
    const historial = await cargosApi.historial(IGLESIA, JOVENES, SECRETARIO);
    const deJavier = historial.filter((c) => c.personaId === javier.id);
    expect(deJavier).toMatchObject([
      { cargoId: COLIDER, desde: hoy(), hasta: null, asignadoPor: 'Marta Ruiz' },
      { cargoId: MIEMBRO, hasta: hoy(), terminadoPor: 'Marta Ruiz' },
    ]);
  });

  it('changes nothing when the Persona already has that Cargo', async () => {
    const cargos = await cargosApi.cargar(IGLESIA, SECRETARIO);
    const andres = await buscar('rojas');

    const igual = await cargosApi.asignar(
      IGLESIA,
      org,
      cargos,
      { persona: andres, unidadId: JOVENES, cargoId: LIDER },
      SECRETARIO,
    );

    expect(igual).toBe(cargos);
  });

  it('gives a Persona Cargos in several Unidades, and a Unidad several leaders', async () => {
    const cargos = await cargosApi.cargar(IGLESIA, ADMINISTRADOR);
    const pedro = await buscar('salazar');

    const nuevos = await cargosApi.asignar(
      IGLESIA,
      org,
      cargos,
      { persona: pedro, unidadId: JOVENES, cargoId: LIDER },
      ADMINISTRADOR,
    );

    expect(nombres(nuevos, nuevos.lideres(JOVENES))).toEqual([
      'Andrés Rojas · Líder',
      'Pedro Salazar · Líder',
      'Carmen Díaz · Colíder',
    ]);
    expect(nuevos.cargoActivo(pedro.id, 'demo-u-raiz')?.cargoId).toBe('demo-cargo-pastor');
    expect(nuevos.personasConCargo(JOVENES)).toBe(5);
  });

  it('gives no Cargo to an Inactiva Persona nor in an archived Unidad', async () => {
    const cargos = await cargosApi.cargar(IGLESIA, SECRETARIO);
    const sofia = await buscar('herrera');
    const asignar = (persona: PersonaBuscada, unidadId: string) =>
      cargosApi.asignar(IGLESIA, org, cargos, { persona, unidadId, cargoId: MIEMBRO }, SECRETARIO);

    await expect(asignar(sofia, 'demo-u-pro-templo')).rejects.toThrow(
      'Una Unidad archivada no admite Cargos nuevos.',
    );
    await expect(asignar({ ...sofia, condicion: 'inactivo' }, 'demo-u-coro')).rejects.toThrow(
      'Una Persona Inactiva no recibe Cargos nuevos.',
    );
    // Found before she became Inactiva: the directory says no.
    await condicionApi.cambiar(sofia.id, { condicion: 'inactivo', motivo: 'otro' }, SECRETARIO);
    await expect(asignar(sofia, 'demo-u-coro')).rejects.toThrow(
      'Una Persona Inactiva no recibe Cargos nuevos.',
    );
  });

  it('a replacement that fails leaves the Cargo the Persona had', async () => {
    const cargos = await cargosApi.cargar(IGLESIA, SECRETARIO);
    const sinDiacono = crearCargos({
      ...cargos.datos,
      catalogo: cargos.catalogo.map((c) =>
        c.id === 'demo-cargo-diacono' ? { ...c, activo: false } : c,
      ),
    });
    const javier = await buscar('torres');

    await expect(
      cargosApi.asignar(
        IGLESIA,
        org,
        sinDiacono,
        { persona: javier, unidadId: JOVENES, cargoId: 'demo-cargo-diacono' },
        SECRETARIO,
      ),
    ).rejects.toThrow('Elige un Cargo activo del catálogo.');

    const despues = await cargosApi.cargar(IGLESIA, SECRETARIO);
    expect(despues.cargoActivo(javier.id, JOVENES)?.cargoId).toBe(MIEMBRO);
  });

  it('registers a new Visitante with her Cargo, and she is in the directory and its search', async () => {
    const antes = await cargosApi.cargar(IGLESIA, SECRETARIO);

    const cargos = await cargosApi.registrarVisitante(
      IGLESIA,
      org,
      antes,
      {
        visitante: { nombre: ' Nora ', apellido: 'Vega', fechaNacimiento: '2001-05-14' },
        unidadId: JOVENES,
        cargoId: MIEMBRO,
      },
      SECRETARIO,
    );

    expect(nombres(cargos, cargos.integrantes(JOVENES))).toContain('Nora Vega · Miembro');
    const nora = await buscar('nora');
    expect(nora).toMatchObject({ nombre: 'Nora Vega', condicion: 'visitante' });
    const directorio = JSON.parse(localStorage.getItem('cnbv_beneficiaries') ?? '[]');
    expect(directorio[0]).toMatchObject({
      id: nora.id,
      nombre: 'Nora',
      apellido: 'Vega',
      fecha_nacimiento: '2001-05-14',
      ong_id: IGLESIA.id,
      condicion: 'visitante',
      // As the database gives her: the directory filters and counts her alike.
      cargo_eclesiastico: 'MIEMBRO GENERAL',
      bautizado: false,
    });
    expect(await condicionApi.historial(directorio[0])).toMatchObject([
      { condicion: 'visitante', motivo: null, autorNombre: 'Marta Ruiz' },
    ]);
    const [linea] = await cargosApi.historial(IGLESIA, JOVENES, SECRETARIO);
    expect(linea).toMatchObject({ personaNombre: 'Nora Vega', asignadoPor: 'Marta Ruiz' });
  });

  it('registers nobody when the Visitante or her Cargo is refused', async () => {
    const cargos = await cargosApi.cargar(IGLESIA, SECRETARIO);
    const visitante = { nombre: 'Rita', apellido: 'Paz', fechaNacimiento: '1999-09-09' };
    const registrar = (
      nueva: Partial<Parameters<typeof cargosApi.registrarVisitante>[3]>,
      actor = SECRETARIO,
    ) =>
      cargosApi.registrarVisitante(
        IGLESIA,
        org,
        cargos,
        { visitante, unidadId: JOVENES, cargoId: MIEMBRO, ...nueva },
        actor,
      );

    await expect(registrar({ unidadId: 'demo-u-pro-templo' })).rejects.toThrow(
      'Una Unidad archivada no admite Cargos nuevos.',
    );
    await expect(registrar({ cargoId: 'no-existe' })).rejects.toThrow(
      'Elige un Cargo activo del catálogo.',
    );
    await expect(registrar({ visitante: { ...visitante, apellido: '  ' } })).rejects.toThrow(
      'Escribe el nombre y el apellido del Visitante.',
    );
    await expect(registrar({}, PASTOR)).rejects.toThrow(
      'Solo el Administrador o el Secretario asignan y terminan Cargos.',
    );
    expect(await cargosApi.buscarPersonas(IGLESIA, 'rita')).toEqual([]);
  });

  it('leaves the directory as it was when the Cargo cannot be saved', async () => {
    const cargos = await cargosApi.cargar(IGLESIA, SECRETARIO);
    const directorio = localStorage.getItem('cnbv_beneficiaries');
    const historial = localStorage.getItem('mateo_condicion_historial_v1');
    // The setup's localStorage is a mock: saving the Cargos fails, the rest is kept.
    const setItem = vi.mocked(localStorage.setItem);
    const guardar = setItem.getMockImplementation();
    setItem.mockImplementation((clave: string, valor: string) => {
      if (clave.startsWith('mateo_cargos')) throw new Error('QuotaExceededError');
      guardar?.(clave, valor);
    });

    const intento = expect(
      cargosApi.registrarVisitante(
        IGLESIA,
        org,
        cargos,
        {
          visitante: { nombre: 'Rita', apellido: 'Paz', fechaNacimiento: '1999-09-09' },
          unidadId: JOVENES,
          cargoId: MIEMBRO,
        },
        SECRETARIO,
      ),
    ).rejects.toThrow('No se pudo guardar el Cargo en este navegador.');
    try {
      await intento;
    } finally {
      if (guardar) setItem.mockImplementation(guardar);
    }
    expect(localStorage.getItem('cnbv_beneficiaries')).toBe(directorio);
    expect(localStorage.getItem('mateo_condicion_historial_v1')).toBe(historial);
  });

  it('gives only the active Cargos of the catalog', async () => {
    const cargos = await cargosApi.cargar(IGLESIA, SECRETARIO);
    const sinDiacono = crearCargos({
      ...cargos.datos,
      catalogo: cargos.catalogo.map((c) =>
        c.id === 'demo-cargo-diacono' ? { ...c, activo: false } : c,
      ),
    });
    const javier = await buscar('torres');

    expect(cargosActivos(sinDiacono).map((c) => c.nombre)).toEqual([
      'Pastor',
      'Copastor',
      'Líder',
      'Colíder',
      'Anciano',
      'Miembro',
    ]);
    expect(
      validarAsignacion(org, sinDiacono, {
        persona: javier,
        unidadId: JOVENES,
        cargoId: 'demo-cargo-diacono',
      }),
    ).toBe('Elige un Cargo activo del catálogo.');
  });

  it('warns, without blocking, when a Cargo de liderazgo goes to someone who is not a Miembro formal', async () => {
    const cargos = await cargosApi.cargar(IGLESIA, SECRETARIO);
    const javier = await buscar('torres');
    const pedro = await buscar('salazar');
    const avisoPara = (persona: PersonaBuscada, cargoId: string) =>
      avisosDeAsignacion(cargos, { persona, unidadId: 'demo-u-coro', cargoId })
        .liderazgoSinMiembroFormal;

    expect(avisoPara(javier, LIDER)).toBe(true);
    expect(avisoPara(javier, MIEMBRO)).toBe(false);
    expect(avisoPara(pedro, LIDER)).toBe(false);
    const nuevos = await cargosApi.asignar(
      IGLESIA,
      org,
      cargos,
      { persona: javier, unidadId: 'demo-u-coro', cargoId: LIDER },
      SECRETARIO,
    );
    expect(nombres(nuevos, nuevos.lideres('demo-u-coro'))).toEqual(['Javier Torres · Líder']);
  });

  it('says which Cargo a new one replaces', async () => {
    const cargos = await cargosApi.cargar(IGLESIA, SECRETARIO);
    const javier = await buscar('torres');
    const reemplaza = (unidadId: string, cargoId: string) =>
      avisosDeAsignacion(cargos, { persona: javier, unidadId, cargoId }).reemplaza;

    expect(reemplaza(JOVENES, COLIDER)).toMatchObject({ personaId: javier.id, cargoId: MIEMBRO });
    expect(reemplaza(JOVENES, MIEMBRO)).toBeNull();
    expect(reemplaza('demo-u-coro', COLIDER)).toBeNull();
  });

  it('ends a Cargo today with its author, and the history shows it', async () => {
    const cargos = await cargosApi.cargar(IGLESIA, SECRETARIO);
    const sofia = cargos.cargoActivo('demo-persona-6', JOVENES);
    if (!sofia) throw new Error('Sofía has a Cargo in Jóvenes');

    const nuevos = await cargosApi.terminar(IGLESIA, cargos, sofia.id, SECRETARIO);

    expect(nuevos.cargoActivo('demo-persona-6', JOVENES)).toBeUndefined();
    expect(nuevos.personasConCargo(JOVENES)).toBe(3);
    const historial = await cargosApi.historial(IGLESIA, JOVENES, SECRETARIO);
    expect(historial.find((c) => c.id === sofia.id)).toMatchObject({
      personaNombre: 'Sofía Herrera',
      hasta: hoy(),
      terminadoPor: 'Marta Ruiz',
    });
    await expect(cargosApi.terminar(IGLESIA, nuevos, sofia.id, SECRETARIO)).rejects.toThrow(
      CARGO_YA_TERMINADO,
    );
  });

  it('lets only the Administrador and the Secretario give and end Cargos', async () => {
    const cargos = await cargosApi.cargar(IGLESIA, PASTOR);
    const javier = await buscar('torres');
    const lider = cargos.lideres(JOVENES)[0];

    expect(puedeAsignarCargos(ADMINISTRADOR)).toBe(true);
    expect(puedeAsignarCargos(SECRETARIO)).toBe(true);
    for (const rol of ['pastor', 'lider_ministerio', 'tesorero', 'auditor_iglesia']) {
      expect(puedeAsignarCargos({ roles: [rol] })).toBe(false);
    }
    await expect(
      cargosApi.asignar(
        IGLESIA,
        org,
        cargos,
        { persona: javier, unidadId: 'demo-u-coro', cargoId: MIEMBRO },
        PASTOR,
      ),
    ).rejects.toThrow(SIN_PERMISO_CARGOS);
    await expect(cargosApi.terminar(IGLESIA, cargos, lider.id, PASTOR)).rejects.toThrow(
      SIN_PERMISO_CARGOS,
    );
  });

  it('searches the whole Iglesia by name, without Inactivas, giving only id, name and Condición', async () => {
    expect(await cargosApi.buscarPersonas(IGLESIA, ' ROJAS ')).toEqual([
      { id: 'demo-persona-3', nombre: 'Andrés Rojas', condicion: 'congregante' },
    ]);
    expect((await cargosApi.buscarPersonas(IGLESIA, 'andres')).map((p) => p.nombre)).toEqual([
      'Andrés Rojas',
    ]);
    expect(await cargosApi.buscarPersonas(IGLESIA, 'Paredes')).toEqual([]);
    expect(await cargosApi.buscarPersonas(IGLESIA, 'a')).toEqual([]);
  });

  it('once a Unidad is archived, the Cargos on screen keep none of its active Cargos', async () => {
    const cargos = await cargosApi.cargar(IGLESIA, SECRETARIO);

    const sin = sinCargosEnUnidad(cargos, JOVENES);

    expect(sin.integrantes(JOVENES)).toEqual([]);
    expect(sin.lideres(JOVENES)).toEqual([]);
    expect(sin.integrantes('demo-u-diaconos')).toEqual(cargos.integrantes('demo-u-diaconos'));
  });

  it('archiving a Unidad ends its active Cargos today, by whoever archives it (#97)', async () => {
    await organizacionApi.archivar(IGLESIA, org, 'demo-u-diaconos', SECRETARIO);

    const cargos = await cargosApi.cargar(IGLESIA, SECRETARIO);
    expect(cargos.integrantes('demo-u-diaconos')).toEqual([]);
    expect(cargos.cargoActivo('demo-persona-3', JOVENES)).toBeDefined();
    const [linea] = await cargosApi.historial(IGLESIA, 'demo-u-diaconos', SECRETARIO);
    expect(linea).toMatchObject({
      personaNombre: 'Andrés Rojas',
      hasta: hoy(),
      terminadoPor: 'Marta Ruiz',
    });
  });

  it('gives the directory the active Cargos of each Persona, as each Usuario may read them', async () => {
    const delSecretario = await cargosApi.activosPorPersona(IGLESIA, SECRETARIO);
    const delPastor = await cargosApi.activosPorPersona(IGLESIA, PASTOR);
    const nombrados = (cargos: CargoDePersona[] | undefined) =>
      cargos?.map((c) => `${c.cargo} en ${c.unidad} (${c.unidadId})`);

    expect(nombrados(delSecretario.get('demo-persona-3'))).toEqual([
      'Diácono en Consejo de Diáconos (demo-u-diaconos)',
      'Líder en Ministerio de Jóvenes (demo-u-jovenes)',
    ]);
    // Javier is a Miembro of Jóvenes; Miguel's Cargo ended.
    expect(nombrados(delSecretario.get('demo-persona-5'))).toEqual([
      'Miembro en Ministerio de Jóvenes (demo-u-jovenes)',
    ]);
    expect(delSecretario.has('demo-persona-7')).toBe(false);
    // A Pastor reads only the Cargos de liderazgo (#96).
    expect(nombrados(delPastor.get('demo-persona-3'))).toEqual([
      'Líder en Ministerio de Jóvenes (demo-u-jovenes)',
    ]);
    expect(delPastor.has('demo-persona-5')).toBe(false);
  });

  it('names the active Cargos of a Persona, by Unidad: what ends if she becomes Inactiva', async () => {
    expect(await cargosApi.activosDePersona(IGLESIA, 'demo-persona-3')).toEqual([
      expect.objectContaining({ cargo: 'Diácono', unidad: 'Consejo de Diáconos' }),
      expect.objectContaining({ cargo: 'Líder', unidad: 'Ministerio de Jóvenes' }),
    ]);

    await condicionApi.cambiar(
      'demo-persona-3',
      { condicion: 'inactivo', motivo: 'trasladado' },
      SECRETARIO,
    );
    expect(await cargosApi.activosDePersona(IGLESIA, 'demo-persona-3')).toEqual([]);
  });

  it('ends every Cargo of a Persona who becomes Inactiva, with whoever changed the Condición', async () => {
    await condicionApi.cambiar(
      'demo-persona-3',
      { condicion: 'inactivo', motivo: 'trasladado' },
      SECRETARIO,
    );

    const cargos = await cargosApi.cargar(IGLESIA, SECRETARIO);
    expect(cargos.cargoActivo('demo-persona-3', JOVENES)).toBeUndefined();
    expect(cargos.cargoActivo('demo-persona-3', 'demo-u-diaconos')).toBeUndefined();
    const historial = await cargosApi.historial(IGLESIA, 'demo-u-diaconos', SECRETARIO);
    expect(historial[0]).toMatchObject({
      personaNombre: 'Andrés Rojas',
      hasta: hoy(),
      terminadoPor: 'Marta Ruiz',
    });
  });
});

describe('Cargos with Supabase', () => {
  const ORG_SUPABASE = {
    unidad: (id: string) =>
      id === 'u-jov'
        ? { id, nombre: 'Jóvenes', tipoId: 't', parentId: 'u-raiz', archivada: false }
        : undefined,
  } as unknown as Organizacion;
  const CATALOGO = [
    { id: 'c-lider', nombre: 'Líder', liderazgo: true, orden: 3, activo: true },
    { id: 'c-miembro', nombre: 'Miembro', liderazgo: false, orden: 7, activo: true },
  ];
  const LUIS: PersonaBuscada = { id: 'p-luis', nombre: 'Luis Gómez', condicion: 'congregante' };
  const conLuisMiembro = () =>
    crearCargos({
      catalogo: CATALOGO,
      activas: [
        {
          id: 'a-1',
          personaId: 'p-luis',
          unidadId: 'u-jov',
          cargoId: 'c-miembro',
          desde: '2026-01-04',
          hasta: null,
        },
      ],
      personas: [{ ...LUIS, fotoUrl: 'https://example.test/luis.jpg' }],
      leeTodas: true,
    });

  beforeEach(() => {
    config.isSimulationMode = false;
  });
  afterEach(() => {
    config.isSimulationMode = true;
    supabase.from.mockReset();
    supabase.rpc.mockReset();
  });

  it('registers a Visitante with her Cargo in one command of the database', async () => {
    const single = vi.fn().mockResolvedValue({
      data: {
        id: 'a-9',
        persona_id: 'p-nora',
        unidad_id: 'u-jov',
        cargo_id: 'c-lider',
        desde: '2026-12-09',
        hasta: null,
      },
      error: null,
    });
    supabase.rpc.mockReturnValue({ single });

    const cargos = await cargosApi.registrarVisitante(
      IGLESIA,
      ORG_SUPABASE,
      conLuisMiembro(),
      {
        visitante: { nombre: ' Nora ', apellido: 'Vega ', fechaNacimiento: '2001-05-14' },
        unidadId: 'u-jov',
        cargoId: 'c-lider',
      },
      SECRETARIO,
    );

    expect(supabase.rpc).toHaveBeenCalledWith('registrar_visitante_con_cargo', {
      p_nombre: 'Nora',
      p_apellido: 'Vega',
      p_fecha_nacimiento: '2001-05-14',
      p_unidad_id: 'u-jov',
      p_cargo_id: 'c-lider',
    });
    expect(nombres(cargos, cargos.lideres('u-jov'))).toEqual(['Nora Vega · Líder']);
    expect(cargos.persona('p-nora')).toEqual({
      id: 'p-nora',
      nombre: 'Nora Vega',
      condicion: 'visitante',
      fotoUrl: null,
    });
    expect(cargos.personasConCargo('u-jov')).toBe(2);
  });

  it('explains a Visitante the database refuses', async () => {
    supabase.rpc.mockReturnValue({
      single: vi.fn().mockResolvedValue({
        data: null,
        error: {
          code: '23514',
          message: 'La fecha de nacimiento no puede ser futura.',
          hint: 'organigrama',
        },
      }),
    });

    await expect(
      cargosApi.registrarVisitante(
        IGLESIA,
        ORG_SUPABASE,
        conLuisMiembro(),
        {
          visitante: { nombre: 'Nora', apellido: 'Vega', fechaNacimiento: '2001-05-14' },
          unidadId: 'u-jov',
          cargoId: 'c-miembro',
        },
        SECRETARIO,
      ),
    ).rejects.toThrow('La fecha de nacimiento no puede ser futura.');
  });

  it('reads the active Cargos of a Persona with the names of the Cargo and the Unidad', async () => {
    const is = vi.fn().mockResolvedValue({
      data: [
        {
          id: 'a-2',
          persona_id: 'p-luis',
          unidad_id: 'u-jov',
          cargo: { nombre: 'Miembro' },
          unidad: { nombre: 'Jóvenes' },
        },
        {
          id: 'a-1',
          persona_id: 'p-luis',
          unidad_id: 'u-coro',
          cargo: { nombre: 'Líder' },
          unidad: { nombre: 'Coro' },
        },
        { id: 'a-3', persona_id: 'p-luis', unidad_id: 'u-x', cargo: null, unidad: null },
      ],
      error: null,
    });
    const porPersona = vi.fn().mockReturnValue({ is });
    const porIglesia = vi.fn().mockReturnValue({ eq: porPersona });
    const select = vi.fn().mockReturnValue({ eq: porIglesia });
    supabase.from.mockReturnValue({ select });

    expect(await cargosApi.activosDePersona(IGLESIA, 'p-luis')).toEqual([
      { id: 'a-1', cargo: 'Líder', unidad: 'Coro', unidadId: 'u-coro' },
      { id: 'a-2', cargo: 'Miembro', unidad: 'Jóvenes', unidadId: 'u-jov' },
      { id: 'a-3', cargo: 'Cargo', unidad: 'Unidad', unidadId: 'u-x' },
    ]);
    expect(supabase.from).toHaveBeenCalledWith('asignaciones_cargo');
    expect(select).toHaveBeenCalledWith(
      'id, persona_id, unidad_id, cargo:cargos!asignaciones_cargo_cargo_misma_iglesia(nombre), unidad:unidades!asignaciones_cargo_unidad_misma_iglesia(nombre)',
    );
    expect(porIglesia).toHaveBeenCalledWith('ong_id', IGLESIA.id);
    expect(porPersona).toHaveBeenCalledWith('persona_id', 'p-luis');
    expect(is).toHaveBeenCalledWith('hasta', null);
  });

  it('reads the active Cargos of every Persona, grouped by Persona and by Unidad', async () => {
    const fila = (id: string, persona: string, unidad: string, cargo: string) => ({
      id,
      persona_id: persona,
      unidad_id: `u-${unidad}`,
      cargo: { nombre: cargo },
      unidad: { nombre: unidad },
    });
    const range = vi.fn().mockResolvedValue({
      data: [
        fila('a-1', 'p-luis', 'Jóvenes', 'Miembro'),
        fila('a-2', 'p-ana', 'Damas', 'Líder'),
        fila('a-3', 'p-luis', 'Coro', 'Líder'),
      ],
      error: null,
    });
    const order = vi.fn().mockReturnValue({ range });
    const is = vi.fn().mockReturnValue({ order });
    const porIglesia = vi.fn().mockReturnValue({ is });
    supabase.from.mockReturnValue({ select: () => ({ eq: porIglesia }) });

    const porPersona = await cargosApi.activosPorPersona(IGLESIA, SECRETARIO);

    expect(porPersona.get('p-luis')?.map((c) => `${c.cargo} en ${c.unidad}`)).toEqual([
      'Líder en Coro',
      'Miembro en Jóvenes',
    ]);
    expect(porPersona.get('p-ana')).toEqual([
      { id: 'a-2', cargo: 'Líder', unidad: 'Damas', unidadId: 'u-Damas' },
    ]);
    expect(porPersona.has('p-nadie')).toBe(false);
    expect(porIglesia).toHaveBeenCalledWith('ong_id', IGLESIA.id);
    expect(is).toHaveBeenCalledWith('hasta', null);
    expect(order).toHaveBeenCalledWith('id');
    expect(range).toHaveBeenCalledTimes(1);
    expect(range).toHaveBeenCalledWith(0, 999);
  });

  it('reads a large Iglesia page by page, so no Cargo is cut off', async () => {
    const pagina = (desde: number, cuantas: number) =>
      Array.from({ length: cuantas }, (_, i) => ({
        id: `a-${desde + i}`,
        persona_id: `p-${desde + i}`,
        unidad_id: 'u-coro',
        cargo: { nombre: 'Miembro' },
        unidad: { nombre: 'Coro' },
      }));
    const range = vi
      .fn()
      .mockResolvedValueOnce({ data: pagina(0, 1000), error: null })
      .mockResolvedValueOnce({ data: pagina(1000, 2), error: null });
    supabase.from.mockReturnValue({
      select: () => ({ eq: () => ({ is: () => ({ order: () => ({ range }) }) }) }),
    });

    const porPersona = await cargosApi.activosPorPersona(IGLESIA, SECRETARIO);

    expect(porPersona.size).toBe(1002);
    expect(range.mock.calls).toEqual([
      [0, 999],
      [1000, 1999],
    ]);
  });

  it('says so when the Cargos of the Personas cannot be read', async () => {
    const range = vi.fn().mockResolvedValue({ data: null, error: { message: 'timeout' } });
    supabase.from.mockReturnValue({
      select: () => ({ eq: () => ({ is: () => ({ order: () => ({ range }) }) }) }),
    });

    await expect(cargosApi.activosPorPersona(IGLESIA, SECRETARIO)).rejects.toThrow(
      'No se pudieron leer los Cargos de las Personas.',
    );
  });

  it('says so when the Cargos of a Persona cannot be read', async () => {
    const is = vi.fn().mockResolvedValue({ data: null, error: { message: 'timeout' } });
    supabase.from.mockReturnValue({
      select: () => ({ eq: () => ({ eq: () => ({ is }) }) }),
    });

    await expect(cargosApi.activosDePersona(IGLESIA, 'p-luis')).rejects.toThrow(
      'No se pudieron leer los Cargos de la Persona.',
    );
  });

  it('replaces the Cargo with one atomic command and keeps the count', async () => {
    const single = vi.fn().mockResolvedValue({
      data: {
        id: 'a-2',
        persona_id: 'p-luis',
        unidad_id: 'u-jov',
        cargo_id: 'c-lider',
        desde: '2026-12-09',
        hasta: null,
      },
      error: null,
    });
    supabase.rpc.mockReturnValue({ single });

    const nuevos = await cargosApi.asignar(
      IGLESIA,
      ORG_SUPABASE,
      conLuisMiembro(),
      { persona: LUIS, unidadId: 'u-jov', cargoId: 'c-lider' },
      SECRETARIO,
    );

    expect(supabase.rpc).toHaveBeenCalledWith('asignar_cargo', {
      p_persona_id: 'p-luis',
      p_unidad_id: 'u-jov',
      p_cargo_id: 'c-lider',
    });
    expect(nuevos.integrantes('u-jov').map((a) => a.id)).toEqual(['a-2']);
    expect(nuevos.personasConCargo('u-jov')).toBe(1);
    expect(nuevos.persona('p-luis')?.fotoUrl).toBe('https://example.test/luis.jpg');
  });

  it('shows the rule the database refuses with, and a plain message for anything else', async () => {
    const refusal = {
      code: '23514',
      message: 'Una Persona Inactiva no recibe Cargos nuevos.',
      hint: 'organigrama',
    };
    supabase.rpc.mockReturnValue({
      single: vi
        .fn()
        .mockResolvedValueOnce({ data: null, error: refusal })
        .mockResolvedValueOnce({ data: null, error: { code: '23503', message: 'fk violation' } }),
    });
    const asignar = () =>
      cargosApi.asignar(
        IGLESIA,
        ORG_SUPABASE,
        conLuisMiembro(),
        { persona: LUIS, unidadId: 'u-jov', cargoId: 'c-lider' },
        SECRETARIO,
      );

    await expect(asignar()).rejects.toThrow('Una Persona Inactiva no recibe Cargos nuevos.');
    await expect(asignar()).rejects.toThrow('No se pudo guardar el Cargo. Inténtalo de nuevo.');
  });

  it('ends a Cargo with the database command and drops it from the count', async () => {
    supabase.rpc.mockReturnValue({ single: vi.fn().mockResolvedValue({ data: {}, error: null }) });

    const nuevos = await cargosApi.terminar(IGLESIA, conLuisMiembro(), 'a-1', SECRETARIO);

    expect(supabase.rpc).toHaveBeenCalledWith('terminar_cargo', { p_asignacion_id: 'a-1' });
    expect(nuevos.integrantes('u-jov')).toEqual([]);
    expect(nuevos.personasConCargo('u-jov')).toBe(0);
  });

  it('searches with the database function, which gives only id, name and Condición', async () => {
    supabase.rpc.mockResolvedValue({ data: [LUIS], error: null });

    expect(await cargosApi.buscarPersonas(IGLESIA, '  gómez ')).toEqual([LUIS]);
    expect(supabase.rpc).toHaveBeenCalledWith('buscar_personas_iglesia', { p_texto: 'gómez' });
  });

  /** Answers each table with its rows, or the error. */
  type Respuesta = { data: unknown; error: unknown };

  /** What each table answers: one answer, or its pages of 1000 rows in order. */
  function tablas(respuestas: Record<string, Respuesta | Respuesta[]>) {
    supabase.from.mockImplementation((tabla: string) => {
      const respuesta = respuestas[tabla];
      return {
        select: () => cadena(Array.isArray(respuesta) ? respuesta : [respuesta]),
      };
    });
  }

  type Cadena = Promise<Respuesta> & {
    eq: () => Cadena;
    is: () => Cadena;
    in: () => Cadena;
    order: () => Cadena;
    range: (desde: number) => Promise<Respuesta>;
  };

  /** A query that answers whatever filters it gets; a range, with its page. */
  function cadena(paginas: Respuesta[]): Cadena {
    const consulta: Cadena = Object.assign(Promise.resolve(paginas[0]), {
      eq: () => consulta,
      is: () => consulta,
      in: () => consulta,
      order: () => consulta,
      range: (desde: number) => Promise.resolve(paginas[desde / 1000] ?? { data: [], error: null }),
    });
    return consulta;
  }

  it('loads the catalog and the active Cargos with their Personas', async () => {
    tablas({
      cargos: {
        data: [{ id: 'c-lider', nombre: 'Líder', es_liderazgo: true, orden: 3, activo: true }],
        error: null,
      },
      asignaciones_cargo: {
        data: [
          {
            id: 'a-1',
            persona_id: 'p-luis',
            unidad_id: 'u-jov',
            cargo_id: 'c-lider',
            desde: '2026-01-04',
            hasta: null,
            persona: {
              nombre: 'Luis',
              apellido: 'Gómez',
              condicion: 'congregante',
              foto_url: null,
            },
          },
        ],
        error: null,
      },
    });

    const delPastor = await cargosApi.cargar(IGLESIA, PASTOR);
    const delSecretario = await cargosApi.cargar(IGLESIA, SECRETARIO);

    expect(delPastor.lideres('u-jov').map((a) => delPastor.persona(a.personaId)?.nombre)).toEqual([
      'Luis Gómez',
    ]);
    expect(delPastor.personasConCargo('u-jov')).toBeNull();
    expect(delSecretario.personasConCargo('u-jov')).toBe(1);
  });

  it('reads the history of a Unidad with the names of its authors', async () => {
    tablas({
      asignaciones_cargo: {
        data: [
          {
            id: 'a-1',
            persona_id: 'p-luis',
            unidad_id: 'u-jov',
            cargo_id: 'c-miembro',
            desde: '2025-03-02',
            hasta: '2026-01-04',
            creado_por: 'u-marta',
            terminado_por: 'u-oculto',
            persona: { nombre: 'Luis', apellido: 'Gómez' },
          },
          {
            id: 'a-2',
            persona_id: 'p-otra',
            unidad_id: 'u-jov',
            cargo_id: 'c-lider',
            desde: '2026-01-04',
            hasta: null,
            creado_por: 'u-marta',
            terminado_por: null,
            persona: null,
          },
        ],
        error: null,
      },
      usuarios_perfiles: {
        data: [{ id: 'u-marta', nombre_completo: 'Marta Ruiz' }],
        error: null,
      },
    });

    const historial = await cargosApi.historial(IGLESIA, 'u-jov', SECRETARIO);

    expect(historial).toMatchObject([
      { id: 'a-2', personaNombre: 'Persona de la Iglesia', asignadoPor: 'Marta Ruiz' },
      {
        id: 'a-1',
        personaNombre: 'Luis Gómez',
        asignadoPor: 'Marta Ruiz',
        terminadoPor: 'Usuario de la Iglesia',
      },
    ]);
  });

  it('reads every page of the Cargos and, for a Rol global, the whole directory', async () => {
    const asignacion = (i: number) => ({
      id: `a-${i}`,
      persona_id: `p-${i}`,
      unidad_id: 'u-jov',
      cargo_id: 'c-miembro',
      desde: '2026-01-04',
      hasta: null,
      persona: null,
    });
    tablas({
      cargos: {
        data: [{ id: 'c-miembro', nombre: 'Miembro', es_liderazgo: false, orden: 7, activo: true }],
        error: null,
      },
      asignaciones_cargo: [
        { data: Array.from({ length: 1000 }, (_, i) => asignacion(i)), error: null },
        { data: [asignacion(1000)], error: null },
      ],
      beneficiarios: {
        data: [
          { id: 'p-ana', nombre: 'Ana', apellido: 'Pérez', condicion: 'inactivo', foto_url: null },
        ],
        error: null,
      },
    });

    const delSecretario = await cargosApi.cargar(IGLESIA, SECRETARIO);

    expect(delSecretario.personasConCargo('u-jov')).toBe(1001);
    expect(delSecretario.personasVisibles().find((p) => p.id === 'p-ana')).toEqual({
      id: 'p-ana',
      nombre: 'Ana Pérez',
      condicion: 'inactivo',
      fotoUrl: null,
    });
    expect(delSecretario.cargosDePersona('p-ana')).toEqual([]);

    supabase.from.mockClear();
    await cargosApi.cargar(IGLESIA, PASTOR);
    expect(supabase.from).not.toHaveBeenCalledWith('beneficiarios');
  });

  it('gives a plain message, without the database error, when it cannot load', async () => {
    const failure = { message: 'permission denied for table cargos' };
    tablas({
      cargos: { data: null, error: failure },
      asignaciones_cargo: { data: [], error: null },
    });

    const carga = cargosApi.cargar(IGLESIA, SECRETARIO);

    await expect(carga).rejects.toThrow(
      'No se pudieron cargar los Cargos. Revisa tu conexión e inténtalo de nuevo.',
    );
    await expect(carga).rejects.toMatchObject({ cause: failure });
  });
});

describe('validarVisitante', () => {
  it('a Cargo de liderazgo always warns for a new Visitante', () => {
    const cargos = crearCargos({
      catalogo: [
        { id: 'c-lider', nombre: 'Líder', liderazgo: true, orden: 3, activo: true },
        { id: 'c-miembro', nombre: 'Miembro', liderazgo: false, orden: 7, activo: true },
      ],
      activas: [],
      personas: [],
      leeTodas: true,
    });
    expect(avisosDeVisitanteConCargo(cargos, 'c-lider').liderazgoSinMiembroFormal).toBe(true);
    expect(avisosDeVisitanteConCargo(cargos, 'c-miembro').liderazgoSinMiembroFormal).toBe(false);
  });

  it('asks for the name, the last name and a birth date that is not in the future', () => {
    const nora = { nombre: 'Nora', apellido: 'Vega', fechaNacimiento: '2001-05-14' };
    expect(validarVisitante(nora)).toBeNull();
    expect(validarVisitante({ ...nora, fechaNacimiento: hoy() })).toBeNull();
    expect(validarVisitante({ ...nora, nombre: ' ' })).toBe(
      'Escribe el nombre y el apellido del Visitante.',
    );
    const falta = 'Escribe la fecha de nacimiento del Visitante.';
    expect(validarVisitante({ ...nora, fechaNacimiento: '' })).toBe(falta);
    expect(validarVisitante({ ...nora, fechaNacimiento: '2001-02-30' })).toBe(falta);
    expect(validarVisitante({ ...nora, fechaNacimiento: '3000-01-01' })).toBe(
      'La fecha de nacimiento no puede ser futura.',
    );
  });
});
