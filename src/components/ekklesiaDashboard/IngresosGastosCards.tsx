import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownCircle,
  ArrowUpCircle,
  CheckCircle2,
  ClipboardList,
  Gauge,
  ShieldAlert,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { DashboardPeriodo, EkklesiaV2DashboardData } from '../../services/ekklesiaV2Types';
import { formatBudgetDisplayName, formatUsd, formatVes } from '../../utils/formatters';
import {
  buildIncomeExpenseDailyTrend,
  buildIncomeExpenseMonthlyTrend,
  type TrendDonationInput,
} from '../../utils/financeTrends';

export interface IngresosGastosCardsProps {
  data: EkklesiaV2DashboardData;
  periodo: DashboardPeriodo;
  onPeriodoChange: (periodo: DashboardPeriodo) => void;
  onNavigate?: (path: string) => void;
  donations?: readonly TrendDonationInput[];
  expenses?: readonly TrendDonationInput[];
}

type TrendRange = '30d' | '6m' | '12m';

const RANGE_OPTIONS: ReadonlyArray<{ value: TrendRange; label: string; testId: string }> = [
  { value: '30d', label: '30 Días', testId: 'ig-trend-range-30d' },
  { value: '6m', label: '6 meses', testId: 'ig-trend-range-6' },
  { value: '12m', label: '12 meses', testId: 'ig-trend-range-12' },
];

const CATEGORY_COLORS = [
  'var(--primary)',
  '#059669',
  '#0ea5e9',
  '#d97706',
  '#7c3aed',
  '#db2777',
  '#64748b',
];

const AXIS_STYLE = { stroke: '#64748b', fontSize: 11, tickLine: false } as const;

const chartCardStyle: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: '0.75rem',
  padding: '1.15rem',
};

const chartBoxStyle: React.CSSProperties = { width: '100%', height: '260px' };

const breakdownGridStyle: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))',
  gap: '1rem',
};

const emptyChartStyle: React.CSSProperties = {
  display: 'flex',
  height: '100%',
  minHeight: '180px',
  alignItems: 'center',
  justifyContent: 'center',
  textAlign: 'center',
  color: 'var(--neutral-dark)',
  opacity: 0.65,
  fontSize: '0.85rem',
  padding: '0 1rem',
};

const money = (value: number | string): string => formatUsd(Number(value));

const compactMoney = (value: number | string): string => {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return '$0';
  if (Math.abs(amount) >= 1000) {
    const thousands = amount / 1000;
    const text =
      Math.abs(thousands % 1) < 0.05
        ? String(Math.round(thousands))
        : thousands.toFixed(1).replace('.', ',');
    return `$${text}k`;
  }
  return `$${Math.round(amount)}`;
};

const PERIODO_OPTIONS: ReadonlyArray<{ value: DashboardPeriodo; label: string }> = [
  { value: 'mes_actual', label: 'Mes actual' },
  { value: 'mes_anterior', label: 'Mes anterior' },
  { value: 'trimestre', label: 'Trimestre' },
  { value: 'anio', label: 'Año' },
];

const SEMAFORO_STYLES: Record<
  'normal' | 'alerta' | 'sobregiro',
  { bg: string; color: string; label: string }
> = {
  normal: { bg: '#ecfdf5', color: '#047857', label: 'Saludable' },
  alerta: { bg: '#fffbeb', color: '#b45309', label: 'Cerca del límite' },
  sobregiro: { bg: '#fef2f2', color: '#b91c1c', label: 'En sobregiro' },
};

const cardStyle = (highlight: boolean): React.CSSProperties => ({
  background: '#ffffff',
  borderRadius: 'var(--radius-md)',
  border: highlight ? '1.5px solid var(--primary)' : '1px solid var(--border-color)',
  boxShadow: highlight ? 'var(--shadow-md)' : 'var(--shadow-sm)',
  padding: '1.15rem',
  display: 'flex',
  flexDirection: 'column',
  gap: '0.75rem',
});

