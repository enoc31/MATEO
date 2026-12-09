import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { PersonaBuscada } from '../../services/cargos';
import { ESPERA_DE_BUSQUEDA_MS, useBusquedaDePersonas } from './useBusquedaDePersonas';

const ana: PersonaBuscada = { id: 'p-1', nombre: 'Ana Pérez', condicion: 'miembro_formal' };

describe('Searching the Personas of the Iglesia', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('waits for two letters, then searches once, a moment after the last one', async () => {
    const buscar = vi.fn().mockResolvedValue([ana]);
    const { result, rerender } = renderHook(({ texto }) => useBusquedaDePersonas(buscar, texto), {
      initialProps: { texto: 'a' },
    });
    expect(result.current).toEqual({ estado: 'corta' });

    rerender({ texto: 'an' });
    rerender({ texto: 'ana' });
    expect(result.current).toEqual({ estado: 'buscando' });
    await act(() => vi.advanceTimersByTimeAsync(ESPERA_DE_BUSQUEDA_MS));

    expect(buscar).toHaveBeenCalledTimes(1);
    expect(buscar).toHaveBeenCalledWith('ana');
    expect(result.current).toEqual({ estado: 'lista', personas: [ana] });
  });

  it('shows the answer for the text on screen, not for an older one', async () => {
    let responder: (personas: PersonaBuscada[]) => void = () => undefined;
    const buscar = vi
      .fn<(texto: string) => Promise<PersonaBuscada[]>>()
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            responder = resolve;
          }),
      )
      .mockResolvedValueOnce([]);
    const { result, rerender } = renderHook(({ texto }) => useBusquedaDePersonas(buscar, texto), {
      initialProps: { texto: 'an' },
    });
    await act(() => vi.advanceTimersByTimeAsync(ESPERA_DE_BUSQUEDA_MS));

    rerender({ texto: 'zz' });
    await act(() => vi.advanceTimersByTimeAsync(ESPERA_DE_BUSQUEDA_MS));
    await act(async () => responder([ana]));

    expect(result.current).toEqual({ estado: 'lista', personas: [] });
  });

  it('says why the search failed', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const buscar = vi.fn().mockRejectedValue(new Error('Sin conexión.'));
    const { result } = renderHook(() => useBusquedaDePersonas(buscar, 'ana'));
    await act(() => vi.advanceTimersByTimeAsync(ESPERA_DE_BUSQUEDA_MS));

    expect(result.current).toEqual({ estado: 'error', mensaje: 'Sin conexión.' });
  });
});
