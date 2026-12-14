import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Edit3,
  FileDown,
  Layers,
  PieChart,
  Plus,
  RefreshCw,
  ShieldAlert,
  Sliders,
  Table2,
  TrendingUp,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import {
  ekklesiaBudgetsApi,
  type EkklesiaBudgetsModuleData,
} from '../../services/ekklesiaBudgetsApi';
import type { EkklesiaV2ActorContext } from '../../services/ekklesiaV2Api';
import type {
  AjustePresupuestoTipo,
  PartidaEkklesia,
  PartidaNivel,
  PresupuestoEstado,
  PresupuestoPartidaV2,
  ReglaSobregiroDefault,
  ReglaSobregiroPartida,
  TipoNivel1Presupuesto,
} from '../../services/ekklesiaV2Types';
import {
  buildAnnualBudgetMatrix,
  buildMultiYearBudgetComparison,
  generateAnnualBudgetSummaryPdf,
  generateYearComparisonPdf,
  getPartidaHierarchyLabel,
  isImputableBudgetNode,
  TIPO_NIVEL1_LABELS,
} from '../../utils/budgetSummaryPdf';
import { formatDateForFrontEnd, formatUsd } from '../../utils/formatters';
import {
  EKKLESIA_EXPENSE_MANAGE_ROLES,
  hasAnyRole,
  hasRole,
  rolesOrDefault,
} from '../../utils/rolePermissions';

type BudgetsTab = 'ejecucion' | 'resumen_anual' | 'comparacion' | 'partidas' | 'reglas' | 'ajustes';
type MatrixMetric = 'asignado' | 'ejecutado' | 'disponible';

const MONTH_LABELS = [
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
];

const ESTADO_BADGE: Record<PresupuestoEstado, { label: string; bg: string; color: string }> = {
  borrador: { label: 'Borrador', bg: '#fffbeb', color: '#b45309' },
  aprobado: { label: 'Aprobado', bg: '#ecfdf5', color: '#047857' },
  cerrado: { label: 'Cerrado', bg: '#f1f5f9', color: '#475569' },
};

const REGLA_LABEL: Record<ReglaSobregiroPartida, string> = {
  heredar: 'Heredar política global',
  bloquear: 'Bloquear sobregiro',
  advertir_con_firma: 'Permitir con justificación + doble firma',
};

function getSemaphoreColor(pct: number, alertThreshold: number): string {
  if (pct > 100) return '#dc2626';
  if (pct >= alertThreshold) return '#d97706';
  return '#059669';
}

export const EkklesiaBudgetsPage: React.FC<{
  navigate?: (path: string | number) => void;
}> = ({ navigate }) => {
  const { profile, activeOng } = useAuth();

  const actor: EkklesiaV2ActorContext = useMemo(
    () => ({
      userId: profile?.id ?? null,
      roles: profile?.roles ?? ['tesorero'],
      ongId: activeOng?.id ?? profile?.ong_id ?? null,
    }),
    [profile?.id, profile?.roles, profile?.ong_id, activeOng?.id],
  );

  return (
    <EkklesiaBudgetsPageContent
      navigate={navigate}
      actor={actor}
      organizationName={activeOng?.nombre ?? 'Organización Ekklesia'}
      organizationLogoUrl={activeOng?.logo_url ?? null}
      generatedBy={profile?.nombre_completo || profile?.email || null}
    />
  );
};

