import { renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { abrirNivel, useRetenerAtras } from './historialDeNiveles';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it('goes on opening levels when the browser never says its move ended', async () => {
  vi.useFakeTimers();
  vi.spyOn(window.history, 'go').mockImplementation(() => undefined);
  window.history.replaceState({ orgHoja: true }, '');
  // Closing the sheet leaves its entry, but the popstate does not come.
  renderHook(() => useRetenerAtras(true, vi.fn())).unmount();

  abrirNivel('damas', 'iglesia');
  await vi.advanceTimersByTimeAsync(1000);

  expect(window.location.search).toBe('?unidad=damas');
});
