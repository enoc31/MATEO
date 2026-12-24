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
      { ongId: 'ong-sim', userId: 'u-1', roles: ['tesorero'] },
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
      { ongId: 'ong-sim', userId: 'u-lid', roles: ['lider_ministerio'] },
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
      { ongId: 'ong-sim', userId: 'u-tes', roles: ['tesorero'] },
    );
    expect(emitRes.orden_pago.estado).toBe('pendiente_firmas');
    expect(emitRes.solicitud.estado).toBe('pendiente_firmas');

    const signRes = await ekklesiaV2Api.signExpense(
      {
        gasto_id: emitRes.orden_pago.gasto_id,
        orden_pago_id: emitRes.orden_pago.id,
        observacion: 'Aprobado por admin',
      },
      { ongId: 'ong-sim', userId: 'u-adm', roles: ['secretario', 'admin_iglesia'] },
    );
    // The signature records the role that signs, not the Usuario's first role.
    expect(signRes.firma.rol_firmante).toBe('admin_iglesia');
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
      { ongId: 'ong-sim', userId: 'u-tes', roles: ['tesorero'] },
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
      { ongId: 'ong-sim', userId: 'u-tes', roles: ['tesorero'] },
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
      { ongId: 'ong-prod-1', userId: 'u-1', roles: ['tesorero'] },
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

  it('executes multi-OP and partial payments with FX differential, reverses payment, and keeps reference blocked', async () => {
    const overview = await ekklesiaV2Api.getOverview('ong-sim');
    const tipo = overview.tipos_gasto[0];
    const tercero = overview.terceros[0];
    const bancoVes = overview.cuentas_pago.find((c) => c.tipo === 'banco' && c.moneda === 'VES');
    expect(bancoVes).toBeDefined();

    const op1Res = await ekklesiaV2Api.registerDirectExpense(
      {
        tipo_gasto_id: tipo.id,
        partida_id: tipo.partida_id,
        tercero_id: tercero.id,
        tercero_nombre: tercero.nombre,
        descripcion: 'OP 1 tesoreria',
        moneda_original: 'USD',
        monto_original: 100,
        tasa_bcv: null,
        fecha_gasto: '2026-12-06',
        documento: validDoc,
        pagar_ahora: false,
        cuenta_pago_id: null,
        referencia_pago: null,
        autorizar_sobregiro: false,
        justificacion_sobregiro: null,
      },
      { ongId: 'ong-sim', userId: 'u-tes', roles: ['tesorero'] },
    );

    const op2Res = await ekklesiaV2Api.registerDirectExpense(
      {
        tipo_gasto_id: tipo.id,
        partida_id: tipo.partida_id,
        tercero_id: tercero.id,
        tercero_nombre: tercero.nombre,
        descripcion: 'OP 2 tesoreria',
        moneda_original: 'USD',
        monto_original: 60,
        tasa_bcv: null,
        fecha_gasto: '2026-12-06',
        documento: validDoc,
        pagar_ahora: false,
        cuenta_pago_id: null,
        referencia_pago: null,
        autorizar_sobregiro: false,
        justificacion_sobregiro: null,
      },
      { ongId: 'ong-sim', userId: 'u-tes', roles: ['tesorero'] },
    );

    // Pay 100 from OP1 and partial 30 from OP2, with VES rate giving FX diff
    const payRes = await ekklesiaV2Api.executePayOp(
      {
        fecha_pago: '2026-12-07',
        cuenta_pago_id: bancoVes!.id,
        aplicaciones: [
          { orden_pago_id: op1Res.orden_pago.id, monto_aplicado_usd: 100 },
          { orden_pago_id: op2Res.orden_pago.id, monto_aplicado_usd: 30 },
        ],
        tasa_bcv_pago: 50,
        referencia_bancaria: 'TRF-UNICA-77',
        comprobante_caja: null,
        monto_pagado_moneda: 6600, // 6600 / 50 = 132 USD => +2 USD FX diff
      },
      { ongId: 'ong-sim', userId: 'u-tes', roles: ['tesorero'] },
    );

    expect(payRes.diferencial_cambiario_usd).toBe(2);
    expect(payRes.aplicaciones).toHaveLength(2);

    const afterPay = await ekklesiaV2Api.getOverview('ong-sim');
    const op1After = afterPay.ordenes_pago.find((o) => o.id === op1Res.orden_pago.id);
    const op2After = afterPay.ordenes_pago.find((o) => o.id === op2Res.orden_pago.id);
    expect(op1After?.estado).toBe('pagada');
    expect(op2After?.estado).toBe('parcialmente_pagada');
    expect(op2After?.saldo_pendiente_usd).toBe(30);

    // Reverse payment
    const revRes = await ekklesiaV2Api.reversePayment(
      payRes.pago.id,
      { motivo: 'Rechazo bancario' },
      { ongId: 'ong-sim', userId: 'u-tes', roles: ['tesorero'] },
    );
    expect(revRes.pago.estado).toBe('reversado');

    const afterRev = await ekklesiaV2Api.getOverview('ong-sim');
    expect(afterRev.ordenes_pago.find((o) => o.id === op1Res.orden_pago.id)?.estado).toBe(
      'emitida',
    );
    expect(
      afterRev.ordenes_pago.find((o) => o.id === op2Res.orden_pago.id)?.saldo_pendiente_usd,
    ).toBe(60);

    // Reusing reference from reversed payment must stay blocked
    await expect(
      ekklesiaV2Api.executePayOp(
        {
          fecha_pago: '2026-12-08',
          cuenta_pago_id: bancoVes!.id,
          aplicaciones: [{ orden_pago_id: op1Res.orden_pago.id, monto_aplicado_usd: 50 }],
          tasa_bcv_pago: 50,
          referencia_bancaria: 'TRF-UNICA-77',
          comprobante_caja: null,
          monto_pagado_moneda: null,
        },
        { ongId: 'ong-sim', userId: 'u-tes', roles: ['tesorero'] },
      ),
    ).rejects.toThrow(/ya fue utilizada/i);
  });

  it('manages advances lifecycle: create, apply across partidas, and admin-only return', async () => {
    const overview = await ekklesiaV2Api.getOverview('ong-sim');
    const partidaA = overview.partidas[0];
    const partidaB = overview.partidas[1];
    const tipoB =
      overview.tipos_gasto.find((t) => t.partida_id === partidaB.id) ?? overview.tipos_gasto[0];
    const tercero = overview.terceros[0];
    const cajaUsd = overview.cuentas_pago.find((c) => c.tipo === 'caja' && c.moneda === 'USD')!;

    const advRes = await ekklesiaV2Api.createAdvance(
      {
        fecha: '2026-12-06',
        descripcion: 'Anticipo actividades',
        tercero_id: tercero.id,
        partida_id: partidaA.id,
        cuenta_pago_id: cajaUsd.id,
        moneda_original: 'USD',
        monto_original: 120,
        tasa_bcv: null,
        ministerio_o_fondo: 'General',
        referencia_bancaria: null,
        comprobante_caja: 'CAJ-ANT-1',
        autorizar_sobregiro: false,
        justificacion_sobregiro: null,
      },
      { ongId: 'ong-sim', userId: 'u-tes', roles: ['tesorero'] },
    );
    expect(advRes.anticipo.saldo_por_rendir_usd).toBe(120);

    const opB = await ekklesiaV2Api.registerDirectExpense(
      {
        tipo_gasto_id: tipoB.id,
        partida_id: partidaB.id,
        tercero_id: tercero.id,
        tercero_nombre: tercero.nombre,
        descripcion: 'OP en partida B',
        moneda_original: 'USD',
        monto_original: 70,
        tasa_bcv: null,
        fecha_gasto: '2026-12-06',
        documento: validDoc,
        pagar_ahora: false,
        cuenta_pago_id: null,
        referencia_pago: null,
        autorizar_sobregiro: false,
        justificacion_sobregiro: null,
      },
      { ongId: 'ong-sim', userId: 'u-tes', roles: ['tesorero'] },
    );

    const applyRes = await ekklesiaV2Api.applyAdvance(
      advRes.anticipo.id,
      {
        fecha: '2026-12-07',
        aplicaciones: [{ orden_pago_id: opB.orden_pago.id, monto_aplicado_usd: 70 }],
      },
      { ongId: 'ong-sim', userId: 'u-tes', roles: ['tesorero'] },
    );
    expect(applyRes.cambio_partida).toBe(true);
    expect(applyRes.anticipo.saldo_por_rendir_usd).toBe(50);

    // Tesorero cannot return remaining balance
    await expect(
      ekklesiaV2Api.returnAdvance(
        advRes.anticipo.id,
        {
          fecha: '2026-12-08',
          cuenta_pago_id: cajaUsd.id,
          referencia_bancaria: null,
          comprobante_caja: 'CAJ-DEV-1',
        },
        { ongId: 'ong-sim', userId: 'u-tes', roles: ['tesorero'] },
      ),
    ).rejects.toThrow(/Administrador/i);

    const retRes = await ekklesiaV2Api.returnAdvance(
      advRes.anticipo.id,
      {
        fecha: '2026-12-08',
        cuenta_pago_id: cajaUsd.id,
        referencia_bancaria: null,
        comprobante_caja: 'CAJ-DEV-1',
      },
      { ongId: 'ong-sim', userId: 'u-adm', roles: ['administrador'] },
    );
    expect(retRes.anticipo.estado).toBe('devuelto');
    expect(retRes.anticipo.saldo_por_rendir_usd).toBe(0);
  });

  it('saves/toggles payment accounts and computes TesoreriaDashboardData', async () => {
    const cuentas = await ekklesiaV2Api.listPlanCuentasActivo11x('ong-sim');
    expect(cuentas.length).toBeGreaterThan(0);

    const saved = await ekklesiaV2Api.saveCuentaPago('ong-sim', {
      nombre: 'Banco Exterior USD',
      tipo: 'banco',
      moneda: 'USD',
      cuenta_contable_id: cuentas[0].id,
      numero_cuenta: '0115-0001-22-00001111',
    });
    expect(saved.activa).toBe(true);

    const toggled = await ekklesiaV2Api.toggleCuentaPago('ong-sim', saved.id, false);
    expect(toggled.activa).toBe(false);

    const dash = await ekklesiaV2Api.getTesoreriaDashboardData('mes_actual', 'ong-sim');
    expect(dash.cuentas_saldo.length).toBeGreaterThan(0);
    expect(dash.total_saldos_usd).toBeGreaterThan(0);
    expect(dash.flujo_caja.entradas_usd).toBeGreaterThan(0);
  });
});
