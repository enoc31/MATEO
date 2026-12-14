import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { formatUsd } from './formatters';

export interface BudgetSummaryPartidaInput {
  id: string;
  codigo: string;
  nombre: string;
  activa: boolean;
}

export interface BudgetSummaryItemInput {
  partida_id: string;
  tipo_periodo: 'mensual' | 'anual';
  periodo: string;
  monto_asignado: number;
  monto_comprometido: number;
  monto_ejecutado: number;
}

export const BUDGET_MONTH_LABELS = [
  'Ene',
  'Feb',
  'Mar',
  'Abr',
  'May',
  'Jun',
  'Jul',
  'Ago',
  'Sep',
  'Oct',
  'Nov',
  'Dic',
] as const;

export interface MonthlyCellSummary {
  mes: number;
  periodo: string;
  asignado: number;
  ejecutado: number;
  comprometido: number;
  disponible: number;
}

export interface AnnualBudgetMatrixRow {
  partida: BudgetSummaryPartidaInput;
  meses: MonthlyCellSummary[];
  totalAsignado: number;
  totalEjecutado: number;
  totalComprometido: number;
  totalDisponible: number;
  pctUso: number;
}

export interface AnnualBudgetMatrixSummary {
  anio: number;
  rows: AnnualBudgetMatrixRow[];
  totalesPorMes: {
    asignado: number;
    ejecutado: number;
    disponible: number;
  }[];
  granTotal: {
    asignado: number;
    ejecutado: number;
    comprometido: number;
    disponible: number;
  };
}

export function buildAnnualBudgetMatrix(
  partidas: BudgetSummaryPartidaInput[],
  presupuestos: BudgetSummaryItemInput[],
  anio: number,
): AnnualBudgetMatrixSummary {
  const activePartidas = partidas.filter((p) => p.activa);
  const anioStr = String(anio);

  const totalesPorMes = Array.from({ length: 12 }, () => ({
    asignado: 0,
    ejecutado: 0,
    disponible: 0,
  }));

  const rows: AnnualBudgetMatrixRow[] = activePartidas.map((partida) => {
    const meses: MonthlyCellSummary[] = Array.from({ length: 12 }, (_, idx) => {
      const mes = idx + 1;
      const periodo = `${anioStr}-${String(mes).padStart(2, '0')}`;
      const matching = presupuestos.filter(
        (b) => b.partida_id === partida.id && b.tipo_periodo === 'mensual' && b.periodo === periodo,
      );
      const asignado = matching.reduce((s, b) => s + Number(b.monto_asignado ?? 0), 0);
      const comprometido = matching.reduce((s, b) => s + Number(b.monto_comprometido ?? 0), 0);
      const ejecutado = matching.reduce((s, b) => s + Number(b.monto_ejecutado ?? 0), 0);
      const totalUsado = ejecutado + comprometido;
      const disponible = asignado - totalUsado;

      totalesPorMes[idx].asignado += asignado;
      totalesPorMes[idx].ejecutado += totalUsado;
      totalesPorMes[idx].disponible += disponible;

      return {
        mes,
        periodo,
        asignado,
        ejecutado: totalUsado,
        comprometido,
        disponible,
      };
    });

    const sumMensualAsignado = meses.reduce((s, m) => s + m.asignado, 0);
    const sumMensualEjecutado = meses.reduce((s, m) => s + m.ejecutado, 0);
    const sumMensualComprometido = meses.reduce((s, m) => s + m.comprometido, 0);

    // Fallback to annual bag if there are no monthly assignments yet
    const annualRows = presupuestos.filter(
      (b) => b.partida_id === partida.id && b.tipo_periodo === 'anual' && b.periodo === anioStr,
    );
    const totalAsignado =
      sumMensualAsignado > 0
        ? sumMensualAsignado
        : annualRows.reduce((s, b) => s + Number(b.monto_asignado ?? 0), 0);
    const totalEjecutado =
      sumMensualEjecutado > 0
        ? sumMensualEjecutado
        : annualRows.reduce(
            (s, b) => s + Number(b.monto_ejecutado ?? 0) + Number(b.monto_comprometido ?? 0),
            0,
          );
    const totalComprometido =
      sumMensualComprometido > 0
        ? sumMensualComprometido
        : annualRows.reduce((s, b) => s + Number(b.monto_comprometido ?? 0), 0);
    const totalDisponible = totalAsignado - totalEjecutado;
    const pctUso =
      totalAsignado > 0 ? (totalEjecutado / totalAsignado) * 100 : totalEjecutado > 0 ? 101 : 0;

    return {
      partida,
      meses,
      totalAsignado,
      totalEjecutado,
      totalComprometido,
      totalDisponible,
      pctUso,
    };
  });

  const granTotal = {
    asignado: rows.reduce((s, r) => s + r.totalAsignado, 0),
    ejecutado: rows.reduce((s, r) => s + r.totalEjecutado, 0),
    comprometido: rows.reduce((s, r) => s + r.totalComprometido, 0),
    disponible: rows.reduce((s, r) => s + r.totalDisponible, 0),
  };

  return {
    anio,
    rows,
    totalesPorMes,
    granTotal,
  };
}

