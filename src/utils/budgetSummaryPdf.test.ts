import { describe, expect, it, vi } from 'vitest';
import {
  buildAnnualBudgetMatrix,
  buildMultiYearBudgetComparison,
  generateAnnualBudgetSummaryPdf,
  generateYearComparisonPdf,
  isImputableBudgetNode,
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

describe('budgetSummaryPdf (3-level hierarchy & roll-up)', () => {
  const partidas: BudgetSummaryPartidaInput[] = [
    {
      id: 'n1-1',
      codigo: 'N1-01',
      nombre: 'Ministerio de Alabanza',
      nivel: 1,
      padre_id: null,
      tipo_nivel1: 'ministerio',
      activa: true,
    },
    {
      id: 'n2-1',
      codigo: 'P-01',
      nombre: 'Equipos y Sonido',
      nivel: 2,
      padre_id: 'n1-1',
      activa: true,
    },
    {
      id: 'n3-1',
      codigo: 'P-01.1',
      nombre: 'Micrófonos',
      nivel: 3,
      padre_id: 'n2-1',
      activa: true,
    },
    {
      id: 'n3-2',
      codigo: 'P-01.2',
      nombre: 'Cables y Accesorios',
      nivel: 3,
      padre_id: 'n2-1',
      activa: true,
    },
    {
      id: 'n2-2',
      codigo: 'P-02',
      nombre: 'Capacitación Vocal',
      nivel: 2,
      padre_id: 'n1-1',
      activa: true,
    },
  ];

  const presupuestos: BudgetSummaryItemInput[] = [
    {
      partida_id: 'n3-1',
      tipo_periodo: 'mensual',
      periodo: '2026-01',
      monto_asignado: 300,
      monto_comprometido: 50,
      monto_ejecutado: 100,
    },
    {
      partida_id: 'n3-2',
      tipo_periodo: 'mensual',
      periodo: '2026-01',
      monto_asignado: 200,
      monto_comprometido: 0,
      monto_ejecutado: 250,
    },
    {
      partida_id: 'n2-2',
      tipo_periodo: 'mensual',
      periodo: '2026-02',
      monto_asignado: 400,
      monto_comprometido: 0,
      monto_ejecutado: 100,
    },
  ];

  it('identifies leaf imputable nodes and rolls up subtotals across Nivel 3 -> Nivel 2 -> Nivel 1 without double counting', () => {
    expect(isImputableBudgetNode(partidas[0], partidas)).toBe(false); // Nivel 1
    expect(isImputableBudgetNode(partidas[1], partidas)).toBe(false); // Nivel 2 with L3 children
    expect(isImputableBudgetNode(partidas[2], partidas)).toBe(true); // Nivel 3 leaf
    expect(isImputableBudgetNode(partidas[4], partidas)).toBe(true); // Nivel 2 without children

    const summary = buildAnnualBudgetMatrix(partidas, presupuestos, 2026);
    expect(summary.rows.map((r) => r.partida.id)).toEqual(['n1-1', 'n2-1', 'n3-1', 'n3-2', 'n2-2']);

    // Nivel 2 (P-01) rolls up n3-1 (300/150) + n3-2 (200/250)
    const l2Parent = summary.rows.find((r) => r.partida.id === 'n2-1')!;
    expect(l2Parent.totalAsignado).toBe(500);
    expect(l2Parent.totalEjecutado).toBe(400);
    expect(l2Parent.totalDisponible).toBe(100);

    // Nivel 1 (Ministerio de Alabanza) rolls up P-01 (500/400) + P-02 (400/100)
    const l1Root = summary.rows.find((r) => r.partida.id === 'n1-1')!;
    expect(l1Root.totalAsignado).toBe(900);
    expect(l1Root.totalEjecutado).toBe(500);
    expect(l1Root.totalDisponible).toBe(400);

    // Gran total equals Nivel 1 (zero double counting)
    expect(summary.granTotal.asignado).toBe(900);
    expect(summary.granTotal.ejecutado).toBe(500);
    expect(summary.granTotal.disponible).toBe(400);
    expect(summary.totalesPorMes[0].asignado).toBe(500);
    expect(summary.totalesPorMes[1].asignado).toBe(400);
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

  it('compares two years across 3 levels for both full year and YTD cutoff, and exports comparison PDF', async () => {
    const multiYearBudgets: BudgetSummaryItemInput[] = [
      ...presupuestos,
      {
        partida_id: 'n3-1',
        tipo_periodo: 'mensual',
        periodo: '2025-01',
        monto_asignado: 250,
        monto_comprometido: 0,
        monto_ejecutado: 200,
      },
      {
        partida_id: 'n2-2',
        tipo_periodo: 'mensual',
        periodo: '2025-02',
        monto_asignado: 350,
        monto_comprometido: 0,
        monto_ejecutado: 175,
      },
    ];

    const compFull = buildMultiYearBudgetComparison(partidas, multiYearBudgets, 2025, 2026, 12);
    expect(compFull.granTotal.compare.asignado).toBe(600);
    expect(compFull.granTotal.compare.ejecutado).toBe(375);
    expect(compFull.granTotal.base.asignado).toBe(900);
    expect(compFull.granTotal.base.ejecutado).toBe(500);
    expect(compFull.granTotal.varAsignadoUsd).toBe(300);
    expect(compFull.granTotal.varAsignadoPct).toBeCloseTo(50, 1);

    // Cutoff at January (month 1) excludes February rows
    const compJan = buildMultiYearBudgetComparison(partidas, multiYearBudgets, 2025, 2026, 1);
    expect(compJan.granTotal.compare.asignado).toBe(250);
    expect(compJan.granTotal.base.asignado).toBe(500);

    mockSave.mockClear();
    await generateYearComparisonPdf({
      organizationName: 'Iglesia Central',
      comparison: compFull,
      generatedBy: 'Tesorero',
    });
    expect(mockSave).toHaveBeenCalledWith('Comparacion_Presupuesto_2025_vs_2026.pdf');
  });
});
