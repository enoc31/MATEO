import { beforeEach, describe, expect, it, vi } from 'vitest';

const config = vi.hoisted(() => ({ url: '', anonKey: '', isSimulationMode: true }));
const supabase = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }));
vi.mock('../supabaseConfig', () => ({ supabaseConfig: config }));
vi.mock('../supabaseClient', () => ({ supabase }));

import { cargosApi, conOrganigrama } from './cargos';
import { condicionApi } from './condicion';
import { organizacionApi } from './organizacion';
import { SIN_PERMISO_REVISION, pendientesApi } from './pendientes';
import { personasDemoIglesia, usuariosDemoIglesia } from './personasDemo';
import { SIMULATED_IGLESIA } from './simulatedTenants';
import { usuarioPersonaApi } from './usuarioPersona';

const IGLESIA = { id: SIMULATED_IGLESIA.id, nombre: SIMULATED_IGLESIA.nombre };
const como = (...roles: string[]) => ({
  id: 'u-marta',
  nombre: 'Marta Ruiz',
  ong_id: IGLESIA.id,
  roles,
});
const SECRETARIO = como('tesorero', 'secretario');

/** The demo Usuarios, with some of them changed. */
function guardarUsuarios(cambios: Record<string, object> = {}) {
  const usuarios = usuariosDemoIglesia().map((u) => ({ ...u, ...cambios[u.id] }));
  localStorage.setItem(
    'cnbv_profiles',
    JSON.stringify(Object.fromEntries(usuarios.map((u) => [u.id, u]))),
  );
}

const sinAlcance = async () =>
  (await pendientesApi.cargar(IGLESIA, SECRETARIO)).sinAlcance.map((l) => [
    l.nombre,
    l.persona?.nombre ?? null,
  ]);

beforeEach(() => {
  config.isSimulationMode = true;
  localStorage.clear();
  localStorage.setItem('cnbv_beneficiaries', JSON.stringify(personasDemoIglesia()));
  guardarUsuarios();
  supabase.from.mockReset();
  supabase.rpc.mockReset();
});

describe('Pendiente de revisar: the cases of the transition', () => {
  it('gives one case per Persona, with what she had before', async () => {
    const { casos } = await pendientesApi.cargar(IGLESIA, SECRETARIO);

    expect(casos).toEqual([
      expect.objectContaining({
        persona: expect.objectContaining({ nombre: 'Andrés Rojas', condicion: 'congregante' }),
        motivos: ['confirmar_condicion'],
        estadoAnterior: 'Bautizado',
        cargosAnteriores: [],
      }),
      expect.objectContaining({
        persona: expect.objectContaining({ nombre: 'Carmen Díaz' }),
        motivos: ['confirmar_condicion', 'asignar_cargo'],
        estadoAnterior: 'Líder',
        cargosAnteriores: ['MAESTRO DE ESCUELA DOMINICAL'],
      }),
    ]);
  });

  it('takes a reviewed case off the list, and only that one', async () => {
    const [andres, carmen] = (await pendientesApi.cargar(IGLESIA, SECRETARIO)).casos;

    await pendientesApi.marcarRevisado(IGLESIA, carmen, SECRETARIO);

    expect((await pendientesApi.cargar(IGLESIA, SECRETARIO)).casos).toEqual([andres]);
  });

  it('keeps the case, with the new Condición, until it is marked as reviewed', async () => {
    await condicionApi.cambiar(
      'demo-persona-3',
      { condicion: 'miembro_formal', motivo: null },
      SECRETARIO,
    );

    const [andres] = (await pendientesApi.cargar(IGLESIA, SECRETARIO)).casos;
    expect(andres.persona).toMatchObject({ id: 'demo-persona-3', condicion: 'miembro_formal' });
  });
});

