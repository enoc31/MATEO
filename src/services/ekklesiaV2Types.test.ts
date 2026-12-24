import { describe, expect, it } from 'vitest';
import {
  calculatePartidaBudgetImpact,
  computeV2AmountUsd,
  parseApplyAdvanceV2Command,
  parseCorrectExpenseV2Command,
  parseCreateAdvanceV2Command,
  parseDirectExpenseV2Command,
  parseEditNonAccountingV2Command,
  parseEmitOpFromRequestV2Command,
  parseExecutePayOpV2Command,
  parseLeaderRequestV2Command,
  parseRejectRequestV2Command,
  parseReturnAdvanceV2Command,
  parseReversePayV2Command,
  parseSignExpenseV2Command,
  type PresupuestoPartidaV2,
} from './ekklesiaV2Types';

const ID_TIPO = '10000000-0000-0000-0000-000000000001';
const ID_PARTIDA = '10000000-0000-0000-0000-000000000002';
const ID_CUENTA = '10000000-0000-0000-0000-000000000003';
const ID_GASTO = '10000000-0000-0000-0000-000000000004';

const validDoc = {
  tipo_documento: 'factura',
  numero_documento: 'FAC-001',
  fecha_documento: '2026-12-01',
  adjunto_url: 'https://example.com/factura.pdf',
};

