import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { cargosApi, type CargoDePersona } from '../../services/cargos';
import { cargosTerminados, useCargosQueTerminan } from './useCargosQueTerminan';

vi.mock('../../supabaseClient', () => ({ supabase: {} }));
vi.mock('../../supabaseConfig', () => ({
  supabaseConfig: { url: '', anonKey: '', isSimulationMode: true },
}));

const IGLESIA = { id: 'iglesia-1', nombre: 'Iglesia Bautista Emanuel' };
const LIDER: CargoDePersona = {
  id: 'a-1',
  cargo: 'Líder',
  liderazgo: true,
  unidad: 'Jóvenes',
  unidadId: 'u-jov',
};

describe('The Cargos that end when a Persona becomes Inactiva', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('reads them only when asked, for an Iglesia', async () => {
    const activos = vi.spyOn(cargosApi, 'activosDePersona').mockResolvedValue([LIDER]);
    const { result, rerender } = renderHook(
      ({ iglesia, consultar }) => useCargosQueTerminan(iglesia, 'p-1', consultar),
      {
        initialProps: {
          iglesia: null as typeof IGLESIA | null,
          consultar: true,
        },
      },
    );
    expect(result.current).toBeNull();

    rerender({ iglesia: IGLESIA, consultar: false });
    expect(result.current).toBeNull();

    rerender({ iglesia: IGLESIA, consultar: true });
    expect(result.current).toEqual({ estado: 'cargando' });
    await waitFor(() => expect(result.current).toEqual({ estado: 'listo', cargos: [LIDER] }));
    expect(activos).toHaveBeenCalledTimes(1);
    expect(activos).toHaveBeenCalledWith(IGLESIA, 'p-1');

    // The same Iglesia as a new object reads nothing again.
    rerender({ iglesia: { ...IGLESIA }, consultar: true });
    expect(activos).toHaveBeenCalledTimes(1);
  });

  it('says it could not read them', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(cargosApi, 'activosDePersona').mockRejectedValue(new Error('Sin conexión.'));
    const { result } = renderHook(() => useCargosQueTerminan(IGLESIA, 'p-1', true));

    await waitFor(() => expect(result.current).toEqual({ estado: 'error' }));
  });

  it('adds to the saved message what happened to them', () => {
    expect(cargosTerminados(null)).toBe('');
    expect(cargosTerminados({ estado: 'listo', cargos: [] })).toBe('');
    expect(cargosTerminados({ estado: 'listo', cargos: [LIDER] })).toBe(
      ' Sus Cargos activos terminaron hoy.',
    );
    expect(cargosTerminados({ estado: 'error' })).toBe(' Si tenía Cargos activos, terminaron hoy.');
  });
});
