import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { EkklesiaBudgetsPageContent } from './EkklesiaBudgetsPage';
import {
  ekklesiaBudgetsApi,
  type EkklesiaBudgetsModuleData,
} from '../../services/ekklesiaBudgetsApi';
import * as budgetSummaryPdf from '../../utils/budgetSummaryPdf';

vi.mock('../../utils/budgetSummaryPdf', async () => {
  const actual = await vi.importActual<typeof import('../../utils/budgetSummaryPdf')>(
    '../../utils/budgetSummaryPdf',
  );
  return {
    ...actual,
    generateAnnualBudgetSummaryPdf: vi.fn(),
    generateYearComparisonPdf: vi.fn(),
  };
});

vi.mock('../../services/ekklesiaBudgetsApi', () => ({
  ekklesiaBudgetsApi: {
    getModuleData: vi.fn(),
    upsertPartida: vi.fn(),
    savePoliticaPresupuesto: vi.fn(),
    savePartidaPeriodoMonto: vi.fn(),
    distribuirPresupuestoAnual: vi.fn(),
    aprobarPresupuestos: vi.fn(),
    registrarAjuste: vi.fn(),
  },
}));

const now = new Date();
const currentYear = now.getFullYear();
const currentYearStr = String(currentYear);

const mockModuleData: EkklesiaBudgetsModuleData = {
  partidas: [
    {
      id: 'par-1',
      ong_id: 'ong-1',
      codigo: 'P-01',
      nombre: 'Servicios Básicos',
      descripcion: 'Electricidad y agua',
      cuenta_gasto_id: 'cta-501',
      regla_sobregiro: 'bloquear',
      umbral_alerta_pct: 75,
      activa: true,
    },
    {
      id: 'par-2',
      ong_id: 'ong-1',
      codigo: 'P-02',
      nombre: 'Misiones',
      descripcion: 'Apoyo misionero',
      cuenta_gasto_id: 'cta-501',
      regla_sobregiro: 'advertir_con_firma',
      umbral_alerta_pct: 80,
      activa: true,
    },
  ],
  presupuestos: [
    {
      id: 'bud-1',
      ong_id: 'ong-1',
      partida_id: 'par-1',
      tipo_periodo: 'anual',
      periodo: currentYearStr,
      ministerio_o_fondo: '',
      monto_asignado: 1000,
      monto_comprometido: 200,
      monto_ejecutado: 300,
      saldo_disponible: 500,
      estado: 'borrador',
    },
    {
      id: 'bud-2',
      ong_id: 'ong-1',
      partida_id: 'par-2',
      tipo_periodo: 'anual',
      periodo: currentYearStr,
      ministerio_o_fondo: '',
      monto_asignado: 400,
      monto_comprometido: 0,
      monto_ejecutado: 520,
      saldo_disponible: -120,
      estado: 'aprobado',
    },
  ],
  tipos_gasto: [
    {
      id: 'tg-1',
      ong_id: 'ong-1',
      codigo: 'TG-01',
      nombre: 'Electricidad',
      descripcion: null,
      partida_id: 'par-1',
      requiere_autorizacion_especial: false,
      activa: true,
    },
  ],
  cuentas_gasto: [
    {
      id: 'cta-501',
      ong_id: 'ong-1',
      codigo: '5.1.01',
      nombre: 'Servicios Públicos',
      tipo: 'gasto',
      nivel: 3,
      padre_id: null,
      es_imputable: true,
      activa: true,
    },
  ],
  unidades: [{ id: 'u-org-1', nombre: 'Ministerio de Alabanza' }],
  politica_presupuesto: {
    ong_id: 'ong-1',
    regla_sobregiro_default: 'advertir_con_firma',
    umbral_alerta_default_pct: 80,
    exigir_doble_firma_sobregiro: true,
  },
  politica_firmas: {
    id: 'pf-1',
    ong_id: 'ong-1',
    combinacion_firmantes: 'tesorero_pastor',
    modo_segunda_firma: 'exigir',
    monto_minimo_usd: 100,
    activa: true,
  },
  ajustes: [
    {
      id: 'aj-1',
      ong_id: 'ong-1',
      tipo: 'ampliacion',
      presupuesto_origen_id: null,
      presupuesto_destino_id: 'bud-1',
      monto_usd: 150,
      motivo: 'Ajuste tarifario',
      estado: 'aplicado',
      creado_por: 'u-1',
      aprobado_por: 'u-1',
      created_at: `${currentYear}-01-10T12:00:00Z`,
    },
  ],
};