describe('Pendiente de revisar: Pastores and Líderes without Alcance', () => {
  it.each([
    ['without a Persona', { persona_id: null }, [['Andrés Rojas', null]]],
    [
      'whose Persona leads nothing',
      { persona_id: 'demo-persona-5' },
      [['Andrés Rojas', 'Javier Torres']],
    ],
    [
      'also when another role is global',
      { persona_id: null, roles: ['tesorero', 'lider_ministerio'] },
      [['Andrés Rojas', null]],
    ],
    ['but not one who waits for approval', { persona_id: null, aprobado: false }, []],
    ['nor one of another Iglesia', { persona_id: null, ong_id: 'otra' }, []],
    ['nor another role', { persona_id: null, roles: ['tesorero'] }, []],
  ])('lists a Líder %s', async (_caso, cambios, esperado) => {
    guardarUsuarios({ 'user-demo-lider': cambios });

    expect(await sinAlcance()).toEqual(esperado);
  });

  it('takes a Líder off once linked with a Persona who gets a Cargo de liderazgo', async () => {
    guardarUsuarios({ 'user-demo-lider': { persona_id: null } });
    await usuarioPersonaApi.vincular('user-demo-lider', 'demo-persona-5', como('admin_iglesia'));
    expect(await sinAlcance()).toEqual([['Andrés Rojas', 'Javier Torres']]);

    const org = await organizacionApi.cargar(IGLESIA);
    const cargos = conOrganigrama(await cargosApi.cargar(IGLESIA, org, SECRETARIO), org);
    await cargosApi.asignar(
      IGLESIA,
      org,
      cargos,
      {
        persona: { id: 'demo-persona-5', nombre: 'Javier Torres', condicion: 'visitante' },
        unidadId: 'demo-u-damas',
        cargoId: 'demo-cargo-lider',
      },
      SECRETARIO,
    );

    expect(await sinAlcance()).toEqual([]);
  });
});

describe('Pendiente de revisar: only the Administrador and the Secretario', () => {
  it.each(['tesorero', 'auditor_iglesia', 'pastor', 'lider_ministerio'])(
    'refuses a %s, without asking the database',
    async (rol) => {
      config.isSimulationMode = false;
      const [caso] = [{ ids: ['x'] }];

      await expect(pendientesApi.cargar(IGLESIA, como(rol))).rejects.toThrow(SIN_PERMISO_REVISION);
      await expect(pendientesApi.marcarRevisado(IGLESIA, caso, como(rol))).rejects.toThrow(
        SIN_PERMISO_REVISION,
      );
      expect(supabase.from).not.toHaveBeenCalled();
      expect(supabase.rpc).not.toHaveBeenCalled();
    },
  );
});

describe('Pendiente de revisar in Supabase', () => {
  const filas = vi.fn();
  beforeEach(() => {
    config.isSimulationMode = false;
    filas.mockReset();
    const consulta = { select: vi.fn(), eq: vi.fn(), is: vi.fn(), order: vi.fn(), range: filas };
    for (const paso of ['select', 'eq', 'is', 'order'] as const) {
      consulta[paso].mockReturnValue(consulta);
    }
    supabase.from.mockReturnValue(consulta);
    supabase.rpc.mockResolvedValue({ data: [], error: null });
  });

  const persona = {
    id: 'p-1',
    nombre: 'Carla',
    apellido: 'Paz',
    condicion: 'congregante',
    motivo_inactividad: null,
    created_at: '2026-01-01T00:00:00Z',
  };

  it('shows the last cargo first and the one before it (#105)', async () => {
    filas.mockResolvedValue({
      error: null,
      data: [
        {
          id: 'c-1',
          motivo: 'confirmar_condicion',
          datos_anteriores: { estado: 'Activo', cargo_eclesiastico: 'DIÁCONO' },
          persona,
        },
        {
          id: 'c-2',
          motivo: 'asignar_cargo',
          datos_anteriores: {
            estado: null,
            cargo_eclesiastico: 'PASTOR',
            cargo_eclesiastico_previo: 'DIÁCONO',
          },
          persona,
        },
      ],
    });

    const { casos } = await pendientesApi.cargar(IGLESIA, SECRETARIO);

    expect(casos).toHaveLength(1);
    expect(casos[0]).toMatchObject({
      ids: ['c-1', 'c-2'],
      estadoAnterior: 'Activo',
      cargosAnteriores: ['PASTOR', 'DIÁCONO'],
    });
  });

  it('fails when either half of the list cannot be read, instead of showing it empty', async () => {
    filas.mockResolvedValue({ data: [], error: null });
    supabase.rpc.mockResolvedValue({ data: null, error: { code: 'PGRST202', message: 'x' } });

    await expect(pendientesApi.cargar(IGLESIA, SECRETARIO)).rejects.toThrow(
      'No se pudo cargar «Pendiente de revisar».',
    );
  });
});
