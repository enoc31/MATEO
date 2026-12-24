import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  rpc: vi.fn(),
  from: vi.fn(),
}));

vi.mock('../../../../server/authenticatedTenant', () => ({
  authenticatedTenant: mocks.auth,
}));

import { GET, POST } from './route';
import { POST as APPROVE_POST } from './[id]/approve/route';
import { POST as REJECT_POST } from './[id]/reject/route';
import { POST as PAY_POST } from './[id]/pay/route';
import { POST as VOID_POST } from './[id]/void/route';

const GASTO_ID = '10000000-0000-0000-0000-000000000010';
const CTA_GASTO = '10000000-0000-0000-0000-000000000001';
const CTA_BANCO = '10000000-0000-0000-0000-000000000002';

const jsonReq = (url: string, body: unknown) =>
  new Request(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

describe('Ekklesia expenses BFF endpoints', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    const order2 = vi.fn().mockResolvedValue({ data: [{ id: GASTO_ID }], error: null });
    const order1 = vi.fn().mockReturnValue({ order: order2 });
    const eq = vi.fn().mockReturnValue({ order: order1 });
    const select = vi.fn().mockReturnValue({ eq });
    mocks.from.mockReturnValue({ select });
    mocks.auth.mockResolvedValue({
      supabase: { rpc: mocks.rpc, from: mocks.from },
      ongId: 'ong-1',
      userId: 'user-1',
    });
    mocks.rpc.mockResolvedValue({
      data: { gasto: { id: GASTO_ID, estado: 'contabilizado' } },
      error: null,
    });
  });

  it('GET returns tenant expenses', async () => {
    const res = await GET(new Request('http://localhost/api/expenses/ekklesia'));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([{ id: GASTO_ID }]);
  });

  it('POST validates payload and invokes registrar_gasto_ekklesia RPC', async () => {
    const bad = await POST(jsonReq('http://localhost/api/expenses/ekklesia', { descripcion: '' }));
    expect(bad.status).toBe(400);
    expect(mocks.rpc).not.toHaveBeenCalled();

    const ok = await POST(
      jsonReq('http://localhost/api/expenses/ekklesia', {
        fecha_gasto: '2026-12-04',
        descripcion: 'Pago luz',
        cuenta_gasto_id: CTA_GASTO,
        cuenta_contrapartida_id: CTA_BANCO,
        modalidad_pago: 'contado',
        moneda_original: 'USD',
        monto_original: 120,
      }),
    );
    expect(ok.status).toBe(201);
    expect(mocks.rpc).toHaveBeenCalledWith(
      'registrar_gasto_ekklesia',
      expect.objectContaining({
        p_descripcion: 'Pago luz',
        p_monto_original: 120,
        p_modalidad_pago: 'contado',
      }),
    );
  });

  it('POST /approve, /reject, /pay, /void validate params and call respective RPCs', async () => {
    const params = Promise.resolve({ id: GASTO_ID });

    const badId = await APPROVE_POST(jsonReq('http://localhost/api/approve', {}), {
      params: Promise.resolve({ id: 'not-a-uuid' }),
    });
    expect(badId.status).toBe(400);

    const approveRes = await APPROVE_POST(
      jsonReq('http://localhost/api/approve', {
        autorizar_sobregiro: true,
        justificacion_sobregiro: 'Aprobado',
      }),
      { params },
    );
    expect(approveRes.status).toBe(200);
    expect(mocks.rpc).toHaveBeenCalledWith('aprobar_gasto_ekklesia', {
      p_gasto_id: GASTO_ID,
      p_autorizar_sobregiro: true,
      p_justificacion_sobregiro: 'Aprobado',
    });

    const rejectRes = await REJECT_POST(
      jsonReq('http://localhost/api/reject', { motivo: 'Sin soporte' }),
      { params },
    );
    expect(rejectRes.status).toBe(200);
    expect(mocks.rpc).toHaveBeenCalledWith('rechazar_gasto_ekklesia', {
      p_gasto_id: GASTO_ID,
      p_motivo: 'Sin soporte',
    });

    const payRes = await PAY_POST(
      jsonReq('http://localhost/api/pay', {
        cuenta_banco_id: CTA_BANCO,
        fecha_pago: '2026-12-10',
        tasa_bcv_pago: 50,
        referencia_pago: 'REF-99',
      }),
      { params },
    );
    expect(payRes.status).toBe(200);
    expect(mocks.rpc).toHaveBeenCalledWith('pagar_gasto_ekklesia', {
      p_gasto_id: GASTO_ID,
      p_cuenta_banco_id: CTA_BANCO,
      p_fecha_pago: '2026-12-10',
      p_tasa_bcv_pago: 50,
      p_referencia_pago: 'REF-99',
    });

    const voidRes = await VOID_POST(
      jsonReq('http://localhost/api/void', { motivo: 'Error de monto' }),
      { params },
    );
    expect(voidRes.status).toBe(200);
    expect(mocks.rpc).toHaveBeenCalledWith('anular_gasto_ekklesia', {
      p_gasto_id: GASTO_ID,
      p_motivo: 'Error de monto',
    });
  });

  it('returns 409 when RPC reports a domain error (e.g. overdraft)', async () => {
    mocks.rpc.mockResolvedValueOnce({
      data: null,
      error: { message: 'Sobregiro presupuestario detectado', code: '23514' },
    });
    const res = await POST(
      jsonReq('http://localhost/api/expenses/ekklesia', {
        fecha_gasto: '2026-12-04',
        descripcion: 'Gasto excesivo',
        cuenta_gasto_id: CTA_GASTO,
        cuenta_contrapartida_id: CTA_BANCO,
        modalidad_pago: 'contado',
        moneda_original: 'USD',
        monto_original: 900,
      }),
    );
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'Sobregiro presupuestario detectado' });
  });
});
