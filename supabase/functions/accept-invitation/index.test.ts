import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

type Handler = (req: Request) => Promise<Response>;

const mocks = vi.hoisted(() => ({
  handler: undefined as unknown,
  invitation: vi.fn(),
  createUser: vi.fn(),
  upsert: vi.fn(),
  update: vi.fn(),
  rpc: vi.fn(),
}));

vi.mock('https://deno.land/std@0.168.0/http/server.ts', () => ({
  serve: (handler: unknown) => {
    mocks.handler = handler;
  },
}));

vi.mock('https://esm.sh/@supabase/supabase-js@2', () => ({
  createClient: () => ({
    auth: { admin: { createUser: mocks.createUser } },
    rpc: mocks.rpc,
    from(table: string) {
      if (table === 'invitaciones')
        return {
          select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: mocks.invitation }) }) }),
          update: () => ({
            eq: () => ({
              eq: () => ({ select: () => Promise.resolve({ data: [{ id: 'inv' }], error: null }) }),
            }),
          }),
        };
      if (table === 'usuarios_perfiles')
        return {
          upsert: mocks.upsert,
          update: (values: unknown) => ({ eq: () => mocks.update(values) }),
        };
      throw new Error(`Unexpected table ${table}`);
    },
  }),
}));

const ONG_ID = 'a1000000-0000-0000-0000-000000000089';

const accept = () =>
  (mocks.handler as Handler)(
    new Request('http://localhost/accept-invitation', {
      method: 'POST',
      body: JSON.stringify({ token: 'inv-1', nombreCompleto: 'Ana', password: 'clave-de-prueba' }),
    }),
  );

describe('accept-invitation: the role of the invitation', () => {
  beforeAll(async () => {
    vi.stubGlobal('Deno', { env: { get: () => 'configured' } });
    // The function waits for a database trigger that does not exist here.
    vi.stubGlobal('setTimeout', (callback: () => void) => queueMicrotask(callback));
    await import('./index.ts');
  });

  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mocks.invitation.mockResolvedValue({
      data: { id: 'inv', ong_id: ONG_ID, email: 'ana@example.com', rol: 'pastor' },
      error: null,
    });
    mocks.createUser.mockResolvedValue({ data: { user: { id: 'ana' } }, error: null });
    mocks.upsert.mockResolvedValue({ error: null });
    mocks.update.mockResolvedValue({ error: null });
  });

  it('is given with the command of the role table', async () => {
    mocks.rpc.mockResolvedValue({ error: null });
    expect((await accept()).status).toBe(200);
    expect(mocks.rpc).toHaveBeenCalledWith('fijar_acceso_usuario', {
      p_usuario_id: 'ana',
      p_roles: ['pastor'],
      p_ong_id: ONG_ID,
    });
    expect(mocks.update.mock.calls).toEqual([[{ aprobado: true }]]);
  });

  it('is given with the single role while the base lacks the command', async () => {
    mocks.rpc.mockResolvedValue({ error: { code: 'PGRST202' } });
    expect((await accept()).status).toBe(200);
    expect(mocks.update).toHaveBeenCalledWith({ rol: 'pastor' });
  });

  it('is never reported as accepted when the base refuses it', async () => {
    mocks.rpc.mockResolvedValue({ error: { code: '23514' } });
    expect((await accept()).status).toBe(500);
    expect(mocks.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ aprobado: false }),
      expect.anything(),
    );
    expect(mocks.update).not.toHaveBeenCalled();
  });
});
