import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  ArrowLeftRight,
  CheckCheck,
  CheckCircle2,
  FileSpreadsheet,
  RefreshCw,
  Search,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { api } from '../../services/api';
import type { BankTransaction, ExpenseReceipt, TasaBCV, Donation } from '../../services/api';
import { ekklesiaV2Api } from '../../services/ekklesiaV2Api';
import type { PagoEkklesia } from '../../services/ekklesiaV2Types';
import {
  computeReconciliationSuggestions,
  resolveBcvRateForDate,
  type ReconciliationCandidateItem,
  type ReconciliationMatchSuggestion,
} from '../../services/reconciliationEngine';
import {
  BANK_PROFILES,
  parseStatementFile,
  parseStatementRows,
  type BankProfileId,
  type StatementColumnMapping,
} from '../../utils/bankStatementParser';
import { InternalControlModal } from '../../components/InternalControlModal';
import { formatDateForFrontEnd } from '../../utils/formatters';
import './Reconciliation.css';

const formatCurrency = (amount: number) =>
  new Intl.NumberFormat('es-VE', { style: 'currency', currency: 'USD' }).format(amount);

const formatVesCurrency = (amount: number) =>
  new Intl.NumberFormat('es-VE', { style: 'currency', currency: 'VES' }).format(amount);

export interface ReconciliationItem {
  id: string;
  tipo: 'gasto' | 'donacion';
  monto: number; // En USD siempre
  monto_original?: number;
  moneda?: Donation['moneda'];
  tasa_bcv?: number | null;
  referencia?: string | null;
  actor?: string | null;
  descripcion: string;
  fecha: string;
  transaccion_id: string | null;
  reference_object: ExpenseReceipt | Donation | PagoEkklesia;
}

type ReconciliationTab = 'sugerencias' | 'manual' | 'historial';

