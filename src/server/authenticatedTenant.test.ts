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
      data: { ong_id: ONG_ID, aprobado: true },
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

  it.each([
    ['cannot be read', { data: null, error: { message: 'timeout' } }, 503],
    ['has none of theirs', { data: [], error: null }, 403],
  ])('keeps the Usuario out when the role table %s', async (_case, roles, status) => {
    mocks.roles.mockResolvedValue(roles);

    const auth = await authenticatedTenant(request(), new Set(['secretario']));

    expect('response' in auth && auth.response.status).toBe(status);
  });

  it("authorizes the operation when any of the Usuario's roles allows it", async () => {
    mocks.roles.mockResolvedValue({
      data: [{ rol: 'secretario' }, { rol: 'tesorero' }],
      error: null,
    });

    const auth = await authenticatedTenant(request(), new Set(['administrador', 'tesorero']));

    expect(auth).toMatchObject({ userId: USER_ID, roles: ['secretario', 'tesorero'] });
  });

  it("denies the operation when none of the Usuario's roles allows it", async () => {
    mocks.roles.mockResolvedValue({
      data: [{ rol: 'secretario' }, { rol: 'lider_ministerio' }],
      error: null,
    });

    const auth = await authenticatedTenant(request(), new Set(['administrador', 'tesorero']));

    expect('response' in auth && auth.response.status).toBe(403);
  });

  it.each(['secretario', 'administrador', 'admin_iglesia', 'super_admin'])(
    'requires an approved profile, also from %s',
    async (rol) => {
      mocks.profile.mockResolvedValue({
        data: { ong_id: ONG_ID, aprobado: false },
        error: null,
      });
      mocks.roles.mockResolvedValue({ data: [{ rol }], error: null });

      const auth = await authenticatedTenant(request(), new Set([rol]));

      expect('response' in auth && auth.response.status).toBe(403);
    },
  );
});
