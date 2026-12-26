import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { cargosApi, type CargoDePersona } from '../../services/cargos';
import { lideresDelDirectorio, useCargosDelDirectorio } from './useCargosDelDirectorio';

vi.mock('../../supabaseClient', () => ({ supabase: {} }));
vi.mock('../../supabaseConfig', () => ({
  supabaseConfig: { url: '', anonKey: '', isSimulationMode: true },
}));

const IGLESIA = { id: 'iglesia-1', nombre: 'Iglesia Bautista Emanuel' };
const PASTOR = { id: 'u-juan', roles: ['pastor'] };
const LIDER: CargoDePersona = {
  id: 'a-1',
  cargo: 'Líder',
  liderazgo: true,
  unidad: 'Jóvenes',
  unidadId: 'u-jov',
};
// The directory as the screen keeps it: the same array until it reloads.
const DIRECTORIO: unknown[] = [];

describe('The Cargos of the directory (#99)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('reads them for an Iglesia as the Usuario may, and again when the directory reloads', async () => {
    const porPersona = new Map([['p-1', [LIDER]]]);
    const activos = vi.spyOn(cargosApi, 'activosPorPersona').mockResolvedValue(porPersona);
    const { result, rerender } = renderHook(
      ({ iglesia, directorio }) => useCargosDelDirectorio(iglesia, PASTOR, directorio),
      { initialProps: { iglesia: null as typeof IGLESIA | null, directorio: DIRECTORIO } },
    );
    expect(result.current).toBeNull();
    expect(activos).not.toHaveBeenCalled();

    rerender({ iglesia: IGLESIA, directorio: DIRECTORIO });
    expect(result.current).toEqual({ estado: 'cargando' });
    // Without a Rol global, only the Cargos of their Alcance and who leads (#102).
    await waitFor(() =>
      expect(result.current).toEqual({ estado: 'listo', porPersona, soloAlcance: true }),
    );
    expect(activos).toHaveBeenCalledWith(IGLESIA, PASTOR);

    // The same Iglesia in a new object reads nothing again; a reloaded directory does.
    rerender({ iglesia: { ...IGLESIA }, directorio: DIRECTORIO });
    expect(activos).toHaveBeenCalledTimes(1);
    rerender({ iglesia: IGLESIA, directorio: [] });
    // What was read stays on screen meanwhile.
    expect(result.current).toEqual({ estado: 'listo', porPersona, soloAlcance: true });
    await waitFor(() => expect(activos).toHaveBeenCalledTimes(2));
  });

  it('says so when they cannot be read', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(cargosApi, 'activosPorPersona').mockRejectedValue(new Error('sin red'));

    const { result } = renderHook(() => useCargosDelDirectorio(IGLESIA, PASTOR, DIRECTORIO));

    await waitFor(() => expect(result.current).toEqual({ estado: 'error' }));
  });
});

describe('Who leads in the directory (#157)', () => {
  const cargo = (id: string, nombre: string, liderazgo: boolean): CargoDePersona => ({
    id,
    cargo: nombre,
    liderazgo,
    unidad: 'Jóvenes',
    unidadId: 'u-jov',
  });
  const LEIDOS = {
    estado: 'listo' as const,
    soloAlcance: true,
    porPersona: new Map([
      ['p-dos-cargos', [cargo('a-1', 'Pastor', true), cargo('a-2', 'Líder', true)]],
      // Each Iglesia marks its own: the name says nothing.
      ['p-anciano', [cargo('a-3', 'Miembro', false), cargo('a-4', 'Anciano', true)]],
      ['p-lider-sin-marca', [cargo('a-5', 'Líder', false)]],
      ['p-fuera-del-alcance', [cargo('a-6', 'Pastor', true)]],
    ]),
  };
  const PERSONAS = ['p-dos-cargos', 'p-anciano', 'p-lider-sin-marca', 'p-sin-cargos'];

  it('counts once each Persona of the directory whose catalog marks one of her Cargos', () => {
    const lideres = lideresDelDirectorio(
      LEIDOS,
      PERSONAS.map((id) => ({ id })),
    );

    expect(lideres).toEqual({ estado: 'listo', ids: new Set(['p-dos-cargos', 'p-anciano']) });
  });

  it.each(['cargando', 'error'] as const)('does not say that nobody leads while: %s', (estado) => {
    expect(lideresDelDirectorio({ estado }, [{ id: 'p-dos-cargos' }])).toEqual({ estado });
  });
});
