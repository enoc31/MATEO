import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Clock,
  CreditCard,
  Plus,
  RefreshCw,
  Scale,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import {
  calculateBudgetImpact,
  findMatchingBudget,
  type AsientoContable,
  type GastoEkklesia,
  type PayEkklesiaExpenseCommand,
  type PlanCuentaEkklesia,
  type PresupuestoEkklesia,
  type RegisterEkklesiaExpenseCommand,
} from '../../services/ekklesiaAccountingTypes';
import { ekklesiaExpensesApi, type EkklesiaActorContext } from '../../services/ekklesiaExpensesApi';
import { formatUsd } from '../../utils/formatters';
import { EkklesiaExpenseFormModal } from './EkklesiaExpenseFormModal';
import { EkklesiaExpensesTable } from './EkklesiaExpensesTable';
import { EkklesiaPayExpenseModal } from './EkklesiaPayExpenseModal';
import { EkklesiaVoidExpenseModal } from './EkklesiaVoidExpenseModal';

type ExpensesTab = 'resumen' | 'listado' | 'por_aprobar' | 'cuentas_por_pagar';

export const ExpensesHub: React.FC = () => {
  const navigate = useNavigate();
  const { profile, activeOng } = useAuth();

  const actor: EkklesiaActorContext = useMemo(
    () => ({
      userId: profile?.id ?? null,
      role: profile?.rol ?? 'tesorero',
      ongId: activeOng?.id ?? profile?.ong_id ?? null,
    }),
    [profile?.id, profile?.rol, profile?.ong_id, activeOng?.id],
  );

  return <ExpensesHubContent navigate={navigate} actor={actor} />;
};