export const EkklesiaBudgetsPageContent: React.FC<{
  navigate?: (path: string | number) => void;
  actor?: EkklesiaV2ActorContext;
  organizationName?: string;
  organizationLogoUrl?: string | null;
  generatedBy?: string | null;
}> = ({
  navigate,
  actor,
  organizationName = 'Organización Ekklesia',
  organizationLogoUrl = null,
  generatedBy = null,
}) => {
  const actorRoles = rolesOrDefault(actor?.roles, 'tesorero');
  const actorOngId = actor?.ongId ?? 'sim-ekklesia-ong';

  const canManage = hasAnyRole(actorRoles, EKKLESIA_EXPENSE_MANAGE_ROLES);
  const canApprove = canManage || hasRole(actorRoles, 'pastor');
  const canViewAdjustments =
    canApprove || hasRole(actorRoles, 'auditor') || hasRole(actorRoles, 'auditor_iglesia');

  const [tab, setTab] = useState<BudgetsTab>('ejecucion');
  const [data, setData] = useState<EkklesiaBudgetsModuleData | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  const nowDate = new Date();
  const currentYear = nowDate.getFullYear();
  const yearOptions = useMemo(
    () => Array.from({ length: 6 }, (_, i) => currentYear - 3 + i),
    [currentYear],
  );
  const [selectedYear, setSelectedYear] = useState(currentYear);
  const [compareYear, setCompareYear] = useState(currentYear - 1);
  const [compareCorteMes, setCompareCorteMes] = useState<number>(12);
  const [periodoFilter, setPeriodoFilter] = useState<string>('anual');
  const [searchTerm, setSearchTerm] = useState('');
  const [inlineAmounts, setInlineAmounts] = useState<Record<string, string>>({});
  const [matrixMetric, setMatrixMetric] = useState<MatrixMetric>('asignado');
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(() => new Set());

  // Modal: Distribuir presupuesto anual
  const [showDistributeModal, setShowDistributeModal] = useState(false);
  const [distPartidaId, setDistPartidaId] = useState('');
  const [distAnio, setDistAnio] = useState(currentYear);
  const [distMinisterio, setDistMinisterio] = useState('');
  const [distMontoAnual, setDistMontoAnual] = useState('');
  const [distCustomMonths, setDistCustomMonths] = useState(false);
  const [distMontosMes, setDistMontosMes] = useState<string[]>(() => Array(12).fill('0'));

  // Modal: Crear / Editar Partida (Niveles 1, 2, 3)
  const [showPartidaModal, setShowPartidaModal] = useState(false);
  const [editPartidaId, setEditPartidaId] = useState<string | undefined>(undefined);
  const [parNivel, setParNivel] = useState<PartidaNivel>(2);
  const [parPadreId, setParPadreId] = useState<string>('');
  const [parTipoNivel1, setParTipoNivel1] = useState<TipoNivel1Presupuesto>('ministerio');
  const [parUnidadId, setParUnidadId] = useState<string>('');
  const [parCodigo, setParCodigo] = useState('');
  const [parNombre, setParNombre] = useState('');
  const [parDesc, setParDesc] = useState('');
  const [parCuentaId, setParCuentaId] = useState('');
  const [parRegla, setParRegla] = useState<ReglaSobregiroPartida>('heredar');
  const [parUmbral, setParUmbral] = useState('');
  const [parActiva, setParActiva] = useState(true);

  // Form: Política global de presupuesto
  const [polRegla, setPolRegla] = useState<ReglaSobregiroDefault>('advertir_con_firma');
  const [polUmbral, setPolUmbral] = useState('80');
  const [polDobleFirma, setPolDobleFirma] = useState(true);

  // Modal: Ajuste / Traspaso
  const [showAjusteModal, setShowAjusteModal] = useState(false);
  const [ajTipo, setAjTipo] = useState<AjustePresupuestoTipo>('traspaso');
  const [ajOrigenId, setAjOrigenId] = useState('');
  const [ajDestinoId, setAjDestinoId] = useState('');
  const [ajMonto, setAjMonto] = useState('');
  const [ajMotivo, setAjMotivo] = useState('');

  const showMsg = useCallback((msg: string, type: 'success' | 'error' = 'success') => {
    setFeedback({ msg, type });
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await ekklesiaBudgetsApi.getModuleData(actorOngId);
      setData(res);
      setPolRegla(res.politica_presupuesto.regla_sobregiro_default);
      setPolUmbral(String(res.politica_presupuesto.umbral_alerta_default_pct));
      setPolDobleFirma(res.politica_presupuesto.exigir_doble_firma_sobregiro);
    } catch (err) {
      showMsg(
        err instanceof Error ? err.message : 'No se pudo cargar el módulo de presupuestos.',
        'error',
      );
    } finally {
      setLoading(false);
    }
  }, [actorOngId, showMsg]);

  useEffect(() => {
    void load();
  }, [load]);

  const partidaById = useMemo(
    () => new Map((data?.partidas ?? []).map((p) => [p.id, p])),
    [data?.partidas],
  );
  const cuentaById = useMemo(
    () => new Map((data?.cuentas_gasto ?? []).map((c) => [c.id, c])),
    [data?.cuentas_gasto],
  );
  const presupuestoById = useMemo(
    () => new Map((data?.presupuestos ?? []).map((b) => [b.id, b])),
    [data?.presupuestos],
  );

  const activeTipoPeriodo: 'anual' | 'mensual' = periodoFilter === 'anual' ? 'anual' : 'mensual';
  const activePeriodoKey = periodoFilter === 'anual' ? String(selectedYear) : periodoFilter;

  const ajustesNetoByBudgetId = useMemo(() => {
    const map = new Map<string, number>();
    for (const a of data?.ajustes ?? []) {
      if (a.estado !== 'aplicado') continue;
      if ((a.tipo === 'ampliacion' || a.tipo === 'traspaso') && a.presupuesto_destino_id) {
        map.set(
          a.presupuesto_destino_id,
          (map.get(a.presupuesto_destino_id) ?? 0) + Number(a.monto_usd ?? 0),
        );
      }
      if ((a.tipo === 'reduccion' || a.tipo === 'traspaso') && a.presupuesto_origen_id) {
        map.set(
          a.presupuesto_origen_id,
          (map.get(a.presupuesto_origen_id) ?? 0) - Number(a.monto_usd ?? 0),
        );
      }
    }
    return map;
  }, [data?.ajustes]);

  const toggleCollapse = (id: string) => {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const isHiddenByCollapsedAncestor = useCallback(
    (partida: { padre_id?: string | null }) => {
      let parentId = partida.padre_id ?? null;
      let guard = 0;
      while (parentId && guard < 4) {
        if (collapsedIds.has(parentId)) return true;
        parentId = partidaById.get(parentId)?.padre_id ?? null;
        guard += 1;
      }
      return false;
    },
    [collapsedIds, partidaById],
  );

  const leafPartidas = useMemo(() => {
    const all = (data?.partidas ?? []).filter((p) => p.activa);
    return all.filter((p) => isImputableBudgetNode(p, all));
  }, [data?.partidas]);

  const masterPartidaRows = useMemo(() => {
    const active = (data?.partidas ?? []).filter((p) => p.activa);
    const budgets = data?.presupuestos ?? [];
    const term = searchTerm.trim().toLowerCase();

    const sortNodes = (list: PartidaEkklesia[]) =>
      [...list].sort((a, b) => {
        const diff = Number(a.orden ?? 0) - Number(b.orden ?? 0);
        return diff !== 0 ? diff : a.codigo.localeCompare(b.codigo);
      });

    interface MasterRow {
      partida: PartidaEkklesia;
      nivel: PartidaNivel;
      isLeaf: boolean;
      hasChildren: boolean;
      budget: PresupuestoPartidaV2 | null;
      asignadoOriginal: number;
      netoAjustes: number;
      asignadoVigente: number;
      comprometido: number;
      ejecutado: number;
      totalEjecutado: number;
      disponible: number;
      sobregiro: number;
    }

    const buildLeafMetric = (partida: PartidaEkklesia): MasterRow => {
      const matchingBudgets = budgets.filter(
        (b) =>
          b.partida_id === partida.id &&
          b.tipo_periodo === activeTipoPeriodo &&
          b.periodo === activePeriodoKey,
      );
      const primary: PresupuestoPartidaV2 | null =
        matchingBudgets.find((b) => !b.ministerio_o_fondo) ?? matchingBudgets[0] ?? null;
      const asignadoVigente = matchingBudgets.reduce(
        (s, b) => s + Number(b.monto_asignado ?? 0),
        0,
      );
      const comprometido = matchingBudgets.reduce(
        (s, b) => s + Number(b.monto_comprometido ?? 0),
        0,
      );
      const ejecutado = matchingBudgets.reduce((s, b) => s + Number(b.monto_ejecutado ?? 0), 0);
      const netoAjustes = matchingBudgets.reduce(
        (s, b) => s + (ajustesNetoByBudgetId.get(b.id) ?? 0),
        0,
      );
      const asignadoOriginal = Math.max(0, asignadoVigente - netoAjustes);
      const totalEjecutado = ejecutado + comprometido;
      const disponible = asignadoVigente - totalEjecutado;
      const sobregiro = disponible < 0 ? Math.abs(disponible) : 0;

      return {
        partida,
        nivel: (partida.nivel ?? 2) as PartidaNivel,
        isLeaf: true,
        hasChildren: false,
        budget: primary,
        asignadoOriginal,
        netoAjustes,
        asignadoVigente,
        comprometido,
        ejecutado,
        totalEjecutado,
        disponible,
        sobregiro,
      };
    };

    const buildParentMetric = (
      partida: PartidaEkklesia,
      nivel: 1 | 2,
      children: MasterRow[],
    ): MasterRow => {
      const asignadoOriginal = children.reduce((s, c) => s + c.asignadoOriginal, 0);
      const netoAjustes = children.reduce((s, c) => s + c.netoAjustes, 0);
      const asignadoVigente = children.reduce((s, c) => s + c.asignadoVigente, 0);
      const comprometido = children.reduce((s, c) => s + c.comprometido, 0);
      const ejecutado = children.reduce((s, c) => s + c.ejecutado, 0);
      const totalEjecutado = ejecutado + comprometido;
      const disponible = asignadoVigente - totalEjecutado;
      const sobregiro = disponible < 0 ? Math.abs(disponible) : 0;

      return {
        partida,
        nivel,
        isLeaf: false,
        hasChildren: children.length > 0,
        budget: null,
        asignadoOriginal,
        netoAjustes,
        asignadoVigente,
        comprometido,
        ejecutado,
        totalEjecutado,
        disponible,
        sobregiro,
      };
    };

    const l1Nodes = sortNodes(active.filter((p) => (p.nivel ?? 2) === 1));
    const l2Nodes = sortNodes(active.filter((p) => (p.nivel ?? 2) === 2));
    const l3Nodes = sortNodes(active.filter((p) => (p.nivel ?? 2) === 3));

    const ordered: MasterRow[] = [];
    const visitedL2 = new Set<string>();

    const buildL2Branch = (l2: PartidaEkklesia): { row: MasterRow; l3Rows: MasterRow[] } => {
      visitedL2.add(l2.id);
      const childrenL3 = l3Nodes.filter((p) => p.padre_id === l2.id);
      if (childrenL3.length === 0) {
        return { row: buildLeafMetric(l2), l3Rows: [] };
      }
      const l3Rows = childrenL3.map((l3) => buildLeafMetric(l3));
      return { row: buildParentMetric(l2, 2, l3Rows), l3Rows };
    };

    for (const l1 of l1Nodes) {
      const l2Branches = l2Nodes.filter((p) => p.padre_id === l1.id).map(buildL2Branch);
      const l1Row = buildParentMetric(
        l1,
        1,
        l2Branches.map((b) => b.row),
      );
      ordered.push(l1Row);
      for (const br of l2Branches) {
        ordered.push(br.row);
        ordered.push(...br.l3Rows);
      }
    }

    for (const l2 of l2Nodes) {
      if (visitedL2.has(l2.id)) continue;
      const br = buildL2Branch(l2);
      ordered.push(br.row);
      ordered.push(...br.l3Rows);
    }

    if (!term) return ordered;
    return ordered.filter((row) => {
      const cuenta = row.partida.cuenta_gasto_id
        ? cuentaById.get(row.partida.cuenta_gasto_id)
        : null;
      const text =
        `${row.partida.codigo} ${row.partida.nombre} ${cuenta?.codigo ?? ''} ${cuenta?.nombre ?? ''}`.toLowerCase();
      return text.includes(term);
    });
  }, [
    data?.partidas,
    data?.presupuestos,
    activeTipoPeriodo,
    activePeriodoKey,
    ajustesNetoByBudgetId,
    searchTerm,
    cuentaById,
  ]);

  const draftBudgetIds = useMemo(
    () =>
      masterPartidaRows
        .filter((r) => r.isLeaf && r.budget && (r.budget.estado ?? 'borrador') === 'borrador')
        .map((r) => r.budget!.id),
    [masterPartidaRows],
  );

  const kpis = useMemo(() => {
    const leaves = masterPartidaRows.filter((r) => r.isLeaf);
    const asignadoOriginal = leaves.reduce((s, r) => s + r.asignadoOriginal, 0);
    const asignado = leaves.reduce((s, r) => s + r.asignadoVigente, 0);
    const comprometido = leaves.reduce((s, r) => s + r.comprometido, 0);
    const ejecutado = leaves.reduce((s, r) => s + r.ejecutado, 0);
    const disponible = leaves.reduce((s, r) => s + r.disponible, 0);
    const sobregiroTotal = leaves.reduce((s, r) => s + r.sobregiro, 0);
    const partidasEnSobregiro = leaves.filter((r) => r.sobregiro > 0).length;
    return {
      asignadoOriginal,
      asignado,
      comprometido,
      ejecutado,
      disponible,
      sobregiroTotal,
      partidasEnSobregiro,
    };
  }, [masterPartidaRows]);

  const annualMatrix = useMemo(
    () => buildAnnualBudgetMatrix(data?.partidas ?? [], data?.presupuestos ?? [], selectedYear),
    [data?.partidas, data?.presupuestos, selectedYear],
  );

  const yearComparison = useMemo(
    () =>
      buildMultiYearBudgetComparison(
        data?.partidas ?? [],
        data?.presupuestos ?? [],
        compareYear,
        selectedYear,
        compareCorteMes,
      ),
    [data?.partidas, data?.presupuestos, compareYear, selectedYear, compareCorteMes],
  );

  const handleExportComparisonPdf = async () => {
    setBusy(true);
    try {
      await generateYearComparisonPdf({
        organizationName,
        comparison: yearComparison,
        generatedBy,
        logoUrl: organizationLogoUrl,
      });
      showMsg(
        `PDF Comparacion_Presupuesto_${compareYear}_vs_${selectedYear}.pdf generado correctamente.`,
      );
    } catch (err) {
      showMsg(
        err instanceof Error ? err.message : 'No se pudo generar el PDF comparativo.',
        'error',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleExportPdf = async () => {
    setBusy(true);
    try {
      await generateAnnualBudgetSummaryPdf({
        organizationName,
        summary: annualMatrix,
        generatedBy,
        logoUrl: organizationLogoUrl,
      });
      showMsg(`PDF Resumen_Presupuesto_${selectedYear}.pdf generado correctamente.`);
    } catch (err) {
      showMsg(
        err instanceof Error ? err.message : 'No se pudo generar el PDF del presupuesto.',
        'error',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleSaveInlineMonto = async (partidaId: string, rawVal: string) => {
    const parsed = Number(rawVal);
    if (!Number.isFinite(parsed) || parsed < 0) {
      showMsg('Ingrese un monto válido mayor o igual a cero.', 'error');
      return;
    }
    setBusy(true);
    try {
      await ekklesiaBudgetsApi.savePartidaPeriodoMonto(actorOngId, {
        partida_id: partidaId,
        tipo_periodo: activeTipoPeriodo,
        periodo: activePeriodoKey,
        ministerio_o_fondo: '',
        monto_asignado: parsed,
      });
      showMsg(`Monto asignado guardado para ${activePeriodoKey}.`);
      await load();
    } catch (err) {
      showMsg(
        err instanceof Error ? err.message : 'No se pudo guardar el monto asignado.',
        'error',
      );
    } finally {
      setBusy(false);
    }
  };

  const openCoverOverdraftModal = (
    tipo: 'traspaso' | 'ampliacion',
    budgetId: string,
    partidaLabel: string,
    amount: number,
  ) => {
    setAjTipo(tipo);
    setAjOrigenId('');
    setAjDestinoId(budgetId);
    setAjMonto(amount > 0 ? amount.toFixed(2) : '');
    setAjMotivo(
      amount > 0
        ? `Cobertura de sobregiro en ${partidaLabel} (${activePeriodoKey})`
        : `Ajuste presupuestario en ${partidaLabel} (${activePeriodoKey})`,
    );
    setShowAjusteModal(true);
  };

  const openNewPartida = (nivel: PartidaNivel = 2, padreId: string = '') => {
    const parent = padreId ? partidaById.get(padreId) : undefined;
    const defaultL1 =
      (data?.partidas ?? []).find((p) => (p.nivel ?? 2) === 1 && p.activa)?.id ?? '';
    setEditPartidaId(undefined);
    setParNivel(nivel);
    setParPadreId(nivel === 1 ? '' : padreId || (nivel === 2 ? defaultL1 : ''));
    setParTipoNivel1('ministerio');
    setParUnidadId('');
    setParCodigo('');
    setParNombre('');
    setParDesc('');
    setParCuentaId(
      nivel === 1 ? '' : (parent?.cuenta_gasto_id ?? data?.cuentas_gasto[0]?.id ?? ''),
    );
    setParRegla('heredar');
    setParUmbral('');
    setParActiva(true);
    setShowPartidaModal(true);
  };

  const openEditPartida = (p: PartidaEkklesia) => {
    const nivel = (p.nivel ?? 2) as PartidaNivel;
    setEditPartidaId(p.id);
    setParNivel(nivel);
    setParPadreId(p.padre_id ?? '');
    setParTipoNivel1(p.tipo_nivel1 ?? 'departamento');
    setParUnidadId(p.unidad_id ?? '');
    setParCodigo(p.codigo);
    setParNombre(p.nombre);
    setParDesc(p.descripcion ?? '');
    setParCuentaId(p.cuenta_gasto_id || (nivel === 1 ? '' : data?.cuentas_gasto[0]?.id || ''));
    setParRegla(p.regla_sobregiro ?? 'heredar');
    setParUmbral(p.umbral_alerta_pct != null ? String(p.umbral_alerta_pct) : '');
    setParActiva(p.activa);
    setShowPartidaModal(true);
  };

  const handleSavePartida = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await ekklesiaBudgetsApi.upsertPartida(actorOngId, {
        id: editPartidaId,
        codigo: parCodigo,
        nombre: parNombre,
        descripcion: parDesc || null,
        nivel: parNivel,
        padre_id: parNivel === 1 ? null : parPadreId || null,
        tipo_nivel1: parNivel === 1 ? parTipoNivel1 : null,
        unidad_id: parNivel === 1 ? parUnidadId || null : null,
        cuenta_gasto_id: parNivel === 1 ? null : parCuentaId || null,
        regla_sobregiro: parRegla,
        umbral_alerta_pct: parUmbral.trim() ? Number(parUmbral) : null,
        activa: parActiva,
      });
      setShowPartidaModal(false);
      showMsg('Estructura presupuestaria guardada correctamente.');
      await load();
    } catch (err) {
      showMsg(err instanceof Error ? err.message : 'Error guardando partida.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const openDistribute = () => {
    setDistPartidaId(leafPartidas[0]?.id ?? '');
    setDistAnio(selectedYear);
    setDistMinisterio('');
    setDistMontoAnual('');
    setDistCustomMonths(false);
    setDistMontosMes(Array(12).fill('0'));
    setShowDistributeModal(true);
  };

  const handleDistribute = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const montosMensuales = distCustomMonths
        ? distMontosMes.map((v) => Math.max(0, Number(v) || 0))
        : null;
      const montoAnual = distCustomMonths
        ? (montosMensuales ?? []).reduce((s, n) => s + n, 0)
        : Number(distMontoAnual);
      await ekklesiaBudgetsApi.distribuirPresupuestoAnual(
        {
          partida_id: distPartidaId,
          anio: distAnio,
          ministerio_o_fondo: distMinisterio,
          monto_anual: montoAnual,
          montos_mensuales: montosMensuales,
        },
        actorOngId,
      );
      setShowDistributeModal(false);
      showMsg(`Presupuesto anual ${distAnio} distribuido en los 12 meses.`);
      await load();
    } catch (err) {
      showMsg(err instanceof Error ? err.message : 'Error distribuyendo presupuesto.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleApproveBudgets = async (ids: string[]) => {
    if (ids.length === 0) return;
    setBusy(true);
    try {
      const res = await ekklesiaBudgetsApi.aprobarPresupuestos(ids, actorOngId);
      showMsg(`Se aprobaron ${res.aprobados} asignación(es) presupuestaria(s).`);
      await load();
    } catch (err) {
      showMsg(err instanceof Error ? err.message : 'Error aprobando presupuestos.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleSavePolitica = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await ekklesiaBudgetsApi.savePoliticaPresupuesto(actorOngId, {
        regla_sobregiro_default: polRegla,
        umbral_alerta_default_pct: Number(polUmbral),
        exigir_doble_firma_sobregiro: polDobleFirma,
      });
      showMsg('Política presupuestaria actualizada.');
      await load();
    } catch (err) {
      showMsg(err instanceof Error ? err.message : 'Error guardando política.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleRegistrarAjuste = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await ekklesiaBudgetsApi.registrarAjuste(
        {
          tipo: ajTipo,
          presupuesto_origen_id: ajTipo === 'ampliacion' ? null : ajOrigenId || null,
          presupuesto_destino_id: ajTipo === 'reduccion' ? null : ajDestinoId || null,
          monto_usd: Number(ajMonto),
          motivo: ajMotivo,
        },
        actorOngId,
      );
      setShowAjusteModal(false);
      setAjMonto('');
      setAjMotivo('');
      showMsg('Ajuste presupuestario aplicado y registrado en el historial.');
      await load();
    } catch (err) {
      showMsg(err instanceof Error ? err.message : 'Error registrando ajuste.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const formatBudgetLabel = (id: string | null) => {
    if (!id) return '—';
    const b = presupuestoById.get(id);
    if (!b) return id.slice(0, 8);
    const p = partidaById.get(b.partida_id);
    return `${p?.codigo ?? 'P'} ${p?.nombre ?? ''} (${b.periodo})`;
  };

  return (
    <div style={{ display: 'grid', gap: '1.25rem' }}>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '0.75rem',
        }}
      >
        <div>
          <h1
            style={{
              fontSize: '1.5rem',
              fontWeight: 800,
              color: '#0f172a',
              display: 'flex',
              alignItems: 'center',
              gap: '0.5rem',
              margin: 0,
            }}
          >
            <PieChart size={24} color="#4f46e5" /> Módulo de Presupuestos
          </h1>
          <p style={{ margin: '0.25rem 0 0', fontSize: '0.88rem', color: '#64748b' }}>
            Partidas presupuestarias, montos autorizados anuales/mensuales, reglas de sobregiro y
            vinculación contable (5.x).
          </p>
        </div>
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading || busy}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.4rem',
              padding: '0.5rem 0.9rem',
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--border-color)',
              background: '#ffffff',
              color: '#334155',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <RefreshCw size={15} /> Actualizar
          </button>
          <button
            type="button"
            onClick={() => void handleExportPdf()}
            disabled={loading || annualMatrix.rows.length === 0}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.4rem',
              padding: '0.5rem 0.9rem',
              borderRadius: 'var(--radius-md)',
              border: '1px solid #4f46e5',
              background: '#ffffff',
              color: '#4f46e5',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            <FileDown size={15} /> Imprimir PDF
          </button>
          {canManage && (
            <button
              type="button"
              onClick={openDistribute}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.4rem',
                padding: '0.5rem 0.95rem',
                borderRadius: 'var(--radius-md)',
                border: 'none',
                background: '#4f46e5',
                color: '#ffffff',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              <Plus size={15} /> Distribuir presupuesto anual
            </button>
          )}
        </div>
      </div>

      {feedback && (
        <div
          role="alert"
          style={{
            padding: '0.75rem 1rem',
            borderRadius: 'var(--radius-md)',
            background: feedback.type === 'error' ? '#fef2f2' : '#ecfdf5',
            border: `1px solid ${feedback.type === 'error' ? '#fecaca' : '#a7f3d0'}`,
            color: feedback.type === 'error' ? '#991b1b' : '#065f46',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            fontSize: '0.88rem',
            fontWeight: 600,
          }}
        >
          <span>{feedback.msg}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label="Cerrar aviso"
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'inherit' }}
          >
            <X size={15} />
          </button>
        </div>
      )}

      {/* Navigation Tabs */}
      <div
        role="tablist"
        aria-label="Secciones de presupuesto"
        style={{
          display: 'flex',
          gap: '0.5rem',
          borderBottom: '1px solid var(--border-color)',
          paddingBottom: '0.5rem',
          flexWrap: 'wrap',
        }}
      >
        {[
          { id: 'ejecucion' as const, label: 'Presupuesto Anual y Ejecución', icon: PieChart },
          { id: 'resumen_anual' as const, label: 'Resumen Anual por Mes', icon: Table2 },
          { id: 'comparacion' as const, label: 'Comparación entre Años', icon: TrendingUp },
          { id: 'partidas' as const, label: 'Partidas y Vínculo Contable', icon: Layers },
          { id: 'reglas' as const, label: 'Reglas y Sobregiro', icon: Sliders },
          ...(canViewAdjustments
            ? [{ id: 'ajustes' as const, label: 'Ajustes y Traspasos', icon: ArrowRightLeft }]
            : []),
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(item.id)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.45rem',
                padding: '0.5rem 0.9rem',
                borderRadius: 'var(--radius-md)',
                border: active ? '1px solid #4f46e5' : '1px solid transparent',
                background: active ? '#eef2ff' : 'transparent',
                color: active ? '#3730a3' : '#475569',
                fontWeight: active ? 700 : 600,
                fontSize: '0.86rem',
                cursor: 'pointer',
              }}
            >
              <Icon size={15} /> {item.label}
            </button>
          );
        })}
      </div>

      {loading ? (
        <div
          style={{
            padding: '2rem',
            textAlign: 'center',
            color: '#64748b',
            background: '#ffffff',
            borderRadius: 'var(--radius-lg)',
            border: '1px solid var(--border-color)',
          }}
        >
          Cargando información presupuestaria...
        </div>
      ) : (
        <>
          {/* TAB 1: EJECUCIÓN Y MONTOS AUTORIZADOS */}
          {tab === 'ejecucion' && (
            <div style={{ display: 'grid', gap: '1rem' }}>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))',
                  gap: '0.85rem',
                }}
              >
                {[
                  { label: 'Autorizado', value: kpis.asignado, color: '#0f172a' },
                  { label: 'Comprometido', value: kpis.comprometido, color: '#b45309' },
                  { label: 'Ejecutado', value: kpis.ejecutado, color: '#4f46e5' },
                  {
                    label: 'Disponible',
                    value: kpis.disponible,
                    color: kpis.disponible < 0 ? '#dc2626' : '#059669',
                  },
                ].map((k) => (
                  <div
                    key={k.label}
                    style={{
                      background: '#ffffff',
                      border: '1px solid var(--border-color)',
                      borderRadius: 'var(--radius-lg)',
                      padding: '1rem',
                    }}
                  >
                    <div style={{ fontSize: '0.78rem', color: '#64748b', fontWeight: 600 }}>
                      {k.label}
                    </div>
                    <div
                      className="font-numeric"
                      style={{
                        fontSize: '1.35rem',
                        fontWeight: 800,
                        color: k.color,
                        marginTop: '0.25rem',
                      }}
                    >
                      {formatUsd(k.value)}
                    </div>
                  </div>
                ))}
              </div>

              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '0.75rem',
                  flexWrap: 'wrap',
                  background: '#ffffff',
                  padding: '0.85rem 1rem',
                  borderRadius: 'var(--radius-lg)',
                  border: '1px solid var(--border-color)',
                }}
              >
                <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
                  <select
                    aria-label="Año presupuestario"
                    value={selectedYear}
                    onChange={(e) => {
                      setSelectedYear(Number(e.target.value));
                      setPeriodoFilter('todos');
                    }}
                    style={{
                      padding: '0.45rem 0.65rem',
                      borderRadius: 'var(--radius-sm)',
                      border: '1px solid var(--border-color)',
                      fontWeight: 600,
                    }}
                  >
                    {yearOptions.map((yr) => (
                      <option key={yr} value={yr}>
                        Año {yr}
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label="Filtrar período"
                    value={periodoFilter}
                    onChange={(e) => setPeriodoFilter(e.target.value)}
                    style={{
                      padding: '0.45rem 0.65rem',
                      borderRadius: 'var(--radius-sm)',
                      border: '1px solid var(--border-color)',
                    }}
                  >
                    <option value="todos">Todos los períodos ({selectedYear})</option>
                    <option value="anual">Solo bolsas anuales</option>
                    {MONTH_LABELS.map((m, idx) => {
                      const key = `${selectedYear}-${String(idx + 1).padStart(2, '0')}`;
                      return (
                        <option key={key} value={key}>
                          {m} {selectedYear} ({key})
                        </option>
                      );
                    })}
                  </select>

                  <input
                    type="search"
                    placeholder="Buscar partida o ministerio..."
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    style={{
                      padding: '0.45rem 0.75rem',
                      borderRadius: 'var(--radius-sm)',
                      border: '1px solid var(--border-color)',
                      minWidth: '210px',
                    }}
                  />
                </div>

                {canApprove && draftBudgetIds.length > 0 && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleApproveBudgets(draftBudgetIds)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.4rem',
                      padding: '0.45rem 0.85rem',
                      borderRadius: 'var(--radius-md)',
                      border: 'none',
                      background: '#059669',
                      color: '#ffffff',
                      fontWeight: 700,
                      fontSize: '0.84rem',
                      cursor: 'pointer',
                    }}
                  >
                    <CheckCircle2 size={15} /> Aprobar borradores ({draftBudgetIds.length})
                  </button>
                )}
              </div>

              <div
                style={{
                  background: '#ffffff',
                  border: '1px solid var(--border-color)',
                  borderRadius: 'var(--radius-lg)',
                  overflowX: 'auto',
                }}
              >
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem' }}>
                  <thead>
                    <tr
                      style={{
                        textAlign: 'left',
                        borderBottom: '1px solid var(--border-color)',
                        color: '#64748b',
                        background: '#f8fafc',
                      }}
                    >
                      <th style={{ padding: '0.65rem' }}>Partida / Cuenta 5.x</th>
                      <th style={{ padding: '0.65rem' }}>Estado</th>
                      <th style={{ padding: '0.65rem', textAlign: 'right' }}>Asignado Original</th>
                      <th style={{ padding: '0.65rem', textAlign: 'right' }}>
                        Ejecutado a la Fecha
                      </th>
                      <th style={{ padding: '0.65rem', textAlign: 'right' }}>
                        Disponible / Sobregiro
                      </th>
                      <th style={{ padding: '0.65rem', minWidth: '125px' }}>Uso</th>
                      {canManage && (
                        <th style={{ padding: '0.65rem', minWidth: '220px' }}>
                          Asignar Monto ({activePeriodoKey}) / Cobertura
                        </th>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {masterPartidaRows.length === 0 ? (
                      <tr>
                        <td
                          colSpan={canManage ? 7 : 6}
                          style={{ padding: '2rem', textAlign: 'center', color: '#64748b' }}
                        >
                          No hay partidas presupuestarias activas. Crea una en la pestaña{' '}
                          <strong>Partidas y Vínculo Contable</strong>.
                        </td>
                      </tr>
                    ) : (
                      masterPartidaRows.map((row) => {
                        const { partida, budget, nivel, isLeaf, hasChildren } = row;
                        if (isHiddenByCollapsedAncestor(partida)) return null;
                        const isCollapsed = collapsedIds.has(partida.id);
                        const cuenta = partida.cuenta_gasto_id
                          ? cuentaById.get(partida.cuenta_gasto_id)
                          : null;
                        const estado: PresupuestoEstado | null = budget
                          ? (budget.estado ?? 'borrador')
                          : null;
                        const badge = !isLeaf
                          ? {
                              label: nivel === 1 ? 'Subtotal N1' : 'Subtotal N2',
                              bg: nivel === 1 ? '#e0e7ff' : '#e2e8f0',
                              color: nivel === 1 ? '#312e81' : '#334155',
                            }
                          : estado
                            ? ESTADO_BADGE[estado]
                            : { label: 'Sin asignar', bg: '#f1f5f9', color: '#64748b' };
                        const pct =
                          row.asignadoVigente > 0
                            ? (row.totalEjecutado / row.asignadoVigente) * 100
                            : row.totalEjecutado > 0
                              ? 101
                              : 0;
                        const umbral =
                          partida.umbral_alerta_pct ??
                          data?.politica_presupuesto.umbral_alerta_default_pct ??
                          80;
                        const barColor = getSemaphoreColor(pct, umbral);
                        const rowKey = `${partida.id}::${activePeriodoKey}`;
                        const inputVal =
                          inlineAmounts[rowKey] ?? (budget ? String(budget.monto_asignado) : '');
                        const rowBg =
                          nivel === 1
                            ? '#eef2ff'
                            : !isLeaf
                              ? '#f8fafc'
                              : row.sobregiro > 0
                                ? '#fef2f2'
                                : undefined;
                        const indentPx = nivel === 1 ? 0 : nivel === 2 ? 18 : 38;

                        return (
                          <tr
                            key={partida.id}
                            style={{
                              borderBottom: '1px solid #f1f5f9',
                              background: rowBg,
                            }}
                          >
                            <td style={{ padding: '0.65rem', paddingLeft: `${10 + indentPx}px` }}>
                              <div
                                style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}
                              >
                                {!isLeaf && (hasChildren || nivel === 1) && (
                                  <button
                                    type="button"
                                    aria-label={
                                      isCollapsed
                                        ? `Expandir ${partida.nombre}`
                                        : `Colapsar ${partida.nombre}`
                                    }
                                    onClick={() => toggleCollapse(partida.id)}
                                    style={{
                                      background: 'none',
                                      border: 'none',
                                      padding: 0,
                                      cursor: 'pointer',
                                      color: '#475569',
                                      display: 'inline-flex',
                                    }}
                                  >
                                    {isCollapsed ? (
                                      <ChevronRight size={15} />
                                    ) : (
                                      <ChevronDown size={15} />
                                    )}
                                  </button>
                                )}
                                <div>
                                  <div
                                    style={{
                                      fontWeight: nivel === 1 ? 800 : !isLeaf ? 700 : 600,
                                      color: nivel === 1 ? '#312e81' : '#0f172a',
                                    }}
                                  >
                                    {partida.codigo} — {partida.nombre}
                                    {nivel === 1 && partida.tipo_nivel1 && (
                                      <span
                                        style={{
                                          marginLeft: '0.45rem',
                                          fontSize: '0.7rem',
                                          fontWeight: 700,
                                          padding: '0.1rem 0.45rem',
                                          borderRadius: '999px',
                                          background: '#ffffff',
                                          color: '#4338ca',
                                          border: '1px solid #c7d2fe',
                                        }}
                                      >
                                        {TIPO_NIVEL1_LABELS[partida.tipo_nivel1] ??
                                          partida.tipo_nivel1}
                                      </span>
                                    )}
                                  </div>
                                  {nivel > 1 && (
                                    <div style={{ fontSize: '0.76rem', color: '#64748b' }}>
                                      {cuenta
                                        ? `${cuenta.codigo} ${cuenta.nombre}`
                                        : 'Sin cuenta 5.x'}
                                    </div>
                                  )}
                                </div>
                              </div>
                            </td>
                            <td style={{ padding: '0.65rem' }}>
                              <span
                                style={{
                                  display: 'inline-block',
                                  padding: '0.18rem 0.5rem',
                                  borderRadius: '999px',
                                  fontSize: '0.74rem',
                                  fontWeight: 700,
                                  background: badge.bg,
                                  color: badge.color,
                                }}
                              >
                                {badge.label}
                              </span>
                            </td>
                            <td
                              className="font-numeric"
                              style={{ padding: '0.65rem', textAlign: 'right' }}
                            >
                              <div style={{ fontWeight: 700, color: '#0f172a' }}>
                                {formatUsd(row.asignadoOriginal)}
                              </div>
                              {row.netoAjustes !== 0 && (
                                <div
                                  style={{
                                    fontSize: '0.72rem',
                                    color: row.netoAjustes > 0 ? '#047857' : '#b45309',
                                  }}
                                >
                                  {row.netoAjustes > 0 ? '+' : ''}
                                  {formatUsd(row.netoAjustes)} ajustes · Vig:{' '}
                                  {formatUsd(row.asignadoVigente)}
                                </div>
                              )}
                            </td>
                            <td
                              className="font-numeric"
                              style={{ padding: '0.65rem', textAlign: 'right' }}
                            >
                              <div style={{ fontWeight: 700, color: '#4f46e5' }}>
                                {formatUsd(row.totalEjecutado)}
                              </div>
                              {row.comprometido > 0 && (
                                <div style={{ fontSize: '0.72rem', color: '#b45309' }}>
                                  Comprometido: {formatUsd(row.comprometido)}
                                </div>
                              )}
                            </td>
                            <td
                              className="font-numeric"
                              style={{ padding: '0.65rem', textAlign: 'right' }}
                            >
                              {row.sobregiro > 0 ? (
                                <span
                                  style={{
                                    display: 'inline-block',
                                    padding: '0.2rem 0.55rem',
                                    borderRadius: '999px',
                                    background: '#fee2e2',
                                    color: '#b91c1c',
                                    fontWeight: 800,
                                    fontSize: '0.78rem',
                                  }}
                                >
                                  Sobregiro: -{formatUsd(row.sobregiro)}
                                </span>
                              ) : (
                                <span style={{ fontWeight: 700, color: '#047857' }}>
                                  {formatUsd(row.disponible)}
                                </span>
                              )}
                            </td>
                            <td style={{ padding: '0.65rem' }}>
                              <div
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: '0.4rem',
                                }}
                              >
                                <div
                                  style={{
                                    flex: 1,
                                    height: '8px',
                                    background: '#e2e8f0',
                                    borderRadius: '999px',
                                    overflow: 'hidden',
                                  }}
                                >
                                  <div
                                    style={{
                                      width: `${Math.min(100, Math.max(0, pct))}%`,
                                      height: '100%',
                                      background: barColor,
                                    }}
                                  />
                                </div>
                                <span
                                  className="font-numeric"
                                  style={{ fontSize: '0.76rem', fontWeight: 700, color: barColor }}
                                >
                                  {pct > 999 ? '>999%' : `${pct.toFixed(0)}%`}
                                </span>
                              </div>
                            </td>
                            {canManage && (
                              <td style={{ padding: '0.65rem' }}>
                                {!isLeaf ? (
                                  <span
                                    style={{
                                      fontSize: '0.76rem',
                                      color: '#64748b',
                                      fontStyle: 'italic',
                                    }}
                                  >
                                    Subtotal automático
                                  </span>
                                ) : (
                                  <div
                                    style={{
                                      display: 'flex',
                                      alignItems: 'center',
                                      gap: '0.35rem',
                                      flexWrap: 'wrap',
                                    }}
                                  >
                                    <input
                                      type="number"
                                      step="0.01"
                                      min="0"
                                      placeholder="0.00"
                                      aria-label={`Asignar monto ${partida.nombre}`}
                                      className="font-numeric"
                                      value={inputVal}
                                      onChange={(e) =>
                                        setInlineAmounts((prev) => ({
                                          ...prev,
                                          [rowKey]: e.target.value,
                                        }))
                                      }
                                      style={{
                                        width: '96px',
                                        padding: '0.32rem 0.45rem',
                                        borderRadius: 'var(--radius-sm)',
                                        border: '1px solid var(--border-color)',
                                        background: '#ffffff',
                                      }}
                                    />
                                    <button
                                      type="button"
                                      disabled={busy}
                                      onClick={() =>
                                        void handleSaveInlineMonto(partida.id, inputVal)
                                      }
                                      style={{
                                        padding: '0.32rem 0.6rem',
                                        borderRadius: 'var(--radius-sm)',
                                        border: '1px solid #4f46e5',
                                        background: '#ffffff',
                                        color: '#4f46e5',
                                        fontWeight: 700,
                                        fontSize: '0.78rem',
                                        cursor: 'pointer',
                                      }}
                                    >
                                      Guardar
                                    </button>
                                    {budget && row.sobregiro > 0 && (
                                      <>
                                        <button
                                          type="button"
                                          disabled={busy}
                                          onClick={() =>
                                            openCoverOverdraftModal(
                                              'traspaso',
                                              budget.id,
                                              `${partida.codigo} ${partida.nombre}`,
                                              row.sobregiro,
                                            )
                                          }
                                          style={{
                                            padding: '0.3rem 0.55rem',
                                            borderRadius: 'var(--radius-sm)',
                                            border: 'none',
                                            background: '#dc2626',
                                            color: '#ffffff',
                                            fontWeight: 700,
                                            fontSize: '0.75rem',
                                            cursor: 'pointer',
                                          }}
                                        >
                                          Cubrir con traspaso
                                        </button>
                                        <button
                                          type="button"
                                          disabled={busy}
                                          onClick={() =>
                                            openCoverOverdraftModal(
                                              'ampliacion',
                                              budget.id,
                                              `${partida.codigo} ${partida.nombre}`,
                                              row.sobregiro,
                                            )
                                          }
                                          style={{
                                            padding: '0.3rem 0.55rem',
                                            borderRadius: 'var(--radius-sm)',
                                            border: '1px solid #dc2626',
                                            background: '#ffffff',
                                            color: '#b91c1c',
                                            fontWeight: 700,
                                            fontSize: '0.75rem',
                                            cursor: 'pointer',
                                          }}
                                        >
                                          Ampliar
                                        </button>
                                      </>
                                    )}
                                  </div>
                                )}
                              </td>
                            )}
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB: RESUMEN ANUAL POR MES (CONSULTA EN PANTALLA + PDF) */}
          {tab === 'resumen_anual' && (
            <div style={{ display: 'grid', gap: '1rem' }}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '0.75rem',
                  background: '#ffffff',
                  padding: '0.85rem 1rem',
                  borderRadius: 'var(--radius-lg)',
                  border: '1px solid var(--border-color)',
                }}
              >
                <div
                  style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap', alignItems: 'center' }}
                >
                  <select
                    aria-label="Año del resumen mensual"
                    value={selectedYear}
                    onChange={(e) => setSelectedYear(Number(e.target.value))}
                    style={{
                      padding: '0.45rem 0.65rem',
                      borderRadius: 'var(--radius-sm)',
                      border: '1px solid var(--border-color)',
                      fontWeight: 700,
                    }}
                  >
                    {yearOptions.map((yr) => (
                      <option key={yr} value={yr}>
                        Año {yr}
                      </option>
                    ))}
                  </select>

                  <div
                    role="group"
                    aria-label="Métrica mensual"
                    style={{ display: 'inline-flex', gap: '0.3rem' }}
                  >
                    {(
                      [
                        { id: 'asignado', label: 'Asignado por mes' },
                        { id: 'ejecutado', label: 'Ejecutado por mes' },
                        { id: 'disponible', label: 'Disponible por mes' },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setMatrixMetric(m.id)}
                        style={{
                          padding: '0.4rem 0.7rem',
                          borderRadius: 'var(--radius-sm)',
                          border:
                            matrixMetric === m.id
                              ? '1px solid #4f46e5'
                              : '1px solid var(--border-color)',
                          background: matrixMetric === m.id ? '#eef2ff' : '#ffffff',
                          color: matrixMetric === m.id ? '#3730a3' : '#475569',
                          fontWeight: matrixMetric === m.id ? 700 : 600,
                          fontSize: '0.8rem',
                          cursor: 'pointer',
                        }}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => void handleExportPdf()}
                  disabled={annualMatrix.rows.length === 0}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.4rem',
                    padding: '0.48rem 0.9rem',
                    borderRadius: 'var(--radius-md)',
                    border: 'none',
                    background: '#4f46e5',
                    color: '#ffffff',
                    fontWeight: 700,
                    fontSize: '0.84rem',
                    cursor: 'pointer',
                  }}
                >
                  <FileDown size={15} /> Descargar Resumen PDF ({selectedYear})
                </button>
              </div>

              <div
                style={{
                  background: '#ffffff',
                  border: '1px solid var(--border-color)',
                  borderRadius: 'var(--radius-lg)',
                  overflowX: 'auto',
                }}
              >
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem' }}>
                  <thead>
                    <tr
                      style={{
                        borderBottom: '1px solid var(--border-color)',
                        color: '#64748b',
                        background: '#f8fafc',
                      }}
                    >
                      <th
                        style={{
                          padding: '0.6rem',
                          textAlign: 'left',
                          minWidth: '175px',
                          position: 'sticky',
                          left: 0,
                          background: '#f8fafc',
                          zIndex: 1,
                        }}
                      >
                        Partida
                      </th>
                      {MONTH_LABELS.map((m) => (
                        <th key={m} style={{ padding: '0.55rem 0.45rem', textAlign: 'right' }}>
                          {m}
                        </th>
                      ))}
                      <th
                        style={{
                          padding: '0.6rem 0.55rem',
                          textAlign: 'right',
                          background: '#eef2ff',
                          color: '#3730a3',
                        }}
                      >
                        Total Asignado
                      </th>
                      <th
                        style={{
                          padding: '0.6rem 0.55rem',
                          textAlign: 'right',
                          background: '#eef2ff',
                          color: '#3730a3',
                        }}
                      >
                        Ejecutado
                      </th>
                      <th
                        style={{
                          padding: '0.6rem 0.55rem',
                          textAlign: 'right',
                          background: '#eef2ff',
                          color: '#3730a3',
                        }}
                      >
                        Disponible
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {annualMatrix.rows.length === 0 ? (
                      <tr>
                        <td
                          colSpan={16}
                          style={{ padding: '2rem', textAlign: 'center', color: '#64748b' }}
                        >
                          No hay partidas presupuestarias activas para mostrar en {selectedYear}.
                        </td>
                      </tr>
                    ) : (
                      annualMatrix.rows.map((row) => {
                        if (isHiddenByCollapsedAncestor(row.partida)) return null;
                        const isCollapsed = collapsedIds.has(row.partida.id);
                        const rowBg =
                          row.nivel === 1 ? '#eef2ff' : !row.isLeaf ? '#f8fafc' : '#ffffff';
                        const indentPx = row.nivel === 1 ? 0 : row.nivel === 2 ? 14 : 30;
                        return (
                          <tr
                            key={row.partida.id}
                            style={{
                              borderBottom: '1px solid #f1f5f9',
                              background: rowBg,
                              fontWeight: !row.isLeaf ? 700 : 500,
                            }}
                          >
                            <td
                              style={{
                                padding: '0.55rem 0.6rem',
                                paddingLeft: `${10 + indentPx}px`,
                                fontWeight: row.nivel === 1 ? 800 : !row.isLeaf ? 700 : 600,
                                color: row.nivel === 1 ? '#312e81' : '#0f172a',
                                position: 'sticky',
                                left: 0,
                                background: rowBg,
                              }}
                            >
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                                {!row.isLeaf && (row.hasChildren || row.nivel === 1) && (
                                  <button
                                    type="button"
                                    aria-label={
                                      isCollapsed
                                        ? `Expandir ${row.partida.nombre}`
                                        : `Colapsar ${row.partida.nombre}`
                                    }
                                    onClick={() => toggleCollapse(row.partida.id)}
                                    style={{
                                      background: 'none',
                                      border: 'none',
                                      padding: 0,
                                      cursor: 'pointer',
                                      color: '#475569',
                                      display: 'inline-flex',
                                    }}
                                  >
                                    {isCollapsed ? (
                                      <ChevronRight size={14} />
                                    ) : (
                                      <ChevronDown size={14} />
                                    )}
                                  </button>
                                )}
                                <span>
                                  {row.partida.codigo} — {row.partida.nombre}
                                </span>
                              </div>
                            </td>
                            {row.meses.map((cell) => {
                              const val = cell[matrixMetric];
                              const isNeg = matrixMetric === 'disponible' && val < 0;
                              return (
                                <td
                                  key={cell.periodo}
                                  className="font-numeric"
                                  style={{
                                    padding: '0.5rem 0.45rem',
                                    textAlign: 'right',
                                    color: isNeg ? '#dc2626' : val === 0 ? '#94a3b8' : '#334155',
                                    fontWeight: isNeg ? 700 : 500,
                                  }}
                                >
                                  {val === 0 ? '—' : formatUsd(val)}
                                </td>
                              );
                            })}
                            <td
                              className="font-numeric"
                              style={{
                                padding: '0.55rem',
                                textAlign: 'right',
                                fontWeight: 700,
                                background: '#f8fafc',
                              }}
                            >
                              {formatUsd(row.totalAsignado)}
                            </td>
                            <td
                              className="font-numeric"
                              style={{
                                padding: '0.55rem',
                                textAlign: 'right',
                                fontWeight: 700,
                                color: '#4f46e5',
                                background: '#f8fafc',
                              }}
                            >
                              {formatUsd(row.totalEjecutado)}
                            </td>
                            <td
                              className="font-numeric"
                              style={{
                                padding: '0.55rem',
                                textAlign: 'right',
                                fontWeight: 800,
                                color: row.totalDisponible < 0 ? '#dc2626' : '#047857',
                                background: row.totalDisponible < 0 ? '#fef2f2' : '#f8fafc',
                              }}
                            >
                              {formatUsd(row.totalDisponible)}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                  {annualMatrix.rows.length > 0 && (
                    <tfoot>
                      <tr
                        style={{
                          borderTop: '2px solid var(--border-color)',
                          background: '#f1f5f9',
                          fontWeight: 800,
                        }}
                      >
                        <td
                          style={{
                            padding: '0.65rem 0.6rem',
                            position: 'sticky',
                            left: 0,
                            background: '#f1f5f9',
                          }}
                        >
                          TOTAL GENERAL ({selectedYear})
                        </td>
                        {annualMatrix.totalesPorMes.map((t, idx) => {
                          const val = t[matrixMetric];
                          return (
                            <td
                              key={MONTH_LABELS[idx]}
                              className="font-numeric"
                              style={{
                                padding: '0.6rem 0.45rem',
                                textAlign: 'right',
                                color:
                                  matrixMetric === 'disponible' && val < 0 ? '#dc2626' : '#0f172a',
                              }}
                            >
                              {val === 0 ? '—' : formatUsd(val)}
                            </td>
                          );
                        })}
                        <td
                          className="font-numeric"
                          style={{ padding: '0.6rem 0.55rem', textAlign: 'right' }}
                        >
                          {formatUsd(annualMatrix.granTotal.asignado)}
                        </td>
                        <td
                          className="font-numeric"
                          style={{
                            padding: '0.6rem 0.55rem',
                            textAlign: 'right',
                            color: '#4f46e5',
                          }}
                        >
                          {formatUsd(annualMatrix.granTotal.ejecutado)}
                        </td>
                        <td
                          className="font-numeric"
                          style={{
                            padding: '0.6rem 0.55rem',
                            textAlign: 'right',
                            color: annualMatrix.granTotal.disponible < 0 ? '#dc2626' : '#047857',
                          }}
                        >
                          {formatUsd(annualMatrix.granTotal.disponible)}
                        </td>
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            </div>
          )}

          {/* TAB: COMPARACIÓN ENTRE AÑOS */}
          {tab === 'comparacion' && (
            <div style={{ display: 'grid', gap: '1rem' }}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '0.75rem',
                  background: '#ffffff',
                  padding: '0.85rem 1rem',
                  borderRadius: 'var(--radius-lg)',
                  border: '1px solid var(--border-color)',
                }}
              >
                <div
                  style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap', alignItems: 'center' }}
                >
                  <label style={{ fontSize: '0.82rem', fontWeight: 600, color: '#475569' }}>
                    Año base:
                    <select
                      aria-label="Año anterior a comparar"
                      value={compareYear}
                      onChange={(e) => setCompareYear(Number(e.target.value))}
                      style={{
                        marginLeft: '0.35rem',
                        padding: '0.4rem 0.6rem',
                        borderRadius: 'var(--radius-sm)',
                        border: '1px solid var(--border-color)',
                        fontWeight: 700,
                      }}
                    >
                      {yearOptions.map((yr) => (
                        <option key={yr} value={yr}>
                          {yr}
                        </option>
                      ))}
                    </select>
                  </label>

                  <span style={{ fontWeight: 700, color: '#64748b' }}>vs</span>

                  <label style={{ fontSize: '0.82rem', fontWeight: 600, color: '#475569' }}>
                    Año comparado:
                    <select
                      aria-label="Año actual a comparar"
                      value={selectedYear}
                      onChange={(e) => setSelectedYear(Number(e.target.value))}
                      style={{
                        marginLeft: '0.35rem',
                        padding: '0.4rem 0.6rem',
                        borderRadius: 'var(--radius-sm)',
                        border: '1px solid var(--border-color)',
                        fontWeight: 700,
                      }}
                    >
                      {yearOptions.map((yr) => (
                        <option key={yr} value={yr}>
                          {yr}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label style={{ fontSize: '0.82rem', fontWeight: 600, color: '#475569' }}>
                    Período:
                    <select
                      aria-label="Corte del período comparativo"
                      value={compareCorteMes}
                      onChange={(e) => setCompareCorteMes(Number(e.target.value))}
                      style={{
                        marginLeft: '0.35rem',
                        padding: '0.4rem 0.6rem',
                        borderRadius: 'var(--radius-sm)',
                        border: '1px solid var(--border-color)',
                      }}
                    >
                      <option value={12}>Año completo (Ene–Dic)</option>
                      {MONTH_LABELS.slice(0, 11).map((m, idx) => (
                        <option key={m} value={idx + 1}>
                          Acumulado Ene–{m}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <button
                  type="button"
                  disabled={busy || yearComparison.rows.length === 0}
                  onClick={() => void handleExportComparisonPdf()}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.4rem',
                    padding: '0.48rem 0.9rem',
                    borderRadius: 'var(--radius-md)',
                    border: 'none',
                    background: '#4f46e5',
                    color: '#ffffff',
                    fontWeight: 700,
                    fontSize: '0.84rem',
                    cursor: 'pointer',
                  }}
                >
                  <FileDown size={15} /> Descargar Comparación PDF
                </button>
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
                  gap: '0.85rem',
                }}
              >
                <div
                  style={{
                    background: '#ffffff',
                    border: '1px solid var(--border-color)',
                    borderRadius: 'var(--radius-lg)',
                    padding: '0.95rem',
                  }}
                >
                  <div style={{ fontSize: '0.78rem', color: '#64748b', fontWeight: 600 }}>
                    Asignado {compareYear} ({yearComparison.periodoLabel})
                  </div>
                  <div
                    className="font-numeric"
                    style={{
                      fontSize: '1.25rem',
                      fontWeight: 800,
                      color: '#334155',
                      marginTop: '0.2rem',
                    }}
                  >
                    {formatUsd(yearComparison.granTotal.compare.asignado)}
                  </div>
                  <div className="font-numeric" style={{ fontSize: '0.78rem', color: '#64748b' }}>
                    Ejecutado: {formatUsd(yearComparison.granTotal.compare.ejecutado)} (
                    {yearComparison.granTotal.compare.pctEjecucion.toFixed(1)}%)
                  </div>
                </div>

                <div
                  style={{
                    background: '#ffffff',
                    border: '1px solid var(--border-color)',
                    borderRadius: 'var(--radius-lg)',
                    padding: '0.95rem',
                  }}
                >
                  <div style={{ fontSize: '0.78rem', color: '#64748b', fontWeight: 600 }}>
                    Asignado {selectedYear} ({yearComparison.periodoLabel})
                  </div>
                  <div
                    className="font-numeric"
                    style={{
                      fontSize: '1.25rem',
                      fontWeight: 800,
                      color: '#0f172a',
                      marginTop: '0.2rem',
                    }}
                  >
                    {formatUsd(yearComparison.granTotal.base.asignado)}
                  </div>
                  <div className="font-numeric" style={{ fontSize: '0.78rem', color: '#4f46e5' }}>
                    Ejecutado: {formatUsd(yearComparison.granTotal.base.ejecutado)} (
                    {yearComparison.granTotal.base.pctEjecucion.toFixed(1)}%)
                  </div>
                </div>

                <div
                  style={{
                    background: '#ffffff',
                    border: '1px solid var(--border-color)',
                    borderRadius: 'var(--radius-lg)',
                    padding: '0.95rem',
                  }}
                >
                  <div style={{ fontSize: '0.78rem', color: '#64748b', fontWeight: 600 }}>
                    Variación Monto Asignado
                  </div>
                  <div
                    className="font-numeric"
                    style={{
                      fontSize: '1.25rem',
                      fontWeight: 800,
                      color: yearComparison.granTotal.varAsignadoUsd >= 0 ? '#047857' : '#dc2626',
                      marginTop: '0.2rem',
                    }}
                  >
                    {yearComparison.granTotal.varAsignadoUsd >= 0 ? '+' : ''}
                    {formatUsd(yearComparison.granTotal.varAsignadoUsd)}
                  </div>
                  <div className="font-numeric" style={{ fontSize: '0.78rem', color: '#64748b' }}>
                    {yearComparison.granTotal.varAsignadoPct === null
                      ? 'Sin base en año anterior'
                      : `${yearComparison.granTotal.varAsignadoPct >= 0 ? '+' : ''}${yearComparison.granTotal.varAsignadoPct.toFixed(1)}% vs ${compareYear}`}
                  </div>
                </div>

                <div
                  style={{
                    background: '#ffffff',
                    border: '1px solid var(--border-color)',
                    borderRadius: 'var(--radius-lg)',
                    padding: '0.95rem',
                  }}
                >
                  <div style={{ fontSize: '0.78rem', color: '#64748b', fontWeight: 600 }}>
                    Diferencia en % de Ejecución
                  </div>
                  <div
                    className="font-numeric"
                    style={{
                      fontSize: '1.25rem',
                      fontWeight: 800,
                      color: '#4f46e5',
                      marginTop: '0.2rem',
                    }}
                  >
                    {yearComparison.granTotal.varEjecucionPp >= 0 ? '+' : ''}
                    {yearComparison.granTotal.varEjecucionPp.toFixed(1)} pp
                  </div>
                  <div style={{ fontSize: '0.78rem', color: '#64748b' }}>
                    Puntos porcentuales ({selectedYear} vs {compareYear})
                  </div>
                </div>
              </div>

              <div
                style={{
                  background: '#ffffff',
                  border: '1px solid var(--border-color)',
                  borderRadius: 'var(--radius-lg)',
                  overflowX: 'auto',
                }}
              >
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem' }}>
                  <thead>
                    <tr
                      style={{
                        borderBottom: '1px solid var(--border-color)',
                        color: '#64748b',
                        background: '#f8fafc',
                      }}
                    >
                      <th style={{ padding: '0.6rem', textAlign: 'left', minWidth: '200px' }}>
                        Partida / Nivel
                      </th>
                      <th style={{ padding: '0.6rem', textAlign: 'right' }}>Asig. {compareYear}</th>
                      <th style={{ padding: '0.6rem', textAlign: 'right' }}>Ejec. {compareYear}</th>
                      <th style={{ padding: '0.6rem', textAlign: 'right' }}>
                        % Ejec. {compareYear}
                      </th>
                      <th
                        style={{
                          padding: '0.6rem',
                          textAlign: 'right',
                          background: '#eef2ff',
                          color: '#3730a3',
                        }}
                      >
                        Asig. {selectedYear}
                      </th>
                      <th
                        style={{
                          padding: '0.6rem',
                          textAlign: 'right',
                          background: '#eef2ff',
                          color: '#3730a3',
                        }}
                      >
                        Ejec. {selectedYear}
                      </th>
                      <th
                        style={{
                          padding: '0.6rem',
                          textAlign: 'right',
                          background: '#eef2ff',
                          color: '#3730a3',
                        }}
                      >
                        % Ejec. {selectedYear}
                      </th>
                      <th style={{ padding: '0.6rem', textAlign: 'right' }}>Var. Asig. ($)</th>
                      <th style={{ padding: '0.6rem', textAlign: 'right' }}>Var. Asig. (%)</th>
                      <th style={{ padding: '0.6rem', textAlign: 'right' }}>Δ % Ejec.</th>
                    </tr>
                  </thead>
                  <tbody>
                    {yearComparison.rows.length === 0 ? (
                      <tr>
                        <td
                          colSpan={10}
                          style={{ padding: '2rem', textAlign: 'center', color: '#64748b' }}
                        >
                          No hay partidas presupuestarias activas para comparar.
                        </td>
                      </tr>
                    ) : (
                      yearComparison.rows.map((row) => {
                        if (isHiddenByCollapsedAncestor(row.partida)) return null;
                        const isCollapsed = collapsedIds.has(row.partida.id);
                        const rowBg =
                          row.nivel === 1 ? '#eef2ff' : !row.isLeaf ? '#f8fafc' : '#ffffff';
                        const indentPx = row.nivel === 1 ? 0 : row.nivel === 2 ? 16 : 34;

                        return (
                          <tr
                            key={row.partida.id}
                            style={{
                              borderBottom: '1px solid #f1f5f9',
                              background: rowBg,
                              fontWeight: !row.isLeaf ? 700 : 500,
                            }}
                          >
                            <td
                              style={{
                                padding: '0.55rem 0.6rem',
                                paddingLeft: `${10 + indentPx}px`,
                              }}
                            >
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                                {!row.isLeaf && (row.hasChildren || row.nivel === 1) && (
                                  <button
                                    type="button"
                                    aria-label={
                                      isCollapsed
                                        ? `Expandir ${row.partida.nombre}`
                                        : `Colapsar ${row.partida.nombre}`
                                    }
                                    onClick={() => toggleCollapse(row.partida.id)}
                                    style={{
                                      background: 'none',
                                      border: 'none',
                                      padding: 0,
                                      cursor: 'pointer',
                                      color: '#475569',
                                      display: 'inline-flex',
                                    }}
                                  >
                                    {isCollapsed ? (
                                      <ChevronRight size={14} />
                                    ) : (
                                      <ChevronDown size={14} />
                                    )}
                                  </button>
                                )}
                                <span style={{ color: row.nivel === 1 ? '#312e81' : '#0f172a' }}>
                                  {row.partida.codigo} — {row.partida.nombre}
                                </span>
                              </div>
                            </td>
                            <td
                              className="font-numeric"
                              style={{ padding: '0.55rem', textAlign: 'right' }}
                            >
                              {formatUsd(row.compare.asignado)}
                            </td>
                            <td
                              className="font-numeric"
                              style={{ padding: '0.55rem', textAlign: 'right' }}
                            >
                              {formatUsd(row.compare.ejecutado)}
                            </td>
                            <td
                              className="font-numeric"
                              style={{ padding: '0.55rem', textAlign: 'right' }}
                            >
                              {row.compare.pctEjecucion.toFixed(1)}%
                            </td>
                            <td
                              className="font-numeric"
                              style={{ padding: '0.55rem', textAlign: 'right', fontWeight: 700 }}
                            >
                              {formatUsd(row.base.asignado)}
                            </td>
                            <td
                              className="font-numeric"
                              style={{ padding: '0.55rem', textAlign: 'right', color: '#4f46e5' }}
                            >
                              {formatUsd(row.base.ejecutado)}
                            </td>
                            <td
                              className="font-numeric"
                              style={{
                                padding: '0.55rem',
                                textAlign: 'right',
                                fontWeight: 700,
                                color: row.base.pctEjecucion > 100 ? '#dc2626' : '#0f172a',
                              }}
                            >
                              {row.base.pctEjecucion.toFixed(1)}%
                            </td>
                            <td
                              className="font-numeric"
                              style={{
                                padding: '0.55rem',
                                textAlign: 'right',
                                color: row.varAsignadoUsd >= 0 ? '#047857' : '#dc2626',
                              }}
                            >
                              {row.varAsignadoUsd >= 0 ? '+' : ''}
                              {formatUsd(row.varAsignadoUsd)}
                            </td>
                            <td
                              className="font-numeric"
                              style={{ padding: '0.55rem', textAlign: 'right' }}
                            >
                              {row.varAsignadoPct === null
                                ? '—'
                                : `${row.varAsignadoPct >= 0 ? '+' : ''}${row.varAsignadoPct.toFixed(1)}%`}
                            </td>
                            <td
                              className="font-numeric"
                              style={{ padding: '0.55rem', textAlign: 'right', fontWeight: 700 }}
                            >
                              {row.varEjecucionPp >= 0 ? '+' : ''}
                              {row.varEjecucionPp.toFixed(1)} pp
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                  {yearComparison.rows.length > 0 && (
                    <tfoot>
                      <tr
                        style={{
                          borderTop: '2px solid var(--border-color)',
                          background: '#f1f5f9',
                          fontWeight: 800,
                        }}
                      >
                        <td style={{ padding: '0.65rem' }}>TOTAL GENERAL</td>
                        <td
                          className="font-numeric"
                          style={{ padding: '0.6rem', textAlign: 'right' }}
                        >
                          {formatUsd(yearComparison.granTotal.compare.asignado)}
                        </td>
                        <td
                          className="font-numeric"
                          style={{ padding: '0.6rem', textAlign: 'right' }}
                        >
                          {formatUsd(yearComparison.granTotal.compare.ejecutado)}
                        </td>
                        <td
                          className="font-numeric"
                          style={{ padding: '0.6rem', textAlign: 'right' }}
                        >
                          {yearComparison.granTotal.compare.pctEjecucion.toFixed(1)}%
                        </td>
                        <td
                          className="font-numeric"
                          style={{ padding: '0.6rem', textAlign: 'right' }}
                        >
                          {formatUsd(yearComparison.granTotal.base.asignado)}
                        </td>
                        <td
                          className="font-numeric"
                          style={{ padding: '0.6rem', textAlign: 'right', color: '#4f46e5' }}
                        >
                          {formatUsd(yearComparison.granTotal.base.ejecutado)}
                        </td>
                        <td
                          className="font-numeric"
                          style={{ padding: '0.6rem', textAlign: 'right' }}
                        >
                          {yearComparison.granTotal.base.pctEjecucion.toFixed(1)}%
                        </td>
                        <td
                          className="font-numeric"
                          style={{ padding: '0.6rem', textAlign: 'right' }}
                        >
                          {yearComparison.granTotal.varAsignadoUsd >= 0 ? '+' : ''}
                          {formatUsd(yearComparison.granTotal.varAsignadoUsd)}
                        </td>
                        <td
                          className="font-numeric"
                          style={{ padding: '0.6rem', textAlign: 'right' }}
                        >
                          {yearComparison.granTotal.varAsignadoPct === null
                            ? '—'
                            : `${yearComparison.granTotal.varAsignadoPct >= 0 ? '+' : ''}${yearComparison.granTotal.varAsignadoPct.toFixed(1)}%`}
                        </td>
                        <td
                          className="font-numeric"
                          style={{ padding: '0.6rem', textAlign: 'right' }}
                        >
                          {yearComparison.granTotal.varEjecucionPp >= 0 ? '+' : ''}
                          {yearComparison.granTotal.varEjecucionPp.toFixed(1)} pp
                        </td>
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            </div>
          )}

          {/* TAB 2: PARTIDAS Y VÍNCULO CONTABLE */}
          {tab === 'partidas' && (
            <div style={{ display: 'grid', gap: '1rem' }}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '0.75rem',
                }}
              >
                <p style={{ margin: 0, fontSize: '0.86rem', color: '#475569' }}>
                  Estructura de hasta <strong>3 niveles</strong>: Nivel 1 (Ministerios,
                  Departamentos, Org. Auxiliares o Fondos Especiales) → Nivel 2 (Partidas con cuenta{' '}
                  <code>5.x</code>) → Nivel 3 (Sub-partidas que heredan o especializan la cuenta).
                </p>
                {canManage && (
                  <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      onClick={() => openNewPartida(1)}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.4rem',
                        padding: '0.45rem 0.85rem',
                        borderRadius: 'var(--radius-md)',
                        border: '1px solid #4f46e5',
                        background: '#ffffff',
                        color: '#4f46e5',
                        fontWeight: 700,
                        fontSize: '0.84rem',
                        cursor: 'pointer',
                      }}
                    >
                      <Plus size={15} /> Nuevo Nivel 1
                    </button>
                    <button
                      type="button"
                      onClick={() => openNewPartida(2)}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.4rem',
                        padding: '0.45rem 0.85rem',
                        borderRadius: 'var(--radius-md)',
                        border: 'none',
                        background: '#4f46e5',
                        color: '#ffffff',
                        fontWeight: 700,
                        fontSize: '0.84rem',
                        cursor: 'pointer',
                      }}
                    >
                      <Plus size={15} /> Nueva partida (N2)
                    </button>
                  </div>
                )}
              </div>

              <div
                style={{
                  background: '#ffffff',
                  border: '1px solid var(--border-color)',
                  borderRadius: 'var(--radius-lg)',
                  overflowX: 'auto',
                }}
              >
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem' }}>
                  <thead>
                    <tr
                      style={{
                        textAlign: 'left',
                        borderBottom: '1px solid var(--border-color)',
                        color: '#64748b',
                        background: '#f8fafc',
                      }}
                    >
                      <th style={{ padding: '0.65rem' }}>Código y Nombre</th>
                      <th style={{ padding: '0.65rem' }}>Cuenta Contable (5.x)</th>
                      <th style={{ padding: '0.65rem' }}>Regla Sobregiro</th>
                      <th style={{ padding: '0.65rem', textAlign: 'center' }}>Umbral Alerta</th>
                      <th style={{ padding: '0.65rem', textAlign: 'center' }}>Tipos Gasto</th>
                      <th style={{ padding: '0.65rem' }}>Estado</th>
                      {canManage && <th style={{ padding: '0.65rem' }}>Acción</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {(() => {
                      const all = data?.partidas ?? [];
                      const sortP = (list: PartidaEkklesia[]) =>
                        [...list].sort((a, b) => {
                          const d = Number(a.orden ?? 0) - Number(b.orden ?? 0);
                          return d !== 0 ? d : a.codigo.localeCompare(b.codigo);
                        });
                      const ordered: PartidaEkklesia[] = [];
                      const seen = new Set<string>();
                      for (const l1 of sortP(all.filter((x) => (x.nivel ?? 2) === 1))) {
                        ordered.push(l1);
                        seen.add(l1.id);
                        for (const l2 of sortP(
                          all.filter((x) => (x.nivel ?? 2) === 2 && x.padre_id === l1.id),
                        )) {
                          ordered.push(l2);
                          seen.add(l2.id);
                          for (const l3 of sortP(
                            all.filter((x) => (x.nivel ?? 2) === 3 && x.padre_id === l2.id),
                          )) {
                            ordered.push(l3);
                            seen.add(l3.id);
                          }
                        }
                      }
                      for (const rest of sortP(all.filter((x) => !seen.has(x.id)))) {
                        ordered.push(rest);
                      }
                      return ordered;
                    })().map((p) => {
                      const nivel = (p.nivel ?? 2) as PartidaNivel;
                      const cuenta = p.cuenta_gasto_id ? cuentaById.get(p.cuenta_gasto_id) : null;
                      const tiposCount = (data?.tipos_gasto ?? []).filter(
                        (t) => t.partida_id === p.id,
                      ).length;
                      const indentPx = nivel === 1 ? 0 : nivel === 2 ? 18 : 36;
                      return (
                        <tr
                          key={p.id}
                          style={{
                            borderBottom: '1px solid #f1f5f9',
                            background: nivel === 1 ? '#eef2ff' : undefined,
                          }}
                        >
                          <td style={{ padding: '0.65rem', paddingLeft: `${10 + indentPx}px` }}>
                            <div
                              style={{
                                fontWeight: nivel === 1 ? 800 : 700,
                                color: nivel === 1 ? '#312e81' : '#0f172a',
                              }}
                            >
                              <span
                                style={{
                                  fontSize: '0.68rem',
                                  fontWeight: 700,
                                  padding: '0.1rem 0.35rem',
                                  borderRadius: '4px',
                                  marginRight: '0.4rem',
                                  background:
                                    nivel === 1 ? '#4338ca' : nivel === 2 ? '#e2e8f0' : '#f1f5f9',
                                  color: nivel === 1 ? '#ffffff' : '#334155',
                                }}
                              >
                                N{nivel}
                              </span>
                              {p.codigo} — {p.nombre}
                              {nivel === 1 && p.tipo_nivel1 && (
                                <span
                                  style={{
                                    marginLeft: '0.4rem',
                                    fontSize: '0.72rem',
                                    color: '#4338ca',
                                    fontWeight: 600,
                                  }}
                                >
                                  ({TIPO_NIVEL1_LABELS[p.tipo_nivel1] ?? p.tipo_nivel1})
                                </span>
                              )}
                            </div>
                            {p.descripcion && (
                              <div style={{ fontSize: '0.76rem', color: '#64748b' }}>
                                {p.descripcion}
                              </div>
                            )}
                          </td>
                          <td style={{ padding: '0.65rem' }}>
                            {nivel === 1 ? (
                              <span style={{ color: '#64748b', fontStyle: 'italic' }}>
                                Agrupador (Nivel 1)
                              </span>
                            ) : cuenta ? (
                              <span className="font-numeric">
                                <strong>{cuenta.codigo}</strong> {cuenta.nombre}
                              </span>
                            ) : (
                              <span style={{ color: '#b45309' }}>Sin vincular</span>
                            )}
                          </td>
                          <td style={{ padding: '0.65rem' }}>
                            {nivel === 1 ? '—' : REGLA_LABEL[p.regla_sobregiro ?? 'heredar']}
                          </td>
                          <td
                            className="font-numeric"
                            style={{ padding: '0.65rem', textAlign: 'center' }}
                          >
                            {nivel === 1
                              ? '—'
                              : p.umbral_alerta_pct != null
                                ? `${p.umbral_alerta_pct}%`
                                : `${data?.politica_presupuesto.umbral_alerta_default_pct ?? 80}% (global)`}
                          </td>
                          <td
                            className="font-numeric"
                            style={{ padding: '0.65rem', textAlign: 'center' }}
                          >
                            {nivel === 1 ? '—' : tiposCount}
                          </td>
                          <td style={{ padding: '0.65rem' }}>
                            <span
                              style={{
                                padding: '0.18rem 0.5rem',
                                borderRadius: '999px',
                                fontSize: '0.74rem',
                                fontWeight: 700,
                                background: p.activa ? '#ecfdf5' : '#f1f5f9',
                                color: p.activa ? '#047857' : '#64748b',
                              }}
                            >
                              {p.activa ? 'Activa' : 'Inactiva'}
                            </span>
                          </td>
                          {canManage && (
                            <td style={{ padding: '0.65rem' }}>
                              <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                                <button
                                  type="button"
                                  onClick={() => openEditPartida(p)}
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '0.3rem',
                                    padding: '0.3rem 0.6rem',
                                    borderRadius: 'var(--radius-sm)',
                                    border: '1px solid var(--border-color)',
                                    background: '#ffffff',
                                    color: '#334155',
                                    fontWeight: 600,
                                    fontSize: '0.78rem',
                                    cursor: 'pointer',
                                  }}
                                >
                                  <Edit3 size={13} /> Editar
                                </button>
                                {nivel === 1 && (
                                  <button
                                    type="button"
                                    onClick={() => openNewPartida(2, p.id)}
                                    style={{
                                      padding: '0.3rem 0.55rem',
                                      borderRadius: 'var(--radius-sm)',
                                      border: '1px solid #4f46e5',
                                      background: '#ffffff',
                                      color: '#4f46e5',
                                      fontWeight: 700,
                                      fontSize: '0.76rem',
                                      cursor: 'pointer',
                                    }}
                                  >
                                    + Partida (N2)
                                  </button>
                                )}
                                {nivel === 2 && (
                                  <button
                                    type="button"
                                    onClick={() => openNewPartida(3, p.id)}
                                    style={{
                                      padding: '0.3rem 0.55rem',
                                      borderRadius: 'var(--radius-sm)',
                                      border: '1px solid #4f46e5',
                                      background: '#ffffff',
                                      color: '#4f46e5',
                                      fontWeight: 700,
                                      fontSize: '0.76rem',
                                      cursor: 'pointer',
                                    }}
                                  >
                                    + Sub-partida (N3)
                                  </button>
                                )}
                              </div>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 3: REGLAS Y CONTROL DE SOBREGIRO */}
          {tab === 'reglas' && (
            <div style={{ display: 'grid', gap: '1rem', maxWidth: '760px' }}>
              <form
                onSubmit={handleSavePolitica}
                style={{
                  background: '#ffffff',
                  border: '1px solid var(--border-color)',
                  borderRadius: 'var(--radius-lg)',
                  padding: '1.25rem',
                  display: 'grid',
                  gap: '1rem',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <ShieldAlert size={18} color="#4f46e5" />
                  <h2 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700 }}>
                    Reglas Globales de Control Presupuestario
                  </h2>
                </div>

                <div>
                  <label
                    htmlFor="pol-regla"
                    style={{
                      display: 'block',
                      fontSize: '0.84rem',
                      fontWeight: 600,
                      marginBottom: '0.3rem',
                    }}
                  >
                    Comportamiento por defecto ante sobregiro
                  </label>
                  <select
                    id="pol-regla"
                    disabled={!canManage}
                    value={polRegla}
                    onChange={(e) => setPolRegla(e.target.value as ReglaSobregiroDefault)}
                    style={{
                      width: '100%',
                      padding: '0.55rem 0.75rem',
                      borderRadius: 'var(--radius-sm)',
                      border: '1px solid var(--border-color)',
                    }}
                  >
                    <option value="advertir_con_firma">
                      Permitir con justificación escrita + doble firma obligatoria
                    </option>
                    <option value="bloquear">
                      Bloquear sobregiro (exigir ampliación o traspaso previo)
                    </option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="pol-umbral"
                    style={{
                      display: 'block',
                      fontSize: '0.84rem',
                      fontWeight: 600,
                      marginBottom: '0.3rem',
                    }}
                  >
                    Umbral de alerta preventiva (%)
                  </label>
                  <input
                    id="pol-umbral"
                    type="number"
                    min="1"
                    max="100"
                    step="1"
                    disabled={!canManage}
                    value={polUmbral}
                    onChange={(e) => setPolUmbral(e.target.value)}
                    className="font-numeric"
                    style={{
                      width: '140px',
                      padding: '0.5rem 0.7rem',
                      borderRadius: 'var(--radius-sm)',
                      border: '1px solid var(--border-color)',
                    }}
                  />
                </div>

                <label
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.5rem',
                    fontSize: '0.86rem',
                  }}
                >
                  <input
                    type="checkbox"
                    disabled={!canManage}
                    checked={polDobleFirma}
                    onChange={(e) => setPolDobleFirma(e.target.checked)}
                  />
                  Exigir doble firma (según política de firmas) cuando se autoriza un sobregiro
                </label>

                {canManage && (
                  <div>
                    <button
                      type="submit"
                      disabled={busy}
                      style={{
                        padding: '0.55rem 1.1rem',
                        borderRadius: 'var(--radius-md)',
                        border: 'none',
                        background: '#4f46e5',
                        color: '#ffffff',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      Guardar reglas de presupuesto
                    </button>
                  </div>
                )}
              </form>

              <div
                style={{
                  background: '#f8fafc',
                  border: '1px solid var(--border-color)',
                  borderRadius: 'var(--radius-lg)',
                  padding: '1rem 1.25rem',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '1rem',
                  flexWrap: 'wrap',
                }}
              >
                <div>
                  <div style={{ fontWeight: 700, fontSize: '0.9rem', color: '#0f172a' }}>
                    Política de Doble Firma vinculada
                  </div>
                  <div style={{ fontSize: '0.82rem', color: '#64748b', marginTop: '0.2rem' }}>
                    {data?.politica_firmas
                      ? `Firmantes: ${data.politica_firmas.combinacion_firmantes.replace('_', ' + ')} · Modo: ${data.politica_firmas.modo_segunda_firma} · Mínimo: ${formatUsd(data.politica_firmas.monto_minimo_usd)}`
                      : 'Sin política de firmas configurada.'}
                  </div>
                </div>
                {navigate && canManage && (
                  <button
                    type="button"
                    onClick={() => navigate('/app/configuracion-gastos')}
                    style={{
                      padding: '0.4rem 0.8rem',
                      borderRadius: 'var(--radius-sm)',
                      border: '1px solid var(--border-color)',
                      background: '#ffffff',
                      color: '#334155',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    Configurar firmas →
                  </button>
                )}
              </div>
            </div>
          )}

          {/* TAB 4: AJUSTES Y TRASPASOS */}
          {tab === 'ajustes' && canViewAdjustments && (
            <div style={{ display: 'grid', gap: '1rem' }}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '0.75rem',
                }}
              >
                <p style={{ margin: 0, fontSize: '0.86rem', color: '#475569' }}>
                  Historial auditable de ampliaciones, reducciones y traspasos entre partidas.
                </p>
                {canManage && (
                  <button
                    type="button"
                    onClick={() => setShowAjusteModal(true)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.4rem',
                      padding: '0.45rem 0.85rem',
                      borderRadius: 'var(--radius-md)',
                      border: 'none',
                      background: '#4f46e5',
                      color: '#ffffff',
                      fontWeight: 700,
                      fontSize: '0.84rem',
                      cursor: 'pointer',
                    }}
                  >
                    <ArrowRightLeft size={15} /> Registrar ajuste / traspaso
                  </button>
                )}
              </div>

              <div
                style={{
                  background: '#ffffff',
                  border: '1px solid var(--border-color)',
                  borderRadius: 'var(--radius-lg)',
                  overflowX: 'auto',
                }}
              >
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem' }}>
                  <thead>
                    <tr
                      style={{
                        textAlign: 'left',
                        borderBottom: '1px solid var(--border-color)',
                        color: '#64748b',
                        background: '#f8fafc',
                      }}
                    >
                      <th style={{ padding: '0.65rem' }}>Fecha</th>
                      <th style={{ padding: '0.65rem' }}>Tipo</th>
                      <th style={{ padding: '0.65rem' }}>Origen</th>
                      <th style={{ padding: '0.65rem' }}>Destino</th>
                      <th style={{ padding: '0.65rem', textAlign: 'right' }}>Monto (USD)</th>
                      <th style={{ padding: '0.65rem' }}>Motivo</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(data?.ajustes ?? []).length === 0 ? (
                      <tr>
                        <td
                          colSpan={6}
                          style={{ padding: '1.75rem', textAlign: 'center', color: '#64748b' }}
                        >
                          Aún no se han registrado ajustes ni traspasos presupuestarios.
                        </td>
                      </tr>
                    ) : (
                      (data?.ajustes ?? []).map((a) => (
                        <tr key={a.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                          <td className="font-numeric" style={{ padding: '0.65rem' }}>
                            {formatDateForFrontEnd(a.created_at)}
                          </td>
                          <td
                            style={{
                              padding: '0.65rem',
                              fontWeight: 700,
                              textTransform: 'capitalize',
                            }}
                          >
                            {a.tipo}
                          </td>
                          <td style={{ padding: '0.65rem' }}>
                            {formatBudgetLabel(a.presupuesto_origen_id)}
                          </td>
                          <td style={{ padding: '0.65rem' }}>
                            {formatBudgetLabel(a.presupuesto_destino_id)}
                          </td>
                          <td
                            className="font-numeric"
                            style={{ padding: '0.65rem', textAlign: 'right', fontWeight: 700 }}
                          >
                            {formatUsd(a.monto_usd)}
                          </td>
                          <td style={{ padding: '0.65rem', color: '#334155' }}>{a.motivo}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      {/* MODAL: CREAR / EDITAR PARTIDA */}
      {showPartidaModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Partida presupuestaria"
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.45)',
            display: 'grid',
            placeItems: 'center',
            padding: '1rem',
            zIndex: 50,
          }}
        >
          <form
            onSubmit={handleSavePartida}
            style={{
              background: '#ffffff',
              borderRadius: 'var(--radius-lg)',
              padding: '1.25rem',
              width: '100%',
              maxWidth: '520px',
              display: 'grid',
              gap: '0.85rem',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0 }}>{editPartidaId ? 'Editar partida' : 'Nueva partida'}</h3>
              <button
                type="button"
                onClick={() => setShowPartidaModal(false)}
                aria-label="Cerrar modal"
                style={{ background: 'none', border: 'none', cursor: 'pointer' }}
              >
                <X size={18} />
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
              <div>
                <label htmlFor="par-nivel" style={{ fontSize: '0.82rem', fontWeight: 600 }}>
                  Nivel jerárquico *
                </label>
                <select
                  id="par-nivel"
                  value={parNivel}
                  onChange={(e) => {
                    const nextNivel = Number(e.target.value) as PartidaNivel;
                    setParNivel(nextNivel);
                    if (nextNivel === 1) {
                      setParPadreId('');
                      setParCuentaId('');
                    } else {
                      const firstParent = (data?.partidas ?? []).find(
                        (x) => (x.nivel ?? 2) === nextNivel - 1 && x.activa,
                      );
                      setParPadreId(firstParent?.id ?? '');
                      if (nextNivel === 3 && firstParent?.cuenta_gasto_id) {
                        setParCuentaId(firstParent.cuenta_gasto_id);
                      }
                    }
                  }}
                  style={{
                    width: '100%',
                    padding: '0.45rem',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-color)',
                  }}
                >
                  <option value={1}>Nivel 1 — Ministerio / Depto / Fondo</option>
                  <option value={2}>Nivel 2 — Partida presupuestaria</option>
                  <option value={3}>Nivel 3 — Sub-partida</option>
                </select>
              </div>

              {parNivel === 1 ? (
                <div>
                  <label htmlFor="par-tipo-n1" style={{ fontSize: '0.82rem', fontWeight: 600 }}>
                    Tipo de Nivel 1 *
                  </label>
                  <select
                    id="par-tipo-n1"
                    value={parTipoNivel1}
                    onChange={(e) => setParTipoNivel1(e.target.value as TipoNivel1Presupuesto)}
                    style={{
                      width: '100%',
                      padding: '0.45rem',
                      borderRadius: 'var(--radius-sm)',
                      border: '1px solid var(--border-color)',
                    }}
                  >
                    <option value="ministerio">Ministerio</option>
                    <option value="departamento">Departamento</option>
                    <option value="org_auxiliar">Organización Auxiliar</option>
                    <option value="fondo_especial">Fondo Especial</option>
                  </select>
                </div>
              ) : (
                <div>
                  <label htmlFor="par-padre" style={{ fontSize: '0.82rem', fontWeight: 600 }}>
                    {parNivel === 2 ? 'Agrupador Nivel 1 *' : 'Partida padre (Nivel 2) *'}
                  </label>
                  <select
                    id="par-padre"
                    required
                    value={parPadreId}
                    onChange={(e) => {
                      const nextPid = e.target.value;
                      setParPadreId(nextPid);
                      if (parNivel === 3) {
                        const parent = partidaById.get(nextPid);
                        if (parent?.cuenta_gasto_id) setParCuentaId(parent.cuenta_gasto_id);
                      }
                    }}
                    style={{
                      width: '100%',
                      padding: '0.45rem',
                      borderRadius: 'var(--radius-sm)',
                      border: '1px solid var(--border-color)',
                    }}
                  >
                    <option value="">Seleccionar padre...</option>
                    {(data?.partidas ?? [])
                      .filter((x) => (x.nivel ?? 2) === parNivel - 1 && x.id !== editPartidaId)
                      .map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.codigo} — {x.nombre}
                        </option>
                      ))}
                  </select>
                </div>
              )}
            </div>

            {parNivel === 1 && (data?.unidades?.length ?? 0) > 0 && (
              <div>
                <label htmlFor="par-unidad" style={{ fontSize: '0.82rem', fontWeight: 600 }}>
                  Vincular con Unidad del Organigrama (opcional)
                </label>
                <select
                  id="par-unidad"
                  value={parUnidadId}
                  onChange={(e) => setParUnidadId(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '0.45rem',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-color)',
                  }}
                >
                  <option value="">Sin vínculo con Organigrama (ej. Fondo Especial)</option>
                  {(data?.unidades ?? []).map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.nombre}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: '140px 1fr', gap: '0.75rem' }}>
              <div>
                <label htmlFor="par-codigo" style={{ fontSize: '0.82rem', fontWeight: 600 }}>
                  Código *
                </label>
                <input
                  id="par-codigo"
                  required
                  value={parCodigo}
                  onChange={(e) => setParCodigo(e.target.value)}
                  placeholder={parNivel === 1 ? 'N1-02' : parNivel === 2 ? 'P-06' : 'P-06.1'}
                  style={{
                    width: '100%',
                    padding: '0.45rem',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-color)',
                  }}
                />
              </div>
              <div>
                <label htmlFor="par-nombre" style={{ fontSize: '0.82rem', fontWeight: 600 }}>
                  Nombre *
                </label>
                <input
                  id="par-nombre"
                  required
                  value={parNombre}
                  onChange={(e) => setParNombre(e.target.value)}
                  placeholder="Ej. Misiones y Obra Social"
                  style={{
                    width: '100%',
                    padding: '0.45rem',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-color)',
                  }}
                />
              </div>
            </div>

            {parNivel > 1 && (
              <div>
                <label htmlFor="par-cuenta" style={{ fontSize: '0.82rem', fontWeight: 600 }}>
                  Cuenta contable de gasto (5.x){' '}
                  {parNivel === 2 ? '*' : '(hereda de N2 si se deja vacía)'}
                </label>
                <select
                  id="par-cuenta"
                  required={parNivel === 2}
                  value={parCuentaId}
                  onChange={(e) => setParCuentaId(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '0.45rem',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-color)',
                  }}
                >
                  <option value="">
                    {parNivel === 3
                      ? 'Heredar cuenta 5.x de la Partida padre'
                      : 'Seleccionar cuenta 5.x...'}
                  </option>
                  {(data?.cuentas_gasto ?? []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.codigo} — {c.nombre}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 140px', gap: '0.75rem' }}>
              <div>
                <label htmlFor="par-regla" style={{ fontSize: '0.82rem', fontWeight: 600 }}>
                  Regla de sobregiro
                </label>
                <select
                  id="par-regla"
                  value={parRegla}
                  onChange={(e) => setParRegla(e.target.value as ReglaSobregiroPartida)}
                  style={{
                    width: '100%',
                    padding: '0.45rem',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-color)',
                  }}
                >
                  <option value="heredar">Heredar política global</option>
                  <option value="bloquear">Bloquear sobregiro</option>
                  <option value="advertir_con_firma">
                    Permitir con justificación + doble firma
                  </option>
                </select>
              </div>
              <div>
                <label htmlFor="par-umbral" style={{ fontSize: '0.82rem', fontWeight: 600 }}>
                  Alerta (%)
                </label>
                <input
                  id="par-umbral"
                  type="number"
                  min="1"
                  max="100"
                  placeholder="Global"
                  value={parUmbral}
                  onChange={(e) => setParUmbral(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '0.45rem',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-color)',
                  }}
                />
              </div>
            </div>

            <div>
              <label htmlFor="par-desc" style={{ fontSize: '0.82rem', fontWeight: 600 }}>
                Descripción
              </label>
              <input
                id="par-desc"
                value={parDesc}
                onChange={(e) => setParDesc(e.target.value)}
                style={{
                  width: '100%',
                  padding: '0.45rem',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-color)',
                }}
              />
            </div>

            <label
              style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.85rem' }}
            >
              <input
                type="checkbox"
                checked={parActiva}
                onChange={(e) => setParActiva(e.target.checked)}
              />
              Partida activa
            </label>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
              <button
                type="button"
                onClick={() => setShowPartidaModal(false)}
                style={{
                  padding: '0.45rem 0.85rem',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-color)',
                  background: '#fff',
                  cursor: 'pointer',
                }}
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={busy}
                style={{
                  padding: '0.45rem 0.95rem',
                  borderRadius: 'var(--radius-sm)',
                  border: 'none',
                  background: '#4f46e5',
                  color: '#fff',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Guardar partida
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: DISTRIBUIR PRESUPUESTO ANUAL */}
      {showDistributeModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Distribuir presupuesto anual"
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.45)',
            display: 'grid',
            placeItems: 'center',
            padding: '1rem',
            zIndex: 50,
          }}
        >
          <form
            onSubmit={handleDistribute}
            style={{
              background: '#ffffff',
              borderRadius: 'var(--radius-lg)',
              padding: '1.25rem',
              width: '100%',
              maxWidth: '580px',
              maxHeight: '90vh',
              overflowY: 'auto',
              display: 'grid',
              gap: '0.85rem',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0 }}>Distribuir presupuesto anual (12 meses)</h3>
              <button
                type="button"
                onClick={() => setShowDistributeModal(false)}
                aria-label="Cerrar modal"
                style={{ background: 'none', border: 'none', cursor: 'pointer' }}
              >
                <X size={18} />
              </button>
            </div>

            <div>
              <label htmlFor="dist-partida" style={{ fontSize: '0.82rem', fontWeight: 600 }}>
                Partida presupuestaria *
              </label>
              <select
                id="dist-partida"
                required
                value={distPartidaId}
                onChange={(e) => setDistPartidaId(e.target.value)}
                style={{
                  width: '100%',
                  padding: '0.45rem',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-color)',
                }}
              >
                <option value="">Seleccionar partida imputable...</option>
                {leafPartidas.map((p) => (
                  <option key={p.id} value={p.id}>
                    {getPartidaHierarchyLabel(p, partidaById)}
                  </option>
                ))}
              </select>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '120px 1fr', gap: '0.75rem' }}>
              <div>
                <label htmlFor="dist-anio" style={{ fontSize: '0.82rem', fontWeight: 600 }}>
                  Año *
                </label>
                <input
                  id="dist-anio"
                  type="number"
                  min="2020"
                  max="2100"
                  required
                  value={distAnio}
                  onChange={(e) => setDistAnio(Number(e.target.value))}
                  style={{
                    width: '100%',
                    padding: '0.45rem',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-color)',
                  }}
                />
              </div>
              <div>
                <label htmlFor="dist-min" style={{ fontSize: '0.82rem', fontWeight: 600 }}>
                  Ministerio o Fondo (opcional)
                </label>
                <input
                  id="dist-min"
                  value={distMinisterio}
                  onChange={(e) => setDistMinisterio(e.target.value)}
                  placeholder="General (vacío)"
                  style={{
                    width: '100%',
                    padding: '0.45rem',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-color)',
                  }}
                />
              </div>
            </div>

            <label
              style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.85rem' }}
            >
              <input
                type="checkbox"
                checked={distCustomMonths}
                onChange={(e) => setDistCustomMonths(e.target.checked)}
              />
              Definir montos personalizados mes a mes (en lugar de prorrateo uniforme)
            </label>

            {!distCustomMonths ? (
              <div>
                <label htmlFor="dist-anual" style={{ fontSize: '0.82rem', fontWeight: 600 }}>
                  Monto total anual (USD) *
                </label>
                <input
                  id="dist-anual"
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  value={distMontoAnual}
                  onChange={(e) => setDistMontoAnual(e.target.value)}
                  placeholder="12000.00"
                  className="font-numeric"
                  style={{
                    width: '100%',
                    padding: '0.45rem',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-color)',
                  }}
                />
              </div>
            ) : (
              <div
                style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0.5rem' }}
              >
                {MONTH_LABELS.map((label, idx) => (
                  <div key={label}>
                    <label style={{ fontSize: '0.76rem', color: '#475569' }}>{label} (USD)</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      className="font-numeric"
                      value={distMontosMes[idx]}
                      onChange={(e) => {
                        const next = [...distMontosMes];
                        next[idx] = e.target.value;
                        setDistMontosMes(next);
                      }}
                      style={{
                        width: '100%',
                        padding: '0.35rem',
                        borderRadius: 'var(--radius-sm)',
                        border: '1px solid var(--border-color)',
                      }}
                    />
                  </div>
                ))}
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
              <button
                type="button"
                onClick={() => setShowDistributeModal(false)}
                style={{
                  padding: '0.45rem 0.85rem',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-color)',
                  background: '#fff',
                  cursor: 'pointer',
                }}
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={busy}
                style={{
                  padding: '0.45rem 0.95rem',
                  borderRadius: 'var(--radius-sm)',
                  border: 'none',
                  background: '#4f46e5',
                  color: '#fff',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Guardar distribución
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: REGISTRAR AJUSTE O TRASPASO */}
      {showAjusteModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Registrar ajuste presupuestario"
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.45)',
            display: 'grid',
            placeItems: 'center',
            padding: '1rem',
            zIndex: 50,
          }}
        >
          <form
            onSubmit={handleRegistrarAjuste}
            style={{
              background: '#ffffff',
              borderRadius: 'var(--radius-lg)',
              padding: '1.25rem',
              width: '100%',
              maxWidth: '520px',
              display: 'grid',
              gap: '0.85rem',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0 }}>Registrar ajuste o traspaso</h3>
              <button
                type="button"
                onClick={() => setShowAjusteModal(false)}
                aria-label="Cerrar modal"
                style={{ background: 'none', border: 'none', cursor: 'pointer' }}
              >
                <X size={18} />
              </button>
            </div>

            <div>
              <label htmlFor="aj-tipo" style={{ fontSize: '0.82rem', fontWeight: 600 }}>
                Tipo de movimiento *
              </label>
              <select
                id="aj-tipo"
                value={ajTipo}
                onChange={(e) => setAjTipo(e.target.value as AjustePresupuestoTipo)}
                style={{
                  width: '100%',
                  padding: '0.45rem',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-color)',
                }}
              >
                <option value="traspaso">Traspaso entre partidas</option>
                <option value="ampliacion">Ampliación presupuestaria</option>
                <option value="reduccion">Reducción presupuestaria</option>
              </select>
            </div>

            {(ajTipo === 'reduccion' || ajTipo === 'traspaso') && (
              <div>
                <label htmlFor="aj-origen" style={{ fontSize: '0.82rem', fontWeight: 600 }}>
                  Presupuesto de origen *
                </label>
                <select
                  id="aj-origen"
                  required
                  value={ajOrigenId}
                  onChange={(e) => setAjOrigenId(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '0.45rem',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-color)',
                  }}
                >
                  <option value="">Seleccionar origen...</option>
                  {(data?.presupuestos ?? []).map((b) => (
                    <option key={b.id} value={b.id}>
                      {formatBudgetLabel(b.id)} · Disp: {formatUsd(b.saldo_disponible)}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {(ajTipo === 'ampliacion' || ajTipo === 'traspaso') && (
              <div>
                <label htmlFor="aj-destino" style={{ fontSize: '0.82rem', fontWeight: 600 }}>
                  Presupuesto de destino *
                </label>
                <select
                  id="aj-destino"
                  required
                  value={ajDestinoId}
                  onChange={(e) => setAjDestinoId(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '0.45rem',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-color)',
                  }}
                >
                  <option value="">Seleccionar destino...</option>
                  {(data?.presupuestos ?? []).map((b) => (
                    <option key={b.id} value={b.id}>
                      {formatBudgetLabel(b.id)} · Asig: {formatUsd(b.monto_asignado)}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label htmlFor="aj-monto" style={{ fontSize: '0.82rem', fontWeight: 600 }}>
                Monto (USD) *
              </label>
              <input
                id="aj-monto"
                type="number"
                step="0.01"
                min="0.01"
                required
                value={ajMonto}
                onChange={(e) => setAjMonto(e.target.value)}
                className="font-numeric"
                style={{
                  width: '100%',
                  padding: '0.45rem',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-color)',
                }}
              />
            </div>

            <div>
              <label htmlFor="aj-motivo" style={{ fontSize: '0.82rem', fontWeight: 600 }}>
                Motivo / Justificación *
              </label>
              <textarea
                id="aj-motivo"
                required
                rows={2}
                value={ajMotivo}
                onChange={(e) => setAjMotivo(e.target.value)}
                placeholder="Ej. Refuerzo de partida de servicios por incremento tarifario"
                style={{
                  width: '100%',
                  padding: '0.45rem',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-color)',
                }}
              />
            </div>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.4rem',
                fontSize: '0.78rem',
                color: '#64748b',
              }}
            >
              <AlertTriangle size={14} color="#d97706" /> El ajuste queda registrado de forma
              permanente en el historial auditable.
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
              <button
                type="button"
                onClick={() => setShowAjusteModal(false)}
                style={{
                  padding: '0.45rem 0.85rem',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-color)',
                  background: '#fff',
                  cursor: 'pointer',
                }}
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={busy}
                style={{
                  padding: '0.45rem 0.95rem',
                  borderRadius: 'var(--radius-sm)',
                  border: 'none',
                  background: '#4f46e5',
                  color: '#fff',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Aplicar ajuste
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