export const IngresosGastosCards: React.FC<IngresosGastosCardsProps> = ({
  data,
  periodo,
  onPeriodoChange,
  onNavigate,
  donations = [],
  expenses = [],
}) => {
  const [trendRange, setTrendRange] = useState<TrendRange>('6m');
  const rate = data.tasa_bcv || 1;
  const sem = SEMAFORO_STYLES[data.ejecucion_global.semaforo];

  const trendSeries = useMemo(
    () =>
      trendRange === '30d'
        ? buildIncomeExpenseDailyTrend(donations, expenses, { days: 30 })
        : buildIncomeExpenseMonthlyTrend(donations, expenses, {
            months: trendRange === '12m' ? 12 : 6,
          }),
    [donations, expenses, trendRange],
  );
  const hasTrendData = donations.length > 0 || expenses.length > 0;
  const trendIncomesTotal = useMemo(
    () => trendSeries.reduce((acc, p) => acc + p.ingresosUsd, 0),
    [trendSeries],
  );
  const trendExpensesTotal = useMemo(
    () => trendSeries.reduce((acc, p) => acc + p.gastosUsd, 0),
    [trendSeries],
  );

  const incomeCategoryChartData = useMemo(
    () =>
      data.ingresos_por_categoria.map((cat) => ({
        key: cat.categoria,
        label: cat.categoria,
        totalUsd: cat.monto_usd,
        percentage: cat.porcentaje,
      })),
    [data.ingresos_por_categoria],
  );

  function truncateAxisLabel(text: string, maxLen = 22): string {
    const clean = text.replace(/\s+/g, ' ').trim();
    return clean.length > maxLen ? `${clean.slice(0, maxLen - 1)}…` : clean;
  }

  const expensePartidaChartData = useMemo(() => {
    const withExpenses = data.gastos_por_partida
      .filter((p) => Number(p.ejecutado_usd ?? 0) > 0)
      .map((p) => {
        const displayName = formatBudgetDisplayName(p.partida_nombre);
        const fullLabel = `${p.partida_codigo} · ${displayName}`.trim();
        return {
          key: p.partida_id,
          label: fullLabel,
          shortLabel: truncateAxisLabel(displayName || fullLabel, 24),
          totalUsd: Number(p.ejecutado_usd ?? 0),
          percentage: Number(p.porcentaje_ejecucion.toFixed(1)),
          semaforo: p.estado_semaforo,
        };
      })
      .sort((a, b) => b.totalUsd - a.totalUsd);

    if (withExpenses.length <= 8) return withExpenses;
    const top = withExpenses.slice(0, 7);
    const rest = withExpenses.slice(7);
    const restTotal = rest.reduce((s, r) => s + r.totalUsd, 0);
    return [
      ...top,
      {
        key: '__otras__',
        label: `Otras partidas (${rest.length})`,
        shortLabel: `Otras (${rest.length})`,
        totalUsd: Number(restTotal.toFixed(2)),
        percentage: 0,
        semaforo: 'normal' as const,
      },
    ];
  }, [data.gastos_por_partida]);

  return (
    <section aria-label="Indicadores de Ingresos y Gastos" style={{ display: 'grid', gap: '1rem' }}>
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '0.75rem',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
          <span style={{ fontSize: '0.85rem', fontWeight: 600, color: '#475569' }}>Período:</span>
          <div
            style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}
            role="group"
            aria-label="Selector de período"
          >
            {PERIODO_OPTIONS.map((opt) => {
              const active = opt.value === periodo;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => onPeriodoChange(opt.value)}
                  style={{
                    padding: '0.4rem 0.8rem',
                    borderRadius: 'var(--radius-sm)',
                    border: active ? '1px solid var(--primary)' : '1px solid var(--border-color)',
                    background: active ? 'var(--primary)' : '#ffffff',
                    color: active ? '#ffffff' : 'var(--neutral-dark)',
                    fontSize: '0.82rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
        <div
          className="font-numeric"
          style={{
            fontSize: '0.82rem',
            color: '#475569',
            background: '#f1f5f9',
            padding: '0.35rem 0.7rem',
            borderRadius: 'var(--radius-sm)',
            fontWeight: 600,
          }}
        >
          Tasa BCV: {formatVes(rate)} / USD
        </div>
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
          gap: '1rem',
        }}
      >
        {/* 1. HIGHLIGHT: Ingresos del mes por categoría */}
        <article
          data-testid="card-ingresos-categoria"
          data-highlight="true"
          style={cardStyle(true)}
        >
          <div
            style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}
          >
            <div>
              <span
                style={{
                  fontSize: '0.75rem',
                  fontWeight: 700,
                  color: 'var(--primary)',
                  textTransform: 'uppercase',
                }}
              >
                Destacado · Ingresos por categoría
              </span>
              <h3 style={{ fontSize: '1.35rem', marginTop: '0.2rem' }} className="font-numeric">
                {formatUsd(data.total_ingresos_usd)}
              </h3>
              <p className="font-numeric" style={{ fontSize: '0.82rem', color: '#64748b' }}>
                {formatVes(data.total_ingresos_usd * rate)}
              </p>
            </div>
            <ArrowUpCircle size={22} color="var(--success)" />
          </div>
          <ul style={{ listStyle: 'none', display: 'grid', gap: '0.4rem', fontSize: '0.84rem' }}>
            {data.ingresos_por_categoria.map((cat) => (
              <li
                key={cat.categoria}
                style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
              >
                <span style={{ color: '#334155' }}>{cat.categoria}</span>
                <span className="font-numeric" style={{ fontWeight: 600 }}>
                  {formatUsd(cat.monto_usd)} ({cat.porcentaje}%)
                </span>
              </li>
            ))}
          </ul>
        </article>

        {/* 2. HIGHLIGHT: Ejecución del presupuesto con semáforo */}
        <article
          data-testid="card-ejecucion-presupuesto"
          data-highlight="true"
          style={cardStyle(true)}
        >
          <div
            style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}
          >
            <div>
              <span
                style={{
                  fontSize: '0.75rem',
                  fontWeight: 700,
                  color: 'var(--primary)',
                  textTransform: 'uppercase',
                }}
              >
                Destacado · Ejecución del presupuesto
              </span>
              <h3 style={{ fontSize: '1.35rem', marginTop: '0.2rem' }} className="font-numeric">
                {data.ejecucion_global.porcentaje.toFixed(1)}%
              </h3>
              <p className="font-numeric" style={{ fontSize: '0.82rem', color: '#64748b' }}>
                {formatUsd(data.ejecucion_global.ejecutado_usd)} de{' '}
                {formatUsd(data.ejecucion_global.asignado_usd)}
              </p>
            </div>
            <Gauge size={22} color={sem.color} />
          </div>
          <div
            style={{
              height: '8px',
              background: '#e2e8f0',
              borderRadius: '999px',
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                width: `${Math.min(100, data.ejecucion_global.porcentaje)}%`,
                height: '100%',
                background: sem.color,
              }}
            />
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span
              style={{
                background: sem.bg,
                color: sem.color,
                padding: '0.2rem 0.6rem',
                borderRadius: '999px',
                fontSize: '0.78rem',
                fontWeight: 700,
              }}
            >
              Semáforo: {sem.label}
            </span>
            <span className="font-numeric" style={{ fontSize: '0.8rem', color: '#475569' }}>
              Comprometido: {formatUsd(data.ejecucion_global.comprometido_usd)}
            </span>
          </div>
        </article>

        {/* 3. HIGHLIGHT: Partidas en sobregiro o cerca del límite */}
        <article data-testid="card-partidas-alerta" data-highlight="true" style={cardStyle(true)}>
          <div
            style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}
          >
            <div>
              <span
                style={{
                  fontSize: '0.75rem',
                  fontWeight: 700,
                  color: 'var(--primary)',
                  textTransform: 'uppercase',
                }}
              >
                Destacado · Partidas en alerta o sobregiro
              </span>
              <h3 style={{ fontSize: '1.35rem', marginTop: '0.2rem' }} className="font-numeric">
                {data.partidas_alerta_sobregiro.length}
              </h3>
            </div>
            <AlertTriangle size={22} color="var(--warning)" />
          </div>
          {data.partidas_alerta_sobregiro.length === 0 ? (
            <p
              style={{
                fontSize: '0.85rem',
                color: '#047857',
                display: 'flex',
                alignItems: 'center',
                gap: '0.4rem',
              }}
            >
              <CheckCircle2 size={16} /> Todas las partidas dentro del límite.
            </p>
          ) : (
            <ul style={{ listStyle: 'none', display: 'grid', gap: '0.4rem', fontSize: '0.84rem' }}>
              {data.partidas_alerta_sobregiro.map((p) => {
                const pSem = SEMAFORO_STYLES[p.estado_semaforo];
                return (
                  <li
                    key={p.partida_id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '0.5rem',
                    }}
                  >
                    <span style={{ color: '#0f172a', fontWeight: 500 }}>
                      {p.partida_codigo} {p.partida_nombre}
                    </span>
                    <span
                      className="font-numeric"
                      style={{
                        background: pSem.bg,
                        color: pSem.color,
                        padding: '0.15rem 0.5rem',
                        borderRadius: '999px',
                        fontSize: '0.75rem',
                        fontWeight: 700,
                      }}
                    >
                      {p.porcentaje_ejecucion.toFixed(0)}%
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </article>

        {/* 4. Gastos del mes por partida */}
        <article data-testid="card-gastos-partida" data-highlight="false" style={cardStyle(false)}>
          <div
            style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}
          >
            <div>
              <span
                style={{
                  fontSize: '0.75rem',
                  fontWeight: 700,
                  color: '#64748b',
                  textTransform: 'uppercase',
                }}
              >
                Gastos del período por partida
              </span>
              <h3 style={{ fontSize: '1.25rem', marginTop: '0.2rem' }} className="font-numeric">
                {formatUsd(data.total_gastos_usd)}
              </h3>
              <p className="font-numeric" style={{ fontSize: '0.82rem', color: '#64748b' }}>
                {formatVes(data.total_gastos_usd * rate)}
              </p>
            </div>
            <ArrowDownCircle size={22} color="var(--danger)" />
          </div>
          <ul style={{ listStyle: 'none', display: 'grid', gap: '0.4rem', fontSize: '0.83rem' }}>
            {(() => {
              const executed = data.gastos_por_partida
                .filter((g) => Number(g.ejecutado_usd ?? 0) > 0)
                .sort((a, b) => Number(b.ejecutado_usd ?? 0) - Number(a.ejecutado_usd ?? 0));
              if (executed.length === 0) {
                return (
                  <li style={{ color: '#64748b', fontSize: '0.8rem' }}>
                    Sin gastos ejecutados en este período.
                  </li>
                );
              }
              return executed.slice(0, 5).map((g) => {
                const displayName = formatBudgetDisplayName(g.partida_nombre);
                return (
                  <li
                    key={g.partida_id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '0.75rem',
                    }}
                  >
                    <span
                      title={`${g.partida_codigo} — ${displayName}`}
                      style={{
                        color: '#334155',
                        minWidth: 0,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {displayName}
                    </span>
                    <span
                      className="font-numeric"
                      style={{ fontWeight: 600, flexShrink: 0, color: '#0f172a' }}
                    >
                      {formatUsd(g.ejecutado_usd)}
                    </span>
                  </li>
                );
              });
            })()}
          </ul>
        </article>

        {/* 5. Solicitudes por atender */}
        <article
          data-testid="card-solicitudes-atender"
          data-highlight="false"
          style={cardStyle(false)}
        >
          <div
            style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}
          >
            <div>
              <span
                style={{
                  fontSize: '0.75rem',
                  fontWeight: 700,
                  color: '#64748b',
                  textTransform: 'uppercase',
                }}
              >
                Solicitudes por atender
              </span>
              <h3 style={{ fontSize: '1.25rem', marginTop: '0.2rem' }} className="font-numeric">
                {data.solicitudes_por_atender}
              </h3>
              <p className="font-numeric" style={{ fontSize: '0.82rem', color: '#64748b' }}>
                {formatUsd(data.solicitudes_monto_usd)} ·{' '}
                {formatVes(data.solicitudes_monto_usd * rate)}
              </p>
            </div>
            <ClipboardList size={22} color="var(--primary)" />
          </div>
          {onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('/app/expenses')}
              style={{
                marginTop: 'auto',
                padding: '0.45rem 0.75rem',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-color)',
                background: '#f8fafc',
                color: 'var(--primary)',
                fontWeight: 600,
                fontSize: '0.82rem',
                cursor: 'pointer',
              }}
            >
              Atender solicitudes
            </button>
          )}
        </article>

        {/* 6. Aportes por verificar */}
        <article
          data-testid="card-aportes-verificar"
          data-highlight="false"
          style={cardStyle(false)}
        >
          <div
            style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}
          >
            <div>
              <span
                style={{
                  fontSize: '0.75rem',
                  fontWeight: 700,
                  color: '#64748b',
                  textTransform: 'uppercase',
                }}
              >
                Aportes por verificar
              </span>
              <h3 style={{ fontSize: '1.25rem', marginTop: '0.2rem' }} className="font-numeric">
                {data.aportes_por_verificar}
              </h3>
              <p className="font-numeric" style={{ fontSize: '0.82rem', color: '#64748b' }}>
                {formatUsd(data.aportes_por_verificar_usd)} ·{' '}
                {formatVes(data.aportes_por_verificar_usd * rate)}
              </p>
            </div>
            <ShieldAlert size={22} color="var(--accent)" />
          </div>
          {onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('/app/finance')}
              style={{
                marginTop: 'auto',
                padding: '0.45rem 0.75rem',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-color)',
                background: '#f8fafc',
                color: 'var(--primary)',
                fontWeight: 600,
                fontSize: '0.82rem',
                cursor: 'pointer',
              }}
            >
              Verificar aportes
            </button>
          )}
        </article>
      </div>

      {/* Gráficos Recharts — mismo estilo que FinanceTrendCharts */}
      <div style={{ display: 'grid', gap: '1rem' }} data-testid="ig-trend-charts">
        {/* Tendencia mensual: Ingresos vs Gastos */}
        <div className="card" style={chartCardStyle}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '0.5rem',
            }}
          >
            <div>
              <h4 className="card-title" style={{ margin: 0 }}>
                Tendencia de ingresos vs gastos
              </h4>
              <div
                style={{
                  fontSize: '0.78rem',
                  color: '#64748b',
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: '0.75rem',
                  marginTop: '0.15rem',
                }}
              >
                <span>
                  Ingresos ({trendRange}):{' '}
                  <strong
                    data-testid="ig-trend-incomes-total"
                    className="font-numeric"
                    style={{ color: 'var(--primary)' }}
                  >
                    {formatUsd(trendIncomesTotal)}
                  </strong>
                </span>
                <span>
                  Gastos ({trendRange}):{' '}
                  <strong
                    data-testid="ig-trend-expenses-total"
                    className="font-numeric"
                    style={{ color: '#ef4444' }}
                  >
                    {formatUsd(trendExpensesTotal)}
                  </strong>
                </span>
              </div>
            </div>
            <div
              role="group"
              aria-label="Rango de la tendencia de ingresos y gastos"
              style={{ display: 'flex', gap: '0.35rem' }}
            >
              {RANGE_OPTIONS.map((option) => {
                const active = option.value === trendRange;
                return (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => setTrendRange(option.value)}
                    aria-pressed={active}
                    data-testid={option.testId}
                    style={{
                      padding: '0.25rem 0.6rem',
                      borderRadius: '999px',
                      fontSize: '0.72rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                      border: `1px solid ${active ? 'var(--primary)' : '#cbd5e1'}`,
                      background: active ? 'var(--primary)' : 'transparent',
                      color: active ? '#fff' : '#475569',
                    }}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div style={chartBoxStyle}>
            {!hasTrendData ? (
              <div style={emptyChartStyle}>
                Aún no hay movimientos de ingresos o gastos registrados para graficar.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={trendSeries} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="igIngresosFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--primary)" stopOpacity={0.35} />
                      <stop offset="100%" stopColor="var(--primary)" stopOpacity={0.02} />
                    </linearGradient>
                    <linearGradient id="igGastosFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#ef4444" stopOpacity={0.28} />
                      <stop offset="100%" stopColor="#ef4444" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis
                    dataKey="label"
                    {...AXIS_STYLE}
                    minTickGap={trendRange === '30d' ? 20 : 5}
                  />
                  <YAxis
                    {...AXIS_STYLE}
                    width={52}
                    tickCount={4}
                    tickFormatter={(value) => compactMoney(value)}
                  />
                  <Tooltip
                    formatter={(value, name) => [
                      money(value as number),
                      name === 'ingresosUsd' ? 'Ingresos' : 'Gastos',
                    ]}
                    labelFormatter={(label) =>
                      trendRange === '30d' ? `Día: ${label}` : `Mes: ${label}`
                    }
                  />
                  <Area
                    type="monotone"
                    dataKey="ingresosUsd"
                    name="ingresosUsd"
                    stroke="var(--primary)"
                    strokeWidth={2}
                    fill="url(#igIngresosFill)"
                  />
                  <Area
                    type="monotone"
                    dataKey="gastosUsd"
                    name="gastosUsd"
                    stroke="#ef4444"
                    strokeWidth={2}
                    fill="url(#igGastosFill)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        {/* Desgloses horizontales: Ingresos por categoría y Gastos por partida */}
        <div style={breakdownGridStyle}>
          <div className="card" style={chartCardStyle}>
            <div>
              <h4 className="card-title" style={{ margin: 0 }}>
                Ingresos por categoría
              </h4>
              <div style={{ fontSize: '0.78rem', color: '#64748b' }}>
                Diezmos, ofrendas y demás categorías sobre el total del período.
              </div>
            </div>
            <div style={chartBoxStyle}>
              {incomeCategoryChartData.length === 0 ? (
                <div style={emptyChartStyle}>Sin datos de categorías en este período.</div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={incomeCategoryChartData}
                    layout="vertical"
                    margin={{ top: 5, right: 20, left: 5, bottom: 5 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
                    <XAxis
                      type="number"
                      {...AXIS_STYLE}
                      tickCount={4}
                      tickFormatter={(value) => compactMoney(value)}
                    />
                    <YAxis
                      type="category"
                      dataKey="label"
                      {...AXIS_STYLE}
                      width={110}
                      interval={0}
                    />
                    <Tooltip
                      formatter={(value, _name, item) => {
                        const percentage = item?.payload?.percentage;
                        const suffix = typeof percentage === 'number' ? ` (${percentage}%)` : '';
                        return [`${money(value as number)}${suffix}`, 'Ingresos'];
                      }}
                      labelFormatter={(label) => String(label)}
                    />
                    <Bar dataKey="totalUsd" radius={[0, 4, 4, 0]} barSize={18}>
                      {incomeCategoryChartData.map((entry, index) => (
                        <Cell
                          key={entry.key}
                          fill={CATEGORY_COLORS[index % CATEGORY_COLORS.length]}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>

          <div className="card" style={chartCardStyle}>
            <div>
              <h4 className="card-title" style={{ margin: 0 }}>
                Gastos por partida
              </h4>
              <div style={{ fontSize: '0.78rem', color: '#64748b' }}>
                Ejecución presupuestaria del período clasificada por partida.
              </div>
            </div>
            <div
              style={{
                ...chartBoxStyle,
                height: `${Math.max(220, expensePartidaChartData.length * 40 + 44)}px`,
              }}
            >
              {expensePartidaChartData.length === 0 ? (
                <div style={emptyChartStyle}>
                  Sin gastos registrados por partida en este período.
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={expensePartidaChartData}
                    layout="vertical"
                    margin={{ top: 5, right: 20, left: 5, bottom: 5 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
                    <XAxis
                      type="number"
                      {...AXIS_STYLE}
                      tickCount={4}
                      tickFormatter={(value) => compactMoney(value)}
                    />
                    <YAxis
                      type="category"
                      dataKey="shortLabel"
                      {...AXIS_STYLE}
                      width={160}
                      interval={0}
                    />
                    <Tooltip
                      formatter={(value, _name, item) => {
                        const percentage = item?.payload?.percentage;
                        const suffix =
                          typeof percentage === 'number' && percentage > 0
                            ? ` (${percentage}% del presupuesto)`
                            : '';
                        return [`${money(value as number)}${suffix}`, 'Ejecutado'];
                      }}
                      labelFormatter={(_label, payload) =>
                        String(payload?.[0]?.payload?.label ?? _label)
                      }
                    />
                    <Bar dataKey="totalUsd" radius={[0, 4, 4, 0]} barSize={18}>
                      {expensePartidaChartData.map((entry) => (
                        <Cell
                          key={entry.key}
                          fill={
                            entry.semaforo === 'sobregiro'
                              ? '#ef4444'
                              : entry.semaforo === 'alerta'
                                ? '#d97706'
                                : '#059669'
                          }
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
