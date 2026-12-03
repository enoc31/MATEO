import { describe, it, expect } from 'vitest';
import {
  computeReconciliationSuggestions,
  scoreTransactionPair,
  type ReconciliationCandidateItem,
} from './reconciliationEngine';
import type { BankTransaction, TasaBCV } from './api';

const tasas: TasaBCV[] = [
  { id: 'r1', fecha: '2026-09-22', tasa: 100, fuente: 'bcv_api' },
  { id: 'r2', fecha: '2026-09-21', tasa: 99.5, fuente: 'bcv_api' },
];

describe('reconciliationEngine', () => {
  it('scores an exact reference + exact VES amount + same day match as >= 95 (exact)', () => {
    const tx: BankTransaction = {
      id: 'tx-1',
      fecha: '2026-09-22',
      referencia: '000458912',
      descripcion: 'PAGO MOVIL RECIBIDO MARIA PEREZ',
      monto: 5000,
      estado: 'pendiente',
      csv_metadata: { moneda: 'VES', bankProfile: 'banesco' },
    };

    const item: ReconciliationCandidateItem = {
      id: 'don-1',
      tipo: 'donacion',
      montoUsd: 50,
      montoOriginal: 5000,
      moneda: 'VES',
      tasaBcv: 100,
      referencia: '458912',
      descripcion: 'Diezmo mensual Ref 458912',
      actor: 'María Pérez',
      fecha: '2026-09-22',
    };

    const result = scoreTransactionPair(tx, item, tasas);
    expect(result).not.toBeNull();
    expect(result?.score).toBe(100);
    expect(result?.tier).toBe('exact');
    expect(result?.reasons).toContain('Referencia exacta');
    expect(result?.reasons).toContain('Monto exacto (VES)');
  });

  it('rejects sign mismatches (credit bank tx vs expense)', () => {
    const tx: BankTransaction = {
      id: 'tx-credit',
      fecha: '2026-09-22',
      referencia: '887766',
      descripcion: 'ABONO',
      monto: 100,
      estado: 'pendiente',
      csv_metadata: { moneda: 'USD' },
    };

    const expense: ReconciliationCandidateItem = {
      id: 'exp-1',
      tipo: 'gasto',
      montoUsd: 100,
      referencia: '887766',
      descripcion: 'Compra materiales',
      fecha: '2026-09-22',
    };

    expect(scoreTransactionPair(tx, expense, tasas)).toBeNull();
  });

  it('matches VES debit against USD expense using BCV rate tolerance', () => {
    const tx: BankTransaction = {
      id: 'tx-exp',
      fecha: '2026-09-22',
      referencia: '776655',
      descripcion: 'TRANSF FERRETERIA CENTRAL',
      monto: -2510, // $25.10 at BCV 100 -> $0.10 diff from $25.00 (within $0.50 tolerance)
      estado: 'pendiente',
      csv_metadata: { moneda: 'VES' },
    };

    const expense: ReconciliationCandidateItem = {
      id: 'exp-2',
      tipo: 'gasto',
      montoUsd: 25,
      referencia: '776655',
      descripcion: 'Ferreteria Central - bombillos',
      fecha: '2026-09-21',
    };

    const result = scoreTransactionPair(tx, expense, tasas);
    expect(result).not.toBeNull();
    expect(result?.score).toBeGreaterThanOrEqual(85);
    expect(result?.reasons).toContain('Referencia exacta');
    expect(result?.reasons).toContain('Monto en tolerancia BCV');
  });

  it('prevents double-assigning transactions or items in greedy optimal assignment', () => {
    const txs: BankTransaction[] = [
      {
        id: 'tx-a',
        fecha: '2026-09-22',
        referencia: '112233',
        descripcion: 'PAGO MOVIL JUAN GOMEZ',
        monto: 1000,
        estado: 'pendiente',
        csv_metadata: { moneda: 'VES' },
      },
      {
        id: 'tx-b',
        fecha: '2026-09-22',
        referencia: '999999',
        descripcion: 'PAGO MOVIL OTRO',
        monto: 1000,
        estado: 'pendiente',
        csv_metadata: { moneda: 'VES' },
      },
    ];

    const items: ReconciliationCandidateItem[] = [
      {
        id: 'don-a',
        tipo: 'donacion',
        montoUsd: 10,
        montoOriginal: 1000,
        moneda: 'VES',
        referencia: '112233',
        descripcion: 'Ofrenda Juan Gomez',
        actor: 'Juan Gomez',
        fecha: '2026-09-22',
      },
    ];

    const result = computeReconciliationSuggestions(txs, items, tasas);
    expect(result.exactMatches).toHaveLength(1);
    expect(result.exactMatches[0].transaction.id).toBe('tx-a');
    expect(result.unmatchedTransactionIds.has('tx-b')).toBe(true);
    expect(result.unmatchedItemIds.size).toBe(0);
  });
});
