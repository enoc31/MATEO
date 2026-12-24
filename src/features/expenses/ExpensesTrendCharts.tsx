import React, { useMemo, useState } from 'react';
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
import type { EkklesiaV2Overview } from '../../services/ekklesiaV2Types';
import { formatBudgetDisplayName, formatUsd } from '../../utils/formatters';
import { buildDailyTrend, buildMonthlyTrend, sumTrendTotal } from '../../utils/financeTrends';

export interface ExpensesTrendChartsProps {
  overview: EkklesiaV2Overview;
}

type TrendRange = '30d' | '6m' | '12m';

const RANGE_OPTIONS: ReadonlyArray<{ value: TrendRange; label: string; testId: string }> = [
  { value: '30d', label: '30 Días', testId: 'expenses-trend-range-30d' },
  { value: '6m', label: '6 meses', testId: 'expenses-trend-range-6' },
  { value: '12m', label: '12 meses', testId: 'expenses-trend-range-12' },
];

const PARTIDA_COLORS = [
  '#ef4444',
  'var(--primary)',
  '#d97706',
  '#059669',
  '#0ea5e9',
  '#7c3aed',
  '#64748b',
];

const AXIS_STYLE = { stroke: '#64748b', fontSize: 11, tickLine: false } as const;

const cardStyle: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: '0.75rem',
  padding: '1.15rem',
};

const chartBoxStyle: React.CSSProperties = { width: '100%', height: '240px' };

const breakdownGridStyle: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))',
  gap: '1rem',
};

