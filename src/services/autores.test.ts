import { afterEach, describe, expect, it, vi } from 'vitest';

const supabase = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock('../supabaseClient', () => ({ supabase }));

import { nombreDeAutor, nombresDeAutores } from './autores';

/** usuarios_perfiles answers with these rows, or this error. */
function perfiles(respuesta: { data: unknown; error: unknown }) {
  const enIds = vi.fn().mockResolvedValue(respuesta);
  supabase.from.mockReturnValue({ select: () => ({ in: enIds }) });
  return enIds;
}

describe('The names of the history authors', () => {
  afterEach(() => {
    supabase.from.mockReset();
    vi.restoreAllMocks();
  });

  it('reads each author once, and names an unreadable one «Usuario de la Iglesia»', async () => {
    const enIds = perfiles({
      data: [{ id: 'u-marta', nombre_completo: 'Marta Ruiz' }],
      error: null,
    });

    const nombres = await nombresDeAutores(['u-marta', null, 'u-marta', 'u-oculto']);

    expect(enIds).toHaveBeenCalledWith('id', ['u-marta', 'u-oculto']);
    expect(nombreDeAutor(nombres, 'u-marta')).toBe('Marta Ruiz');
    expect(nombreDeAutor(nombres, 'u-oculto')).toBe('Usuario de la Iglesia');
    expect(nombreDeAutor(nombres, null)).toBeNull();
  });

  it('asks nothing when there are no authors', async () => {
    expect((await nombresDeAutores([null, null])).size).toBe(0);
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('keeps the history readable when the names cannot be read', async () => {
    const aviso = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    perfiles({ data: null, error: { message: 'permission denied' } });

    const nombres = await nombresDeAutores(['u-marta']);

    expect(nombreDeAutor(nombres, 'u-marta')).toBe('Usuario de la Iglesia');
    expect(aviso).toHaveBeenCalled();
  });
});