describe('ekklesiaV2Types', () => {
  it('computes USD amounts and rejects invalid VES without rate', () => {
    expect(computeV2AmountUsd('USD', 150.555, null)).toBe(150.56);
    expect(computeV2AmountUsd('VES', 5000, 50)).toBe(100);
    expect(() => computeV2AmountUsd('VES', 5000, null)).toThrow(/tasa BCV/i);
    expect(() => computeV2AmountUsd('USD', 0, null)).toThrow(/mayor que cero/i);
  });

  it('calculates partida budget impact including overdraft', () => {
    const presupuesto: PresupuestoPartidaV2 = {
      id: 'p-1',
      ong_id: 'ong-1',
      partida_id: ID_PARTIDA,
      tipo_periodo: 'mensual',
      periodo: '2026-12',
      monto_asignado: 1000,
      monto_comprometido: 200,
      monto_ejecutado: 650,
      saldo_disponible: 150,
    };

    const ok = calculatePartidaBudgetImpact(presupuesto, 100);
    expect(ok).toEqual({
      asignado: 1000,
      comprometido: 200,
      ejecutado: 650,
      disponibleAntes: 150,
      disponibleDespues: 50,
      enSobregiro: false,
      montoSobregiro: 0,
    });

    const overdraft = calculatePartidaBudgetImpact(presupuesto, 225);
    expect(overdraft.disponibleDespues).toBe(-75);
    expect(overdraft.enSobregiro).toBe(true);
    expect(overdraft.montoSobregiro).toBe(75);
  });

  it('parses DirectExpenseV2Command and enforces pagar_ahora / sobregiro rules', () => {
    const parsed = parseDirectExpenseV2Command({
      tipo_gasto_id: ID_TIPO,
      partida_id: ID_PARTIDA,
      descripcion: 'Compra insumos limpieza',
      moneda_original: 'USD',
      monto_original: 80,
      fecha_gasto: '2026-12-01',
      documento: validDoc,
      pagar_ahora: true,
      cuenta_pago_id: ID_CUENTA,
      referencia_pago: 'TRF-889',
    });
    expect(parsed.pagar_ahora).toBe(true);
    expect(parsed.referencia_pago).toBe('TRF-889');

    expect(() =>
      parseDirectExpenseV2Command({
        tipo_gasto_id: ID_TIPO,
        partida_id: ID_PARTIDA,
        descripcion: 'Sin cuenta',
        moneda_original: 'USD',
        monto_original: 80,
        fecha_gasto: '2026-12-01',
        documento: validDoc,
        pagar_ahora: true,
      }),
    ).toThrow(/cuenta de pago/i);

    expect(() =>
      parseDirectExpenseV2Command({
        tipo_gasto_id: ID_TIPO,
        partida_id: ID_PARTIDA,
        descripcion: 'Sobregiro sin justificacion',
        moneda_original: 'USD',
        monto_original: 80,
        fecha_gasto: '2026-12-01',
        documento: validDoc,
        autorizar_sobregiro: true,
      }),
    ).toThrow(/justificación/i);
  });

  it('parses LeaderRequest, Sign, Correct, EditNonAccounting, EmitOp and Reject commands', () => {
    const leader = parseLeaderRequestV2Command({
      tipo_gasto_id: ID_TIPO,
      partida_id: ID_PARTIDA,
      ministerio_o_fondo: 'Jóvenes',
      descripcion: 'Sonido campamento',
      moneda_original: 'VES',
      monto_original: 2500,
      tasa_bcv: 50,
      fecha_gasto: '2026-12-02',
      documento: validDoc,
    });
    expect(leader.ministerio_o_fondo).toBe('Jóvenes');

    const sign = parseSignExpenseV2Command({
      gasto_id: ID_GASTO,
      observacion: 'Conforme',
    });
    expect(sign.gasto_id).toBe(ID_GASTO);

    const correct = parseCorrectExpenseV2Command({
      gasto_id: ID_GASTO,
      motivo_correccion: 'Error en monto',
      nuevo_gasto: {
        tipo_gasto_id: ID_TIPO,
        partida_id: ID_PARTIDA,
        descripcion: 'Sonido campamento corregido',
        moneda_original: 'USD',
        monto_original: 95,
        fecha_gasto: '2026-12-02',
        documento: validDoc,
        pagar_ahora: false,
      },
    });
    expect(correct.motivo_correccion).toBe('Error en monto');

    const edit = parseEditNonAccountingV2Command({
      gasto_id: ID_GASTO,
      descripcion: 'Descripción actualizada',
      documento: validDoc,
    });
    expect(edit.descripcion).toBe('Descripción actualizada');

    const emit = parseEmitOpFromRequestV2Command({
      autorizar_sobregiro: false,
      pagar_ahora: false,
    });
    expect(emit.pagar_ahora).toBe(false);

    const reject = parseRejectRequestV2Command({ motivo: 'Factura ilegible' });
    expect(reject.motivo).toBe('Factura ilegible');
    expect(() => parseRejectRequestV2Command({ motivo: '  ' })).toThrow(/motivo/i);
  });

  it('parses treasury payment, reverse, and advance commands with strict validation', () => {
    const pay = parseExecutePayOpV2Command({
      fecha_pago: '2026-12-06',
      cuenta_pago_id: ID_CUENTA,
      aplicaciones: [
        { orden_pago_id: ID_GASTO, monto_aplicado_usd: 50 },
        { orden_pago_id: ID_TIPO, monto_aplicado_usd: 25.5 },
      ],
      tasa_bcv_pago: 52.5,
      referencia_bancaria: 'TRF-9001',
      monto_pagado_moneda: 3963.75,
    });
    expect(pay.aplicaciones).toHaveLength(2);
    expect(pay.referencia_bancaria).toBe('TRF-9001');

    expect(() =>
      parseExecutePayOpV2Command({
        fecha_pago: '2026-12-06',
        cuenta_pago_id: ID_CUENTA,
        aplicaciones: [{ orden_pago_id: ID_GASTO, monto_aplicado_usd: 50 }],
      }),
    ).toThrow(/referencia bancaria o el número de comprobante/i);

    expect(() =>
      parseExecutePayOpV2Command({
        fecha_pago: '2026-12-06',
        cuenta_pago_id: ID_CUENTA,
        aplicaciones: [
          { orden_pago_id: ID_GASTO, monto_aplicado_usd: 10 },
          { orden_pago_id: ID_GASTO, monto_aplicado_usd: 20 },
        ],
        referencia_bancaria: 'TRF-DUP',
      }),
    ).toThrow(/duplicada/i);

    const rev = parseReversePayV2Command({ motivo: 'Transferencia rechazada por banco' });
    expect(rev.motivo).toBe('Transferencia rechazada por banco');
    expect(() => parseReversePayV2Command({ motivo: '' })).toThrow(/motivo/i);

    const adv = parseCreateAdvanceV2Command({
      fecha: '2026-12-06',
      descripcion: 'Anticipo para pintura del templo',
      tercero_id: ID_TIPO,
      partida_id: ID_PARTIDA,
      cuenta_pago_id: ID_CUENTA,
      moneda_original: 'VES',
      monto_original: 5250,
      tasa_bcv: 52.5,
      comprobante_caja: 'CAJ-001',
    });
    expect(adv.comprobante_caja).toBe('CAJ-001');
    expect(() =>
      parseCreateAdvanceV2Command({
        fecha: '2026-12-06',
        descripcion: 'Sin tasa VES',
        tercero_id: ID_TIPO,
        partida_id: ID_PARTIDA,
        cuenta_pago_id: ID_CUENTA,
        moneda_original: 'VES',
        monto_original: 5250,
        comprobante_caja: 'CAJ-001',
      }),
    ).toThrow(/tasa BCV/i);

    const applyAdv = parseApplyAdvanceV2Command({
      fecha: '2026-12-07',
      aplicaciones: [{ orden_pago_id: ID_GASTO, monto_aplicado_usd: 40 }],
    });
    expect(applyAdv.aplicaciones[0].monto_aplicado_usd).toBe(40);

    const retAdv = parseReturnAdvanceV2Command({
      fecha: '2026-12-08',
      cuenta_pago_id: ID_CUENTA,
      referencia_bancaria: 'DEP-442',
    });
    expect(retAdv.referencia_bancaria).toBe('DEP-442');
    expect(() =>
      parseReturnAdvanceV2Command({
        fecha: '2026-12-08',
        cuenta_pago_id: ID_CUENTA,
      }),
    ).toThrow(/referencia bancaria o el número de comprobante/i);
  });
});
