import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const config = vi.hoisted(() => ({
  url: 'https://placeholder-url.supabase.co',
  anonKey: 'placeholder-anon-key',
  isSimulationMode: true,
}));
const supabase = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }));
vi.mock('../supabaseConfig', () => ({ supabaseConfig: config }));
vi.mock('../supabaseClient', () => ({ supabase }));

import { cargarAlcance, crearAlcance } from './alcance';
import {
  CARGO_YA_TERMINADO,
  FUERA_DE_ALCANCE,
  LIDERAZGO_RESERVADO,
  SIN_PERMISO_CARGOS,
  cargosApi,
  conOrganigrama,
  type ActorCargos,
  type PersonaBuscada,
} from './cargos';
import { organizacionApi, type Organizacion } from './organizacion';
import { personasDemoIglesia, usuariosDemoIglesia } from './personasDemo';
import { SIMULATED_IGLESIA } from './simulatedTenants';

const IGLESIA = { id: SIMULATED_IGLESIA.id, nombre: SIMULATED_IGLESIA.nombre };
const SECRETARIO: ActorCargos = { id: 'u-marta', nombre: 'Marta Ruiz', roles: ['secretario'] };
/** Andrés Rojas in the demo: Líder of Jóvenes, and Diácono, which gives no Alcance. */
const como = (...roles: string[]): ActorCargos => ({
  id: 'user-demo-lider',
  nombre: 'Andrés Rojas',
  roles,
});
const LIDER = como('lider_ministerio');

const JOVENES = 'demo-u-jovenes';
const ADOLESCENTES = 'demo-u-adolescentes';
const DAMAS = 'demo-u-damas';
const ARCHIVADA = 'demo-u-pro-templo';
const RAMA_DE_JOVENES = [
  JOVENES,
  'demo-u-jovenes-adultos',
  ADOLESCENTES,
  'demo-u-discipulado',
].sort();
const MIEMBRO = 'demo-cargo-miembro';
const CARGO_LIDER = 'demo-cargo-lider';
// In the template of the demo: Andrés leads Jóvenes; Javier is a Miembro there.
const ASIGNACION_DEL_LIDER = 'demo-asignacion-5';
const ASIGNACION_DE_JAVIER = 'demo-asignacion-7';
const ASIGNACION_DE_LUCIA_EN_DAMAS = 'demo-asignacion-10';

const LUCIA: PersonaBuscada = {
  id: 'demo-persona-2',
  nombre: 'Lucía Fernández',
  condicion: 'miembro_formal',
};
const CARMEN: PersonaBuscada = {
  id: 'demo-persona-4',
  nombre: 'Carmen Díaz',
  condicion: 'congregante',
};

let org: Organizacion;

beforeEach(async () => {
  config.isSimulationMode = true;
  localStorage.clear();
  localStorage.setItem('cnbv_beneficiaries', JSON.stringify(personasDemoIglesia()));
  localStorage.setItem(
    'cnbv_profiles',
    JSON.stringify(Object.fromEntries(usuariosDemoIglesia().map((u) => [u.id, u]))),
  );
  org = await organizacionApi.cargar(IGLESIA);
});

afterEach(() => {
  supabase.rpc.mockReset();
});

const asignables = (alcance: Awaited<ReturnType<typeof cargarAlcance>>) =>
  org.unidades.filter((u) => alcance.puedeAsignarEn(u.id)).map((u) => u.id);