const emptyStyle: React.CSSProperties = {
  display: 'flex',
  height: '100%',
  minHeight: '160px',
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

export const ExpensesTrendCharts: React.FC<ExpensesTrendChartsProps> = ({ overview }) => {
  const [trendRange, setTrendRange] = useState<TrendRange>('6m');

  const activeOrders = useMemo(
    () => overview.ordenes_pago.filter((op) => op.estado !== 'anulada'),
    [overview.ordenes_pago],
  );

  const trendData = useMemo(() => {
    const items = activeOrders.map((op) => ({ fecha: op.fecha_emision, monto_usd: op.monto_usd }));
    return trendRange === '30d'
      ? buildDailyTrend(items, { days: 30 })
      : buildMonthlyTrend(items, { months: trendRange === '12m' ? 12 : 6 });
  }, [activeOrders, trendRange]);

  const periodTotal = sumTrendTotal(trendData);

  const partidaData = useMemo(() => {
    const partidaNames = new Map<string, string>();
    for (const p of overview.partidas) {
      partidaNames.set(p.id, `${p.codigo} ${p.nombre}`.trim());
    }
    const totals = new Map<string, number>();
    let grandTotal = 0;
    for (const op of activeOrders) {
      const amount = Number(op.monto_usd || 0);
      if (!Number.isFinite(amount) || amount <= 0) continue;
      totals.set(op.partida_id, (totals.get(op.partida_id) ?? 0) + amount);
      grandTotal += amount;
    }
    return [...totals.entries()]
      .map(([key, totalUsd]) => ({
        key,
        label: partidaNames.get(key) ?? 'Partida sin nombre',
        totalUsd: Math.round(totalUsd * 100) / 100,
        percentage: grandTotal > 0 ? Math.round((totalUsd / grandTotal) * 1000) / 10 : 0,
      }))
      .sort((a, b) => b.totalUsd - a.totalUsd || a.label.localeCompare(b.label, 'es'));
  }, [activeOrders, overview.partidas]);

  const proveedorData = useMemo(() => {
    const totals = new Map<string, number>();
    let grandTotal = 0;
    for (const op of activeOrders) {
      const amount = Number(op.monto_usd || 0);
      if (!Number.isFinite(amount) || amount <= 0) continue;
      const key = op.tercero_nombre?.trim() || 'Sin proveedor asignado';
      totals.set(key, (totals.get(key) ?? 0) + amount);
      grandTotal += amount;
    }
    return [...totals.entries()]
      .map(([label, totalUsd]) => ({
        key: label,
        label,
        totalUsd: Math.round(totalUsd * 100) / 100,
        percentage: grandTotal > 0 ? Math.round((totalUsd / grandTotal) * 1000) / 10 : 0,
      }))
      .sort((a, b) => b.totalUsd - a.totalUsd || a.label.localeCompare(b.label, 'es'))
      .slice(0, 7);
  }, [activeOrders]);

  const hasOrders = activeOrders.length > 0;

  return (
    <div style={{ display: 'grid', gap: '1rem' }} data-testid="expenses-trend-charts">
      {/* Tendencia mensual de gastos */}
      <div className="card" style={cardStyle}>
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
              Tendencia de gastos
            </h4>
            <div style={{ fontSize: '0.78rem', color: '#64748b' }}>
              Total del período:{' '}
              <strong data-testid="expenses-trend-total" className="font-numeric">
                {formatUsd(periodTotal)}
              </strong>
            </div>
          </div>
          <div
            role="group"
            aria-label="Rango de la tendencia de gastos"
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
          {!hasOrders ? (
            <div style={emptyStyle}>Aún no hay gastos registrados para graficar.</div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={trendData} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="expensesTrendFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#ef4444" stopOpacity={0.32} />
                    <stop offset="100%" stopColor="#ef4444" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="label" {...AXIS_STYLE} minTickGap={trendRange === '30d' ? 20 : 5} />
                <YAxis
                  {...AXIS_STYLE}
                  width={52}
                  tickCount={4}
                  tickFormatter={(value) => compactMoney(value)}
                />
                <Tooltip
                  formatter={(value) => [money(value as number), 'Gastos']}
                  labelFormatter={(label) =>
                    trendRange === '30d' ? `Día: ${label}` : `Mes: ${label}`
                  }
                />
                <Area
                  type="monotone"
                  dataKey="totalUsd"
                  name="Gastos"
                  stroke="#ef4444"
                  strokeWidth={2}
                  fill="url(#expensesTrendFill)"
                />
              </AreaChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      {/* Desgloses horizontales */}
      <div style={breakdownGridStyle}>
        <div className="card" style={cardStyle}>
          <div>
            <h4 className="card-title" style={{ margin: 0 }}>
              Gastos por partida
            </h4>
            <div style={{ fontSize: '0.78rem', color: '#64748b' }}>
              Distribución de órdenes de pago por partida presupuestaria.
            </div>
          </div>
          <div style={chartBoxStyle}>
            {!hasOrders || partidaData.length === 0 ? (
              <div style={emptyStyle}>Sin datos de partidas todavía.</div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={partidaData}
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
                    width={160}
                    interval={0}
                    tickFormatter={(v) => {
                      const s = formatBudgetDisplayName(String(v ?? ''));
                      return s.length > 24 ? `${s.slice(0, 23)}…` : s;
                    }}
                  />
                  <Tooltip
                    formatter={(value, _name, item) => {
                      const percentage = item?.payload?.percentage;
                      const suffix = typeof percentage === 'number' ? ` (${percentage}%)` : '';
                      return [`${money(value as number)}${suffix}`, 'Gastos'];
                    }}
                    labelFormatter={(label) => String(label)}
                  />
                  <Bar dataKey="totalUsd" radius={[0, 4, 4, 0]} barSize={18}>
                    {partidaData.map((entry, index) => (
                      <Cell key={entry.key} fill={PARTIDA_COLORS[index % PARTIDA_COLORS.length]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="card" style={cardStyle}>
          <div>
            <h4 className="card-title" style={{ margin: 0 }}>
              Gastos por proveedor / beneficiario
            </h4>
            <div style={{ fontSize: '0.78rem', color: '#64748b' }}>
              Principales destinatarios sobre el total de gastos emitidos.
            </div>
          </div>
          <div style={chartBoxStyle}>
            {!hasOrders || proveedorData.length === 0 ? (
              <div style={emptyStyle}>Sin proveedores asociados a los gastos registrados.</div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={proveedorData}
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
                    width={160}
                    interval={0}
                    tickFormatter={(v) => {
                      const s = formatBudgetDisplayName(String(v ?? ''));
                      return s.length > 24 ? `${s.slice(0, 23)}…` : s;
                    }}
                  />
                  <Tooltip
                    formatter={(value, _name, item) => {
                      const percentage = item?.payload?.percentage;
                      const suffix = typeof percentage === 'number' ? ` (${percentage}%)` : '';
                      return [`${money(value as number)}${suffix}`, 'Gastos'];
                    }}
                    labelFormatter={(label) => String(label)}
                  />
                  <Bar
                    dataKey="totalUsd"
                    name="Gastos"
                    fill="#0ea5e9"
                    radius={[0, 4, 4, 0]}
                    barSize={18}
                  />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
