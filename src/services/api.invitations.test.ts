import { beforeEach, describe, expect, it, vi } from 'vitest';

const supabase = vi.hoisted(() => ({
  rpc: vi.fn(),
  from: vi.fn(),
  functions: { invoke: vi.fn() },
  auth: { signInWithPassword: vi.fn() },
}));
vi.mock('../supabaseConfig', () => ({
  supabaseConfig: {
    url: 'https://placeholder-url.supabase.co',
    anonKey: 'placeholder-anon-key',
    isSimulationMode: false,
  },
}));
vi.mock('../supabaseClient', () => ({ supabase }));

import { requisitionsApi } from './api';

describe('Invitations with Supabase', () => {
  beforeEach(() => {
    supabase.rpc.mockReset();
    supabase.from.mockReset();
  });

  it('opens an invitation only through the token lookup', async () => {
    const maybeSingle = vi.fn().mockResolvedValue({
      data: { id: 'inv-1', email: 'nuevo@iglesia.org', rol: 'tesorero', ong_nombre: 'Iglesia A' },
      error: null,
    });
    supabase.rpc.mockReturnValue({ maybeSingle });

    const invitation = await requisitionsApi.getInvitationByToken('  inv-abc  ');

    expect(supabase.rpc).toHaveBeenCalledWith('invitacion_por_token', { p_token: 'inv-abc' });
    expect(supabase.from).not.toHaveBeenCalled();
    expect(invitation).toMatchObject({ email: 'nuevo@iglesia.org', ong_nombre: 'Iglesia A' });
  });

  it('says plainly when the token finds no pending invitation', async () => {
    supabase.rpc.mockReturnValue({
      maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
    });

    await expect(requisitionsApi.getInvitationByToken('inv-gone')).rejects.toThrow(
      'La invitación no existe, ya fue utilizada o ha expirado.',
    );
  });

  it('creates invitations with a long random token', async () => {
    const insert = vi.fn().mockReturnValue({
      select: () => ({ single: () => Promise.resolve({ data: { id: 'inv-1' }, error: null }) }),
    });
    supabase.from.mockReturnValue({ insert });

    await requisitionsApi.createInvitation({ email: 'a@b.org', rol: 'tesorero', ong_id: 'ong-1' });
    await requisitionsApi.createInvitation({ email: 'a@b.org', rol: 'tesorero', ong_id: 'ong-1' });

    const [first, second] = insert.mock.calls.map(([rows]) => rows[0].token as string);
    expect(first).toMatch(/^inv-[0-9a-f]{48}$/);
    expect(second).not.toBe(first);
  });

  it('shows the reason the server gives when an invitation cannot be accepted', async () => {
    const reason = 'Ya existe una cuenta con este correo. Inicia sesión con ella.';
    supabase.functions.invoke.mockResolvedValue({
      data: null,
      error: Object.assign(new Error('Edge Function returned a non-2xx status code'), {
        context: new Response(JSON.stringify({ error: reason }), { status: 409 }),
      }),
    });

    await expect(
      requisitionsApi.acceptInvitation({
        token: 'inv-abc',
        nombreCompleto: 'Ana',
        password: 'secreta',
      }),
    ).rejects.toThrow(reason);
    expect(supabase.auth.signInWithPassword).not.toHaveBeenCalled();
  });
});