describe('The Alcance of each Rol de sistema', () => {
  it.each(['admin_iglesia', 'administrador', 'secretario'])(
    '%s reads the whole Iglesia and gives every Cargo, except in archived Unidades',
    async (rol) => {
      const alcance = await cargarAlcance(IGLESIA, org, como(rol));

      expect(alcance.alcance.size).toBe(org.unidades.length);
      expect(alcance.raicesAlcance).toEqual([org.raiz.id]);
      expect(asignables(alcance)).toHaveLength(org.unidades.length - 1);
      expect(alcance.puedeAsignarEn(ARCHIVADA)).toBe(false);
      expect(alcance.puedeAsignarCargo({ liderazgo: true })).toBe(true);
    },
  );

  it.each(['tesorero', 'auditor_iglesia'])('%s reads it all and gives no Cargo', async (rol) => {
    const alcance = await cargarAlcance(IGLESIA, org, como(rol));

    expect(alcance.alcance.size).toBe(org.unidades.length);
    expect(asignables(alcance)).toEqual([]);
    expect(alcance.puedeAsignarCargo({ liderazgo: false })).toBe(false);
  });

  it.each(['pastor', 'lider_ministerio'])(
    '%s has the Unidad they lead and every one below, not where they only serve',
    async (rol) => {
      const alcance = await cargarAlcance(IGLESIA, org, como(rol));

      expect([...alcance.alcance].sort()).toEqual(RAMA_DE_JOVENES);
      expect(alcance.raicesAlcance).toEqual([JOVENES]);
      expect(asignables(alcance).sort()).toEqual(RAMA_DE_JOVENES);
      expect(alcance.puedeAsignarCargo({ liderazgo: false })).toBe(true);
      expect(alcance.puedeAsignarCargo({ liderazgo: true })).toBe(false);
    },
  );

  it('a Pastor who leads the root has the whole Iglesia', async () => {
    const alcance = await cargarAlcance(IGLESIA, org, {
      id: 'user-demo-pastor',
      roles: ['pastor'],
    });

    expect(alcance.alcance.size).toBe(org.unidades.length);
    // An archived Unidad is read, never written.
    expect(alcance.alcance.has(ARCHIVADA)).toBe(true);
    expect(alcance.puedeAsignarEn(ARCHIVADA)).toBe(false);
  });

  it('a Tesorero who is also Líder reads it all, but writes only as Líder', async () => {
    const alcance = await cargarAlcance(IGLESIA, org, como('tesorero', 'lider_ministerio'));

    expect(alcance.alcance.size).toBe(org.unidades.length);
    expect(asignables(alcance).sort()).toEqual(RAMA_DE_JOVENES);
    expect(alcance.puedeAsignarCargo({ liderazgo: true })).toBe(false);
  });

  it('a Secretario who is also Líder keeps giving Cargos in the whole Iglesia', async () => {
    const alcance = await cargarAlcance(IGLESIA, org, como('secretario', 'lider_ministerio'));

    expect(alcance.puedeAsignarEn(DAMAS)).toBe(true);
    expect(alcance.puedeAsignarCargo({ liderazgo: true })).toBe(true);
  });

  it.each([
    ['of the role asked for', ['tesorero', 'lider_ministerio'], 'lider_ministerio', 4],
    ['never of one they do not hold', ['tesorero', 'lider_ministerio'], 'pastor', 0],
    ['the whole Iglesia for a Rol global', ['tesorero', 'lider_ministerio'], 'tesorero', null],
  ])('gives the Alcance of one role: %s', async (_que, roles, rol, unidades) => {
    const alcance = await cargarAlcance(IGLESIA, org, como(...roles));

    expect(alcance.alcanceDeRol(rol).size).toBe(unidades ?? org.unidades.length);
  });

  it('has the topmost Unidades as its roots, in the order of the tree', () => {
    const { raicesAlcance } = crearAlcance(org, {
      roles: ['lider_ministerio'],
      lideradas: [JOVENES, 'demo-u-coro', ADOLESCENTES],
    });

    // Adolescentes hangs from Jóvenes; Alabanza, Coro's superior, comes before Jóvenes.
    expect(raicesAlcance).toEqual(['demo-u-coro', JOVENES]);
  });

  it.each([
    ['who leads nothing', { id: 'user-demo-tesorera', roles: ['pastor'] }, true],
    ['who leads a Unidad', LIDER, false],
    [
      'with a Rol global too',
      { id: 'user-demo-tesorera', roles: ['tesorero', 'lider_ministerio'] },
      false,
    ],
  ])('says there is no Alcance yet: a Pastor or Líder %s', async (_quien, usuario, sin) => {
    expect((await cargarAlcance(IGLESIA, org, usuario)).sinAlcance).toBe(sin);
  });

  it('follows the Organigrama: a new sub-Unidad is in the Alcance at once', async () => {
    const cargos = await cargosApi.cargar(IGLESIA, org, SECRETARIO);
    const nueva = await organizacionApi.agregarSubunidad(
      IGLESIA,
      org,
      { padreId: JOVENES, nombre: 'Universitarios', tipoId: 'demo-tipo-ministerio' },
      SECRETARIO,
    );
    const id = nueva.unidades.find((u) => u.nombre === 'Universitarios')?.id ?? '';

    expect(cargos.personasConCargo(id)).toBeNull();
    expect(conOrganigrama(cargos, nueva).personasConCargo(id)).toBe(0);
  });

  it('asks Supabase only what a Pastor or a Líder leads', async () => {
    config.isSimulationMode = false;
    supabase.rpc.mockResolvedValue({ data: [ADOLESCENTES], error: null });

    const delLider = await cargarAlcance(IGLESIA, org, LIDER);
    expect(supabase.rpc).toHaveBeenCalledExactlyOnceWith('unidades_lideradas');
    expect([...delLider.alcance].sort()).toEqual([ADOLESCENTES, 'demo-u-discipulado']);

    await cargarAlcance(IGLESIA, org, SECRETARIO);
    expect(supabase.rpc).toHaveBeenCalledOnce();

    // Not knowing it is not the same as having none.
    supabase.rpc.mockResolvedValue({ data: null, error: { message: 'timeout' } });
    await expect(cargarAlcance(IGLESIA, org, LIDER)).rejects.toThrow('No se pudo leer tu Alcance.');
  });
});