describe('EkklesiaBudgetsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(ekklesiaBudgetsApi.getModuleData).mockResolvedValue(mockModuleData);
    vi.mocked(ekklesiaBudgetsApi.aprobarPresupuestos).mockResolvedValue({ aprobados: 1 });
    vi.mocked(ekklesiaBudgetsApi.savePartidaPeriodoMonto).mockResolvedValue(
      mockModuleData.presupuestos[0],
    );
    vi.mocked(ekklesiaBudgetsApi.savePoliticaPresupuesto).mockResolvedValue(
      mockModuleData.politica_presupuesto,
    );
  });

  it('shows all partidas with original assigned, executed, available/sobregiro, inline save, and one-click traspaso', async () => {
    render(
      <EkklesiaBudgetsPageContent actor={{ userId: 'u-1', roles: ['tesorero'], ongId: 'ong-1' }} />,
    );

    expect(await screen.findByText(/Módulo de Presupuestos/i)).toBeInTheDocument();
    expect(screen.getByText(/P-01 — Servicios Básicos/i)).toBeInTheDocument();
    expect(screen.getByText(/P-02 — Misiones/i)).toBeInTheDocument();
    expect(screen.getByText(/Sobregiro:/i)).toBeInTheDocument();

    const montoInput = screen.getByLabelText(/Asignar monto Servicios Básicos/i);
    fireEvent.change(montoInput, { target: { value: '1250' } });
    fireEvent.click(screen.getAllByRole('button', { name: /^Guardar$/i })[0]);
    await waitFor(() => {
      expect(ekklesiaBudgetsApi.savePartidaPeriodoMonto).toHaveBeenCalledWith('ong-1', {
        partida_id: 'par-1',
        tipo_periodo: 'anual',
        periodo: currentYearStr,
        ministerio_o_fondo: '',
        monto_asignado: 1250,
      });
    });

    fireEvent.click(screen.getByRole('button', { name: /Cubrir con traspaso/i }));
    expect(
      await screen.findByRole('dialog', { name: /Registrar ajuste presupuestario/i }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Cancelar/i }));

    fireEvent.click(screen.getByRole('button', { name: /Aprobar borradores/i }));
    await waitFor(() => {
      expect(ekklesiaBudgetsApi.aprobarPresupuestos).toHaveBeenCalledWith(['bud-1'], 'ong-1');
    });

    fireEvent.click(screen.getByRole('tab', { name: /Partidas y Vínculo Contable/i }));
    expect(await screen.findByText(/Bloquear sobregiro/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Reglas y Sobregiro/i }));
    fireEvent.click(screen.getByRole('button', { name: /Guardar reglas de presupuesto/i }));
    await waitFor(() => {
      expect(ekklesiaBudgetsApi.savePoliticaPresupuesto).toHaveBeenCalled();
    });

    fireEvent.click(screen.getByRole('tab', { name: /Ajustes y Traspasos/i }));
    expect(await screen.findByText(/Ajuste tarifario/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Resumen Anual por Mes/i }));
    expect(await screen.findByText(/TOTAL GENERAL/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Ejecutado por mes/i }));
    fireEvent.click(screen.getByRole('button', { name: /Descargar Resumen PDF/i }));
    expect(budgetSummaryPdf.generateAnnualBudgetSummaryPdf).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('tab', { name: /Comparación entre Años/i }));
    expect(await screen.findByText(/Variación Monto Asignado/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Descargar Comparación PDF/i }));
    expect(budgetSummaryPdf.generateYearComparisonPdf).toHaveBeenCalledTimes(1);
  });

  it('enforces read-only mode for Auditor while keeping Ajustes history visible, and allows Pastor to approve', async () => {
    const { rerender } = render(
      <EkklesiaBudgetsPageContent
        actor={{ userId: 'u-aud', roles: ['auditor'], ongId: 'ong-1' }}
      />,
    );

    expect(await screen.findByText(/P-01 — Servicios Básicos/i)).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Distribuir presupuesto anual/i }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Aprobar borradores/i })).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Ajustes y Traspasos/i })).toBeInTheDocument();

    rerender(
      <EkklesiaBudgetsPageContent actor={{ userId: 'u-pas', roles: ['pastor'], ongId: 'ong-1' }} />,
    );
    expect(await screen.findByRole('button', { name: /Aprobar borradores/i })).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Distribuir presupuesto anual/i }),
    ).not.toBeInTheDocument();
  });
});
