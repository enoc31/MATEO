import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  FileBarChart2,
  Landmark,
  ListTree,
  Receipt,
  RefreshCw,
  Scale,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import type {
  AsientoContable,
  PlanCuentaEkklesia,
  PresupuestoEkklesia,
  UpsertPlanCuentaCommand,
  UpsertPresupuestoEkklesiaCommand,
} from '../../services/ekklesiaAccountingTypes';
import type { PartidaEkklesia, PresupuestoPartidaV2 } from '../../services/ekklesiaV2Types';
import { ekklesiaExpensesApi, type EkklesiaActorContext } from '../../services/ekklesiaExpensesApi';
import { ekklesiaV2Api } from '../../services/ekklesiaV2Api';
import {
  EKKLESIA_EXPENSE_MANAGE_ROLES,
  hasAnyRole,
  rolesOrDefault,
} from '../../utils/rolePermissions';
import { ChartOfAccountsTab } from './ChartOfAccountsTab';
import { EkklesiaBudgetsTab, type SavePresupuestoPartidaCommand } from './EkklesiaBudgetsTab';
import { JournalLedgerTab } from './JournalLedgerTab';

type AccountingTab = 'libro_diario' | 'plan_cuentas' | 'presupuesto';

export const AccountingHub: React.FC = () => {
  const navigate = useNavigate();
  const { profile, activeOng } = useAuth();

  const actor: EkklesiaActorContext = useMemo(
    () => ({
      userId: profile?.id ?? null,
      roles: profile?.roles ?? ['tesorero'],
      ongId: activeOng?.id ?? profile?.ong_id ?? null,
    }),
    [profile?.id, profile?.roles, profile?.ong_id, activeOng?.id],
  );

  return (
    <AccountingHubContent
      navigate={navigate}
      actor={actor}
      tipoOrganizacion={activeOng?.tipo_organizacion}
    />
  );
};

