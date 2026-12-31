import { expect, it, vi } from 'vitest';

const supabase = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock('../supabaseConfig', () => ({
  supabaseConfig: {
    url: 'https://placeholder-url.supabase.co',
    anonKey: 'placeholder-anon-key',
    isSimulationMode: false,
  },
}));
vi.mock('../supabaseClient', () => ({ supabase }));

import { api } from './api';

it('lists each Usuario with the roles of usuario_roles, and none when it has none', async () => {
  supabase.from.mockReturnValue({
    select: () => ({
      order: () =>
        Promise.resolve({
          data: [
            { id: 'u-1', usuario_roles: [{ rol: 'pastor' }, { rol: 'tesorero' }] },
            { id: 'u-2', usuario_roles: [] },
          ],
          error: null,
        }),
    }),
  });

  await expect(api.getUsers()).resolves.toEqual([
    { id: 'u-1', roles: ['pastor', 'tesorero'] },
    { id: 'u-2', roles: [] },
  ]);
});
