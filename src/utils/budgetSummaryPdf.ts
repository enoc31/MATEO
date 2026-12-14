import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { formatUsd } from './formatters';

export interface BudgetSummaryPartidaInput {
  id: string;
  codigo: string;
  nombre: string;
  activa: boolean;
  nivel?: 1 | 2 | 3;
  padre_id?: string | null;
  tipo_nivel1?: string | null;
  orden?: number;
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

export const TIPO_NIVEL1_LABELS: Record<string, string> = {
  ministerio: 'Ministerio',
  departamento: 'Departamento',
  org_auxiliar: 'Org. Auxiliar',
  fondo_especial: 'Fondo Especial',
};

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
  nivel: 1 | 2 | 3;
  padreId: string | null;
  isLeaf: boolean;
  hasChildren: boolean;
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

/** Returns true when a partida is an imputable leaf (Nivel 3, or Nivel 2 without active Nivel 3 children). */
export function isImputableBudgetNode<T extends BudgetSummaryPartidaInput>(
  partida: T,
  allPartidas: T[],
): boolean {
  const nivel = partida.nivel ?? 2;
  if (nivel === 1) return false;
  if (nivel === 3) return true;
  return !allPartidas.some((p) => p.activa && (p.nivel ?? 2) === 3 && p.padre_id === partida.id);
}

/** Returns full hierarchical display path e.g. "Operación General › Servicios › Electricidad". */
export function getPartidaHierarchyLabel<T extends BudgetSummaryPartidaInput>(
  partida: T,
  byId: Map<string, T>,
): string {
  const parts: string[] = [`${partida.codigo} ${partida.nombre}`];
  let curr = partida;
  let guard = 0;
  while (curr.padre_id && guard < 4) {
    const parent = byId.get(curr.padre_id);
    if (!parent) break;
    parts.unshift(parent.nombre);
    curr = parent;
    guard += 1;
  }
  return parts.join(' › ');
}

function sortPartidas<T extends BudgetSummaryPartidaInput>(list: T[]): T[] {
  return [...list].sort((a, b) => {
    const ordDiff = Number(a.orden ?? 0) - Number(b.orden ?? 0);
    if (ordDiff !== 0) return ordDiff;
    return a.codigo.localeCompare(b.codigo);
  });
}

function emptyMonths(anioStr: string): MonthlyCellSummary[] {
  return Array.from({ length: 12 }, (_, idx) => ({
    mes: idx + 1,
    periodo: `${anioStr}-${String(idx + 1).padStart(2, '0')}`,
    asignado: 0,
    ejecutado: 0,
    comprometido: 0,
    disponible: 0,
  }));
}

function sumMonths(children: AnnualBudgetMatrixRow[], anioStr: string): MonthlyCellSummary[] {
  const acc = emptyMonths(anioStr);
  for (const child of children) {
    for (let i = 0; i < 12; i += 1) {
      acc[i].asignado += child.meses[i].asignado;
      acc[i].ejecutado += child.meses[i].ejecutado;
      acc[i].comprometido += child.meses[i].comprometido;
      acc[i].disponible = acc[i].asignado - acc[i].ejecutado;
    }
  }
  return acc;
}

function buildLeafRow(
  partida: BudgetSummaryPartidaInput,
  presupuestos: BudgetSummaryItemInput[],
  anioStr: string,
): AnnualBudgetMatrixRow {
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
    return {
      mes,
      periodo,
      asignado,
      ejecutado: totalUsado,
      comprometido,
      disponible: asignado - totalUsado,
    };
  });

  const sumMensualAsignado = meses.reduce((s, m) => s + m.asignado, 0);
  const sumMensualEjecutado = meses.reduce((s, m) => s + m.ejecutado, 0);
  const sumMensualComprometido = meses.reduce((s, m) => s + m.comprometido, 0);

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
    nivel: partida.nivel ?? 2,
    padreId: partida.padre_id ?? null,
    isLeaf: true,
    hasChildren: false,
    meses,
    totalAsignado,
    totalEjecutado,
    totalComprometido,
    totalDisponible,
    pctUso,
  };
}

