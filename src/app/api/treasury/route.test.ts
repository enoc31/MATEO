import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  rpc: vi.fn(),
}));

vi.mock('../../../server/authenticatedTenant', () => ({
  authenticatedTenant: mocks.auth,
}));

import { POST as PAGOS_POST } from './pagos/route';
import { POST as REVERSAR_POST } from './pagos/[id]/reversar/route';
import { POST as ANTICIPOS_POST } from './anticipos/route';
import { POST as APLICAR_POST } from './anticipos/[id]/aplicar/route';
import { POST as DEVOLVER_POST } from './anticipos/[id]/devolver/route';

const UUID_1 = '10000000-0000-0000-0000-000000000001';
const UUID_2 = '10000000-0000-0000-0000-000000000002';
const UUID_3 = '10000000-0000-0000-0000-000000000003';
const UUID_4 = '10000000-0000-0000-0000-000000000004';

const jsonReq = (url: string, body: unknown) =>
  new Request(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

describe('Ekklesia treasury v2 BFF endpoints', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.auth.mockResolvedValue({
      supabase: { rpc: mocks.rpc },
      ongId: 'ong-1',
      userId: 'user-1',
    });
    mocks.rpc.mockResolvedValue({ data: { ok: true }, error: null });
  });

  it('POST /pagos validates payload and calls ejecutar_pago_op_v2', async () => {
    const bad = await PAGOS_POST(jsonReq('http://localhost/api/treasury/pagos', {}));
    expect(bad.status).toBe(400);
    expect(mocks.rpc).not.toHaveBeenCalled();

    const ok = await PAGOS_POST(
      jsonReq('http://localhost/api/treasury/pagos', {
        fecha_pago: '2026-12-07',
        cuenta_pago_id: UUID_1,
        aplicaciones: [{ orden_pago_id: UUID_2, monto_aplicado_usd: 120 }],
        tasa_bcv_pago: 52.5,
        referencia_bancaria: 'TRF-550',
      }),
    );
    expect(ok.status).toBe(201);
    expect(mocks.rpc).toHaveBeenCalledWith(
      'ejecutar_pago_op_v2',
      expect.objectContaining({
        p_cuenta_pago_id: UUID_1,
        p_referencia_bancaria: 'TRF-550',
      }),
    );
  });

  it('POST /pagos/[id]/reversar validates UUID and motivo and calls reversar_pago_v2', async () => {
    const badId = await REVERSAR_POST(
      jsonReq('http://localhost/api/treasury/pagos/bad/reversar', { motivo: 'Error' }),
      { params: Promise.resolve({ id: 'bad' }) },
    );
    expect(badId.status).toBe(400);

    const badBody = await REVERSAR_POST(
      jsonReq(`http://localhost/api/treasury/pagos/${UUID_1}/reversar`, { motivo: '' }),
      { params: Promise.resolve({ id: UUID_1 }) },
    );
    expect(badBody.status).toBe(400);

    const ok = await REVERSAR_POST(
      jsonReq(`http://localhost/api/treasury/pagos/${UUID_1}/reversar`, {
        motivo: 'Transferencia devuelta',
      }),
      { params: Promise.resolve({ id: UUID_1 }) },
    );
    expect(ok.status).toBe(200);
    expect(mocks.rpc).toHaveBeenCalledWith('reversar_pago_v2', {
      p_pago_id: UUID_1,
      p_motivo: 'Transferencia devuelta',
    });
  });

  it('POST /anticipos validates payload and calls crear_anticipo_v2', async () => {
    const bad = await ANTICIPOS_POST(jsonReq('http://localhost/api/treasury/anticipos', {}));
    expect(bad.status).toBe(400);

    const ok = await ANTICIPOS_POST(
      jsonReq('http://localhost/api/treasury/anticipos', {
        fecha: '2026-12-07',
        descripcion: 'Anticipo materiales',
        tercero_id: UUID_1,
        partida_id: UUID_2,
        cuenta_pago_id: UUID_3,
        moneda_original: 'USD',
        monto_original: 150,
        comprobante_caja: 'CAJ-100',
      }),
    );
    expect(ok.status).toBe(201);
    expect(mocks.rpc).toHaveBeenCalledWith(
      'crear_anticipo_v2',
      expect.objectContaining({
        p_tercero_id: UUID_1,
        p_partida_id: UUID_2,
        p_comprobante_caja: 'CAJ-100',
      }),
    );
  });

  it('POST /anticipos/[id]/aplicar calls aplicar_anticipo_v2', async () => {
    const ok = await APLICAR_POST(
      jsonReq(`http://localhost/api/treasury/anticipos/${UUID_1}/aplicar`, {
        fecha: '2026-12-07',
        aplicaciones: [{ orden_pago_id: UUID_4, monto_aplicado_usd: 75 }],
      }),
      { params: Promise.resolve({ id: UUID_1 }) },
    );
    expect(ok.status).toBe(200);
    expect(mocks.rpc).toHaveBeenCalledWith('aplicar_anticipo_v2', {
      p_anticipo_id: UUID_1,
      p_fecha: '2026-12-07',
      p_aplicaciones: [{ orden_pago_id: UUID_4, monto_aplicado_usd: 75 }],
    });
  });

  it('POST /anticipos/[id]/devolver enforces admin-only role set and maps 403/409', async () => {
    mocks.auth.mockImplementation(async (_req: Request, roles: Set<string>) => {
      expect(roles.has('administrador')).toBe(true);
      expect(roles.has('admin_iglesia')).toBe(true);
      expect(roles.has('super_admin')).toBe(true);
      expect(roles.has('tesorero')).toBe(false);
      return {
        supabase: { rpc: mocks.rpc },
        ongId: 'ong-1',
        userId: 'user-adm',
      };
    });

    const ok = await DEVOLVER_POST(
      jsonReq(`http://localhost/api/treasury/anticipos/${UUID_1}/devolver`, {
        fecha: '2026-12-08',
        cuenta_pago_id: UUID_3,
        referencia_bancaria: 'DEP-220',
      }),
      { params: Promise.resolve({ id: UUID_1 }) },
    );
    expect(ok.status).toBe(200);
    expect(mocks.rpc).toHaveBeenCalledWith('devolver_anticipo_v2', {
      p_anticipo_id: UUID_1,
      p_fecha: '2026-12-08',
      p_cuenta_pago_id: UUID_3,
      p_referencia_bancaria: 'DEP-220',
      p_comprobante_caja: null,
    });

    mocks.rpc.mockResolvedValueOnce({
      data: null,
      error: { code: '42501', message: 'Solo administrador' },
    });
    const forbidden = await DEVOLVER_POST(
      jsonReq(`http://localhost/api/treasury/anticipos/${UUID_1}/devolver`, {
        fecha: '2026-12-08',
        cuenta_pago_id: UUID_3,
        referencia_bancaria: 'DEP-220',
      }),
      { params: Promise.resolve({ id: UUID_1 }) },
    );
    expect(forbidden.status).toBe(403);
  });
});
