import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  profile: vi.fn(),
  roles: vi.fn(),
  rpc: vi.fn(),
}));

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    auth: { getUser: mocks.getUser },
    rpc: mocks.rpc,
    from(table: string) {
      if (table === 'usuarios_perfiles')
        return { select: () => ({ eq: () => ({ single: mocks.profile }) }) };
      return { select: () => ({ eq: mocks.roles }) };
    },
  }),
}));

import { POST } from './route';

const input = {
  ong_id: 'tenant-a',
  donante_nombre: 'Maria',
  categoria_aporte: 'diezmo',
  moneda: 'VES',
  monto_original: 500,
  tasa_bcv: 50,
  monto_usd: 9999,
  medio_pago: 'efectivo',
  fecha: '2026-01-01',
};
const request = (body: unknown, authorization = 'Bearer user-token') =>
  new Request('http://localhost/api/incomes/internal', {
    method: 'POST',
    headers: { authorization, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

describe('internal income endpoint', () => {
  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.supabase.co');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'anon-key');
    mocks.getUser.mockResolvedValue({ data: { user: { id: 'user-a' } }, error: null });
    mocks.profile.mockResolvedValue({
      data: { ong_id: 'tenant-a', aprobado: true },
      error: null,
    });
    mocks.roles.mockResolvedValue({ data: [{ rol: 'tesorero' }], error: null });
    mocks.rpc.mockResolvedValue({ data: { id: 'income-a', estado: 'pendiente' }, error: null });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  it('requires a valid bearer token', async () => {
    expect((await POST(request(input, ''))).status).toBe(401);
    mocks.getUser.mockResolvedValueOnce({ data: { user: null }, error: new Error('invalid') });
    expect((await POST(request(input))).status).toBe(401);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it('rejects unauthorized roles and other tenants', async () => {
    mocks.roles.mockResolvedValueOnce({ data: [{ rol: 'auditor' }], error: null });
    expect((await POST(request(input))).status).toBe(403);
    expect((await POST(request({ ...input, ong_id: 'tenant-b' }))).status).toBe(403);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it('registers the income with everything written in it', async () => {
    const descripcion = 'DIEZMO — Registro Interno | Responsable: Ana | Lote: ACTA-1';
    const response = await POST(
      request({
        ...input,
        moneda: 'EUR',
        monto_original: 100,
        tasa_bcv: 1.08,
        miembro_id: 'p-1',
        descripcion,
      }),
    );
    expect(response.status).toBe(201);
    expect(mocks.getUser).toHaveBeenCalledWith('user-token');
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith(
      'registrar_aporte_interno',
      expect.objectContaining({
        p_miembro_id: 'p-1',
        p_moneda: 'EUR',
        p_monto_original: 100,
        p_tasa: 1.08,
        p_descripcion: descripcion,
      }),
    );
  });

  it.each([
    ['PGRST202', 503],
    ['22023', 400],
    ['42501', 403],
    ['57014', 500],
  ])('saves nothing by another way when the base answers %s', async (code, status) => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mocks.rpc.mockResolvedValue({ data: null, error: { code, message: 'no' } });
    const response = await POST(request(input));
    expect(response.status).toBe(status);
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
  });
});