export const AccountingHubContent: React.FC<{
  navigate: (path: string) => void;
  actor?: EkklesiaActorContext;
  tipoOrganizacion?: 'ong' | 'ekklesia';
}> = ({ navigate, actor, tipoOrganizacion }) => {
  const isEkklesia = tipoOrganizacion === 'ekklesia';
  const actorOngId = actor?.ongId ?? 'sim-ekklesia-ong';
  const canManage = hasAnyRole(
    rolesOrDefault(actor?.roles, 'tesorero'),
    EKKLESIA_EXPENSE_MANAGE_ROLES,
  );

  const [activeTab, setActiveTab] = useState<AccountingTab>('libro_diario');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  const [asientos, setAsientos] = useState<AsientoContable[]>([]);
  const [cuentas, setCuentas] = useState<PlanCuentaEkklesia[]>([]);
  const [presupuestos, setPresupuestos] = useState<PresupuestoEkklesia[]>([]);
  const [partidas, setPartidas] = useState<PartidaEkklesia[]>([]);
  const [presupuestosV2, setPresupuestosV2] = useState<PresupuestoPartidaV2[]>([]);

  const showFeedback = useCallback((msg: string, type: 'success' | 'error' = 'success') => {
    setFeedback({ msg, type });
    setTimeout(() => setFeedback((prev) => (prev?.msg === msg ? null : prev)), 5000);
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [cuentasList, presupuestosList, asientosList, v2Overview] = await Promise.all([
        ekklesiaExpensesApi.getPlanCuentas(actorOngId),
        ekklesiaExpensesApi.getPresupuestos(actorOngId),
        ekklesiaExpensesApi.getAsientos(actorOngId),
        ekklesiaV2Api.getOverview(actorOngId).catch((err) => {
          console.warn('No se pudo cargar resumen v2 de presupuestos por partida:', err);
          return null;
        }),
      ]);
      setCuentas(cuentasList);
      setPresupuestos(presupuestosList);
      setAsientos(asientosList);
      if (v2Overview) {
        setPartidas(v2Overview.partidas);
        setPresupuestosV2(v2Overview.presupuestos);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error al cargar el módulo de contabilidad.';
      setLoadError(msg);
      showFeedback(msg, 'error');
    } finally {
      setLoading(false);
    }
  }, [actorOngId, showFeedback]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSaveAccount = async (cmd: UpsertPlanCuentaCommand) => {
    await ekklesiaExpensesApi.upsertPlanCuenta(actorOngId, cmd);
    await loadData();
    showFeedback(`Cuenta ${cmd.codigo} guardada correctamente.`);
  };

  const handleSaveBudget = async (cmd: UpsertPresupuestoEkklesiaCommand) => {
    await ekklesiaExpensesApi.upsertPresupuesto(actorOngId, cmd);
    await loadData();
    showFeedback(`Presupuesto para período ${cmd.periodo} guardado correctamente.`);
  };

  const handleSavePartidaBudget = async (cmd: SavePresupuestoPartidaCommand) => {
    await ekklesiaV2Api.savePresupuestoPartida(actorOngId, cmd);
    await loadData();
    showFeedback(`Presupuesto por partida para período ${cmd.periodo} guardado correctamente.`);
  };

  const tabs: Array<{ id: AccountingTab; label: string; icon: React.ReactNode }> = [
    { id: 'libro_diario', label: 'Libro Diario', icon: <BookOpen size={15} /> },
    { id: 'plan_cuentas', label: 'Plan de Cuentas', icon: <ListTree size={15} /> },
    { id: 'presupuesto', label: 'Presupuesto Ekklesia', icon: <Scale size={15} /> },
  ];

  return (
    <div
      data-testid="accounting-hub"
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
          <h1 style={{ margin: 0, fontSize: '1.55rem', fontWeight: 800, color: 'var(--primary)' }}>
            Contabilidad y Presupuesto
          </h1>
          <p style={{ margin: '0.2rem 0 0', color: '#64748b', fontSize: '0.88rem' }}>
            Libro Diario de partida doble, Plan de Cuentas eclesiástico y control presupuestario
            mensual/anual.
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-outline"
            onClick={() => navigate('/app/expenses')}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.35rem',
              fontSize: '0.84rem',
            }}
          >
            <Receipt size={15} /> Gastos
          </button>
          <button
            type="button"
            className="btn btn-outline"
            onClick={() => navigate('/app/reconciliation')}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.35rem',
              fontSize: '0.84rem',
            }}
          >
            <Landmark size={15} /> Conciliación
          </button>
          {!isEkklesia && (
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => navigate('/app/audit')}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.35rem',
                fontSize: '0.84rem',
              }}
            >
              <FileBarChart2 size={15} /> EEFF <ArrowRight size={13} />
            </button>
          )}
          <button
            type="button"
            className="btn btn-outline"
            onClick={() => void loadData()}
            disabled={loading}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.35rem',
              fontSize: '0.84rem',
            }}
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
        aria-label="Secciones de Contabilidad Ekklesia"
        style={{
          display: 'flex',
          gap: '0.5rem',
          flexWrap: 'wrap',
          borderBottom: '1px solid #e2e8f0',
          paddingBottom: '0.65rem',
        }}
      >
        {tabs.map((tab) => (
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
            {tab.icon}
            <span>{tab.label}</span>
          </button>
        ))}
      </div>

      {loading ? (
        <div className="card" style={{ padding: '2.5rem', textAlign: 'center', color: '#64748b' }}>
          Cargando libro diario, plan de cuentas y presupuestos...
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
          {activeTab === 'libro_diario' && <JournalLedgerTab asientos={asientos} />}
          {activeTab === 'plan_cuentas' && (
            <ChartOfAccountsTab
              cuentas={cuentas}
              canManage={canManage}
              onSaveAccount={handleSaveAccount}
            />
          )}
          {activeTab === 'presupuesto' && (
            <div style={{ display: 'grid', gap: '0.85rem' }}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '0.75rem',
                  padding: '0.75rem 1rem',
                  borderRadius: 'var(--radius-md)',
                  background: '#eef2ff',
                  border: '1px solid #c7d2fe',
                  fontSize: '0.84rem',
                  color: '#3730a3',
                }}
              >
                <span>
                  Gestiona partidas, cuentas contables (5.x), distribución anual/mensual, reglas de
                  sobregiro y traspasos desde el nuevo <strong>Módulo de Presupuestos</strong>.
                </span>
                <button
                  type="button"
                  onClick={() => navigate('/app/presupuestos')}
                  style={{
                    padding: '0.4rem 0.8rem',
                    borderRadius: 'var(--radius-sm)',
                    border: 'none',
                    background: '#4f46e5',
                    color: '#ffffff',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  Ir a Presupuestos →
                </button>
              </div>
              <EkklesiaBudgetsTab
                presupuestos={presupuestos}
                presupuestosV2={presupuestosV2}
                partidas={partidas}
                cuentas={cuentas}
                canManage={canManage}
                onSaveBudget={handleSaveBudget}
                onSavePartidaBudget={handleSavePartidaBudget}
              />
            </div>
          )}
        </>
      )}
    </div>
  );
};
