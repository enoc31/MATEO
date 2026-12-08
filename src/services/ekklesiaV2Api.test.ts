import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  isSimulationMode: true,
  getAuthenticated: vi.fn(),
  postAuthenticated: vi.fn(),
  functionsInvoke: vi.fn(),
}));

vi.mock('../supabaseConfig', () => ({
  supabaseConfig: {
    get isSimulationMode() {
      return mocks.isSimulationMode;
    },
  },
}));

vi.mock('../supabaseClient', () => ({
  supabase: {
    functions: {
      invoke: mocks.functionsInvoke,
    },
    from: vi.fn(),
  },
}));

vi.mock('./bffClient', () => ({
  getAuthenticated: mocks.getAuthenticated,
  postAuthenticated: mocks.postAuthenticated,
}));

import { ekklesiaV2Api } from './ekklesiaV2Api';

const validDoc = {
  tipo_documento: 'factura' as const,
  numero_documento: 'FAC-1001',
  fecha_documento: '2026-12-01',
  adjunto_url: 'https://example.com/fac-1001.pdf',
};

describe('ekklesiaV2Api', () => {
  beforeEach(() => {
    window.localStorage.clear();
    mocks.isSimulationMode = true;
    vi.clearAllMocks();
  });

  it('seeds v2 catalogs in simulation mode with 5 partidas, 20 tipos de gasto, and 3 cajas', async () => {
    const overview = await ekklesiaV2Api.getOverview('ong-sim');
    expect(overview.partidas).toHaveLength(5);
    expect(overview.tipos_gasto).toHaveLength(20);
    expect(overview.cuentas_pago.filter((c) => c.tipo === 'caja')).toHaveLength(3);
    expect(overview.terceros.length).toBeGreaterThanOrEqual(5);
    expect(overview.politica_firmas.modo_segunda_firma).toBe('advertir');
  });

  it('registers direct expense with pagar_ahora, generates OP-AAAA-NNNNN, and updates budget', async () => {
    const overview = await ekklesiaV2Api.getOverview('ong-sim');
    const tipo = overview.tipos_gasto[0];
    const caja = overview.cuentas_pago.find((c) => c.tipo === 'caja')!;
    const beforeBudget = overview.presupuestos.find((b) => b.partida_id === tipo.partida_id)!;

    const res = await ekklesiaV2Api.registerDirectExpense(
      {
        tipo_gasto_id: tipo.id,
        partida_id: tipo.partida_id,
        tercero_id: overview.terceros[0].id,
        tercero_nombre: overview.terceros[0].nombre,
        descripcion: 'Compra mercado familias',
        moneda_original: 'USD',
        monto_original: 120,
        tasa_bcv: null,
        fecha_gasto: '2026-12-05',
        documento: validDoc,
        pagar_ahora: true,
        cuenta_pago_id: caja.id,
        referencia_pago: 'CAJA-001',
        autorizar_sobregiro: false,
        justificacion_sobregiro: null,
      },
      { ongId: 'ong-sim', userId: 'u-1', role: 'tesorero' },
    );

    expect(res.orden_pago.numero_op).toMatch(/^OP-2026-\d{5}$/);
    expect(res.orden_pago.estado).toBe('pagada');
    expect(res.orden_pago.sin_segunda_firma).toBe(true);
    expect(res.pago?.referencia_pago).toBe('CAJA-001');

    const after = await ekklesiaV2Api.getOverview('ong-sim');
    const afterBudget = after.presupuestos.find((b) => b.partida_id === tipo.partida_id)!;
    expect(afterBudget.monto_ejecutado).toBe(beforeBudget.monto_ejecutado + 120);
  });

  it('handles leader request, exigir signature policy, signing, correction and non-accounting edit', async () => {
    const overview = await ekklesiaV2Api.getOverview('ong-sim');
    const tipo = overview.tipos_gasto[4];

    await ekklesiaV2Api.upsertPoliticaFirmas('ong-sim', {
      combinacion_firmantes: 'admin_tesorero',
      modo_segunda_firma: 'exigir',
      monto_minimo_usd: 50,
      activa: true,
    });

    const reqRes = await ekklesiaV2Api.submitLeaderRequest(
      {
        tipo_gasto_id: tipo.id,
        partida_id: tipo.partida_id,
        tercero_id: null,
        tercero_nombre: 'CORPOELEC',
        ministerio_o_fondo: 'Templo',
        descripcion: 'Factura eléctrica mensual',
        moneda_original: 'USD',
        monto_original: 90,
        tasa_bcv: null,
        fecha_gasto: '2026-12-05',
        documento: validDoc,
      },
      { ongId: 'ong-sim', userId: 'u-lid', role: 'lider_ministerio' },
    );
    expect(reqRes.solicitud.estado).toBe('solicitada');

    const emitRes = await ekklesiaV2Api.emitOpFromRequest(
      reqRes.solicitud.id,
      {
        autorizar_sobregiro: false,
        justificacion_sobregiro: null,
        cuenta_pago_id: null,
        pagar_ahora: false,
        referencia_pago: null,
      },
      { ongId: 'ong-sim', userId: 'u-tes', role: 'tesorero' },
    );
    expect(emitRes.orden_pago.estado).toBe('pendiente_firmas');
    expect(emitRes.solicitud.estado).toBe('pendiente_firmas');

    const signRes = await ekklesiaV2Api.signExpense(
      {
        gasto_id: emitRes.orden_pago.gasto_id,
        orden_pago_id: emitRes.orden_pago.id,
        observacion: 'Aprobado por admin',
      },
      { ongId: 'ong-sim', userId: 'u-adm', role: 'admin_iglesia' },
    );
    expect(signRes.orden_pago.estado).toBe('emitida');
    expect(signRes.orden_pago.firmas_completadas).toBe(2);

    const editRes = await ekklesiaV2Api.editNonAccounting(
      {
        gasto_id: emitRes.orden_pago.gasto_id,
        descripcion: 'Factura eléctrica corregida detalle',
        tercero_id: null,
        tercero_nombre: 'CORPOELEC',
        documento: validDoc,
      },
      { ongId: 'ong-sim', userId: 'u-tes', role: 'tesorero' },
    );
    expect(editRes.orden_pago.descripcion).toBe('Factura eléctrica corregida detalle');

    const correctRes = await ekklesiaV2Api.correctExpense(
      {
        gasto_id: emitRes.orden_pago.gasto_id,
        motivo_correccion: 'Monto incorrecto',
        nuevo_gasto: {
          tipo_gasto_id: tipo.id,
          partida_id: tipo.partida_id,
          tercero_id: null,
          tercero_nombre: 'CORPOELEC',
          descripcion: 'Factura eléctrica monto real',
          moneda_original: 'USD',
          monto_original: 75,
          tasa_bcv: null,
          fecha_gasto: '2026-12-05',
          documento: validDoc,
          pagar_ahora: false,
          cuenta_pago_id: null,
          referencia_pago: null,
          autorizar_sobregiro: false,
          justificacion_sobregiro: null,
        },
      },
      { ongId: 'ong-sim', userId: 'u-tes', role: 'tesorero' },
    );
    expect(correctRes.nueva_orden_pago.monto_usd).toBe(75);
  });

  it('computes dashboard data for period', async () => {
    const dash = await ekklesiaV2Api.getDashboardData('mes_actual', 'ong-sim');
    expect(dash.ingresos_por_categoria).toHaveLength(3);
    expect(dash.gastos_por_partida).toHaveLength(5);
    expect(dash.partidas_alerta_sobregiro.length).toBeGreaterThanOrEqual(1);
  });

  it('invokes BFF and best-effort notify-expense-signature in production mode without blocking', async () => {
    mocks.isSimulationMode = false;
    mocks.postAuthenticated.mockResolvedValue({
      gasto_id: 'g-1',
      orden_pago: {
        id: 'op-1',
        numero_op: 'OP-2026-00001',
        descripcion: 'Pago servicios',
        monto_usd: 250,
      },
      pago: null,
      requiere_segunda_firma: true,
      modo_segunda_firma: 'exigir',
    });
    mocks.functionsInvoke.mockRejectedValue(new Error('Resend timeout'));

    const res = await ekklesiaV2Api.registerDirectExpense(
      {
        tipo_gasto_id: '10000000-0000-0000-0000-000000000001',
        partida_id: '10000000-0000-0000-0000-000000000002',
        tercero_id: null,
        tercero_nombre: null,
        descripcion: 'Pago servicios',
        moneda_original: 'USD',
        monto_original: 250,
        tasa_bcv: null,
        fecha_gasto: '2026-12-05',
        documento: validDoc,
        pagar_ahora: false,
        cuenta_pago_id: null,
        referencia_pago: null,
        autorizar_sobregiro: false,
        justificacion_sobregiro: null,
      },
      { ongId: 'ong-prod-1', userId: 'u-1', role: 'tesorero' },
    );

    expect(res.orden_pago.numero_op).toBe('OP-2026-00001');
    expect(mocks.postAuthenticated).toHaveBeenCalledWith(
      '/api/expenses/v2/direct',
      expect.objectContaining({ descripcion: 'Pago servicios' }),
      expect.any(String),
      'ong-prod-1',
    );
    expect(mocks.functionsInvoke).toHaveBeenCalledWith(
      'notify-expense-signature',
      expect.objectContaining({
        body: expect.objectContaining({
          ongId: 'ong-prod-1',
          numeroOp: 'OP-2026-00001',
          modo: 'exigir',
        }),
      }),
    );
  });
});
