import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { cargosApi, type CargoDePersona } from '../../services/cargos';
import { useCargosDelDirectorio } from './useCargosDelDirectorio';

vi.mock('../../supabaseClient', () => ({ supabase: {} }));
vi.mock('../../supabaseConfig', () => ({
  supabaseConfig: { url: '', anonKey: '', isSimulationMode: true },
}));

const IGLESIA = { id: 'iglesia-1', nombre: 'Iglesia Bautista Emanuel' };
const PASTOR = { id: 'u-juan', roles: ['pastor'] };
const LIDER: CargoDePersona = { id: 'a-1', cargo: 'Líder', unidad: 'Jóvenes', unidadId: 'u-jov' };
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
