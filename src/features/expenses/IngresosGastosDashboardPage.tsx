import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Lock, RefreshCw } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { fuenteDeIngresos } from '../../services/fuentes';
import { iglesiaDe } from '../../services/organizacion';
import { IngresosGastosCards } from '../../components/ekklesiaDashboard/IngresosGastosCards';
import { api, type Donation } from '../../services/api';
import { ekklesiaV2Api, type EkklesiaV2ActorContext } from '../../services/ekklesiaV2Api';
import type { TrendDonationInput } from '../../utils/financeTrends';
import {
  EKKLESIA_FINANCE_VIEW_ROLES,
  isMinistryLeaderOnly,
  rolesOrDefault,
} from '../../utils/rolePermissions';
import type { DashboardPeriodo, EkklesiaV2DashboardData } from '../../services/ekklesiaV2Types';

export const IngresosGastosDashboardPage: React.FC = () => {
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
  return <IngresosGastosDashboardContent navigate={navigate} actor={actor} />;
};

export const IngresosGastosDashboardContent: React.FC<{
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
  const [data, setData] = useState<EkklesiaV2DashboardData | null>(null);
  const [donations, setDonations] = useState<Donation[]>([]);
  const [expenses, setExpenses] = useState<TrendDonationInput[]>([]);
  const [loading, setLoading] = useState(!isLeader);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (isLeader) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const [res, donList, expList] = await Promise.all([
        ekklesiaV2Api.getDashboardData(periodo, actorOngId),
        api.getDonations(ingresos).catch(() => []),
        api.getExpenses().catch(() => []),
      ]);
      setData(res);
      setDonations(donList);
      setExpenses(
        expList.map((exp) => ({
          fecha: exp.fecha_gasto,
          monto: exp.monto,
        })),
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo cargar el tablero financiero.');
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
        <h1 style={{ fontSize: '1.3rem' }}>Acceso restringido al tablero financiero</h1>
        <p style={{ fontSize: '0.9rem', color: '#64748b' }}>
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
            Ir a mis solicitudes de gasto
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      style={{
        padding: '1.5rem',
        maxWidth: '1220px',
        margin: '0 auto',
        display: 'grid',
        gap: '1.25rem',
      }}
    >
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
          <h1 style={{ fontSize: '1.5rem' }}>Tablero de Ingresos y Gastos</h1>
          <p style={{ fontSize: '0.88rem', color: '#64748b' }}>
            Resumen ejecutivo de ingresos, ejecución presupuestaria y control de partidas.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.4rem',
            padding: '0.5rem 0.9rem',
            borderRadius: 'var(--radius-sm)',
            border: '1px solid var(--border-color)',
            background: '#ffffff',
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          <RefreshCw size={15} /> Actualizar
        </button>
      </div>

      {errorMsg && (
        <div
          role="alert"
          style={{
            padding: '0.85rem 1rem',
            borderRadius: 'var(--radius-sm)',
            background: '#fef2f2',
            border: '1px solid #fecaca',
            color: '#991b1b',
          }}
        >
          {errorMsg}
        </div>
      )}

      {loading && <p>Cargando tablero de Ingresos y Gastos...</p>}

      {!loading && data && (
        <IngresosGastosCards
          data={data}
          periodo={periodo}
          onPeriodoChange={setPeriodo}
          onNavigate={navigate}
          donations={donations}
          expenses={expenses}
        />
      )}
    </div>
  );
};
