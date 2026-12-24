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
import type { Donation } from '../../services/api';
import type { CuentaReceptora } from '../../services/financeApi';
import { formatUsd } from '../../utils/formatters';
import {
  buildAccountBreakdown,
  buildCategoryBreakdown,
  buildDailyTrend,
  buildMonthlyTrend,
  sumTrendTotal,
} from '../../utils/financeTrends';

export interface FinanceTrendChartsProps {
  donations: Donation[];
  cuentas?: CuentaReceptora[];
}

type TrendRange = '30d' | '6m' | '12m';

const RANGE_OPTIONS: ReadonlyArray<{ value: TrendRange; label: string; testId: string }> = [
  { value: '30d', label: '30 Días', testId: 'trend-range-30d' },
  { value: '6m', label: '6 meses', testId: 'trend-range-6' },
  { value: '12m', label: '12 meses', testId: 'trend-range-12' },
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

const cardStyle: React.CSSProperties = {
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

const emptyStyle: React.CSSProperties = {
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

/** Formato compacto para los ejes: 1400 -> `$1,4k`. El tooltip mantiene el monto completo. */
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

/** Etiqueta corta de una cuenta: banco y últimos dígitos. */
function cuentaLabel(cuenta: CuentaReceptora): string {
  const digits = (cuenta.numero_cuenta ?? cuenta.telefono ?? '').replace(/\D/g, '');
  const suffix = digits.length >= 4 ? ` ····${digits.slice(-4)}` : '';
  return `${cuenta.banco}${suffix}`;
}

export const FinanceTrendCharts: React.FC<FinanceTrendChartsProps> = ({
  donations,
  cuentas = [],
}) => {
  const [trendRange, setTrendRange] = useState<TrendRange>('6m');

  const trendData = useMemo(
    () =>
      trendRange === '30d'
        ? buildDailyTrend(donations, { days: 30 })
        : buildMonthlyTrend(donations, { months: trendRange === '12m' ? 12 : 6 }),
    [donations, trendRange],
  );

  const categoryData = useMemo(() => buildCategoryBreakdown(donations), [donations]);

  const accountLabels = useMemo(() => {
    const labels: Record<string, string> = {};
    for (const cuenta of cuentas) labels[cuenta.id] = cuentaLabel(cuenta);
    return labels;
  }, [cuentas]);

  const accountData = useMemo(
    () => buildAccountBreakdown(donations, accountLabels),
    [donations, accountLabels],
  );

  const hasDonations = donations.length > 0;
  const periodTotal = sumTrendTotal(trendData);

  return (
    <div style={{ display: 'grid', gap: '1rem' }} data-testid="finance-trend-charts">
      {/* Tendencia mensual */}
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
              Tendencia de aportes
            </h4>
            <div style={{ fontSize: '0.78rem', color: '#64748b' }}>
              Total del período:{' '}
              <strong data-testid="trend-period-total">{formatUsd(periodTotal)}</strong>
            </div>
          </div>
          <div
            role="group"
            aria-label="Rango de la tendencia"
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
          {!hasDonations ? (
            <div style={emptyStyle}>Aún no hay aportes registrados para graficar.</div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={trendData} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="financeTrendFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--primary)" stopOpacity={0.35} />
                    <stop offset="100%" stopColor="var(--primary)" stopOpacity={0.02} />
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
                  formatter={(value, name) => [
                    money(value as number),
                    name === 'totalUsd' ? 'Aportes' : name,
                  ]}
                  labelFormatter={(label) =>
                    trendRange === '30d' ? `Día: ${label}` : `Mes: ${label}`
                  }
                />
                <Area
                  type="monotone"
                  dataKey="totalUsd"
                  name="Aportes"
                  stroke="var(--primary)"
                  strokeWidth={2}
                  fill="url(#financeTrendFill)"
                />
              </AreaChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      <div style={breakdownGridStyle}>
        {/* Distribución por categoría */}
        <div className="card" style={cardStyle}>
          <div>
            <h4 className="card-title" style={{ margin: 0 }}>
              Aportes por categoría
            </h4>
            <div style={{ fontSize: '0.78rem', color: '#64748b' }}>
              Diezmos, ofrendas y demás conceptos sobre el total registrado.
            </div>
          </div>
          <div style={chartBoxStyle}>
            {!hasDonations || categoryData.length === 0 ? (
              <div style={emptyStyle}>Sin datos de categorías todavía.</div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={categoryData}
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
                  <YAxis type="category" dataKey="label" {...AXIS_STYLE} width={96} interval={0} />
                  <Tooltip
                    formatter={(value) => [money(value as number), 'Aportes']}
                    labelFormatter={(label) => String(label)}
                  />
                  <Bar dataKey="totalUsd" radius={[0, 4, 4, 0]} barSize={18}>
                    {categoryData.map((entry, index) => (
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

        {/* Distribución por cuenta receptora */}
        <div className="card" style={cardStyle}>
          <div>
            <h4 className="card-title" style={{ margin: 0 }}>
              Aportes por cuenta receptora
            </h4>
            <div style={{ fontSize: '0.78rem', color: '#64748b' }}>
              Cómo se reparten los fondos entre las cuentas de la iglesia.
            </div>
          </div>
          <div style={chartBoxStyle}>
            {!hasDonations || accountData.length === 0 ? (
              <div style={emptyStyle}>Sin cuentas asociadas a los aportes registrados.</div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={accountData}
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
                  <YAxis type="category" dataKey="label" {...AXIS_STYLE} width={150} interval={0} />
                  <Tooltip
                    formatter={(value, name, item) => {
                      const percentage = item?.payload?.percentage;
                      const suffix = typeof percentage === 'number' ? ` (${percentage}%)` : '';
                      return [`${money(value as number)}${suffix}`, 'Aportes'];
                    }}
                    labelFormatter={(label) => String(label)}
                  />
                  <Bar
                    dataKey="totalUsd"
                    name="Aportes"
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
