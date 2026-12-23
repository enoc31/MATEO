import { beforeEach, describe, expect, it, vi } from 'vitest';

const borradas = vi.hoisted(() => vi.fn());
vi.mock('../supabaseClient', () => ({
  supabase: {
    from: () => ({ delete: () => ({ eq: () => ({ eq: () => ({ select: borradas }) }) }) }),
  },
}));

describe('Deleting a Persona with Supabase', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv('VITE_SUPABASE_URL', 'https://example.supabase.co');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon-key');
  });

  it('is only reported as done when the base deleted her', async () => {
    const { api, PERSONA_NO_ELIMINADA } = await import('./api');

    borradas.mockResolvedValue({ data: [{ id: 'p-1' }], error: null });
    await expect(api.deleteBeneficiary('p-1', 'ong-1')).resolves.toBeUndefined();

    borradas.mockResolvedValue({ data: [], error: null });
    await expect(api.deleteBeneficiary('p-1', 'ong-1')).rejects.toThrow(PERSONA_NO_ELIMINADA);
  });
});
