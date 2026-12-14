import { describe, expect, it, vi } from 'vitest';
import {
  buildAnnualBudgetMatrix,
  generateAnnualBudgetSummaryPdf,
  type BudgetSummaryItemInput,
  type BudgetSummaryPartidaInput,
} from './budgetSummaryPdf';

const mockSave = vi.fn();
const mockAddImage = vi.fn();
vi.mock('jspdf', () => ({
  default: vi.fn().mockImplementation(function MockJsPdf() {
    return {
      internal: { pageSize: { getWidth: () => 792, getHeight: () => 612 } },
      setFillColor: vi.fn(),
      setDrawColor: vi.fn(),
      rect: vi.fn(),
      roundedRect: vi.fn(),
      setTextColor: vi.fn(),
      setFont: vi.fn(),
      setFontSize: vi.fn(),
      text: vi.fn(),
      addImage: mockAddImage,
      getNumberOfPages: () => 1,
      setPage: vi.fn(),
      save: mockSave,
    };
  }),
}));

vi.mock('jspdf-autotable', () => ({
  default: vi.fn(),
}));

describe('budgetSummaryPdf', () => {
  const partidas: BudgetSummaryPartidaInput[] = [
    {
      id: 'p-1',
      codigo: 'P-01',
      nombre: 'Servicios Básicos',
      activa: true,
    },
    {
      id: 'p-2',
      codigo: 'P-02',
      nombre: 'Misiones',
      activa: true,
    },
  ];

  const presupuestos: BudgetSummaryItemInput[] = [
    {
      partida_id: 'p-1',
      tipo_periodo: 'mensual',
      periodo: '2026-01',
      monto_asignado: 500,
      monto_comprometido: 50,
      monto_ejecutado: 150,
    },
    {
      partida_id: 'p-1',
      tipo_periodo: 'mensual',
      periodo: '2026-02',
      monto_asignado: 500,
      monto_comprometido: 0,
      monto_ejecutado: 400,
    },
    {
      partida_id: 'p-2',
      tipo_periodo: 'mensual',
      periodo: '2026-01',
      monto_asignado: 200,
      monto_comprometido: 0,
      monto_ejecutado: 260,
    },
  ];

  it('builds a 12-month matrix per partida with totals and overdraft', () => {
    const summary = buildAnnualBudgetMatrix(partidas, presupuestos, 2026);
    expect(summary.rows).toHaveLength(2);
    expect(summary.rows[0].meses).toHaveLength(12);
    expect(summary.rows[0].totalAsignado).toBe(1000);
    expect(summary.rows[0].totalEjecutado).toBe(600);
    expect(summary.rows[0].totalDisponible).toBe(400);
    expect(summary.rows[1].totalDisponible).toBe(-60);
    expect(summary.totalesPorMes[0].asignado).toBe(700);
    expect(summary.totalesPorMes[1].asignado).toBe(500);
    expect(summary.granTotal.asignado).toBe(1200);
    expect(summary.granTotal.ejecutado).toBe(860);
    expect(summary.granTotal.disponible).toBe(340);
  });

  it('generates and saves the landscape PDF summary file with organization logo', async () => {
    mockSave.mockClear();
    mockAddImage.mockClear();
    const summary = buildAnnualBudgetMatrix(partidas, presupuestos, 2026);
    await generateAnnualBudgetSummaryPdf({
      organizationName: 'Iglesia Central',
      summary,
      generatedBy: 'Tesorero',
      logoUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk',
    });
    expect(mockAddImage).toHaveBeenCalledTimes(1);
    expect(mockSave).toHaveBeenCalledWith('Resumen_Presupuesto_2026.pdf');
  });
});