function buildParentRollupRow(
  partida: BudgetSummaryPartidaInput,
  nivel: 1 | 2,
  children: AnnualBudgetMatrixRow[],
  anioStr: string,
): AnnualBudgetMatrixRow {
  const meses = sumMonths(children, anioStr);
  const totalAsignado = children.reduce((s, c) => s + c.totalAsignado, 0);
  const totalEjecutado = children.reduce((s, c) => s + c.totalEjecutado, 0);
  const totalComprometido = children.reduce((s, c) => s + c.totalComprometido, 0);
  const totalDisponible = totalAsignado - totalEjecutado;
  const pctUso =
    totalAsignado > 0 ? (totalEjecutado / totalAsignado) * 100 : totalEjecutado > 0 ? 101 : 0;

  return {
    partida,
    nivel,
    padreId: partida.padre_id ?? null,
    isLeaf: false,
    hasChildren: children.length > 0,
    meses,
    totalAsignado,
    totalEjecutado,
    totalComprometido,
    totalDisponible,
    pctUso,
  };
}

export function buildAnnualBudgetMatrix(
  partidas: BudgetSummaryPartidaInput[],
  presupuestos: BudgetSummaryItemInput[],
  anio: number,
): AnnualBudgetMatrixSummary {
  const active = partidas.filter((p) => p.activa);
  const anioStr = String(anio);

  const level1Nodes = sortPartidas(active.filter((p) => (p.nivel ?? 2) === 1));
  const level2Nodes = sortPartidas(active.filter((p) => (p.nivel ?? 2) === 2));
  const level3Nodes = sortPartidas(active.filter((p) => (p.nivel ?? 2) === 3));

  const orderedRows: AnnualBudgetMatrixRow[] = [];
  const leafRows: AnnualBudgetMatrixRow[] = [];
  const visitedL2 = new Set<string>();

  const appendLevel2Branch = (l2: BudgetSummaryPartidaInput): AnnualBudgetMatrixRow => {
    visitedL2.add(l2.id);
    const l3Children = level3Nodes.filter((p) => p.padre_id === l2.id);
    if (l3Children.length === 0) {
      const leaf = buildLeafRow(l2, presupuestos, anioStr);
      leafRows.push(leaf);
      return leaf;
    }
    const builtL3 = l3Children.map((l3) => {
      const leaf = buildLeafRow(l3, presupuestos, anioStr);
      leafRows.push(leaf);
      return leaf;
    });
    return buildParentRollupRow(l2, 2, builtL3, anioStr);
  };

  for (const l1 of level1Nodes) {
    const l2ForThisL1 = level2Nodes.filter((p) => p.padre_id === l1.id);
    const l2Built: { row: AnnualBudgetMatrixRow; l3Rows: AnnualBudgetMatrixRow[] }[] = [];

    for (const l2 of l2ForThisL1) {
      visitedL2.add(l2.id);
      const l3Children = level3Nodes.filter((p) => p.padre_id === l2.id);
      if (l3Children.length === 0) {
        const leaf = buildLeafRow(l2, presupuestos, anioStr);
        leafRows.push(leaf);
        l2Built.push({ row: leaf, l3Rows: [] });
      } else {
        const builtL3 = l3Children.map((l3) => {
          const leaf = buildLeafRow(l3, presupuestos, anioStr);
          leafRows.push(leaf);
          return leaf;
        });
        l2Built.push({
          row: buildParentRollupRow(l2, 2, builtL3, anioStr),
          l3Rows: builtL3,
        });
      }
    }

    const l1Row = buildParentRollupRow(
      l1,
      1,
      l2Built.map((b) => b.row),
      anioStr,
    );
    orderedRows.push(l1Row);
    for (const item of l2Built) {
      orderedRows.push(item.row);
      for (const l3Row of item.l3Rows) {
        orderedRows.push(l3Row);
      }
    }
  }

  // Fallback for legacy flat Nivel 2 rows without a Nivel 1 parent
  for (const l2 of level2Nodes) {
    if (visitedL2.has(l2.id)) continue;
    const l3Children = level3Nodes.filter((p) => p.padre_id === l2.id);
    const l2Row = appendLevel2Branch(l2);
    orderedRows.push(l2Row);
    if (l3Children.length > 0) {
      for (const l3 of l3Children) {
        const match = leafRows.find((r) => r.partida.id === l3.id);
        if (match) orderedRows.push(match);
      }
    }
  }

  const totalesPorMes = Array.from({ length: 12 }, (_, idx) => {
    const asignado = leafRows.reduce((s, r) => s + r.meses[idx].asignado, 0);
    const ejecutado = leafRows.reduce((s, r) => s + r.meses[idx].ejecutado, 0);
    return {
      asignado,
      ejecutado,
      disponible: asignado - ejecutado,
    };
  });

  const granTotal = {
    asignado: leafRows.reduce((s, r) => s + r.totalAsignado, 0),
    ejecutado: leafRows.reduce((s, r) => s + r.totalEjecutado, 0),
    comprometido: leafRows.reduce((s, r) => s + r.totalComprometido, 0),
    disponible: leafRows.reduce((s, r) => s + r.totalDisponible, 0),
  };

  return {
    anio,
    rows: orderedRows,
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
  logoUrl?: string | null;
}

interface LoadedLogo {
  dataUrl: string;
  format: 'PNG' | 'JPEG';
  width: number;
  height: number;
}

async function loadLogoForPdf(url: string): Promise<LoadedLogo | null> {
  const trimmed = url.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith('data:image/')) {
    const format: 'PNG' | 'JPEG' = trimmed.startsWith('data:image/png') ? 'PNG' : 'JPEG';
    return { dataUrl: trimmed, format, width: 1, height: 1 };
  }

  try {
    let response: Response;
    try {
      response = await fetch(trimmed, { mode: 'cors' });
      if (!response.ok) throw new Error('Direct logo fetch failed');
    } catch (directErr) {
      console.warn('Descarga directa del logo bloqueada por CORS, intentando proxy:', directErr);
      const proxyUrl = `https://api.allorigins.win/raw?url=${encodeURIComponent(trimmed)}`;
      response = await fetch(proxyUrl);
      if (!response.ok) return null;
    }
    const blob = await response.blob();

    if (typeof document === 'undefined' || typeof Image === 'undefined') {
      return null;
    }

    const objectUrl = URL.createObjectURL(blob);
    return await new Promise<LoadedLogo | null>((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        try {
          const canvas = document.createElement('canvas');
          canvas.width = img.naturalWidth || img.width || 120;
          canvas.height = img.naturalHeight || img.height || 120;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(null);
          } else {
            ctx.fillStyle = '#FFFFFF';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(img, 0, 0);
            resolve({
              dataUrl: canvas.toDataURL('image/png'),
              format: 'PNG',
              width: canvas.width,
              height: canvas.height,
            });
          }
        } catch (canvasErr) {
          console.warn('No se pudo convertir el logo a imagen para el PDF:', canvasErr);
          resolve(null);
        } finally {
          URL.revokeObjectURL(objectUrl);
        }
      };
      img.onerror = () => {
        console.warn('No se pudo decodificar el logo de la organización para el PDF.');
        URL.revokeObjectURL(objectUrl);
        resolve(null);
      };
      img.src = objectUrl;
    });
  } catch (err) {
    console.warn('No se pudo descargar el logo de la organización para el PDF:', err);
    return null;
  }
}

