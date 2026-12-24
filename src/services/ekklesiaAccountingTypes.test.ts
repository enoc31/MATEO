import { describe, expect, it } from 'vitest';
import {
  buildExpenseJournalPreview,
  calculateBudgetImpact,
  computeAmountUsd,
  findMatchingBudget,
  isJournalBalanced,
  parseApproveEkklesiaExpenseCommand,
  parsePayEkklesiaExpenseCommand,
  parseRegisterEkklesiaExpenseCommand,
  parseRejectEkklesiaExpenseCommand,
  parseVoidEkklesiaExpenseCommand,
  type PresupuestoEkklesia,
} from './ekklesiaAccountingTypes';

const CTA_GASTO = { codigo: '5.2.02', nombre: 'Servicios Públicos' };
const CTA_CAJA = { codigo: '1.1.01', nombre: 'Caja General USD' };
const CTA_CXP = { codigo: '2.1.01', nombre: 'Cuentas por Pagar — Proveedores' };
const CTA_BANCO = { codigo: '1.1.04.01', nombre: 'Banesco (General)' };

const UUID_1 = '10000000-0000-0000-0000-000000000001';
const UUID_2 = '10000000-0000-0000-0000-000000000002';

describe('ekklesiaAccountingTypes', () => {
  describe('computeAmountUsd', () => {
    it('returns rounded USD amount directly for USD currency', () => {
      expect(computeAmountUsd('USD', 125.456)).toBe(125.46);
    });

    it('converts VES to USD using BCV rate rounded to 2 decimals', () => {
      expect(computeAmountUsd('VES', 4000, 40)).toBe(100);
      expect(computeAmountUsd('VES', 4000, 50)).toBe(80);
      expect(computeAmountUsd('VES', 1000, null)).toBe(0);
    });
  });

  describe('buildExpenseJournalPreview & isJournalBalanced', () => {
    it('builds a balanced 2-line preview for contado/por_pagar expense', () => {
      const preview = buildExpenseJournalPreview({
        kind: 'gasto',
        descripcion: 'Pago electricidad',
        montoUsd: 120.5,
        cuentaGasto: CTA_GASTO,
        cuentaContrapartida: CTA_CAJA,
      });

      expect(preview.estaCuadrado).toBe(true);
      expect(preview.totalDebe).toBe(120.5);
      expect(preview.totalHaber).toBe(120.5);
      expect(preview.lineas).toHaveLength(2);
      expect(preview.lineas[0]).toMatchObject({ cuenta_codigo: '5.2.02', debe: 120.5, haber: 0 });
      expect(preview.lineas[1]).toMatchObject({ cuenta_codigo: '1.1.01', debe: 0, haber: 120.5 });
    });

    it('builds a 3-line preview with FX gain (4.1.07) when VES CxP is paid at higher BCV rate', () => {
      const preview = buildExpenseJournalPreview({
        kind: 'pago_cxp',
        descripcion: 'Pintura templo',
        montoUsdOriginal: 100,
        montoUsdPago: 80,
        cuentaPasivo: CTA_CXP,
        cuentaBanco: CTA_BANCO,
      });

      expect(preview.estaCuadrado).toBe(true);
      expect(preview.diferencialCambiarioUsd).toBe(-20);
      expect(preview.totalDebe).toBe(100);
      expect(preview.totalHaber).toBe(100);
      expect(preview.lineas).toHaveLength(3);
      expect(preview.lineas[2]).toMatchObject({ cuenta_codigo: '4.1.07', debe: 0, haber: 20 });
    });

    it('builds a 3-line preview with FX loss (5.5.05) when VES CxP is paid at lower BCV rate', () => {
      const preview = buildExpenseJournalPreview({
        kind: 'pago_cxp',
        descripcion: 'Plomería templo',
        montoUsdOriginal: 80,
        montoUsdPago: 100,
        cuentaPasivo: CTA_CXP,
        cuentaBanco: CTA_BANCO,
      });

      expect(preview.estaCuadrado).toBe(true);
      expect(preview.diferencialCambiarioUsd).toBe(20);
      expect(preview.totalDebe).toBe(100);
      expect(preview.totalHaber).toBe(100);
      expect(preview.lineas).toHaveLength(3);
      expect(preview.lineas[1]).toMatchObject({ cuenta_codigo: '5.5.05', debe: 20, haber: 0 });
    });

    it('builds a balanced contra-asiento reversing Debe and Haber', () => {
      const orig = buildExpenseJournalPreview({
        kind: 'gasto',
        descripcion: 'Gasto original',
        montoUsd: 75,
        cuentaGasto: CTA_GASTO,
        cuentaContrapartida: CTA_CAJA,
      });
      const rev = buildExpenseJournalPreview({
        kind: 'reversa',
        descripcion: 'Anulación',
        lineasOriginales: orig.lineas,
      });

      expect(rev.estaCuadrado).toBe(true);
      expect(rev.lineas[0]).toMatchObject({ cuenta_codigo: '5.2.02', debe: 0, haber: 75 });
      expect(rev.lineas[1]).toMatchObject({ cuenta_codigo: '1.1.01', debe: 75, haber: 0 });
    });

    it('rejects unbalanced or single-line entries in isJournalBalanced', () => {
      expect(isJournalBalanced([{ debe: 100, haber: 0 }])).toBe(false);
      expect(
        isJournalBalanced([
          { debe: 100, haber: 0 },
          { debe: 0, haber: 99.99 },
        ]),
      ).toBe(false);
      expect(
        isJournalBalanced([
          { debe: 50, haber: 50 },
          { debe: 0, haber: 0 },
        ]),
      ).toBe(false);
    });
  });

  describe('findMatchingBudget & calculateBudgetImpact', () => {
    const budgets: PresupuestoEkklesia[] = [
      {
        id: 'b-annual',
        ong_id: 'ong-1',
        cuenta_gasto_id: UUID_1,
        tipo_periodo: 'anual',
        periodo: '2026',
        ministerio_o_fondo: '',
        monto_asignado: 6000,
        monto_ejecutado: 1000,
      },
      {
        id: 'b-month-general',
        ong_id: 'ong-1',
        cuenta_gasto_id: UUID_1,
        tipo_periodo: 'mensual',
        periodo: '2026-12',
        ministerio_o_fondo: '',
        monto_asignado: 500,
        monto_ejecutado: 200,
      },
      {
        id: 'b-month-min',
        ong_id: 'ong-1',
        cuenta_gasto_id: UUID_1,
        tipo_periodo: 'mensual',
        periodo: '2026-12',
        ministerio_o_fondo: 'Alabanza',
        monto_asignado: 300,
        monto_ejecutado: 250,
      },
    ];

    it('prioritizes monthly + matching ministry over monthly general and annual', () => {
      expect(findMatchingBudget(budgets, UUID_1, '2026-12-04', 'Alabanza')?.id).toBe('b-month-min');
      expect(findMatchingBudget(budgets, UUID_1, '2026-12-04', 'Jóvenes')?.id).toBe(
        'b-month-general',
      );
      expect(findMatchingBudget(budgets, UUID_1, '2026-11-04', '')?.id).toBe('b-annual');
    });

    it('computes budget impact and detects overdraft accurately', () => {
      const okImpact = calculateBudgetImpact(budgets[1], 150);
      expect(okImpact).toMatchObject({
        tienePresupuesto: true,
        saldoAntes: 300,
        saldoDespues: 150,
        enSobregiro: false,
        montoSobregiro: 0,
      });

      const overImpact = calculateBudgetImpact(budgets[2], 120);
      expect(overImpact).toMatchObject({
        tienePresupuesto: true,
        saldoAntes: 50,
        saldoDespues: -70,
        enSobregiro: true,
        montoSobregiro: 70,
      });

      const noBudgetImpact = calculateBudgetImpact(null, 90);
      expect(noBudgetImpact).toMatchObject({
        tienePresupuesto: false,
        enSobregiro: true,
        montoSobregiro: 90,
      });
    });
  });

  describe('strict BFF command parsers', () => {
    it('parses valid RegisterEkklesiaExpenseCommand and rejects invalid payloads', () => {
      const parsed = parseRegisterEkklesiaExpenseCommand({
        fecha_gasto: '2026-12-04',
        descripcion: '  Pago agua  ',
        cuenta_gasto_id: UUID_1,
        cuenta_contrapartida_id: UUID_2,
        modalidad_pago: 'contado',
        moneda_original: 'VES',
        monto_original: 4000,
        tasa_bcv: 50,
      });
      expect(parsed.descripcion).toBe('Pago agua');
      expect(parsed.tasa_bcv).toBe(50);

      expect(() =>
        parseRegisterEkklesiaExpenseCommand({
          fecha_gasto: '2026-12-04',
          descripcion: 'Sin tasa',
          cuenta_gasto_id: UUID_1,
          cuenta_contrapartida_id: UUID_2,
          modalidad_pago: 'contado',
          moneda_original: 'VES',
          monto_original: 4000,
        }),
      ).toThrow(/tasa BCV/i);

      expect(() =>
        parseRegisterEkklesiaExpenseCommand({
          fecha_gasto: '2026-12-04',
          descripcion: 'Sobregiro sin motivo',
          cuenta_gasto_id: UUID_1,
          cuenta_contrapartida_id: UUID_2,
          modalidad_pago: 'contado',
          moneda_original: 'USD',
          monto_original: 100,
          autorizar_sobregiro: true,
          justificacion_sobregiro: '   ',
        }),
      ).toThrow(/justificación/i);
    });

    it('parses approve, reject, pay, and void commands strictly', () => {
      expect(parseApproveEkklesiaExpenseCommand(undefined)).toEqual({
        autorizar_sobregiro: false,
        justificacion_sobregiro: null,
      });
      expect(() => parseApproveEkklesiaExpenseCommand({ autorizar_sobregiro: true })).toThrow(
        /justificación/i,
      );

      expect(parseRejectEkklesiaExpenseCommand({ motivo: ' Sin soporte ' })).toEqual({
        motivo: 'Sin soporte',
      });
      expect(() => parseRejectEkklesiaExpenseCommand({ motivo: '' })).toThrow(/motivo/i);

      expect(
        parsePayEkklesiaExpenseCommand({
          cuenta_banco_id: UUID_1,
          fecha_pago: '2026-12-10',
          tasa_bcv_pago: 52.5,
          referencia_pago: 'REF-1',
        }),
      ).toMatchObject({
        cuenta_banco_id: UUID_1,
        fecha_pago: '2026-12-10',
        tasa_bcv_pago: 52.5,
        referencia_pago: 'REF-1',
      });

      expect(parseVoidEkklesiaExpenseCommand({ motivo: 'Duplicado' })).toEqual({
        motivo: 'Duplicado',
      });
    });
  });
});
