import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  profile: vi.fn(),
  roles: vi.fn(),
}));

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    auth: { getUser: mocks.getUser },
    from(table: string) {
      if (table === 'usuarios_perfiles')
        return { select: () => ({ eq: () => ({ single: mocks.profile }) }) };
      if (table === 'usuario_roles') return { select: () => ({ eq: mocks.roles }) };
      throw new Error(`Unexpected table ${table}`);
    },
  }),
}));

import { authenticatedTenant } from './authenticatedTenant';

const USER_ID = 'a2000000-0000-0000-0000-000000000085';
const ONG_ID = 'a1000000-0000-0000-0000-000000000085';
const request = () =>
  new Request('http://localhost/api/anything', {
    headers: { authorization: 'Bearer user-token' },
  });

describe('authenticatedTenant: the Roles de sistema of the authenticated Usuario', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.supabase.co');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'anon-key');
    mocks.getUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
    mocks.profile.mockResolvedValue({
      data: { ong_id: ONG_ID, rol: 'secretario', aprobado: true },
      error: null,
    });
  });

  it('exposes every role the Usuario holds in their Iglesia', async () => {
    mocks.roles.mockResolvedValue({
      data: [{ rol: 'secretario' }, { rol: 'lider_ministerio' }],
      error: null,
    });

    const auth = await authenticatedTenant(request(), new Set(['secretario']));

    expect(auth).toMatchObject({
      userId: USER_ID,
      ongId: ONG_ID,
      roles: ['secretario', 'lider_ministerio'],
    });
  });

  it('keeps the Usuario in with their single role when the role table cannot be read', async () => {
    mocks.roles.mockResolvedValue({ data: null, error: { message: 'relation does not exist' } });

    const auth = await authenticatedTenant(request(), new Set(['secretario']));

    expect(auth).toMatchObject({ userId: USER_ID, ongId: ONG_ID, roles: ['secretario'] });
  });
});
