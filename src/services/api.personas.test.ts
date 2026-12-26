import { beforeEach, describe, expect, it, vi } from 'vitest';

const borradas = vi.hoisted(() => vi.fn());
const editada = vi.hoisted(() => vi.fn());
const from = vi.hoisted(() => vi.fn());
const rpc = vi.hoisted(() => vi.fn());
vi.mock('../supabaseClient', () => ({ supabase: { from, rpc } }));

/** The base when RLS skips the row: no error, and nothing written. */
describe('Writing on a Persona with Supabase', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    vi.stubEnv('VITE_SUPABASE_URL', 'https://example.supabase.co');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon-key');
    from.mockReturnValue({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }),
      delete: () => ({ eq: () => ({ eq: () => ({ select: borradas }) }) }),
      update: () => ({ eq: () => ({ eq: () => ({ select: () => ({ maybeSingle: editada }) }) }) }),
    });
  });

  it('is only reported as done when the base deleted her', async () => {
    const { api, PERSONA_NO_ELIMINADA } = await import('./api');

    borradas.mockResolvedValue({ data: [{ id: 'p-1' }], error: null });
    await expect(api.deleteBeneficiary('p-1', 'ong-1')).resolves.toBeUndefined();

    borradas.mockResolvedValue({ data: [], error: null });
    await expect(api.deleteBeneficiary('p-1', 'ong-1')).rejects.toThrow(PERSONA_NO_ELIMINADA);
  });

  it('is only reported as saved when the base changed her', async () => {
    const { api, PERSONA_NO_EDITADA } = await import('./api');

    editada.mockResolvedValue({ data: { id: 'p-1', nombre: 'Ana' }, error: null });
    await expect(api.updateBeneficiary('p-1', { nombre: 'Ana' }, 'ong-1')).resolves.toMatchObject({
      nombre: 'Ana',
    });

    editada.mockResolvedValue({ data: null, error: null });
    await expect(api.updateBeneficiary('p-1', { nombre: 'Ana' }, 'ong-1')).rejects.toThrow(
      PERSONA_NO_EDITADA,
    );
  });

  it('of a limited file goes to its view, without the tags that only the base keeps', async () => {
    const { api } = await import('./api');
    editada.mockResolvedValue({ data: { id: 'p-1' }, error: null });

    await api.updateBeneficiary('p-1', { telefono: '1' }, 'ong-1', 'fichas_limitadas');
    borradas.mockResolvedValue({ data: [{ id: 'p-1' }], error: null });
    await api.deleteBeneficiary('p-1', 'ong-1', 'fichas_limitadas');

    expect(new Set(from.mock.calls.flat())).toEqual(new Set(['fichas_limitadas']));
  });

  it.each([
    [true, 'no puedes eliminar a todas sus Personas'],
    [false, 'fuera de tu Alcance'],
  ])(
    'leaves a jornada whole when the base would skip a Persona (deleting them: %s)',
    async (conPersonas, motivo) => {
      const { api } = await import('./api');
      rpc.mockResolvedValue({ data: true, error: null });

      await expect(api.deleteJornada('j-1', conPersonas)).rejects.toThrow(motivo);
      expect(rpc).toHaveBeenCalledWith('jornada_con_personas_sin_acceso', {
        p_jornada_id: 'j-1',
        p_eliminarlas: conPersonas,
      });
      expect(from).not.toHaveBeenCalled();
    },
  );
});

describe('Reading the Personas with Supabase', () => {
  it('tells a failed read from an empty Iglesia only to whoever asks', async () => {
    vi.resetModules();
    vi.stubEnv('VITE_SUPABASE_URL', 'https://example.supabase.co');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon-key');
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const responde = (respuesta: object) => {
      const lectura = Promise.resolve(respuesta);
      from.mockReturnValue({
        select: () => ({ order: () => ({ eq: () => lectura, or: () => lectura }) }),
      });
    };
    const { api } = await import('./api');
    const estricta = () =>
      api.getBeneficiaries('ong-1', 'fichas_limitadas', { lanzarSiFalla: true });

    responde({ data: null, error: { message: 'timeout' } });
    await expect(estricta()).rejects.toThrow('No se pudieron leer las Personas');
    await expect(api.getBeneficiaries('ong-1')).resolves.toEqual([]);

    responde({ data: [], error: null });
    await expect(estricta()).resolves.toEqual([]);
  });
});