export const ExpensesHubContent: React.FC<{
  navigate: (path: string) => void;
  actor?: EkklesiaActorContext;
}> = ({ navigate, actor }) => {
  const resolvedRole = actor?.role ?? 'tesorero';
  const canManage =
    resolvedRole === 'admin_iglesia' ||
    resolvedRole === 'administrador' ||
    resolvedRole === 'tesorero' ||
    resolvedRole === 'super_admin';
  const canRegister = canManage || resolvedRole === 'lider_ministerio';

  const [activeTab, setActiveTab] = useState<ExpensesTab>('resumen');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  const [gastos, setGastos] = useState<GastoEkklesia[]>([]);
  const [cuentas, setCuentas] = useState<PlanCuentaEkklesia[]>([]);
  const [presupuestos, setPresupuestos] = useState<PresupuestoEkklesia[]>([]);
  const [asientos, setAsientos] = useState<AsientoContable[]>([]);
  const [latestBcvRate, setLatestBcvRate] = useState<number | null>(null);

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [payingGasto, setPayingGasto] = useState<GastoEkklesia | null>(null);
  const [voidingState, setVoidingState] = useState<{
    mode: 'void' | 'reject';
    gasto: GastoEkklesia;
  } | null>(null);
  const [overdraftApproveTarget, setOverdraftApproveTarget] = useState<{
    gasto: GastoEkklesia;
    montoSobregiro: number;
  } | null>(null);
  const [overdraftJustificacion, setOverdraftJustificacion] = useState('');
  const [approvingOverdraft, setApprovingOverdraft] = useState(false);

  const showFeedback = useCallback((msg: string, type: 'success' | 'error' = 'success') => {
    setFeedback({ msg, type });
    setTimeout(() => setFeedback((prev) => (prev?.msg === msg ? null : prev)), 5500);
  }, []);

  const actorOngId = actor?.ongId ?? undefined;

  const loadData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [gastosList, cuentasList, presupuestosList, asientosList, rate] = await Promise.all([
        ekklesiaExpensesApi.getGastos(actorOngId),
        ekklesiaExpensesApi.getPlanCuentas(actorOngId),
        ekklesiaExpensesApi.getPresupuestos(actorOngId),
        ekklesiaExpensesApi.getAsientos(actorOngId),
        ekklesiaExpensesApi.getLatestBcvRate(),
      ]);
      setGastos(gastosList);
      setCuentas(cuentasList);
      setPresupuestos(presupuestosList);
      setAsientos(asientosList);
      setLatestBcvRate(rate);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Error al cargar el módulo de gastos Ekklesia.';
      setLoadError(msg);
      showFeedback(msg, 'error');
    } finally {
      setLoading(false);
    }
  }, [actorOngId, showFeedback]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const activePostedGastos = useMemo(
    () =>
      gastos.filter(
        (g) =>
          g.estado === 'contabilizado' || g.estado === 'pendiente_pago' || g.estado === 'pagado',
      ),
    [gastos],
  );
  const pendingApprovalGastos = useMemo(
    () => gastos.filter((g) => g.estado === 'pendiente_aprobacion'),
    [gastos],
  );
  const pendingPayGastos = useMemo(
    () => gastos.filter((g) => g.estado === 'pendiente_pago'),
    [gastos],
  );
  const overdraftGastos = useMemo(
    () => activePostedGastos.filter((g) => g.en_sobregiro),
    [activePostedGastos],
  );

  const totalContabilizadoUsd = useMemo(
    () => activePostedGastos.reduce((s, g) => s + g.monto_usd, 0),
    [activePostedGastos],
  );
  const totalCxPUsd = useMemo(
    () => pendingPayGastos.reduce((s, g) => s + g.monto_usd, 0),
    [pendingPayGastos],
  );
  const totalPorAprobarUsd = useMemo(
    () => pendingApprovalGastos.reduce((s, g) => s + g.monto_usd, 0),
    [pendingApprovalGastos],
  );
  const totalSobregiroUsd = useMemo(
    () => overdraftGastos.reduce((s, g) => s + g.monto_usd, 0),
    [overdraftGastos],
  );

  const handleRegisterExpense = async (cmd: RegisterEkklesiaExpenseCommand) => {
    const res = await ekklesiaExpensesApi.registerExpense(cmd, actor);
    await loadData();
    if (res.gasto.estado === 'pendiente_aprobacion') {
      showFeedback(`Gasto ${res.gasto.codigo} enviado a aprobación de Tesorería.`);
    } else {
      showFeedback(
        `Gasto ${res.gasto.codigo} contabilizado con asiento #${res.asiento?.numero_asiento ?? ''}.`,
      );
    }
  };

  const handleRequestApprove = async (gasto: GastoEkklesia) => {
    const matched = findMatchingBudget(
      presupuestos,
      gasto.cuenta_gasto_id,
      gasto.fecha_gasto,
      gasto.ministerio_o_fondo,
    );
    const impact = calculateBudgetImpact(matched, gasto.monto_usd);
    if (impact.enSobregiro) {
      setOverdraftJustificacion('');
      setOverdraftApproveTarget({ gasto, montoSobregiro: impact.montoSobregiro });
      return;
    }

    try {
      const res = await ekklesiaExpensesApi.approveExpense(
        gasto.id,
        { autorizar_sobregiro: false, justificacion_sobregiro: null },
        actor,
      );
      await loadData();
      showFeedback(
        `Gasto ${res.gasto.codigo} aprobado y contabilizado (asiento #${res.asiento?.numero_asiento ?? ''}).`,
      );
    } catch (err) {
      showFeedback(err instanceof Error ? err.message : 'No se pudo aprobar el gasto.', 'error');
    }
  };

  const handleConfirmOverdraftApprove = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!overdraftApproveTarget || !overdraftJustificacion.trim()) return;
    setApprovingOverdraft(true);
    try {
      const res = await ekklesiaExpensesApi.approveExpense(
        overdraftApproveTarget.gasto.id,
        {
          autorizar_sobregiro: true,
          justificacion_sobregiro: overdraftJustificacion.trim(),
        },
        actor,
      );
      setOverdraftApproveTarget(null);
      await loadData();
      showFeedback(`Gasto ${res.gasto.codigo} aprobado en sobregiro y contabilizado.`);
    } catch (err) {
      showFeedback(err instanceof Error ? err.message : 'No se pudo aprobar el gasto.', 'error');
    } finally {
      setApprovingOverdraft(false);
    }
  };

  const handlePayExpense = async (cmd: PayEkklesiaExpenseCommand) => {
    if (!payingGasto) return;
    const res = await ekklesiaExpensesApi.payExpense(payingGasto.id, cmd, actor);
    await loadData();
    const fxNote =
      res.diferencial_cambiario_usd !== 0
        ? ` (Diferencial cambiario: ${formatUsd(Math.abs(res.diferencial_cambiario_usd))})`
        : '';
    showFeedback(
      `Pago registrado para ${res.gasto.codigo} · Asiento #${res.asiento_pago.numero_asiento}${fxNote}.`,
    );
  };

  const handleVoidOrRejectConfirm = async (motivo: string) => {
    if (!voidingState) return;
    if (voidingState.mode === 'reject') {
      const res = await ekklesiaExpensesApi.rejectExpense(voidingState.gasto.id, { motivo }, actor);
      await loadData();
      showFeedback(`Gasto ${res.gasto.codigo} rechazado.`);
    } else {
      const res = await ekklesiaExpensesApi.voidExpense(voidingState.gasto.id, { motivo }, actor);
      await loadData();
      showFeedback(
        `Gasto ${res.gasto.codigo} anulado con contra-asiento y presupuesto restaurado.`,
      );
    }
  };

  const visibleTabs: Array<{ id: ExpensesTab; label: string; badge?: number; testId?: string }> = [
    { id: 'resumen', label: 'Resumen' },
    { id: 'listado', label: 'Listado de Gastos' },
    {
      id: 'por_aprobar',
      label: 'Por Aprobar',
      badge: pendingApprovalGastos.length,
      testId: 'pending-approval-badge',
    },
    {
      id: 'cuentas_por_pagar',
      label: 'Cuentas por Pagar',
      badge: pendingPayGastos.length,
      testId: 'pending-cxp-badge',
    },
  ];

  return (
    <div
      data-testid="expenses-hub"
      className="animate-fade-in-up"
      style={{ display: 'grid', gap: '1.25rem' }}
    >
      {/* Header */}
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
              margin: 0,
              fontSize: '1.55rem',
              fontWeight: 800,
              color: 'var(--primary)',
            }}
          >
            Gastos
          </h1>
          <p style={{ margin: '0.2rem 0 0', color: '#64748b', fontSize: '0.88rem' }}>
            Registro de egresos eclesiásticos con imputación automática por partida doble y control
            presupuestario.
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
          {canRegister && (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setShowCreateModal(true)}
              style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}
            >
              <Plus size={16} /> Registrar Gasto
            </button>
          )}
          <button
            type="button"
            className="btn btn-outline"
            onClick={() => void loadData()}
            disabled={loading}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}
          >
            <RefreshCw size={15} /> Actualizar
          </button>
        </div>
      </div>

      {feedback && (
        <div
          role="status"
          style={{
            padding: '0.8rem 1rem',
            borderRadius: '10px',
            backgroundColor: feedback.type === 'error' ? '#fee2e2' : '#ecfdf5',
            color: feedback.type === 'error' ? '#b91c1c' : '#065f46',
            fontWeight: 600,
            fontSize: '0.88rem',
          }}
        >
          {feedback.msg}
        </div>
      )}

      {/* Tabs */}
      <div
        role="tablist"
        aria-label="Secciones de Gastos Ekklesia"
        style={{
          display: 'flex',
          gap: '0.5rem',
          flexWrap: 'wrap',
          borderBottom: '1px solid #e2e8f0',
          paddingBottom: '0.65rem',
        }}
      >
        {visibleTabs.map((tab) => (
          <button
            key={tab.id}
            role="tab"
            type="button"
            aria-selected={activeTab === tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`btn ${activeTab === tab.id ? 'btn-primary' : 'btn-outline'}`}
            style={{
              padding: '0.45rem 0.95rem',
              fontSize: '0.86rem',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.45rem',
            }}
          >
            <span>{tab.label}</span>
            {typeof tab.badge === 'number' && tab.badge > 0 && (
              <span
                data-testid={tab.testId}
                style={{
                  backgroundColor: activeTab === tab.id ? '#ffffff' : '#f59e0b',
                  color: activeTab === tab.id ? 'var(--primary)' : '#ffffff',
                  borderRadius: '999px',
                  padding: '0.05rem 0.45rem',
                  fontSize: '0.72rem',
                  fontWeight: 800,
                }}
              >
                {tab.badge}
              </span>
            )}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="card" style={{ padding: '2.5rem', textAlign: 'center', color: '#64748b' }}>
          Cargando gastos, plan de cuentas y presupuestos...
        </div>
      ) : loadError ? (
        <div
          className="card"
          role="alert"
          style={{
            padding: '2rem',
            textAlign: 'center',
            color: '#b91c1c',
            display: 'grid',
            gap: '0.75rem',
            justifyItems: 'center',
          }}
        >
          <AlertTriangle size={28} />
          <div style={{ fontWeight: 700 }}>{loadError}</div>
          <button type="button" className="btn btn-outline" onClick={() => void loadData()}>
            Reintentar
          </button>
        </div>
      ) : (
        <>
          {activeTab === 'resumen' && (
            <div style={{ display: 'grid', gap: '1rem' }}>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
                  gap: '1rem',
                }}
              >
                <div className="card" style={{ padding: '1.15rem' }}>
                  <div style={{ fontSize: '0.76rem', color: '#64748b', fontWeight: 700 }}>
                    TOTAL CONTABILIZADO (USD)
                  </div>
                  <div
                    className="font-numeric"
                    style={{
                      fontSize: '1.5rem',
                      fontWeight: 800,
                      color: '#059669',
                      marginTop: '0.25rem',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.4rem',
                    }}
                  >
                    <CheckCircle2 size={20} /> {formatUsd(totalContabilizadoUsd)}
                  </div>
                  <div style={{ fontSize: '0.8rem', color: '#64748b' }}>
                    {activePostedGastos.length} gastos contabilizados
                  </div>
                </div>

                <div className="card" style={{ padding: '1.15rem' }}>
                  <div style={{ fontSize: '0.76rem', color: '#64748b', fontWeight: 700 }}>
                    CUENTAS POR PAGAR (USD)
                  </div>
                  <div
                    className="font-numeric"
                    style={{
                      fontSize: '1.5rem',
                      fontWeight: 800,
                      color: pendingPayGastos.length > 0 ? '#d97706' : '#0f172a',
                      marginTop: '0.25rem',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.4rem',
                    }}
                  >
                    <CreditCard size={20} /> {formatUsd(totalCxPUsd)}
                  </div>
                  <div style={{ fontSize: '0.8rem', color: '#64748b' }}>
                    {pendingPayGastos.length} compromisos pendientes
                  </div>
                </div>

                <div className="card" style={{ padding: '1.15rem' }}>
                  <div style={{ fontSize: '0.76rem', color: '#64748b', fontWeight: 700 }}>
                    PENDIENTES DE APROBACIÓN
                  </div>
                  <div
                    className="font-numeric"
                    style={{
                      fontSize: '1.5rem',
                      fontWeight: 800,
                      color: pendingApprovalGastos.length > 0 ? '#d97706' : 'var(--primary)',
                      marginTop: '0.25rem',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.4rem',
                    }}
                  >
                    <Clock size={20} /> {pendingApprovalGastos.length}
                  </div>
                  <div className="font-numeric" style={{ fontSize: '0.8rem', color: '#64748b' }}>
                    Monto: {formatUsd(totalPorAprobarUsd)}
                  </div>
                </div>

                <div className="card" style={{ padding: '1.15rem' }}>
                  <div style={{ fontSize: '0.76rem', color: '#64748b', fontWeight: 700 }}>
                    GASTOS EN SOBREGIRO
                  </div>
                  <div
                    className="font-numeric"
                    style={{
                      fontSize: '1.5rem',
                      fontWeight: 800,
                      color: overdraftGastos.length > 0 ? '#dc2626' : '#64748b',
                      marginTop: '0.25rem',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.4rem',
                    }}
                  >
                    <AlertTriangle size={20} /> {overdraftGastos.length}
                  </div>
                  <div className="font-numeric" style={{ fontSize: '0.8rem', color: '#64748b' }}>
                    Monto: {formatUsd(totalSobregiroUsd)}
                  </div>
                </div>
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
                  gap: '1rem',
                }}
              >
                <div className="card" style={{ padding: '1.2rem', display: 'grid', gap: '0.6rem' }}>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.5rem',
                      color: 'var(--primary)',
                    }}
                  >
                    <BookOpen size={19} />
                    <strong>Contabilidad y Libro Diario</strong>
                  </div>
                  <p style={{ margin: 0, fontSize: '0.85rem', color: '#475569' }}>
                    Consulta los asientos de partida doble generados, el Plan de Cuentas Ekklesia y
                    las reversiones.
                  </p>
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => navigate('/app/accounting')}
                    style={{
                      justifySelf: 'start',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.35rem',
                    }}
                  >
                    Ir a Contabilidad <ArrowRight size={15} />
                  </button>
                </div>

                <div className="card" style={{ padding: '1.2rem', display: 'grid', gap: '0.6rem' }}>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.5rem',
                      color: 'var(--primary)',
                    }}
                  >
                    <Scale size={19} />
                    <strong>Presupuesto Ekklesia</strong>
                  </div>
                  <p style={{ margin: 0, fontSize: '0.85rem', color: '#475569' }}>
                    Cada gasto contabilizado rebaja automáticamente la partida presupuestaria de su
                    cuenta 5.x.x.
                  </p>
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => setActiveTab('listado')}
                    style={{
                      justifySelf: 'start',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.35rem',
                    }}
                  >
                    Ver Listado de Gastos <ArrowRight size={15} />
                  </button>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'listado' && (
            <EkklesiaExpensesTable
              gastos={gastos}
              cuentas={cuentas}
              asientos={asientos}
              canManage={canManage}
              onApprove={(g) => void handleRequestApprove(g)}
              onReject={(g) => setVoidingState({ mode: 'reject', gasto: g })}
              onPay={(g) => setPayingGasto(g)}
              onVoid={(g) => setVoidingState({ mode: 'void', gasto: g })}
            />
          )}

          {activeTab === 'por_aprobar' && (
            <EkklesiaExpensesTable
              gastos={pendingApprovalGastos}
              cuentas={cuentas}
              asientos={asientos}
              canManage={canManage}
              onApprove={(g) => void handleRequestApprove(g)}
              onReject={(g) => setVoidingState({ mode: 'reject', gasto: g })}
              onPay={(g) => setPayingGasto(g)}
              onVoid={(g) => setVoidingState({ mode: 'void', gasto: g })}
              emptyTitle="No hay gastos pendientes de aprobación"
              emptySubtitle="Los gastos registrados por líderes de ministerio aparecerán aquí para revisión de Tesorería."
            />
          )}

          {activeTab === 'cuentas_por_pagar' && (
            <EkklesiaExpensesTable
              gastos={pendingPayGastos}
              cuentas={cuentas}
              asientos={asientos}
              canManage={canManage}
              onApprove={(g) => void handleRequestApprove(g)}
              onReject={(g) => setVoidingState({ mode: 'reject', gasto: g })}
              onPay={(g) => setPayingGasto(g)}
              onVoid={(g) => setVoidingState({ mode: 'void', gasto: g })}
              emptyTitle="No hay cuentas por pagar pendientes"
              emptySubtitle="Los gastos devengados (modalidad Por Pagar) se liquidan desde esta pestaña."
            />
          )}
        </>
      )}

      {showCreateModal && (
        <EkklesiaExpenseFormModal
          cuentas={cuentas}
          presupuestos={presupuestos}
          latestBcvRate={latestBcvRate}
          userRole={resolvedRole}
          onClose={() => setShowCreateModal(false)}
          onSubmit={handleRegisterExpense}
        />
      )}

      {payingGasto && (
        <EkklesiaPayExpenseModal
          gasto={payingGasto}
          cuentas={cuentas}
          latestBcvRate={latestBcvRate}
          onClose={() => setPayingGasto(null)}
          onSubmit={handlePayExpense}
        />
      )}

      {voidingState && (
        <EkklesiaVoidExpenseModal
          mode={voidingState.mode}
          gasto={voidingState.gasto}
          onClose={() => setVoidingState(null)}
          onConfirm={handleVoidOrRejectConfirm}
        />
      )}

      {overdraftApproveTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="approve-overdraft-title"
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.55)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '1rem',
            zIndex: 1000,
          }}
        >
          <form
            className="card"
            onSubmit={(e) => void handleConfirmOverdraftApprove(e)}
            style={{
              width: '100%',
              maxWidth: '480px',
              padding: '1.35rem',
              display: 'grid',
              gap: '0.85rem',
            }}
          >
            <h2
              id="approve-overdraft-title"
              style={{ margin: 0, fontSize: '1.08rem', fontWeight: 800, color: '#b91c1c' }}
            >
              Autorizar Aprobación en Sobregiro
            </h2>
            <p style={{ margin: 0, fontSize: '0.84rem', color: '#475569' }}>
              Aprobar <strong>{overdraftApproveTarget.gasto.codigo}</strong> excede el presupuesto
              disponible por{' '}
              <strong className="font-numeric">
                {formatUsd(overdraftApproveTarget.montoSobregiro)}
              </strong>
              . Ingresa una justificación obligatoria para auditoría.
            </p>
            <textarea
              className="form-control"
              rows={3}
              placeholder="Justificación del sobregiro..."
              value={overdraftJustificacion}
              onChange={(e) => setOverdraftJustificacion(e.target.value)}
              required
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => setOverdraftApproveTarget(null)}
                disabled={approvingOverdraft}
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={approvingOverdraft || !overdraftJustificacion.trim()}
              >
                {approvingOverdraft ? 'Aprobando...' : 'Autorizar y Contabilizar'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