function formatCompactUsd(value: number): string {
  return value === 0 ? '—' : formatUsd(value);
}

export interface GenerateAnnualBudgetPdfOptions {
  organizationName: string;
  summary: AnnualBudgetMatrixSummary;
  generatedBy?: string | null;
}

export function generateAnnualBudgetSummaryPdf({
  organizationName,
  summary,
  generatedBy,
}: GenerateAnnualBudgetPdfOptions): void {
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'pt',
    format: 'letter',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const marginX = 28;
  const generatedAt = new Date().toLocaleDateString('es-VE', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });

  // Header band
  doc.setFillColor(30, 41, 59);
  doc.rect(0, 0, pageWidth, 62, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(`RESUMEN PRESUPUESTARIO ANUAL — ${summary.anio}`, marginX, 26);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(
    `${organizationName} · Emitido el ${generatedAt}${generatedBy ? ` · Por: ${generatedBy}` : ''}`,
    marginX,
    45,
  );

  // KPI strip
  const kpiY = 76;
  const kpiCards = [
    { label: 'Total Asignado', value: formatUsd(summary.granTotal.asignado), color: [15, 23, 42] },
    {
      label: 'Total Ejecutado',
      value: formatUsd(summary.granTotal.ejecutado),
      color: [79, 70, 229],
    },
    {
      label: summary.granTotal.disponible < 0 ? 'Sobregiro Total' : 'Total Disponible',
      value: formatUsd(summary.granTotal.disponible),
      color: summary.granTotal.disponible < 0 ? [220, 38, 38] : [5, 150, 105],
    },
  ] as const;

  const cardWidth = (pageWidth - marginX * 2 - 20) / 3;
  kpiCards.forEach((card, idx) => {
    const x = marginX + idx * (cardWidth + 10);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(x, kpiY, cardWidth, 38, 4, 4, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(card.label, x + 10, kpiY + 14);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(card.color[0], card.color[1], card.color[2]);
    doc.text(card.value, x + 10, kpiY + 30);
  });

  // Main Monthly Matrix Table
  const head = [['Partida', ...BUDGET_MONTH_LABELS, 'Total Asig.', 'Ejecutado', 'Disponible']];

  const body = summary.rows.map((row) => [
    `${row.partida.codigo} ${row.partida.nombre}`,
    ...row.meses.map((m) => formatCompactUsd(m.asignado)),
    formatUsd(row.totalAsignado),
    formatUsd(row.totalEjecutado),
    formatUsd(row.totalDisponible),
  ]);

  const foot = [
    [
      'TOTAL GENERAL',
      ...summary.totalesPorMes.map((t) => formatCompactUsd(t.asignado)),
      formatUsd(summary.granTotal.asignado),
      formatUsd(summary.granTotal.ejecutado),
      formatUsd(summary.granTotal.disponible),
    ],
  ];

  autoTable(doc, {
    startY: 126,
    margin: { left: marginX, right: marginX },
    head,
    body,
    foot,
    theme: 'grid',
    styles: {
      fontSize: 7,
      cellPadding: 3,
      valign: 'middle',
      halign: 'right',
    },
    headStyles: {
      fillColor: [79, 70, 229],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      halign: 'center',
    },
    footStyles: {
      fillColor: [241, 245, 249],
      textColor: [15, 23, 42],
      fontStyle: 'bold',
    },
    columnStyles: {
      0: { halign: 'left', cellWidth: 112 },
    },
    didParseCell: (hookData) => {
      if (hookData.section === 'body' && hookData.column.index === 15) {
        const rowObj = summary.rows[hookData.row.index];
        if (rowObj && rowObj.totalDisponible < 0) {
          hookData.cell.styles.textColor = [185, 28, 28];
          hookData.cell.styles.fontStyle = 'bold';
        } else {
          hookData.cell.styles.textColor = [4, 120, 87];
        }
      }
    },
  });

  // Footer page numbering
  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i += 1) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(148, 163, 184);
    doc.text(
      `MATEO Ekklesia · Resumen Presupuestario ${summary.anio} · Página ${i} de ${totalPages}`,
      pageWidth / 2,
      doc.internal.pageSize.getHeight() - 16,
      { align: 'center' },
    );
  }

  doc.save(`Resumen_Presupuesto_${summary.anio}.pdf`);
}