export async function generateAnnualBudgetSummaryPdf({
  organizationName,
  summary,
  generatedBy,
  logoUrl,
}: GenerateAnnualBudgetPdfOptions): Promise<void> {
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

  const loadedLogo = logoUrl ? await loadLogoForPdf(logoUrl) : null;

  // Header band
  doc.setFillColor(30, 41, 59);
  doc.rect(0, 0, pageWidth, 62, 'F');

  let textX = marginX;
  if (loadedLogo) {
    try {
      const boxSize = 44;
      const boxY = 9;
      doc.setFillColor(255, 255, 255);
      doc.roundedRect(marginX, boxY, boxSize, boxSize, 6, 6, 'F');

      const pad = 4;
      const maxDim = boxSize - pad * 2;
      const ratio =
        loadedLogo.width > 0 && loadedLogo.height > 0 ? loadedLogo.width / loadedLogo.height : 1;
      const drawW = ratio >= 1 ? maxDim : maxDim * ratio;
      const drawH = ratio >= 1 ? maxDim / ratio : maxDim;
      const offsetX = marginX + (boxSize - drawW) / 2;
      const offsetY = boxY + (boxSize - drawH) / 2;
      doc.addImage(loadedLogo.dataUrl, loadedLogo.format, offsetX, offsetY, drawW, drawH);
      textX = marginX + boxSize + 12;
    } catch (imgErr) {
      console.warn('No se pudo insertar el logo en el PDF:', imgErr);
    }
  }

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(`RESUMEN PRESUPUESTARIO ANUAL — ${summary.anio}`, textX, 26);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(
    `${organizationName} · Emitido el ${generatedAt}${generatedBy ? ` · Por: ${generatedBy}` : ''}`,
    textX,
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

  // Main Monthly Matrix Table (3-level hierarchy with subtotals)
  const head = [
    ['Partida / Nivel', ...BUDGET_MONTH_LABELS, 'Total Asig.', 'Ejecutado', 'Disponible'],
  ];

  const body = summary.rows.map((row) => {
    const indent = row.nivel === 1 ? '' : row.nivel === 2 ? '  ' : '    · ';
    const tipoTag =
      row.nivel === 1 && row.partida.tipo_nivel1
        ? ` [${TIPO_NIVEL1_LABELS[row.partida.tipo_nivel1] ?? row.partida.tipo_nivel1}]`
        : '';
    const label = `${indent}${row.partida.codigo} ${row.partida.nombre}${tipoTag}`;
    return [
      label,
      ...row.meses.map((m) => formatCompactUsd(m.asignado)),
      formatUsd(row.totalAsignado),
      formatUsd(row.totalEjecutado),
      formatUsd(row.totalDisponible),
    ];
  });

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
      fontSize: 6.8,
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
      fillColor: [30, 41, 59],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
    columnStyles: {
      0: { halign: 'left', cellWidth: 126 },
    },
    didParseCell: (hookData) => {
      if (hookData.section !== 'body') return;
      const rowObj = summary.rows[hookData.row.index];
      if (!rowObj) return;

      if (rowObj.nivel === 1) {
        hookData.cell.styles.fillColor = [224, 231, 255];
        hookData.cell.styles.textColor = [49, 46, 129];
        hookData.cell.styles.fontStyle = 'bold';
      } else if (rowObj.nivel === 2 && rowObj.hasChildren) {
        hookData.cell.styles.fillColor = [241, 245, 249];
        hookData.cell.styles.textColor = [15, 23, 42];
        hookData.cell.styles.fontStyle = 'bold';
      }

      if (hookData.column.index === 15) {
        if (rowObj.totalDisponible < 0) {
          hookData.cell.styles.textColor = [185, 28, 28];
          hookData.cell.styles.fontStyle = 'bold';
        } else if (rowObj.isLeaf) {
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

export interface YearComparisonPeriodMetrics {
  asignado: number;
  ejecutado: number;
  disponible: number;
  pctEjecucion: number;
}

export interface YearComparisonRow {
  partida: BudgetSummaryPartidaInput;
  nivel: 1 | 2 | 3;
  padreId: string | null;
  isLeaf: boolean;
  hasChildren: boolean;
  compare: YearComparisonPeriodMetrics;
  base: YearComparisonPeriodMetrics;
  varAsignadoUsd: number;
  varAsignadoPct: number | null;
  varEjecucionPp: number;
}

export interface MultiYearBudgetComparison {
  compareYear: number;
  baseYear: number;
  corteMes: number; // 1..12 (12 = año completo)
  periodoLabel: string;
  rows: YearComparisonRow[];
  granTotal: {
    compare: YearComparisonPeriodMetrics;
    base: YearComparisonPeriodMetrics;
    varAsignadoUsd: number;
    varAsignadoPct: number | null;
    varEjecucionPp: number;
  };
}

function summarizeRowUpToMonth(
  row: AnnualBudgetMatrixRow | undefined,
  corteMes: number,
): YearComparisonPeriodMetrics {
  if (!row) {
    return { asignado: 0, ejecutado: 0, disponible: 0, pctEjecucion: 0 };
  }
  const hasMonthlyData = row.meses.some((m) => m.asignado > 0 || m.ejecutado > 0);
  const asignado =
    corteMes >= 12 || !hasMonthlyData
      ? row.totalAsignado
      : row.meses.slice(0, corteMes).reduce((s, m) => s + m.asignado, 0);
  const ejecutado =
    corteMes >= 12 || !hasMonthlyData
      ? row.totalEjecutado
      : row.meses.slice(0, corteMes).reduce((s, m) => s + m.ejecutado, 0);
  const disponible = asignado - ejecutado;
  const pctEjecucion = asignado > 0 ? (ejecutado / asignado) * 100 : ejecutado > 0 ? 100 : 0;
  return { asignado, ejecutado, disponible, pctEjecucion };
}

export function buildMultiYearBudgetComparison(
  partidas: BudgetSummaryPartidaInput[],
  presupuestos: BudgetSummaryItemInput[],
  compareYear: number,
  baseYear: number,
  corteMes: number = 12,
): MultiYearBudgetComparison {
  const safeCorte = Math.min(12, Math.max(1, Math.trunc(corteMes)));
  const compareMatrix = buildAnnualBudgetMatrix(partidas, presupuestos, compareYear);
  const baseMatrix = buildAnnualBudgetMatrix(partidas, presupuestos, baseYear);

  const compareById = new Map(compareMatrix.rows.map((r) => [r.partida.id, r]));

  const rows: YearComparisonRow[] = baseMatrix.rows.map((baseRow) => {
    const compMetrics = summarizeRowUpToMonth(compareById.get(baseRow.partida.id), safeCorte);
    const baseMetrics = summarizeRowUpToMonth(baseRow, safeCorte);
    const varAsignadoUsd = baseMetrics.asignado - compMetrics.asignado;
    const varAsignadoPct =
      compMetrics.asignado > 0 ? (varAsignadoUsd / compMetrics.asignado) * 100 : null;
    const varEjecucionPp = baseMetrics.pctEjecucion - compMetrics.pctEjecucion;

    return {
      partida: baseRow.partida,
      nivel: baseRow.nivel,
      padreId: baseRow.padreId,
      isLeaf: baseRow.isLeaf,
      hasChildren: baseRow.hasChildren,
      compare: compMetrics,
      base: baseMetrics,
      varAsignadoUsd,
      varAsignadoPct,
      varEjecucionPp,
    };
  });

  const leafRows = rows.filter((r) => r.isLeaf);
  const compAsig = leafRows.reduce((s, r) => s + r.compare.asignado, 0);
  const compEjec = leafRows.reduce((s, r) => s + r.compare.ejecutado, 0);
  const baseAsig = leafRows.reduce((s, r) => s + r.base.asignado, 0);
  const baseEjec = leafRows.reduce((s, r) => s + r.base.ejecutado, 0);

  const compTotal: YearComparisonPeriodMetrics = {
    asignado: compAsig,
    ejecutado: compEjec,
    disponible: compAsig - compEjec,
    pctEjecucion: compAsig > 0 ? (compEjec / compAsig) * 100 : compEjec > 0 ? 100 : 0,
  };
  const baseTotal: YearComparisonPeriodMetrics = {
    asignado: baseAsig,
    ejecutado: baseEjec,
    disponible: baseAsig - baseEjec,
    pctEjecucion: baseAsig > 0 ? (baseEjec / baseAsig) * 100 : baseEjec > 0 ? 100 : 0,
  };
  const varAsignadoUsd = baseTotal.asignado - compTotal.asignado;
  const varAsignadoPct =
    compTotal.asignado > 0 ? (varAsignadoUsd / compTotal.asignado) * 100 : null;
  const varEjecucionPp = baseTotal.pctEjecucion - compTotal.pctEjecucion;

  const periodoLabel =
    safeCorte === 12
      ? 'Año completo (Ene–Dic)'
      : `Acumulado Ene–${BUDGET_MONTH_LABELS[safeCorte - 1]}`;

  return {
    compareYear,
    baseYear,
    corteMes: safeCorte,
    periodoLabel,
    rows,
    granTotal: {
      compare: compTotal,
      base: baseTotal,
      varAsignadoUsd,
      varAsignadoPct,
      varEjecucionPp,
    },
  };
}

export interface GenerateYearComparisonPdfOptions {
  organizationName: string;
  comparison: MultiYearBudgetComparison;
  generatedBy?: string | null;
  logoUrl?: string | null;
}

export async function generateYearComparisonPdf({
  organizationName,
  comparison,
  generatedBy,
  logoUrl,
}: GenerateYearComparisonPdfOptions): Promise<void> {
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

  const loadedLogo = logoUrl ? await loadLogoForPdf(logoUrl) : null;

  doc.setFillColor(30, 41, 59);
  doc.rect(0, 0, pageWidth, 62, 'F');

  let textX = marginX;
  if (loadedLogo) {
    try {
      const boxSize = 44;
      const boxY = 9;
      doc.setFillColor(255, 255, 255);
      doc.roundedRect(marginX, boxY, boxSize, boxSize, 6, 6, 'F');
      const pad = 4;
      const maxDim = boxSize - pad * 2;
      const ratio =
        loadedLogo.width > 0 && loadedLogo.height > 0 ? loadedLogo.width / loadedLogo.height : 1;
      const drawW = ratio >= 1 ? maxDim : maxDim * ratio;
      const drawH = ratio >= 1 ? maxDim / ratio : maxDim;
      doc.addImage(
        loadedLogo.dataUrl,
        loadedLogo.format,
        marginX + (boxSize - drawW) / 2,
        boxY + (boxSize - drawH) / 2,
        drawW,
        drawH,
      );
      textX = marginX + boxSize + 12;
    } catch (imgErr) {
      console.warn('No se pudo insertar el logo en el PDF comparativo:', imgErr);
    }
  }

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(
    `COMPARACIÓN PRESUPUESTARIA ${comparison.compareYear} vs ${comparison.baseYear}`,
    textX,
    26,
  );

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(
    `${organizationName} · ${comparison.periodoLabel} · Emitido el ${generatedAt}${generatedBy ? ` · Por: ${generatedBy}` : ''}`,
    textX,
    45,
  );

  const fmtPct = (v: number) => `${v.toFixed(1)}%`;
  const fmtSignedPct = (v: number | null) =>
    v === null ? '—' : `${v >= 0 ? '+' : ''}${v.toFixed(1)}%`;
  const fmtSignedPp = (v: number) => `${v >= 0 ? '+' : ''}${v.toFixed(1)} pp`;

  const head = [
    [
      'Partida / Nivel',
      `Asig. ${comparison.compareYear}`,
      `Ejec. ${comparison.compareYear}`,
      `% Ejec. ${comparison.compareYear}`,
      `Asig. ${comparison.baseYear}`,
      `Ejec. ${comparison.baseYear}`,
      `% Ejec. ${comparison.baseYear}`,
      'Var. Asig. ($)',
      'Var. Asig. (%)',
      'Δ % Ejec.',
    ],
  ];

  const body = comparison.rows.map((row) => {
    const indent = row.nivel === 1 ? '' : row.nivel === 2 ? '  ' : '    · ';
    return [
      `${indent}${row.partida.codigo} ${row.partida.nombre}`,
      formatUsd(row.compare.asignado),
      formatUsd(row.compare.ejecutado),
      fmtPct(row.compare.pctEjecucion),
      formatUsd(row.base.asignado),
      formatUsd(row.base.ejecutado),
      fmtPct(row.base.pctEjecucion),
      `${row.varAsignadoUsd >= 0 ? '+' : ''}${formatUsd(row.varAsignadoUsd)}`,
      fmtSignedPct(row.varAsignadoPct),
      fmtSignedPp(row.varEjecucionPp),
    ];
  });

  const gt = comparison.granTotal;
  const foot = [
    [
      'TOTAL GENERAL',
      formatUsd(gt.compare.asignado),
      formatUsd(gt.compare.ejecutado),
      fmtPct(gt.compare.pctEjecucion),
      formatUsd(gt.base.asignado),
      formatUsd(gt.base.ejecutado),
      fmtPct(gt.base.pctEjecucion),
      `${gt.varAsignadoUsd >= 0 ? '+' : ''}${formatUsd(gt.varAsignadoUsd)}`,
      fmtSignedPct(gt.varAsignadoPct),
      fmtSignedPp(gt.varEjecucionPp),
    ],
  ];

  autoTable(doc, {
    startY: 78,
    margin: { left: marginX, right: marginX },
    head,
    body,
    foot,
    theme: 'grid',
    styles: { fontSize: 7.5, cellPadding: 4, valign: 'middle', halign: 'right' },
    headStyles: {
      fillColor: [79, 70, 229],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      halign: 'center',
    },
    footStyles: {
      fillColor: [30, 41, 59],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
    columnStyles: { 0: { halign: 'left', cellWidth: 165 } },
    didParseCell: (hookData) => {
      if (hookData.section !== 'body') return;
      const rowObj = comparison.rows[hookData.row.index];
      if (!rowObj) return;
      if (rowObj.nivel === 1) {
        hookData.cell.styles.fillColor = [224, 231, 255];
        hookData.cell.styles.textColor = [49, 46, 129];
        hookData.cell.styles.fontStyle = 'bold';
      } else if (rowObj.nivel === 2 && rowObj.hasChildren) {
        hookData.cell.styles.fillColor = [241, 245, 249];
        hookData.cell.styles.textColor = [15, 23, 42];
        hookData.cell.styles.fontStyle = 'bold';
      }
    },
  });

  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i += 1) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(148, 163, 184);
    doc.text(
      `MATEO Ekklesia · Comparación ${comparison.compareYear} vs ${comparison.baseYear} · Página ${i} de ${totalPages}`,
      pageWidth / 2,
      doc.internal.pageSize.getHeight() - 16,
      { align: 'center' },
    );
  }

  doc.save(`Comparacion_Presupuesto_${comparison.compareYear}_vs_${comparison.baseYear}.pdf`);
}
