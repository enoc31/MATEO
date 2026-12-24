import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../supabaseConfig', () => ({
  supabaseConfig: {
    url: 'https://placeholder-url.supabase.co',
    anonKey: 'placeholder-anon-key',
    isSimulationMode: true,
  },
}));

import { ekklesiaExpensesApi } from './ekklesiaExpensesApi';

describe('ekklesiaExpensesApi (simulation mode)', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('seeds the 3-level Ekklesia chart of accounts including 4.1.07 and 5.5.05', async () => {
    const cuentas = await ekklesiaExpensesApi.getPlanCuentas('ong-sim');
    expect(cuentas.length).toBeGreaterThanOrEqual(55);
    expect(cuentas.some((c) => c.codigo === '4.1.07')).toBe(true);
    expect(cuentas.some((c) => c.codigo === '5.5.05')).toBe(true);
    expect(cuentas.some((c) => c.codigo === '1.1.04.01')).toBe(true);
  });

  it('registers contado expense atomically with balanced journal entry and budget deduction', async () => {
    const cuentas = await ekklesiaExpensesApi.getPlanCuentas('ong-sim');
    const servicios = cuentas.find((c) => c.codigo === '5.2.02')!;
    const cajaUsd = cuentas.find((c) => c.codigo === '1.1.01')!;
    const today = new Date().toISOString().slice(0, 10);

    const res = await ekklesiaExpensesApi.registerExpense(
      {
        fecha_gasto: today,
        descripcion: 'Pago electricidad templo',
        cuenta_gasto_id: servicios.id,
        cuenta_contrapartida_id: cajaUsd.id,
        modalidad_pago: 'contado',
        moneda_original: 'USD',
        monto_original: 120,
        tasa_bcv: null,
        proveedor: 'Corpoelec',
        ministerio_o_fondo: '',
        referencia_pago: 'REF-01',
        comprobante_url: null,
        autorizar_sobregiro: false,
        justificacion_sobregiro: null,
      },
      { roles: ['tesorero'], userId: 'u-tes', ongId: 'ong-sim' },
    );

    expect(res.gasto.estado).toBe('contabilizado');
    expect(res.asiento).not.toBeNull();
    expect(res.asiento?.lineas).toHaveLength(2);

    const budgets = await ekklesiaExpensesApi.getPresupuestos('ong-sim');
    const bServ = budgets.find((b) => b.cuenta_gasto_id === servicios.id)!;
    expect(bServ.monto_ejecutado).toBe(120);
  });

  it('posts the expense directly when the Líder de ministerio is also Tesorero', async () => {
    const cuentas = await ekklesiaExpensesApi.getPlanCuentas('ong-sim');
    const servicios = cuentas.find((c) => c.codigo === '5.2.02')!;
    const cajaUsd = cuentas.find((c) => c.codigo === '1.1.01')!;

    const res = await ekklesiaExpensesApi.registerExpense(
      {
        fecha_gasto: new Date().toISOString().slice(0, 10),
        descripcion: 'Agua del templo',
        cuenta_gasto_id: servicios.id,
        cuenta_contrapartida_id: cajaUsd.id,
        modalidad_pago: 'contado',
        moneda_original: 'USD',
        monto_original: 40,
        tasa_bcv: null,
        proveedor: null,
        ministerio_o_fondo: '',
        referencia_pago: null,
        comprobante_url: null,
        autorizar_sobregiro: false,
        justificacion_sobregiro: null,
      },
      { roles: ['lider_ministerio', 'tesorero'], userId: 'u-lid-tes', ongId: 'ong-sim' },
    );

    expect(res.gasto.estado).toBe('contabilizado');
    expect(res.asiento).not.toBeNull();
  });

  it('handles lider_ministerio submission -> tesorero approval and overdraft guard', async () => {
    const cuentas = await ekklesiaExpensesApi.getPlanCuentas('ong-sim');
    const servicios = cuentas.find((c) => c.codigo === '5.2.02')!;
    const cajaUsd = cuentas.find((c) => c.codigo === '1.1.01')!;
    const today = new Date().toISOString().slice(0, 10);

    const submitted = await ekklesiaExpensesApi.registerExpense(
      {
        fecha_gasto: today,
        descripcion: 'Reparación mayor',
        cuenta_gasto_id: servicios.id,
        cuenta_contrapartida_id: cajaUsd.id,
        modalidad_pago: 'contado',
        moneda_original: 'USD',
        monto_original: 650,
        tasa_bcv: null,
        proveedor: null,
        ministerio_o_fondo: '',
        referencia_pago: null,
        comprobante_url: null,
        autorizar_sobregiro: false,
        justificacion_sobregiro: null,
      },
      { roles: ['lider_ministerio'], userId: 'u-lid', ongId: 'ong-sim' },
    );

    expect(submitted.gasto.estado).toBe('pendiente_aprobacion');
    expect(submitted.asiento).toBeNull();

    // Budget is 500, so approving 650 without overdraft authorization must fail
    await expect(
      ekklesiaExpensesApi.approveExpense(
        submitted.gasto.id,
        { autorizar_sobregiro: false, justificacion_sobregiro: null },
        { roles: ['tesorero'], userId: 'u-tes', ongId: 'ong-sim' },
      ),
    ).rejects.toThrow(/Sobregiro/i);

    const approved = await ekklesiaExpensesApi.approveExpense(
      submitted.gasto.id,
      { autorizar_sobregiro: true, justificacion_sobregiro: 'Aprobado por junta' },
      { roles: ['tesorero'], userId: 'u-tes', ongId: 'ong-sim' },
    );
    expect(approved.gasto.estado).toBe('contabilizado');
    expect(approved.gasto.en_sobregiro).toBe(true);
  });

  it('handles VES por_pagar -> pay with FX gain (4.1.07) -> void with contra-asientos and budget restore', async () => {
    const cuentas = await ekklesiaExpensesApi.getPlanCuentas('ong-sim');
    const mant = cuentas.find((c) => c.codigo === '5.2.03')!;
    const cxp = cuentas.find((c) => c.codigo === '2.1.01')!;
    const banesco = cuentas.find((c) => c.codigo === '1.1.04.01')!;
    const today = new Date().toISOString().slice(0, 10);

    const reg = await ekklesiaExpensesApi.registerExpense(
      {
        fecha_gasto: today,
        descripcion: 'Pintura templo',
        cuenta_gasto_id: mant.id,
        cuenta_contrapartida_id: cxp.id,
        modalidad_pago: 'por_pagar',
        moneda_original: 'VES',
        monto_original: 4000,
        tasa_bcv: 40,
        proveedor: 'Ferretería',
        ministerio_o_fondo: '',
        referencia_pago: null,
        comprobante_url: null,
        autorizar_sobregiro: false,
        justificacion_sobregiro: null,
      },
      { roles: ['tesorero'], userId: 'u-tes', ongId: 'ong-sim' },
    );
    expect(reg.gasto.estado).toBe('pendiente_pago');
    expect(reg.gasto.monto_usd).toBe(100);

    const paid = await ekklesiaExpensesApi.payExpense(
      reg.gasto.id,
      {
        cuenta_banco_id: banesco.id,
        fecha_pago: today,
        tasa_bcv_pago: 50,
        referencia_pago: 'BAN-123',
      },
      { roles: ['tesorero'], userId: 'u-tes', ongId: 'ong-sim' },
    );
    expect(paid.gasto.estado).toBe('pagado');
    expect(paid.diferencial_cambiario_usd).toBe(-20);
    expect(
      paid.asiento_pago.lineas?.some((l) => l.cuenta_codigo === '4.1.07' && l.haber === 20),
    ).toBe(true);

    const voided = await ekklesiaExpensesApi.voidExpense(
      reg.gasto.id,
      { motivo: 'Factura duplicada' },
      { roles: ['tesorero'], userId: 'u-tes', ongId: 'ong-sim' },
    );
    expect(voided.gasto.estado).toBe('anulado');
    expect(voided.asiento_reversa_gasto_id).toBeTruthy();
    expect(voided.asiento_reversa_pago_id).toBeTruthy();

    const budgets = await ekklesiaExpensesApi.getPresupuestos('ong-sim');
    const bMant = budgets.find((b) => b.cuenta_gasto_id === mant.id)!;
    expect(bMant.monto_ejecutado).toBe(0);
  });
});