describe('What a Líder sees and does (simulation)', () => {
  it('sees the integrantes and the history in the Alcance; outside, who leads today', async () => {
    const cargos = await cargosApi.cargar(IGLESIA, org, LIDER);

    expect(cargos.personasConCargo(JOVENES)).toBe(4);
    expect(cargos.personasConCargo('demo-u-diaconos')).toBeNull();
    // Andrés himself is the only Diácono, outside his Alcance.
    expect(cargos.integrantes('demo-u-diaconos')).toEqual([]);
    expect(cargos.lideres(DAMAS).map((a) => cargos.nombreDePersona(a.personaId))).toEqual([
      'Lucía Fernández',
    ]);
    // Of who leads outside, only the name and the photo (#103).
    expect(cargos.persona(LUCIA.id)?.condicion).toBeNull();
    expect(cargos.personasVisibles().map((p) => p.nombre)).toEqual([
      'Andrés Rojas',
      'Carmen Díaz',
      'Javier Torres',
      'Sofía Herrera',
    ]);

    // Caballeros had a leader, whose Cargo ended: history, not a leader of today.
    expect(await cargosApi.historial(IGLESIA, 'demo-u-caballeros', cargos.alcance)).toEqual([]);
    expect(await cargosApi.historial(IGLESIA, JOVENES, cargos.alcance)).toHaveLength(4);
  });

  it('gives a Cargo to someone from outside the Alcance, ends it, and registers a Visitante', async () => {
    let cargos = await cargosApi.cargar(IGLESIA, org, LIDER);

    cargos = await cargosApi.asignar(
      IGLESIA,
      org,
      cargos,
      { persona: LUCIA, unidadId: ADOLESCENTES, cargoId: MIEMBRO },
      LIDER,
    );
    const dada = cargos.cargoActivo(LUCIA.id, ADOLESCENTES);
    expect(dada?.cargoId).toBe(MIEMBRO);
    cargos = await cargosApi.terminar(IGLESIA, org, cargos, dada?.id ?? '', LIDER);
    expect(cargos.personasConCargo(ADOLESCENTES)).toBe(0);

    cargos = await cargosApi.registrarVisitante(
      IGLESIA,
      org,
      cargos,
      {
        visitante: { nombre: 'Nora', apellido: 'Vega', fechaNacimiento: '2001-05-14' },
        unidadId: ADOLESCENTES,
        cargoId: MIEMBRO,
      },
      LIDER,
    );
    expect(cargos.personasConCargo(ADOLESCENTES)).toBe(1);
  });

  const asignar =
    (persona: PersonaBuscada, unidadId: string, cargoId: string, actor = LIDER) =>
    async () =>
      cargosApi.asignar(
        IGLESIA,
        org,
        await cargosApi.cargar(IGLESIA, org, actor),
        { persona, unidadId, cargoId },
        actor,
      );
  const terminar =
    (asignacionId: string, actor = LIDER) =>
    async () =>
      cargosApi.terminar(
        IGLESIA,
        org,
        await cargosApi.cargar(IGLESIA, org, actor),
        asignacionId,
        actor,
      );
  const TESORERO_Y_LIDER = como('tesorero', 'lider_ministerio');

  it.each([
    ['a Cargo outside the Alcance', asignar(CARMEN, DAMAS, MIEMBRO), FUERA_DE_ALCANCE],
    ['a Cargo de liderazgo', asignar(LUCIA, ADOLESCENTES, CARGO_LIDER), LIDERAZGO_RESERVADO],
    ['replacing a Cargo de liderazgo', asignar(CARMEN, JOVENES, MIEMBRO), LIDERAZGO_RESERVADO],
    ['ending a Cargo de liderazgo', terminar(ASIGNACION_DEL_LIDER), LIDERAZGO_RESERVADO],
    ['ending a Cargo they do not see', terminar('demo-asignacion-4'), CARGO_YA_TERMINADO],
    [
      'ending, as Tesorero and Líder, a Cargo they only read',
      terminar(ASIGNACION_DE_LUCIA_EN_DAMAS, TESORERO_Y_LIDER),
      FUERA_DE_ALCANCE,
    ],
    [
      'any Cargo, as Tesorero alone',
      terminar(ASIGNACION_DE_JAVIER, como('tesorero')),
      SIN_PERMISO_CARGOS,
    ],
  ])('is refused %s', async (_que, orden, mensaje) => {
    await expect(orden()).rejects.toThrow(mensaje);
  });

  it('loses the Alcance as soon as the Cargo de liderazgo ends, also with the screen still open', async () => {
    const enPantalla = await cargosApi.cargar(IGLESIA, org, LIDER);
    await cargosApi.terminar(
      IGLESIA,
      org,
      await cargosApi.cargar(IGLESIA, org, SECRETARIO),
      ASIGNACION_DEL_LIDER,
      SECRETARIO,
    );

    await expect(
      cargosApi.terminar(IGLESIA, org, enPantalla, ASIGNACION_DE_JAVIER, LIDER),
    ).rejects.toThrow(FUERA_DE_ALCANCE);
    const despues = await cargosApi.cargar(IGLESIA, org, LIDER);
    expect(despues.alcance.sinAlcance).toBe(true);
    expect(despues.personasVisibles()).toEqual([]);
  });
});
