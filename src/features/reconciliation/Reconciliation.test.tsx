import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { Reconciliation } from './Reconciliation';

const mocks = vi.hoisted(() => ({
  getBankTransactions: vi.fn(),
  getExpenses: vi.fn(),
  getTasasBCV: vi.fn(),
  getDonations: vi.fn(),
  reconcileBatch: vi.fn(),
  reconcileExpense: vi.fn(),
  reconcileDonation: vi.fn(),
  importBankTransactions: vi.fn(),
}));

vi.mock('../../services/api', () => ({
  api: mocks,
}));

describe('Reconciliation — Conciliación Bancaria Automatizada', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getBankTransactions.mockResolvedValue([
      {
        id: 'tx-1',
        fecha: '2026-09-22',
        referencia: '000458912',
        descripcion: 'PAGO MOVIL MARIA PEREZ',
        monto: 5000,
        estado: 'pendiente',
        csv_metadata: { moneda: 'VES', bankProfile: 'banesco' },
      },
    ]);
    mocks.getDonations.mockResolvedValue([
      {
        id: 'don-1',
        fecha: '2026-09-22',
        donante: 'María Pérez',
        monto: 50,
        monto_usd: 50,
        monto_original: 5000,
        moneda: 'VES',
        tasa_bcv: 100,
        descripcion: 'Diezmo Ref 458912',
        transaccion_id: null,
      },
    ]);
    mocks.getExpenses.mockResolvedValue([]);
    mocks.getTasasBCV.mockResolvedValue([
      { id: 'r1', fecha: '2026-09-22', tasa: 100, fuente: 'bcv_api' },
    ]);
    mocks.reconcileBatch.mockResolvedValue({
      reconciled: [{ kind: 'donation', recordId: 'don-1', transactionId: 'tx-1' }],
      failed: [],
    });
  });

  it('displays exact automatic match suggestion and approves in 1 click via batch API', async () => {
    render(<Reconciliation />);

    await waitFor(() => {
      expect(screen.getByText(/1 coincidencia exacta detectada/i)).toBeInTheDocument();
    });

    expect(screen.getByText(/100% · Coincidencia Exacta/i)).toBeInTheDocument();
    expect(screen.getByText('Referencia exacta')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Aprobar 1 exactas/i }));

    await waitFor(() => {
      expect(mocks.reconcileBatch).toHaveBeenCalledWith([
        { kind: 'donation', recordId: 'don-1', transactionId: 'tx-1' },
      ]);
    });

    expect(
      screen.getByText(/Se aprobaron y conciliaron 1 coincidencias exactas/i),
    ).toBeInTheDocument();
  });
});
