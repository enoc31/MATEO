import { renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { abrirNivel, useRetenerAtras } from './historialDeNiveles';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it('does not pile an entry on one that already holds a sheet, as after a reload', () => {
  // The browser moves nothing here: only what the hook adds counts.
  vi.spyOn(window.history, 'go').mockImplementation(() => undefined);
  window.history.replaceState({ orgHoja: true }, '');
  const entradas = window.history.length;

  const { unmount } = renderHook(() => useRetenerAtras(true, vi.fn()));

  expect(window.history.length).toBe(entradas);
  // Ends the move back that closing the sheet starts.
  unmount();
  window.dispatchEvent(new PopStateEvent('popstate'));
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
