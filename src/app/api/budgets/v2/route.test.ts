import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  rpc: vi.fn(),
}));

vi.mock('../../../../server/authenticatedTenant', () => ({
  authenticatedTenant: mocks.auth,
}));

import { POST as DISTRIBUIR_POST } from './distribuir/route';
import { POST as APROBAR_POST } from './aprobar/route';
import { POST as AJUSTES_POST } from './ajustes/route';

const UUID_1 = '10000000-0000-0000-0000-000000000001';
const UUID_2 = '10000000-0000-0000-0000-000000000002';

const jsonReq = (url: string, body: unknown) =>
  new Request(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

describe('Ekklesia budgets v2 BFF endpoints', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.auth.mockResolvedValue({
      supabase: { rpc: mocks.rpc },
      ongId: 'ong-1',
      userId: 'user-1',
    });
    mocks.rpc.mockResolvedValue({ data: { ok: true }, error: null });
  });

  it('POST /distribuir validates input and calls distribuir_presupuesto_anual_v2', async () => {
    const bad = await DISTRIBUIR_POST(
      jsonReq('http://localhost/api/budgets/v2/distribuir', { anio: 1999 }),
    );
    expect(bad.status).toBe(400);
    expect(mocks.rpc).not.toHaveBeenCalled();

    const ok = await DISTRIBUIR_POST(
      jsonReq('http://localhost/api/budgets/v2/distribuir', {
        partida_id: UUID_1,
        anio: 2026,
        ministerio_o_fondo: 'General',
        monto_anual: 12000,
      }),
    );
    expect(ok.status).toBe(200);
    expect(mocks.rpc).toHaveBeenCalledWith('distribuir_presupuesto_anual_v2', {
      p_partida_id: UUID_1,
      p_anio: 2026,
      p_ministerio: 'General',
      p_monto_anual: 12000,
      p_montos_mensuales: null,
    });
  });

  it('POST /aprobar validates UUID list and calls aprobar_presupuesto_ekklesia', async () => {
    const bad = await APROBAR_POST(
      jsonReq('http://localhost/api/budgets/v2/aprobar', { presupuesto_ids: [] }),
    );
    expect(bad.status).toBe(400);

    const ok = await APROBAR_POST(
      jsonReq('http://localhost/api/budgets/v2/aprobar', { presupuesto_ids: [UUID_1, UUID_2] }),
    );
    expect(ok.status).toBe(200);
    expect(mocks.rpc).toHaveBeenCalledWith('aprobar_presupuesto_ekklesia', {
      p_presupuesto_ids: [UUID_1, UUID_2],
    });
  });

  it('POST /ajustes validates traspaso/ampliacion/reduccion and calls registrar_ajuste_presupuesto_v2', async () => {
    const sameId = await AJUSTES_POST(
      jsonReq('http://localhost/api/budgets/v2/ajustes', {
        tipo: 'traspaso',
        presupuesto_origen_id: UUID_1,
        presupuesto_destino_id: UUID_1,
        monto_usd: 100,
        motivo: 'Mismo origen',
      }),
    );
    expect(sameId.status).toBe(400);

    const ok = await AJUSTES_POST(
      jsonReq('http://localhost/api/budgets/v2/ajustes', {
        tipo: 'traspaso',
        presupuesto_origen_id: UUID_1,
        presupuesto_destino_id: UUID_2,
        monto_usd: 250,
        motivo: 'Refuerzo de partida de servicios',
      }),
    );
    expect(ok.status).toBe(201);
    expect(mocks.rpc).toHaveBeenCalledWith('registrar_ajuste_presupuesto_v2', {
      p_tipo: 'traspaso',
      p_origen_id: UUID_1,
      p_destino_id: UUID_2,
      p_monto_usd: 250,
      p_motivo: 'Refuerzo de partida de servicios',
    });
  });
});
