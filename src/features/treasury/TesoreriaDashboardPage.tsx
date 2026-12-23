import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Lock, RefreshCw } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { fuenteDeIngresos } from '../../services/fuentes';
import { iglesiaDe } from '../../services/organizacion';
import { TesoreriaCards } from '../../components/ekklesiaDashboard/TesoreriaCards';
import { ekklesiaV2Api, type EkklesiaV2ActorContext } from '../../services/ekklesiaV2Api';
import {
  EKKLESIA_FINANCE_VIEW_ROLES,
  isMinistryLeaderOnly,
  rolesOrDefault,
} from '../../utils/rolePermissions';
import type { DashboardPeriodo, TesoreriaDashboardData } from '../../services/ekklesiaV2Types';

export const TesoreriaDashboardPage: React.FC = () => {
  const navigate = useNavigate();
  const { profile, activeOng } = useAuth();
  const actor: EkklesiaV2ActorContext = useMemo(
    () => ({
      userId: profile?.id ?? null,
      roles: profile?.roles ?? ['tesorero'],
      ongId: activeOng?.id ?? profile?.ong_id ?? null,
      ingresos: fuenteDeIngresos(profile, iglesiaDe(activeOng) !== null),
    }),
    [profile, activeOng],
  );
  return <TesoreriaDashboardContent navigate={navigate} actor={actor} />;
};

export const TesoreriaDashboardContent: React.FC<{
  navigate: (path: string) => void;
  actor?: EkklesiaV2ActorContext;
}> = ({ navigate, actor }) => {
  const actorOngId = actor?.ongId;
  const ingresos = actor?.ingresos;
  // A Líder de ministerio whose other roles don't open the finance screens.
  const isLeader = isMinistryLeaderOnly(
    rolesOrDefault(actor?.roles, 'tesorero'),
    EKKLESIA_FINANCE_VIEW_ROLES,
  );

  const [periodo, setPeriodo] = useState<DashboardPeriodo>('mes_actual');
  const [data, setData] = useState<TesoreriaDashboardData | null>(null);
  const [loading, setLoading] = useState(!isLeader);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (isLeader) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await ekklesiaV2Api.getTesoreriaDashboardData(periodo, actorOngId, ingresos);
      setData(res);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'No se pudo cargar el tablero de tesorería.',
      );
    } finally {
      setLoading(false);
    }
  }, [ingresos, actorOngId, isLeader, periodo]);

  useEffect(() => {
    void load();
  }, [load]);

  if (isLeader) {
    return (
      <div
        role="alert"
        style={{
          maxWidth: '560px',
          margin: '3rem auto',
          padding: '2rem',
          background: '#ffffff',
          border: '1px solid var(--border-color)',
          borderRadius: 'var(--radius-md)',
          textAlign: 'center',
          display: 'grid',
          gap: '1rem',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'center' }}>
          <Lock size={34} color="var(--warning)" />
        </div>
        <h1 style={{ fontSize: '1.3rem', margin: 0 }}>
          Acceso restringido al tablero de Tesorería
        </h1>
        <p style={{ fontSize: '0.9rem', color: '#64748b', margin: 0 }}>
          Tu rol de Líder de Ministerio solo tiene acceso a tus propias solicitudes de gasto.
        </p>
        <div>
          <button
            type="button"
            onClick={() => navigate('/app/expenses')}
            style={{
              padding: '0.6rem 1.2rem',
              borderRadius: 'var(--radius-sm)',
              border: 'none',
              background: 'var(--primary)',
              color: '#ffffff',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Ir a mis solicitudes
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="td-page">
      <header className="td-header">
        <div className="td-header-copy">
          <h1 className="td-title">Tablero de tesorería</h1>
          <p className="td-subtitle">Flujo de caja, saldos y operaciones que requieren atención.</p>
        </div>
        <div className="td-header-actions">
          <button
            type="button"
            className="td-action-primary"
            onClick={() => navigate('/app/pagos-pendientes')}
          >
            Pagos pendientes
          </button>
          <button
            type="button"
            className="td-action-outline"
            onClick={() => navigate('/app/anticipos')}
          >
            Anticipos
          </button>
          <button
            type="button"
            className="td-action-outline"
            onClick={() => void load()}
            disabled={loading}
            aria-label="Actualizar tablero"
          >
            <RefreshCw size={15} />
            Actualizar
          </button>
        </div>
      </header>

      {errorMsg && (
        <div
          role="alert"
          style={{
            padding: '0.85rem 1rem',
            borderRadius: 'var(--radius-sm)',
            background: '#fef2f2',
            border: '1px solid #fecaca',
            color: '#b91c1c',
            fontSize: '0.88rem',
          }}
        >
          {errorMsg}
        </div>
      )}

      {loading && !data ? (
        <div style={{ padding: '2rem', textAlign: 'center', color: '#64748b' }}>
          Cargando indicadores de tesorería...
        </div>
      ) : data ? (
        <TesoreriaCards
          data={data}
          periodo={periodo}
          onPeriodoChange={setPeriodo}
          onNavigate={navigate}
        />
      ) : null}
    </div>
  );
};

export default TesoreriaDashboardPage;