export const Reconciliation: React.FC = () => {
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [activeTab, setActiveTab] = useState<ReconciliationTab>('sugerencias');
  const [feedback, setFeedback] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  const [allTransactions, setAllTransactions] = useState<BankTransaction[]>([]);
  const [reconciliationItems, setReconciliationItems] = useState<ReconciliationItem[]>([]);
  const [selectedTx, setSelectedTx] = useState<BankTransaction | null>(null);
  const [selectedItem, setSelectedItem] = useState<ReconciliationItem | null>(null);
  const [dismissedKeys, setDismissedKeys] = useState<Set<string>>(new Set());

  // Filtros manuales
  const [manualSearch, setManualSearch] = useState('');

  // Tasas de cambio
  const [tasas, setTasas] = useState<TasaBCV[]>([]);
  const [latestRate, setLatestRate] = useState<number | null>(null);
  const [isCosoModalOpen, setIsCosoModalOpen] = useState(false);

  // Estado del modal de importación inteligente (CSV / XLSX)
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [showImportModal, setShowImportModal] = useState(false);
  const [importFileName, setImportFileName] = useState('');
  const [rawHeaders, setRawHeaders] = useState<string[]>([]);
  const [rawRows, setRawRows] = useState<Record<string, unknown>[]>([]);
  const [selectedProfile, setSelectedProfile] = useState<BankProfileId>('auto');
  const [importCurrency, setImportCurrency] = useState<'VES' | 'USD'>('VES');
  const [showAdvancedMapping, setShowAdvancedMapping] = useState(false);
  const [mappingOverride, setMappingOverride] = useState<Partial<StatementColumnMapping>>({});

  const showNotice = (msg: string, type: 'success' | 'error' = 'success') => {
    setFeedback({ msg, type });
  };

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [txList, expList, ratesList, donationList, v2Overview] = await Promise.all([
        api.getBankTransactions(),
        api.getExpenses(),
        api.getTasasBCV(),
        api.getDonations(),
        ekklesiaV2Api.getOverview().catch((err) => {
          console.warn('No se pudieron cargar pagos de Tesorería Ekklesia v2:', err);
          return null;
        }),
      ]);

      setAllTransactions(txList);

      const mappedExpenses: ReconciliationItem[] = expList
        .filter((e) => !e.transaccion_id && e.estado !== 'rechazado')
        .map((e) => ({
          id: e.id,
          tipo: 'gasto',
          monto: e.monto,
          descripcion: `[EGRESO] ${e.descripcion}`,
          fecha: e.fecha_gasto,
          transaccion_id: e.transaccion_id,
          reference_object: e,
        }));

      const mappedTreasuryPayments: ReconciliationItem[] = (v2Overview?.pagos ?? [])
        .filter((p) => p.estado !== 'reversado' && Boolean(p.referencia_bancaria))
        .map((p) => ({
          id: p.id,
          tipo: 'gasto',
          monto: p.monto_pagado_usd ?? p.monto_usd,
          monto_original: p.monto_pagado_moneda ?? p.monto_original,
          moneda: p.moneda_pago ?? p.moneda_original,
          tasa_bcv: p.tasa_bcv_pago,
          referencia: p.referencia_bancaria ?? null,
          actor: p.tercero_nombre ?? null,
          descripcion: `[PAGO OP] ${p.codigo ?? ''} ${p.cuenta_pago_nombre ?? ''}`.trim(),
          fecha: p.fecha_pago,
          transaccion_id: null,
          reference_object: p,
        }));

      const mappedDonations: ReconciliationItem[] = donationList
        .filter((d) => !d.transaccion_id)
        .map((d) => ({
          id: d.id,
          tipo: 'donacion',
          monto: d.monto_usd || d.monto,
          monto_original: d.monto_original || d.monto,
          moneda: d.moneda,
          tasa_bcv: d.tasa_bcv,
          actor: d.donante,
          descripcion: `[INGRESO] ${d.donante} - ${d.descripcion || 'Sin descripción'}`,
          fecha: d.fecha,
          transaccion_id: d.transaccion_id,
          reference_object: d,
        }));

      const unified = [...mappedExpenses, ...mappedTreasuryPayments, ...mappedDonations].sort(
        (a, b) => b.fecha.localeCompare(a.fecha),
      );
      setReconciliationItems(unified);
      setTasas(ratesList);
      setLatestRate(ratesList[0]?.tasa ?? null);
    } catch (err) {
      console.error('Error loading reconciliation data:', err);
      showNotice('No se pudieron cargar los datos de conciliación bancaria.', 'error');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const pendingTransactions = useMemo(
    () => allTransactions.filter((t) => t.estado === 'pendiente'),
    [allTransactions],
  );

  const reconciledTransactions = useMemo(
    () => allTransactions.filter((t) => t.estado === 'conciliado'),
    [allTransactions],
  );

  const candidateItems: ReconciliationCandidateItem[] = useMemo(
    () =>
      reconciliationItems.map((item) => ({
        id: item.id,
        tipo: item.tipo,
        montoUsd: item.monto,
        montoOriginal: item.monto_original,
        moneda: item.moneda,
        tasaBcv: item.tasa_bcv,
        referencia: item.referencia,
        actor: item.actor,
        descripcion: item.descripcion,
        fecha: item.fecha,
      })),
    [reconciliationItems],
  );

  const engineResult = useMemo(
    () => computeReconciliationSuggestions(pendingTransactions, candidateItems, tasas, latestRate),
    [pendingTransactions, candidateItems, tasas, latestRate],
  );

  const visibleSuggestions = useMemo(
    () =>
      engineResult.allSuggestions.filter(
        (s) => !dismissedKeys.has(`${s.transaction.id}::${s.item.id}`),
      ),
    [engineResult.allSuggestions, dismissedKeys],
  );

  const visibleExactMatches = useMemo(
    () => visibleSuggestions.filter((s) => s.tier === 'exact'),
    [visibleSuggestions],
  );

  const parsedPreview = useMemo(() => {
    if (!showImportModal || rawRows.length === 0) return null;
    return parseStatementRows(rawRows, {
      profile: selectedProfile,
      currency: importCurrency,
      fileName: importFileName,
      mappingOverride: showAdvancedMapping ? mappingOverride : undefined,
      existingTxs: allTransactions,
    });
  }, [
    showImportModal,
    rawRows,
    selectedProfile,
    importCurrency,
    importFileName,
    showAdvancedMapping,
    mappingOverride,
    allTransactions,
  ]);

  const formatTxAmount = (tx: BankTransaction) => {
    const isVES = tx.csv_metadata?.moneda === 'VES';
    return isVES ? formatVesCurrency(tx.monto) : formatCurrency(tx.monto);
  };

  const getTxUsdSubtitle = (tx: BankTransaction) => {
    if (tx.csv_metadata?.moneda !== 'VES') return null;
    const rate = resolveBcvRateForDate(tx.fecha, tasas, latestRate);
    if (!rate) return 'Sin tasa BCV disponible';
    return `Equiv. ${formatCurrency(tx.monto / rate)} (BCV ${rate.toFixed(4)})`;
  };

  const handleStatementFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const { headers, rows } = await parseStatementFile(file);
      if (rows.length === 0) {
        showNotice('El archivo seleccionado no contiene filas de movimientos.', 'error');
        return;
      }
      setImportFileName(file.name);
      setRawHeaders(headers);
      setRawRows(rows);
      setSelectedProfile('auto');
      setImportCurrency('VES');
      setShowAdvancedMapping(false);
      setMappingOverride({});
      setShowImportModal(true);
    } catch (err) {
      console.error('Error parsing statement file:', err);
      showNotice(
        err instanceof Error ? err.message : 'No se pudo leer el extracto bancario.',
        'error',
      );
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleConfirmImport = async () => {
    if (!parsedPreview || parsedPreview.newTransactions.length === 0) {
      showNotice('No hay movimientos nuevos válidos para importar.', 'error');
      return;
    }

    setSubmitting(true);
    try {
      await api.importBankTransactions(parsedPreview.newTransactions);
      setShowImportModal(false);
      setRawRows([]);
      setRawHeaders([]);
      setDismissedKeys(new Set());
      await loadData();
      setActiveTab('sugerencias');
      showNotice(
        `Extracto importado (${parsedPreview.newTransactions.length} nuevos, ${parsedPreview.duplicates.length} duplicados omitidos).`,
        'success',
      );
    } catch (err) {
      console.error('Error importing bank transactions:', err);
      showNotice('Error al guardar los movimientos importados en el sistema.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleApproveSuggestion = async (suggestion: ReconciliationMatchSuggestion) => {
    setSubmitting(true);
    try {
      const kind = suggestion.item.tipo === 'gasto' ? 'expense' : 'donation';
      const result = await api.reconcileBatch([
        {
          kind,
          recordId: suggestion.item.id,
          transactionId: suggestion.transaction.id,
        },
      ]);
      if (result.failed.length > 0) {
        showNotice(result.failed[0].error, 'error');
      } else {
        showNotice('Movimiento conciliado correctamente.', 'success');
      }
      await loadData();
    } catch (err) {
      console.error('Error approving suggestion:', err);
      showNotice('No se pudo conciliar el movimiento seleccionado.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleApproveAllExact = async () => {
    if (visibleExactMatches.length === 0) return;
    setSubmitting(true);
    try {
      const pairs = visibleExactMatches.map((s) => ({
        kind: (s.item.tipo === 'gasto' ? 'expense' : 'donation') as 'expense' | 'donation',
        recordId: s.item.id,
        transactionId: s.transaction.id,
      }));
      const result = await api.reconcileBatch(pairs);
      await loadData();
      if (result.failed.length > 0) {
        showNotice(
          `Se conciliaron ${result.reconciled.length} movimientos y ${result.failed.length} requieren revisión manual.`,
          'error',
        );
      } else {
        showNotice(
          `Se aprobaron y conciliaron ${result.reconciled.length} coincidencias exactas.`,
          'success',
        );
      }
    } catch (err) {
      console.error('Error in batch reconciliation:', err);
      showNotice('Error al ejecutar la conciliación en lote.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDismissSuggestion = (suggestion: ReconciliationMatchSuggestion) => {
    setDismissedKeys((prev) => {
      const next = new Set(prev);
      next.add(`${suggestion.transaction.id}::${suggestion.item.id}`);
      return next;
    });
  };

  const handleManualReconcile = async () => {
    if (!selectedTx || !selectedItem) return;
    setSubmitting(true);
    try {
      if (selectedItem.tipo === 'gasto') {
        await api.reconcileExpense(selectedItem.id, selectedTx.id);
      } else {
        await api.reconcileDonation(selectedItem.id, selectedTx.id);
      }
      setSelectedTx(null);
      setSelectedItem(null);
      await loadData();
      showNotice('Conciliación manual registrada exitosamente.', 'success');
    } catch (err) {
      console.error('Error in manual reconciliation:', err);
      showNotice('No se pudo completar la conciliación manual.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const filteredPendingTxs = useMemo(() => {
    const q = manualSearch.trim().toLowerCase();
    if (!q) return pendingTransactions;
    return pendingTransactions.filter(
      (tx) =>
        tx.referencia.toLowerCase().includes(q) ||
        tx.descripcion.toLowerCase().includes(q) ||
        tx.fecha.includes(q),
    );
  }, [pendingTransactions, manualSearch]);

  const filteredPendingItems = useMemo(() => {
    const q = manualSearch.trim().toLowerCase();
    if (!q) return reconciliationItems;
    return reconciliationItems.filter(
      (item) =>
        item.descripcion.toLowerCase().includes(q) ||
        item.fecha.includes(q) ||
        (item.actor && item.actor.toLowerCase().includes(q)),
    );
  }, [reconciliationItems, manualSearch]);

  const reconciliationRate =
    allTransactions.length > 0
      ? Math.round((reconciledTransactions.length / allTransactions.length) * 100)
      : 0;

  return (
    <div className="rec-page animate-fade-in-up" data-testid="reconciliation-page">
      {/* Cabecera */}
      <div className="rec-header">
        <div>
          <h1 className="rec-title">Conciliación Bancaria Automatizada</h1>
          <p className="rec-subtitle">
            Importa extractos de Banesco, Mercantil o Banco de Venezuela (CSV / Excel), detecta
            duplicados y aprueba coincidencias exactas en 1 clic.
          </p>
        </div>

        <div className="rec-actions">
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,.txt,.xlsx,.xls"
            style={{ display: 'none' }}
            onChange={handleStatementFileSelect}
            data-testid="statement-file-input"
          />
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => fileInputRef.current?.click()}
            disabled={submitting}
          >
            <Upload size={16} /> Importar Extracto (CSV / Excel)
          </button>
          <button
            type="button"
            className="btn btn-outline"
            onClick={() => void loadData()}
            disabled={loading || submitting}
          >
            <RefreshCw size={15} /> Actualizar
          </button>
        </div>
      </div>

      {/* Feedback */}
      {feedback && (
        <div
          role="status"
          className={`rec-banner ${
            feedback.type === 'success' ? 'rec-banner--success' : 'rec-banner--error'
          }`}
        >
          <span>{feedback.msg}</span>
          <button
            type="button"
            aria-label="Cerrar notificación"
            onClick={() => setFeedback(null)}
            style={{
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              color: 'inherit',
              display: 'inline-flex',
            }}
          >
            <X size={16} />
          </button>
        </div>
      )}

      {/* KPIs */}
      <div className="rec-kpi-grid">
        <div className="rec-kpi-card">
          <span className="rec-kpi-label">Pendientes en Banco</span>
          <span className="rec-kpi-value">{pendingTransactions.length}</span>
          <span className="rec-kpi-sub">Movimientos sin conciliar</span>
        </div>
        <div className="rec-kpi-card">
          <span className="rec-kpi-label">Pendientes en Libros</span>
          <span className="rec-kpi-value">{reconciliationItems.length}</span>
          <span className="rec-kpi-sub">Ingresos y gastos por emparejar</span>
        </div>
        <div className="rec-kpi-card">
          <span className="rec-kpi-label">Coincidencias Exactas</span>
          <span className="rec-kpi-value" style={{ color: '#059669' }}>
            {visibleExactMatches.length}
          </span>
          <span className="rec-kpi-sub">Confianza ≥ 95% listas para aprobar</span>
        </div>
        <div className="rec-kpi-card">
          <span className="rec-kpi-label">Avance Conciliado</span>
          <span className="rec-kpi-value" style={{ color: 'var(--primary)' }}>
            {reconciliationRate}%
          </span>
          <span className="rec-kpi-sub">
            {reconciledTransactions.length} de {allTransactions.length} movimientos
          </span>
        </div>
      </div>

      {/* Pestañas internas */}
      <div className="rec-tabs" role="tablist" aria-label="Vistas de conciliación">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'sugerencias'}
          className={`rec-tab-btn ${activeTab === 'sugerencias' ? 'rec-tab-btn--active' : ''}`}
          onClick={() => setActiveTab('sugerencias')}
        >
          <Sparkles size={15} />
          <span>Sugerencias Automáticas</span>
          <span className="rec-tab-count">{visibleSuggestions.length}</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'manual'}
          className={`rec-tab-btn ${activeTab === 'manual' ? 'rec-tab-btn--active' : ''}`}
          onClick={() => setActiveTab('manual')}
        >
          <ArrowLeftRight size={15} />
          <span>Conciliación Manual</span>
          <span className="rec-tab-count">{pendingTransactions.length}</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'historial'}
          className={`rec-tab-btn ${activeTab === 'historial' ? 'rec-tab-btn--active' : ''}`}
          onClick={() => setActiveTab('historial')}
        >
          <CheckCircle2 size={15} />
          <span>Conciliados</span>
          <span className="rec-tab-count">{reconciledTransactions.length}</span>
        </button>
      </div>

      {/* Contenido de pestañas */}
      {loading ? (
        <div className="rec-panel" style={{ textAlign: 'center', padding: '2rem' }}>
          Analizando movimientos bancarios y registros contables...
        </div>
      ) : activeTab === 'sugerencias' ? (
        <div className="rec-suggestion-list">
          {visibleExactMatches.length > 0 && (
            <div className="rec-batch-bar">
              <div>
                <strong style={{ color: '#0f172a', fontSize: '0.95rem' }}>
                  {visibleExactMatches.length}{' '}
                  {visibleExactMatches.length === 1
                    ? 'coincidencia exacta detectada'
                    : 'coincidencias exactas detectadas'}{' '}
                  (≥ 95%)
                </strong>
                <div style={{ fontSize: '0.8rem', color: '#475569' }}>
                  Verificadas por referencia, monto y fecha. Confirma en 1 clic bajo control interno
                  COSO.
                </div>
              </div>
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleApproveAllExact}
                disabled={submitting}
              >
                <CheckCheck size={16} /> Aprobar {visibleExactMatches.length} exactas
              </button>
            </div>
          )}

          {visibleSuggestions.length === 0 ? (
            <div className="rec-panel" style={{ textAlign: 'center', padding: '2.25rem' }}>
              <FileSpreadsheet
                size={32}
                style={{ margin: '0 auto 0.5rem', color: '#94a3b8' }}
                aria-hidden="true"
              />
              <strong style={{ color: '#0f172a' }}>
                No hay sugerencias automáticas pendientes
              </strong>
              <p style={{ color: '#64748b', fontSize: '0.86rem', margin: '0.25rem 0 0' }}>
                Importa un nuevo extracto bancario o revisa la pestaña{' '}
                <strong>Conciliación Manual</strong> para emparejar movimientos sin referencia.
              </p>
            </div>
          ) : (
            visibleSuggestions.map((s) => (
              <div
                key={`${s.transaction.id}::${s.item.id}`}
                className="rec-suggestion-card"
                data-testid="suggestion-card"
              >
                <div className="rec-suggestion-top">
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.5rem',
                      flexWrap: 'wrap',
                    }}
                  >
                    <span
                      className={`rec-confidence ${
                        s.tier === 'exact' ? 'rec-confidence--exact' : 'rec-confidence--suggested'
                      }`}
                    >
                      {s.score}% · {s.tier === 'exact' ? 'Coincidencia Exacta' : 'Sugerencia'}
                    </span>
                    <div className="rec-reasons">
                      {s.reasons.map((r) => (
                        <span key={r} className="rec-reason-chip">
                          {r}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: '0.45rem' }}>
                    <button
                      type="button"
                      className="btn btn-soft-success"
                      style={{ minHeight: '36px', padding: '0.35rem 0.85rem', fontSize: '0.8rem' }}
                      onClick={() => void handleApproveSuggestion(s)}
                      disabled={submitting}
                    >
                      Conciliar
                    </button>
                    <button
                      type="button"
                      className="btn btn-outline"
                      style={{ minHeight: '36px', padding: '0.35rem 0.75rem', fontSize: '0.8rem' }}
                      onClick={() => handleDismissSuggestion(s)}
                      disabled={submitting}
                    >
                      Descartar
                    </button>
                  </div>
                </div>

                <div className="rec-pair-grid">
                  <div className="rec-side-box">
                    <span className="rec-side-tag">Banco · Ref. {s.transaction.referencia}</span>
                    <span
                      className="rec-side-amount"
                      style={{ color: s.transaction.monto >= 0 ? '#059669' : '#dc2626' }}
                    >
                      {formatTxAmount(s.transaction)}
                    </span>
                    <span className="rec-side-desc">{s.transaction.descripcion}</span>
                    <span className="rec-side-meta">
                      {formatDateForFrontEnd(s.transaction.fecha)}
                      {getTxUsdSubtitle(s.transaction)
                        ? ` · ${getTxUsdSubtitle(s.transaction)}`
                        : ''}
                    </span>
                  </div>

                  <ArrowLeftRight size={18} style={{ color: '#94a3b8', justifySelf: 'center' }} />

                  <div className="rec-side-box">
                    <span className="rec-side-tag">
                      Libros · {s.item.tipo === 'donacion' ? 'Ingreso / Aporte' : 'Gasto / Egreso'}
                    </span>
                    <span className="rec-side-amount" style={{ color: 'var(--primary)' }}>
                      {formatCurrency(s.item.montoUsd)}
                    </span>
                    <span className="rec-side-desc">{s.item.descripcion}</span>
                    <span className="rec-side-meta">
                      {formatDateForFrontEnd(s.item.fecha)}
                      {s.amountDiffUsd !== null && s.amountDiffUsd > 0.01
                        ? ` · Dif. ${formatCurrency(s.amountDiffUsd)}`
                        : ''}
                    </span>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      ) : activeTab === 'manual' ? (
        <div style={{ display: 'grid', gap: '1rem' }}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              gap: '0.75rem',
              flexWrap: 'wrap',
            }}
          >
            <div style={{ position: 'relative', flex: '1 1 280px', maxWidth: '420px' }}>
              <Search
                size={15}
                style={{
                  position: 'absolute',
                  left: '0.75rem',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: '#94a3b8',
                }}
              />
              <input
                type="search"
                value={manualSearch}
                onChange={(e) => setManualSearch(e.target.value)}
                placeholder="Buscar por referencia, donante, descripción o fecha..."
                style={{
                  width: '100%',
                  padding: '0.55rem 0.75rem 0.55rem 2.2rem',
                  borderRadius: '10px',
                  border: '1px solid #cbd5e1',
                  fontSize: '0.86rem',
                }}
              />
            </div>

            {selectedTx && selectedItem && (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void handleManualReconcile()}
                disabled={submitting}
              >
                <CheckCircle2 size={16} /> Conciliar par seleccionado
              </button>
            )}
          </div>

          <div className="rec-split-grid">
            <div className="rec-panel">
              <strong style={{ fontSize: '0.92rem' }}>
                Movimientos Bancarios Pendientes ({filteredPendingTxs.length})
              </strong>
              {filteredPendingTxs.length === 0 ? (
                <p style={{ color: '#64748b', fontSize: '0.84rem' }}>
                  No hay movimientos bancarios pendientes.
                </p>
              ) : (
                filteredPendingTxs.map((tx) => (
                  <button
                    key={tx.id}
                    type="button"
                    className={`rec-item-row ${
                      selectedTx?.id === tx.id ? 'rec-item-row--selected' : ''
                    }`}
                    onClick={() => setSelectedTx(tx)}
                  >
                    <div
                      style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem' }}
                    >
                      <strong style={{ fontSize: '0.84rem' }}>Ref. {tx.referencia}</strong>
                      <span
                        className="font-numeric"
                        style={{
                          fontWeight: 700,
                          color: tx.monto >= 0 ? '#059669' : '#dc2626',
                        }}
                      >
                        {formatTxAmount(tx)}
                      </span>
                    </div>
                    <div style={{ fontSize: '0.8rem', color: '#334155', marginTop: '0.2rem' }}>
                      {tx.descripcion}
                    </div>
                    <div style={{ fontSize: '0.73rem', color: '#64748b', marginTop: '0.2rem' }}>
                      {formatDateForFrontEnd(tx.fecha)}
                      {getTxUsdSubtitle(tx) ? ` · ${getTxUsdSubtitle(tx)}` : ''}
                    </div>
                  </button>
                ))
              )}
            </div>

            <div className="rec-panel">
              <strong style={{ fontSize: '0.92rem' }}>
                Ingresos y Gastos Pendientes ({filteredPendingItems.length})
              </strong>
              {filteredPendingItems.length === 0 ? (
                <p style={{ color: '#64748b', fontSize: '0.84rem' }}>
                  No hay registros pendientes en libros.
                </p>
              ) : (
                filteredPendingItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className={`rec-item-row ${
                      selectedItem?.id === item.id ? 'rec-item-row--selected' : ''
                    }`}
                    onClick={() => setSelectedItem(item)}
                  >
                    <div
                      style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem' }}
                    >
                      <strong style={{ fontSize: '0.84rem' }}>
                        {item.tipo === 'donacion' ? 'Ingreso' : 'Gasto'}
                      </strong>
                      <span
                        className="font-numeric"
                        style={{ fontWeight: 700, color: 'var(--primary)' }}
                      >
                        {formatCurrency(item.monto)}
                      </span>
                    </div>
                    <div style={{ fontSize: '0.8rem', color: '#334155', marginTop: '0.2rem' }}>
                      {item.descripcion}
                    </div>
                    <div style={{ fontSize: '0.73rem', color: '#64748b', marginTop: '0.2rem' }}>
                      {formatDateForFrontEnd(item.fecha)}
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="rec-panel">
          <strong style={{ fontSize: '0.92rem' }}>
            Movimientos Conciliados ({reconciledTransactions.length})
          </strong>
          {reconciledTransactions.length === 0 ? (
            <p style={{ color: '#64748b', fontSize: '0.84rem' }}>
              Aún no hay movimientos bancarios conciliados.
            </p>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.84rem' }}>
                <thead>
                  <tr
                    style={{
                      borderBottom: '1px solid #e2e8f0',
                      textAlign: 'left',
                      color: '#64748b',
                    }}
                  >
                    <th style={{ padding: '0.6rem 0.5rem' }}>Fecha</th>
                    <th style={{ padding: '0.6rem 0.5rem' }}>Referencia</th>
                    <th style={{ padding: '0.6rem 0.5rem' }}>Descripción</th>
                    <th style={{ padding: '0.6rem 0.5rem', textAlign: 'right' }}>Monto</th>
                  </tr>
                </thead>
                <tbody>
                  {reconciledTransactions.map((tx) => (
                    <tr key={tx.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                      <td style={{ padding: '0.6rem 0.5rem', whiteSpace: 'nowrap' }}>
                        {formatDateForFrontEnd(tx.fecha)}
                      </td>
                      <td style={{ padding: '0.6rem 0.5rem', fontWeight: 600 }}>{tx.referencia}</td>
                      <td style={{ padding: '0.6rem 0.5rem' }}>{tx.descripcion}</td>
                      <td
                        className="font-numeric"
                        style={{
                          padding: '0.6rem 0.5rem',
                          textAlign: 'right',
                          fontWeight: 700,
                          color: tx.monto >= 0 ? '#059669' : '#dc2626',
                        }}
                      >
                        {formatTxAmount(tx)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Modal de Importación Inteligente (Banesco, Mercantil, BDV + Deduplicación) */}
      {showImportModal && parsedPreview && (
        <div
          className="rec-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Importar extracto bancario"
        >
          <div className="rec-modal">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <h2 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 800 }}>
                  Importar Extracto Bancario
                </h2>
                <p style={{ margin: '0.15rem 0 0', fontSize: '0.82rem', color: '#64748b' }}>
                  Archivo: <strong>{importFileName}</strong> ({parsedPreview.totalRows} filas
                  leídas)
                </p>
              </div>
              <button
                type="button"
                aria-label="Cerrar modal"
                onClick={() => setShowImportModal(false)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748b' }}
              >
                <X size={20} />
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
              <label
                style={{ display: 'grid', gap: '0.3rem', fontSize: '0.82rem', fontWeight: 600 }}
              >
                Perfil de Banco
                <select
                  value={selectedProfile}
                  onChange={(e) => {
                    const nextProfile = e.target.value as BankProfileId;
                    setSelectedProfile(nextProfile);
                    const meta = BANK_PROFILES.find((p) => p.id === nextProfile);
                    if (meta) setImportCurrency(meta.defaultCurrency);
                  }}
                  style={{ padding: '0.5rem', borderRadius: '8px', border: '1px solid #cbd5e1' }}
                >
                  {BANK_PROFILES.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </label>

              <label
                style={{ display: 'grid', gap: '0.3rem', fontSize: '0.82rem', fontWeight: 600 }}
              >
                Moneda del Extracto
                <select
                  value={importCurrency}
                  onChange={(e) => setImportCurrency(e.target.value as 'VES' | 'USD')}
                  style={{ padding: '0.5rem', borderRadius: '8px', border: '1px solid #cbd5e1' }}
                >
                  <option value="VES">Bolívares (VES)</option>
                  <option value="USD">Dólares (USD)</option>
                </select>
              </label>
            </div>

            <div style={{ fontSize: '0.78rem', color: '#475569' }}>
              Perfil detectado: <strong>{parsedPreview.detectedProfile.toUpperCase()}</strong>
            </div>

            <div className="rec-summary-pills">
              <span className="rec-pill rec-pill--new">
                {parsedPreview.newTransactions.length} Nuevos listos
              </span>
              <span className="rec-pill rec-pill--dup">
                {parsedPreview.duplicates.length} Duplicados omitidos
              </span>
              <span className="rec-pill rec-pill--err">
                {parsedPreview.errors.length} Filas con error
              </span>
            </div>

            <button
              type="button"
              className="btn btn-text"
              style={{ justifySelf: 'start', fontSize: '0.8rem', minHeight: '32px' }}
              onClick={() => setShowAdvancedMapping((prev) => !prev)}
            >
              {showAdvancedMapping
                ? 'Ocultar mapeo manual de columnas'
                : 'Ajustar columnas manualmente'}
            </button>

            {showAdvancedMapping && (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.6rem' }}>
                {(
                  ['fecha', 'referencia', 'descripcion', 'monto', 'debito', 'credito'] as const
                ).map((field) => (
                  <label
                    key={field}
                    style={{ display: 'grid', gap: '0.2rem', fontSize: '0.78rem', fontWeight: 600 }}
                  >
                    Columna {field}
                    <select
                      value={mappingOverride[field] ?? parsedPreview.mapping[field] ?? ''}
                      onChange={(e) =>
                        setMappingOverride((prev) => ({ ...prev, [field]: e.target.value }))
                      }
                      style={{
                        padding: '0.4rem',
                        borderRadius: '8px',
                        border: '1px solid #cbd5e1',
                      }}
                    >
                      <option value="">(Ninguna)</option>
                      {rawHeaders.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
            )}

            <div
              style={{
                display: 'flex',
                justifyContent: 'flex-end',
                gap: '0.6rem',
                marginTop: '0.5rem',
              }}
            >
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => setShowImportModal(false)}
                disabled={submitting}
              >
                Cancelar
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void handleConfirmImport()}
                disabled={submitting || parsedPreview.newTransactions.length === 0}
              >
                Importar {parsedPreview.newTransactions.length} movimientos
              </button>
            </div>
          </div>
        </div>
      )}

      <InternalControlModal isOpen={isCosoModalOpen} onClose={() => setIsCosoModalOpen(false)} />
    </div>
  );
};
