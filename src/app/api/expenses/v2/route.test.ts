import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  rpc: vi.fn(),
  from: vi.fn(),
}));

vi.mock('../../../../server/authenticatedTenant', () => ({
  authenticatedTenant: mocks.auth,
}));

import { GET as OVERVIEW_GET } from './overview/route';
import { POST as DIRECT_POST } from './direct/route';
import { POST as SOLICITUD_POST } from './solicitudes/route';
import { POST as EMITIR_OP_POST } from './solicitudes/[id]/emitir-op/route';
import { POST as RECHAZAR_POST } from './solicitudes/[id]/rechazar/route';
import { POST as FIRMAR_POST } from './firmar/route';
import { POST as CORREGIR_POST } from './corregir/route';
import { POST as EDITAR_POST } from './editar/route';

const UUID_1 = '10000000-0000-0000-0000-000000000001';
const UUID_2 = '10000000-0000-0000-0000-000000000002';
const UUID_3 = '10000000-0000-0000-0000-000000000003';

const validDoc = {
  tipo_documento: 'factura',
  numero_documento: 'FAC-100',
  fecha_documento: '2026-12-05',
  adjunto_url: 'https://example.com/fac-100.pdf',
};

const jsonReq = (url: string, body: unknown) =>
  new Request(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

function buildFromMock() {
  const maybeSingle = vi.fn().mockResolvedValue({ data: null, error: null });
  const limit = vi.fn().mockReturnValue({ maybeSingle });
  const orderOnly = vi.fn().mockReturnValue({ limit, data: [], error: null });
  const eqOrder = vi.fn().mockResolvedValue({ data: [], error: null });
  const eq = vi.fn().mockReturnValue({
    order: eqOrder,
    maybeSingle,
    then: (resolve: (v: { data: unknown[]; error: null }) => void) =>
      resolve({ data: [], error: null }),
  });
  const select = vi.fn().mockReturnValue({
    eq,
    order: orderOnly,
  });
  return { select };
}

describe('Ekklesia expenses v2 BFF endpoints', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.from.mockImplementation(() => buildFromMock());
    mocks.auth.mockResolvedValue({
      supabase: { rpc: mocks.rpc, from: mocks.from },
      ongId: 'ong-1',
      userId: 'user-1',
    });
    mocks.rpc.mockResolvedValue({ data: { ok: true }, error: null });
  });

  it('GET /overview returns tenant catalogs and operational lists', async () => {
    const res = await OVERVIEW_GET(new Request('http://localhost/api/expenses/v2/overview'));
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body).toHaveProperty('partidas');
    expect(body).toHaveProperty('politica_firmas');
    expect(body.tasa_bcv_actual).toBe(52.5);
    expect(mocks.from).toHaveBeenCalledWith('presupuestos_ekklesia');
    expect(mocks.from).toHaveBeenCalledWith('firmas_gasto');
    expect(mocks.from).not.toHaveBeenCalledWith('presupuestos_partidas_v2');
    expect(mocks.from).not.toHaveBeenCalledWith('firmas_gasto_ekklesia');
  });

  it('GET /overview computes saldo_pendiente_usd and enriches tercero_nombre on ordenes_pago', async () => {
    mocks.from.mockImplementation((table: string) => {
      const rows =
        table === 'terceros_ekklesia'
          ? [{ id: UUID_1, nombre: 'Corpoelec', tipo: 'proveedor', activo: true }]
          : table === 'ordenes_pago_ekklesia'
            ? [
                {
                  id: UUID_2,
                  numero_op: 'OP-2026-00002',
                  tercero_id: UUID_1,
                  descripcion: 'Pago de luz',
                  monto_usd: 5.32,
                  monto_pagado_usd: 0,
                  estado: 'emitida',
                },
              ]
            : [];
      const maybeSingle = vi.fn().mockResolvedValue({ data: null, error: null });
      const limit = vi.fn().mockReturnValue({ maybeSingle });
      const orderOnly = vi.fn().mockReturnValue({ limit, data: rows, error: null });
      const eqOrder = vi.fn().mockResolvedValue({ data: rows, error: null });
      const eq = vi.fn().mockReturnValue({
        order: eqOrder,
        maybeSingle,
        then: (resolve: (v: { data: unknown[]; error: null }) => void) =>
          resolve({ data: rows, error: null }),
      });
      return { select: vi.fn().mockReturnValue({ eq, order: orderOnly }) };
    });

    const res = await OVERVIEW_GET(new Request('http://localhost/api/expenses/v2/overview'));
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      ordenes_pago: Array<{ saldo_pendiente_usd: number; tercero_nombre: string | null }>;
    };
    expect(body.ordenes_pago).toHaveLength(1);
    expect(body.ordenes_pago[0].saldo_pendiente_usd).toBe(5.32);
    expect(body.ordenes_pago[0].tercero_nombre).toBe('Corpoelec');
  });

  it('POST /direct validates payload and calls registrar_gasto_directo_v2', async () => {
    const bad = await DIRECT_POST(jsonReq('http://localhost/api/expenses/v2/direct', {}));
    expect(bad.status).toBe(400);
    expect(mocks.rpc).not.toHaveBeenCalled();

    const ok = await DIRECT_POST(
      jsonReq('http://localhost/api/expenses/v2/direct', {
        tipo_gasto_id: UUID_1,
        partida_id: UUID_2,
        descripcion: 'Pago electricidad',
        moneda_original: 'USD',
        monto_original: 120,
        fecha_gasto: '2026-12-05',
        documento: validDoc,
        pagar_ahora: true,
        cuenta_pago_id: UUID_3,
        referencia_pago: 'TRF-55',
      }),
    );
    expect(ok.status).toBe(201);
    expect(mocks.rpc).toHaveBeenCalledWith(
      'registrar_gasto_directo_v2',
      expect.objectContaining({
        p_descripcion: 'Pago electricidad',
        p_pagar_ahora: true,
        p_doc_tipo: 'factura',
        p_doc_numero: 'FAC-100',
        p_doc_fecha: '2026-12-05',
        p_doc_archivo_url: 'https://example.com/fac-100.pdf',
        p_referencia_bancaria: 'TRF-55',
        p_comprobante_caja: 'TRF-55',
      }),
    );
  });

  it('POST /solicitudes calls solicitar_gasto_lider_v2', async () => {
    const ok = await SOLICITUD_POST(
      jsonReq('http://localhost/api/expenses/v2/solicitudes', {
        tipo_gasto_id: UUID_1,
        partida_id: UUID_2,
        ministerio_o_fondo: 'Jóvenes',
        descripcion: 'Equipos audio',
        moneda_original: 'USD',
        monto_original: 85,
        fecha_gasto: '2026-12-05',
        documento: validDoc,
      }),
    );
    expect(ok.status).toBe(201);
    expect(mocks.rpc).toHaveBeenCalledWith(
      'solicitar_gasto_lider_v2',
      expect.objectContaining({
        p_ministerio_o_fondo: 'Jóvenes',
        p_doc_tipo: 'factura',
        p_doc_numero: 'FAC-100',
        p_doc_fecha: '2026-12-05',
        p_doc_archivo_url: 'https://example.com/fac-100.pdf',
      }),
    );
  });

  it('POST /solicitudes/[id]/emitir-op and /rechazar validate UUID and invoke RPCs', async () => {
    const badId = await EMITIR_OP_POST(jsonReq('http://localhost/emit', {}), {
      params: Promise.resolve({ id: 'invalid' }),
    });
    expect(badId.status).toBe(400);

    const emitOk = await EMITIR_OP_POST(
      jsonReq('http://localhost/emit', { autorizar_sobregiro: false, pagar_ahora: false }),
      { params: Promise.resolve({ id: UUID_1 }) },
    );
    expect(emitOk.status).toBe(200);
    expect(mocks.rpc).toHaveBeenCalledWith(
      'emitir_op_solicitud_v2',
      expect.objectContaining({ p_solicitud_id: UUID_1 }),
    );

    const rejOk = await RECHAZAR_POST(
      jsonReq('http://localhost/reject', { motivo: 'Sin presupuesto' }),
      { params: Promise.resolve({ id: UUID_1 }) },
    );
    expect(rejOk.status).toBe(200);
    expect(mocks.rpc).toHaveBeenCalledWith('rechazar_solicitud_v2', {
      p_solicitud_id: UUID_1,
      p_motivo: 'Sin presupuesto',
    });
  });

  it('POST /firmar, /corregir and /editar invoke respective RPCs', async () => {
    const signRes = await FIRMAR_POST(
      jsonReq('http://localhost/firmar', { gasto_id: UUID_1, observacion: 'OK' }),
    );
    expect(signRes.status).toBe(200);
    expect(mocks.rpc).toHaveBeenCalledWith(
      'firmar_gasto_v2',
      expect.objectContaining({ p_entidad_tipo: 'gasto_directo', p_entidad_id: UUID_1 }),
    );

    const corrRes = await CORREGIR_POST(
      jsonReq('http://localhost/corregir', {
        gasto_id: UUID_1,
        motivo_correccion: 'Cambio de monto',
        nuevo_gasto: {
          tipo_gasto_id: UUID_1,
          partida_id: UUID_2,
          descripcion: 'Pago corregido',
          moneda_original: 'USD',
          monto_original: 90,
          fecha_gasto: '2026-12-05',
          documento: validDoc,
          pagar_ahora: false,
        },
      }),
    );
    expect(corrRes.status).toBe(200);
    expect(mocks.rpc).toHaveBeenCalledWith(
      'corregir_gasto_v2',
      expect.objectContaining({ p_orden_pago_id: UUID_1, p_motivo: 'Cambio de monto' }),
    );

    const editRes = await EDITAR_POST(
      jsonReq('http://localhost/editar', {
        gasto_id: UUID_1,
        descripcion: 'Descripción editada',
        documento: validDoc,
      }),
    );
    expect(editRes.status).toBe(200);
    expect(mocks.rpc).toHaveBeenCalledWith(
      'editar_datos_no_contables_gasto_v2',
      expect.objectContaining({
        p_orden_pago_id: UUID_1,
        p_descripcion: 'Descripción editada',
        p_doc_archivo_url: 'https://example.com/fac-100.pdf',
      }),
    );
  });
});
