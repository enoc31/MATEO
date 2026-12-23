import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

type Handler = (req: Request) => Promise<Response>;

const mocks = vi.hoisted(() => ({
  handler: undefined as unknown,
  roles: vi.fn(),
  aprobado: true,
  invitation: vi.fn(),
}));

vi.mock('https://deno.land/std@0.168.0/http/server.ts', () => ({
  serve: (handler: unknown) => {
    mocks.handler = handler;
  },
}));

const ONG_ID = 'a1000000-0000-0000-0000-000000000089';
const OTHER_ONG_ID = 'b1000000-0000-0000-0000-000000000089';

vi.mock('https://esm.sh/@supabase/supabase-js@2', () => ({
  createClient: () => ({
    auth: { getUser: () => Promise.resolve({ data: { user: { id: 'yo' } }, error: null }) },
    from(table: string) {
      if (table === 'usuarios_perfiles')
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: () =>
                Promise.resolve({
                  data: { ong_id: ONG_ID, nombre_completo: 'Yo', aprobado: mocks.aprobado },
                  error: null,
                }),
            }),
          }),
        };
      if (table === 'usuario_roles') return { select: () => ({ eq: mocks.roles }) };
      if (table === 'invitaciones')
        return { select: () => ({ eq: () => ({ maybeSingle: mocks.invitation }) }) };
      throw new Error(`Unexpected table ${table}`);
    },
  }),
}));

const notify = () =>
  (mocks.handler as Handler)(
    new Request('http://localhost/notify-invitation', {
      method: 'POST',
      headers: { Authorization: 'Bearer user-token' },
      body: JSON.stringify({ invitationId: 'inv' }),
    }),
  );

describe('notify-invitation: who sends it', () => {
  beforeAll(async () => {
    vi.stubGlobal('Deno', { env: { get: () => 'configured' } });
    await import('./index.ts');
  });

  beforeEach(() => {
    // An invitation already used: whoever passes the role check gets a 404 and no email goes out.
    mocks.invitation.mockResolvedValue({ data: null, error: null });
  });

  it.each([
    ['an Administrador by their second role', ['tesorero', 'admin_iglesia'], ONG_ID, 404],
    ['a Usuario without an Administrador role', ['tesorero', 'pastor'], ONG_ID, 403],
    ['an Administrador of another tenant only', ['admin_iglesia'], OTHER_ONG_ID, 403],
    ['an Administrador whose profile is not approved', ['admin_iglesia'], ONG_ID, 403, false],
  ])('%s', async (_who, roles, ong_id, status, aprobado = true) => {
    mocks.aprobado = aprobado;
    mocks.roles.mockResolvedValue({ data: roles.map((rol) => ({ rol, ong_id })), error: null });
    expect((await notify()).status).toBe(status);
  });
});
