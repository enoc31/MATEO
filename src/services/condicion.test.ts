import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const config = vi.hoisted(() => ({
  url: 'https://placeholder-url.supabase.co',
  anonKey: 'placeholder-anon-key',
  isSimulationMode: true,
}));
const supabase = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));
vi.mock('../supabaseConfig', () => ({ supabaseConfig: config }));
vi.mock('../supabaseClient', () => ({ supabase }));

import {
  condicionApi,
  condicionTexto,
  puedeGestionarCondicion,
  validarCondicion,
  type ActorCondicion,
} from './condicion';
import { personasDemoIglesia } from './personasDemo';

const SECRETARIO: ActorCondicion = { nombre: 'Ana Secretaria', roles: ['secretario'] };
const PASTOR: ActorCondicion = { nombre: 'Luis Pastor', roles: ['pastor'] };

const persona = {
  id: 'p-1',
  condicion: 'visitante' as const,
  motivo_inactividad: null,
  created_at: '2026-01-10T12:00:00.000Z',
};

describe('Condición de membresía: rules', () => {
  it('reads as its label, with the motivo when Inactivo', () => {
    expect(condicionTexto('miembro_formal', null)).toBe('Miembro formal');
    expect(condicionTexto('inactivo', 'fallecido')).toBe('Inactivo · Fallecido');
    expect(condicionTexto(undefined, undefined)).toBe('Visitante');
  });

  it('asks for the motivo if and only if Inactivo', () => {
    expect(validarCondicion({ condicion: 'inactivo', motivo: null })).toMatch(/por qué/);
    expect(validarCondicion({ condicion: 'inactivo', motivo: 'apartado' })).toBeNull();
    expect(validarCondicion({ condicion: 'congregante', motivo: 'otro' })).toMatch(
      /solo se indica/,
    );
    expect(validarCondicion({ condicion: 'congregante', motivo: null })).toBeNull();
  });

  it('lets only the Administrador and the Secretario change it', () => {
    expect(puedeGestionarCondicion({ roles: ['admin_iglesia'] })).toBe(true);
    expect(puedeGestionarCondicion({ roles: ['administrador'] })).toBe(true);
    expect(puedeGestionarCondicion({ roles: ['pastor', 'secretario'] })).toBe(true);
    expect(puedeGestionarCondicion({ roles: ['pastor', 'lider_ministerio', 'tesorero'] })).toBe(
      false,
    );
    expect(puedeGestionarCondicion(null)).toBe(false);
  });

  it('the demonstration Iglesia has Personas in every Condición', () => {
    const condiciones = new Set(personasDemoIglesia().map((p) => p.condicion));
    expect([...condiciones].sort()).toEqual([
      'congregante',
      'inactivo',
      'miembro_formal',
      'visitante',
    ]);
    expect(
      personasDemoIglesia()
        .filter((p) => p.condicion === 'inactivo')
        .every((p) => p.motivo_inactividad),
    ).toBe(true);
  });
});

describe('Condición de membresía in the simulation', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('cnbv_beneficiaries', JSON.stringify([persona]));
  });

  it('changes the Condición and keeps the history, newest first, with its author', async () => {
    await condicionApi.cambiar('p-1', { condicion: 'miembro_formal', motivo: null }, SECRETARIO);

    const [guardada] = JSON.parse(localStorage.getItem('cnbv_beneficiaries') ?? '[]');
    expect(guardada.condicion).toBe('miembro_formal');

    const historial = await condicionApi.historial({ ...persona, condicion: 'miembro_formal' });
    expect(historial.map((c) => [c.condicion, c.autorNombre])).toEqual([
      ['miembro_formal', 'Ana Secretaria'],
      ['visitante', null],
    ]);
  });

  it('starts the history with the Condición the Persona was registered with', async () => {
    const historial = await condicionApi.historial(persona);
    expect(historial).toEqual([
      expect.objectContaining({
        condicion: 'visitante',
        desde: persona.created_at,
        autorNombre: null,
      }),
    ]);
  });

  it('adds nothing when the Condición does not change', async () => {
    await condicionApi.cambiar('p-1', { condicion: 'visitante', motivo: null }, SECRETARIO);
    expect(await condicionApi.historial(persona)).toHaveLength(1);
  });

  it('refuses a Pastor and an Inactivo without motivo', async () => {
    await expect(
      condicionApi.cambiar('p-1', { condicion: 'congregante', motivo: null }, PASTOR),
    ).rejects.toThrow('Solo el Administrador o el Secretario');
    await expect(
      condicionApi.cambiar('p-1', { condicion: 'inactivo', motivo: null }, SECRETARIO),
    ).rejects.toThrow('Indica por qué');
  });
});

describe('Condición de membresía with Supabase', () => {
  beforeEach(() => {
    config.isSimulationMode = false;
  });
  afterEach(() => {
    config.isSimulationMode = true;
    supabase.rpc.mockReset();
    supabase.from.mockReset();
  });

  it('changes it through the atomic command', async () => {
    supabase.rpc.mockResolvedValue({ error: null });

    await condicionApi.cambiar('p-1', { condicion: 'inactivo', motivo: 'trasladado' }, SECRETARIO);

    expect(supabase.rpc).toHaveBeenCalledWith('cambiar_condicion', {
      p_persona_id: 'p-1',
      p_condicion: 'inactivo',
      p_motivo: 'trasladado',
    });
  });

  it('explains a refusal of the database in plain words', async () => {
    const failure = { code: '42501', message: 'permission denied' };
    supabase.rpc.mockResolvedValue({ error: failure });

    const cambio = condicionApi.cambiar(
      'p-1',
      { condicion: 'congregante', motivo: null },
      SECRETARIO,
    );

    await expect(cambio).rejects.toThrow(
      'Solo el Administrador o el Secretario cambian la Condición.',
    );
    await expect(cambio).rejects.toMatchObject({ cause: failure });
  });

  it('names the author of each change', async () => {
    const historialRows = [
      {
        id: 'h2',
        condicion: 'congregante',
        motivo_inactividad: null,
        desde: '2026-05-01',
        autor: 'u-sec',
      },
      {
        id: 'h1',
        condicion: 'visitante',
        motivo_inactividad: null,
        desde: '2026-01-01',
        autor: null,
      },
    ];
    supabase.from.mockImplementation((tabla: string) =>
      tabla === 'condicion_historial'
        ? {
            select: () => ({
              eq: () => ({ order: () => Promise.resolve({ data: historialRows, error: null }) }),
            }),
          }
        : {
            select: () => ({
              in: () =>
                Promise.resolve({ data: [{ id: 'u-sec', nombre_completo: 'Ana Secretaria' }] }),
            }),
          },
    );

    const historial = await condicionApi.historial(persona);

    expect(historial.map((c) => c.autorNombre)).toEqual(['Ana Secretaria', null]);
  });
});
