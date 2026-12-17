import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { DashboardPeriodo, TesoreriaDashboardData } from '../../services/ekklesiaV2Types';
import { formatUsd, formatVes } from '../../utils/formatters';
import './TesoreriaCards.css';

export interface TesoreriaCardsProps {
  data: TesoreriaDashboardData;
  periodo: DashboardPeriodo;
  onPeriodoChange: (periodo: DashboardPeriodo) => void;
  onNavigate?: (path: string) => void;
}

type ActiveCardKey =
  | 'flujo_caja'
  | 'saldos_cuentas'
  | 'pagos_pendientes'
  | 'anticipos'
  | 'movimientos'
  | 'efectivo_caja';

const PERIODO_OPTIONS: ReadonlyArray<{ value: DashboardPeriodo; label: string }> = [
  { value: 'mes_actual', label: 'Mes actual' },
  { value: 'mes_anterior', label: 'Mes anterior' },
  { value: 'trimestre', label: 'Trimestre' },
  { value: 'anio', label: 'Año' },
];

const SHORT_MONTHS = [
  'ene',
  'feb',
  'mar',
  'abr',
  'may',
  'jun',
  'jul',
  'ago',
  'sep',
  'oct',
  'nov',
  'dic',
];

function formatShortEsDate(dateStr: string | null | undefined): string {
  if (!dateStr) return 'Sin registros';
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr.trim());
  if (!match) return dateStr;
  const [, year, monthStr, dayStr] = match;
  const monthIdx = Number(monthStr) - 1;
  const day = Number(dayStr);
  if (monthIdx < 0 || monthIdx > 11 || !Number.isFinite(day)) return dateStr;
  return `${day} ${SHORT_MONTHS[monthIdx]} ${year}`;
}

function getBalanceMarkerPercent(totalSaldosUsd: number): number {
  if (totalSaldosUsd === 0) return 50;
  // Position smoothly within [18%, 82%] so the marker and value never clip
  const magnitude = Math.min(1, Math.log10(Math.abs(totalSaldosUsd) + 1) / 5);
  const offset = 14 + magnitude * 18;
  return totalSaldosUsd > 0 ? Math.min(82, 50 + offset) : Math.max(18, 50 - offset);
}

export const TesoreriaCards: React.FC<TesoreriaCardsProps> = ({
  data,
  periodo,
  onPeriodoChange,
  onNavigate,
}) => {
  const [activeOverlay, setActiveOverlay] = useState<ActiveCardKey | null>(null);

  useEffect(() => {
    if (!activeOverlay) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setActiveOverlay(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeOverlay]);

  const rate = data.tasa_bcv || 1;
  const maxFlujo = Math.max(data.flujo_caja.entradas_usd, data.flujo_caja.salidas_usd, 1);
  const inBarHeight = Math.max(4, Math.round((data.flujo_caja.entradas_usd / maxFlujo) * 52));
  const outBarHeight = Math.max(4, Math.round((data.flujo_caja.salidas_usd / maxFlujo) * 52));
  const inModalHeight = Math.max(6, Math.round((data.flujo_caja.entradas_usd / maxFlujo) * 70));
  const outModalHeight = Math.max(6, Math.round((data.flujo_caja.salidas_usd / maxFlujo) * 70));

  const markerLeftPct = getBalanceMarkerPercent(data.total_saldos_usd);
  const activePeriodLabel =
    PERIODO_OPTIONS.find((opt) => opt.value === periodo)?.label || 'Mes actual';

  const pendingCount = data.pagos_pendientes.cantidad;
  const anticiposCount = data.anticipos_por_aplicar.cantidad;
  const movesCount = data.movimientos_sin_conciliar.cantidad;
  const tokenSlots = Math.min(Math.max(movesCount, 0), 6);
  const formattedLastCashDate = formatShortEsDate(data.efectivo_caja.ultimo_arqueo_fecha);

  const handleOverlayNavigate = (path: string) => {
    setActiveOverlay(null);
    onNavigate?.(path);
  };

  const renderOverlayContent = (key: ActiveCardKey) => {
    switch (key) {
      case 'flujo_caja':
        return {
          title: 'Flujo de caja',
          hero: formatUsd(data.flujo_caja.neto_usd),
          heroTone: data.flujo_caja.neto_usd >= 0 ? 'secondary' : 'danger',
          subtitle: `Balance neto · ${formatVes(data.flujo_caja.neto_usd * rate)}`,
          chart: (
            <div className="td-chart-box td-chart-box--blue td-chart-box--modal">
              <span className="td-chart-label td-chart-label--primary">Comparación en USD</span>
              <div className="td-bars-stage">
                <div className="td-bars-columns">
                  <div className="td-bar-col">
                    <span className="td-bar-value td-bar-value--in font-numeric">
                      {formatUsd(data.flujo_caja.entradas_usd)}
                    </span>
                    <div
                      className="td-bar-rect td-bar-rect--in"
                      style={{ height: `${inModalHeight}px` }}
                    />
                  </div>
                  <div className="td-bar-col">
                    <span className="td-bar-value td-bar-value--out font-numeric">
                      {formatUsd(data.flujo_caja.salidas_usd)}
                    </span>
                    <div
                      className="td-bar-rect td-bar-rect--out"
                      style={{ height: `${outModalHeight}px` }}
                    />
                  </div>
                </div>
                <div className="td-bars-baseline" />
                <div className="td-bars-labels">
                  <div>
                    <div className="td-bar-name">Entradas</div>
                    <div className="td-bar-ves font-numeric">
                      {formatVes(data.flujo_caja.entradas_usd * rate)}
                    </div>
                  </div>
                  <div>
                    <div className="td-bar-name">Salidas</div>
                    <div className="td-bar-ves font-numeric">
                      {formatVes(data.flujo_caja.salidas_usd * rate)}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          ),
          details: (
            <div className="td-overlay-details">
              <div>
                Entradas del período:{' '}
                <strong className="font-numeric">{formatUsd(data.flujo_caja.entradas_usd)}</strong>{' '}
                ({formatVes(data.flujo_caja.entradas_usd * rate)}).
              </div>
              <div>
                Salidas del período:{' '}
                <strong className="font-numeric">{formatUsd(data.flujo_caja.salidas_usd)}</strong> (
                {formatVes(data.flujo_caja.salidas_usd * rate)}).
              </div>
            </div>
          ),
          ctaLabel: 'Ir a Ingresos y gastos →',
          ctaPath: '/app/ingresos-gastos',
        };

      case 'saldos_cuentas':
        return {
          title: 'Saldos por cuenta de pago',
          hero: formatUsd(data.total_saldos_usd),
          heroTone: 'primary' as const,
          subtitle: `Total equivalente · ${formatVes(data.total_saldos_usd * rate)}`,
          chart: (
            <div className="td-chart-box td-chart-box--blue td-chart-box--modal">
              <span className="td-chart-label td-chart-label--primary">Posición del saldo</span>
              <div className="td-axis-stage">
                <div className="td-axis-track-wrap">
                  <div className="td-axis-line" />
                  <div className="td-axis-origin" />
                  <div className="td-axis-marker-wrap" style={{ left: `${markerLeftPct}%` }}>
                    <span className="td-axis-marker-value font-numeric">
                      {formatUsd(data.total_saldos_usd)}
                    </span>
                    <img
                      src="/assets/treasury/marcador-saldo.svg"
                      alt=""
                      width={12}
                      height={12}
                      className="td-axis-marker-img"
                    />
                  </div>
                </div>
                <div className="td-axis-ends">
                  <span>Negativo</span>
                  <span>Positivo</span>
                </div>
                <div
                  className="font-numeric"
                  style={{ textAlign: 'center', fontSize: '0.75rem', fontWeight: 500 }}
                >
                  Total equivalente · {formatVes(data.total_saldos_usd * rate)}
                </div>
              </div>
            </div>
          ),
          details: (
            <div className="td-overlay-list">
              {data.cuentas_saldo.length > 0 ? (
                data.cuentas_saldo.map((c) => (
                  <div key={c.id} className="td-overlay-list-row">
                    <span>
                      {c.nombre} <span style={{ color: '#64748b' }}>({c.moneda})</span>
                    </span>
                    <strong className="font-numeric">{formatUsd(c.saldo_usd)}</strong>
                  </div>
                ))
              ) : (
                <p style={{ margin: 0, color: '#64748b' }}>
                  No hay cuentas de pago activas registradas.
                </p>
              )}
            </div>
          ),
          ctaLabel: 'Gestionar cuentas de pago →',
          ctaPath: '/app/cuentas-pago',
        };

      case 'pagos_pendientes':
        return {
          title: 'Pagos pendientes',
          hero: `${pendingCount} ${pendingCount === 1 ? 'orden' : 'órdenes'}`,
          heroTone: 'primary' as const,
          subtitle: `Monto pendiente · ${formatUsd(data.pagos_pendientes.monto_usd)}`,
          chart: (
            <div className="td-chart-box td-chart-box--slate td-chart-box--modal">
              <span className="td-chart-label td-chart-label--primary">
                Estado de la cola de pagos
              </span>
              <div className="td-pending-stage">
                <div className="td-pending-ring">
                  <img
                    src="/assets/treasury/contorno-estado.svg"
                    alt=""
                    width={62}
                    height={62}
                    className="td-pending-ring-img"
                  />
                  <span className="td-pending-ring-count font-numeric">{pendingCount}</span>
                </div>
                <div className="td-pending-copy">
                  <span className="td-pending-copy-title">Órdenes por pagar</span>
                  <span className="td-pending-copy-sub font-numeric">
                    {formatUsd(data.pagos_pendientes.monto_usd)} ·{' '}
                    {formatVes(data.pagos_pendientes.monto_usd * rate)}
                  </span>
                </div>
              </div>
            </div>
          ),
          details: (
            <div className="td-overlay-list">
              {data.pagos_pendientes.mas_antiguas.length > 0 ? (
                data.pagos_pendientes.mas_antiguas.map((op) => (
                  <div key={op.id} className="td-overlay-list-row">
                    <span>
                      <strong>{op.numero_op}</strong> · {op.tercero_nombre ?? 'Sin proveedor'} (
                      {op.fecha_emision})
                    </span>
                    <strong className="font-numeric">{formatUsd(op.saldo_pendiente_usd)}</strong>
                  </div>
                ))
              ) : (
                <p style={{ margin: 0, color: '#64748b' }}>Sin órdenes de pago pendientes.</p>
              )}
            </div>
          ),
          ctaLabel: 'Ir a pagos pendientes →',
          ctaPath: '/app/pagos-pendientes',
        };

      case 'anticipos':
        return {
          title: 'Anticipos por aplicar',
          hero: `${anticiposCount} ${anticiposCount === 1 ? 'anticipo' : 'anticipos'}`,
          heroTone: 'primary' as const,
          subtitle: `Saldo por aplicar · ${formatUsd(data.anticipos_por_aplicar.saldo_usd)}`,
          chart: (
            <div className="td-chart-box td-chart-box--slate td-chart-box--modal">
              <span className="td-chart-label td-chart-label--primary">
                Componentes del saldo por aplicar
              </span>
              <div className="td-anticipos-stage">
                <div className="td-mini-tile">
                  <span className="td-mini-tile-label">Anticipos</span>
                  <span className="td-mini-tile-value font-numeric">{anticiposCount}</span>
                </div>
                <div className="td-mini-tile">
                  <span className="td-mini-tile-label">Saldo por aplicar</span>
                  <span className="td-mini-tile-value font-numeric">
                    {formatUsd(data.anticipos_por_aplicar.saldo_usd)}
                  </span>
                </div>
              </div>
              <div className="font-numeric" style={{ fontSize: '0.75rem', fontWeight: 500 }}>
                Total equivalente · {formatVes(data.anticipos_por_aplicar.saldo_usd * rate)}
              </div>
            </div>
          ),
          details: (
            <div className="td-overlay-details">
              <div>
                Anticipos activos pendientes de rendición o aplicación:{' '}
                <strong className="font-numeric">{anticiposCount}</strong>.
              </div>
              <div>
                Saldo total por aplicar:{' '}
                <strong className="font-numeric">
                  {formatUsd(data.anticipos_por_aplicar.saldo_usd)}
                </strong>{' '}
                ({formatVes(data.anticipos_por_aplicar.saldo_usd * rate)}).
              </div>
            </div>
          ),
          ctaLabel: 'Gestionar anticipos →',
          ctaPath: '/app/anticipos',
        };

      case 'movimientos':
        return {
          title: 'Movimientos sin conciliar',
          hero: `${movesCount} ${movesCount === 1 ? 'movimiento' : 'movimientos'}`,
          heroTone: 'secondary' as const,
          subtitle: `Monto total · ${formatUsd(data.movimientos_sin_conciliar.monto_usd)}`,
          chart: (
            <div className="td-chart-box td-chart-box--green td-chart-box--modal">
              <span className="td-chart-label td-chart-label--secondary">
                Conteo de movimientos
              </span>
              <div className="td-moves-stage">
                <div className="td-moves-tokens" aria-hidden="true">
                  {tokenSlots > 0 ? (
                    Array.from({ length: tokenSlots }).map((_, idx) => (
                      <div key={idx} className="td-move-chip" />
                    ))
                  ) : (
                    <div className="td-move-chip td-move-chip--empty" />
                  )}
                </div>
                <div className="td-moves-copy">
                  <span className="td-moves-copy-title">
                    {movesCount > 6
                      ? `1 ficha = 1 movimiento (+${movesCount - 6} más)`
                      : '1 ficha = 1 movimiento'}
                  </span>
                  <span className="td-moves-copy-sub font-numeric">
                    {formatUsd(data.movimientos_sin_conciliar.monto_usd)} ·{' '}
                    {formatVes(data.movimientos_sin_conciliar.monto_usd * rate)}
                  </span>
                </div>
              </div>
            </div>
          ),
          details: (
            <div className="td-overlay-details">
              <div>
                Movimientos bancarios pendientes de conciliación:{' '}
                <strong className="font-numeric">{movesCount}</strong>.
              </div>
              <div>
                Monto acumulado por conciliar:{' '}
                <strong className="font-numeric">
                  {formatUsd(data.movimientos_sin_conciliar.monto_usd)}
                </strong>
                .
              </div>
            </div>
          ),
          ctaLabel: 'Conciliar bancos →',
          ctaPath: '/app/reconciliation',
        };

      case 'efectivo_caja':
        return {
          title: 'Efectivo en caja',
          hero: formatUsd(data.efectivo_caja.saldo_usd),
          heroTone: 'secondary' as const,
          subtitle: `Último arqueo · ${formattedLastCashDate}`,
          chart: (
            <div className="td-chart-box td-chart-box--green td-chart-box--modal">
              <span className="td-chart-label td-chart-label--secondary">
                Corte del último arqueo
              </span>
              <div className="td-cash-stage">
                <div className="td-cash-rail" aria-hidden="true">
                  <img
                    src="/assets/treasury/corte-caja.svg"
                    alt=""
                    width={14}
                    height={14}
                    className="td-cash-dot"
                  />
                  <div className="td-cash-line" />
                </div>
                <div className="td-cash-copy">
                  <span className="td-cash-date">{formattedLastCashDate}</span>
                  <span className="td-cash-amount font-numeric">
                    {formatUsd(data.efectivo_caja.saldo_usd)} en caja
                  </span>
                  <span className="td-cash-caption font-numeric">
                    {formatVes(data.efectivo_caja.saldo_usd * rate)} · Saldo al arqueo
                  </span>
                </div>
              </div>
            </div>
          ),
          details: (
            <div className="td-overlay-details">
              <div>
                Fecha del último arqueo registrado:{' '}
                <strong className="font-numeric">
                  {data.efectivo_caja.ultimo_arqueo_fecha ?? 'Sin registros'}
                </strong>
                .
              </div>
              <div>
                Saldo actual en efectivo:{' '}
                <strong className="font-numeric">{formatUsd(data.efectivo_caja.saldo_usd)}</strong>{' '}
                ({formatVes(data.efectivo_caja.saldo_usd * rate)}).
              </div>
            </div>
          ),
          ctaLabel: 'Ver arqueo de efectivo →',
          ctaPath: '/app/arqueo-efectivo',
        };
    }
  };

  const overlayData = activeOverlay ? renderOverlayContent(activeOverlay) : null;

  const overlayModal =
    overlayData && activeOverlay ? (
      <div
        className="td-overlay-backdrop"
        onClick={(e) => {
          if (e.target === e.currentTarget) setActiveOverlay(null);
        }}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="td-overlay-title"
          data-testid={`overlay-${activeOverlay}`}
          className="td-overlay-panel"
        >
          <div className="td-overlay-head">
            <p className="td-overlay-kicker">TESORERÍA / {activePeriodLabel.toUpperCase()}</p>
            <button
              type="button"
              className="td-overlay-close"
              onClick={() => setActiveOverlay(null)}
            >
              Cerrar ×
            </button>
          </div>

          <h2 id="td-overlay-title" className="td-overlay-title">
            {overlayData.title}
          </h2>
          <p className={`td-overlay-hero td-card-hero--${overlayData.heroTone} font-numeric`}>
            {overlayData.hero}
          </p>
          <p className="td-overlay-sub font-numeric">{overlayData.subtitle}</p>

          {overlayData.chart}
          {overlayData.details}

          {onNavigate && (
            <div className="td-overlay-footer">
              <button
                type="button"
                className="td-action-primary"
                onClick={() => handleOverlayNavigate(overlayData.ctaPath)}
              >
                {overlayData.ctaLabel}
              </button>
            </div>
          )}
        </div>
      </div>
    ) : null;

  return (
    <section aria-label="Indicadores de Tesorería" className="td-section">
      {/* Period & scope bar (Figma node 247:40) */}
      <div className="td-scope-bar">
        <div className="td-scope-left">
          <div className="td-period-group" role="group" aria-label="Selector de período">
            {PERIODO_OPTIONS.map((opt) => {
              const active = opt.value === periodo;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => onPeriodoChange(opt.value)}
                  className={`td-period-pill ${active ? 'td-period-pill--active' : ''}`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
          <p className="td-scope-hint">Selecciona un gráfico para consultar sus cifras.</p>
        </div>

        <div className="td-rate-badge">
          <span className="td-rate-label">TASA BCV VIGENTE</span>
          <span className="td-rate-value font-numeric">{formatVes(rate)} / USD</span>
        </div>
      </div>

      {/* 3x2 Indicators grid (Figma nodes 247:44 & 247:45) */}
      <div className="td-grid">
        {/* 1. Destacada: Flujo de caja */}
        <button
          type="button"
          className="td-card td-card--highlight"
          data-testid="card-flujo-caja"
          data-highlight="true"
          onClick={() => setActiveOverlay('flujo_caja')}
        >
          <p className="td-card-title">Flujo de caja</p>
          <p
            className={`td-card-hero font-numeric ${
              data.flujo_caja.neto_usd >= 0 ? 'td-card-hero--secondary' : 'td-card-hero--danger'
            }`}
          >
            {formatUsd(data.flujo_caja.neto_usd)}
          </p>
          <p className="td-card-sub font-numeric">
            Balance neto · {formatVes(data.flujo_caja.neto_usd * rate)}
          </p>

          <div className="td-chart-box td-chart-box--blue">
            <span className="td-chart-label td-chart-label--primary">Comparación en USD</span>
            <div className="td-bars-stage">
              <div className="td-bars-columns">
                <div className="td-bar-col">
                  <span className="td-bar-value td-bar-value--in font-numeric">
                    {formatUsd(data.flujo_caja.entradas_usd)}
                  </span>
                  <div
                    className="td-bar-rect td-bar-rect--in"
                    style={{ height: `${inBarHeight}px` }}
                  />
                </div>
                <div className="td-bar-col">
                  <span className="td-bar-value td-bar-value--out font-numeric">
                    {formatUsd(data.flujo_caja.salidas_usd)}
                  </span>
                  <div
                    className="td-bar-rect td-bar-rect--out"
                    style={{ height: `${outBarHeight}px` }}
                  />
                </div>
              </div>
              <div className="td-bars-baseline" />
              <div className="td-bars-labels">
                <span className="td-bar-name">Entradas</span>
                <span className="td-bar-name">Salidas</span>
              </div>
            </div>
          </div>

          <span className="td-card-cta">Ver detalle →</span>
        </button>

        {/* 2. Saldos por cuenta de pago */}
        <button
          type="button"
          className="td-card"
          data-testid="card-saldos-cuentas"
          onClick={() => setActiveOverlay('saldos_cuentas')}
        >
          <p className="td-card-title">Saldos por cuenta de pago</p>
          <p className="td-card-hero td-card-hero--primary font-numeric">
            {formatUsd(data.total_saldos_usd)}
          </p>
          <p className="td-card-sub font-numeric">
            Total equivalente · {formatVes(data.total_saldos_usd * rate)}
          </p>

          <div className="td-chart-box td-chart-box--blue">
            <span className="td-chart-label td-chart-label--primary">Posición del saldo</span>
            <div className="td-axis-stage">
              <div className="td-axis-track-wrap">
                <div className="td-axis-line" />
                <div className="td-axis-origin" />
                <div className="td-axis-marker-wrap" style={{ left: `${markerLeftPct}%` }}>
                  <span className="td-axis-marker-value font-numeric">
                    {formatUsd(data.total_saldos_usd)}
                  </span>
                  <img
                    src="/assets/treasury/marcador-saldo.svg"
                    alt=""
                    width={12}
                    height={12}
                    className="td-axis-marker-img"
                  />
                </div>
              </div>
              <div className="td-axis-ends">
                <span>Negativo</span>
                <span>Positivo</span>
              </div>
            </div>
          </div>

          <span className="td-card-cta">Ver detalle →</span>
        </button>

        {/* 3. Pagos pendientes */}
        <button
          type="button"
          className="td-card"
          data-testid="card-pagos-pendientes"
          onClick={() => setActiveOverlay('pagos_pendientes')}
        >
          <p className="td-card-title">Pagos pendientes</p>
          <p className="td-card-hero td-card-hero--primary font-numeric">
            {pendingCount} {pendingCount === 1 ? 'orden' : 'órdenes'}
          </p>
          <p className="td-card-sub font-numeric">
            Monto pendiente · {formatUsd(data.pagos_pendientes.monto_usd)}
          </p>

          <div className="td-chart-box td-chart-box--slate">
            <span className="td-chart-label td-chart-label--primary">
              Estado de la cola de pagos
            </span>
            <div className="td-pending-stage">
              <div className="td-pending-ring">
                <img
                  src="/assets/treasury/contorno-estado.svg"
                  alt=""
                  width={62}
                  height={62}
                  className="td-pending-ring-img"
                />
                <span className="td-pending-ring-count font-numeric">{pendingCount}</span>
              </div>
              <div className="td-pending-copy">
                <span className="td-pending-copy-title">Órdenes por pagar</span>
                <span className="td-pending-copy-sub">
                  {data.pagos_pendientes.mas_antiguas.length > 0
                    ? `${data.pagos_pendientes.mas_antiguas[0].numero_op} · ${
                        data.pagos_pendientes.mas_antiguas[0].tercero_nombre ?? 'Sin proveedor'
                      }`
                    : 'Sin órdenes pendientes'}
                </span>
              </div>
            </div>
          </div>

          <span className="td-card-cta">Ver detalle →</span>
        </button>

        {/* 4. Anticipos por aplicar */}
        <button
          type="button"
          className="td-card"
          data-testid="card-anticipos-saldo"
          onClick={() => setActiveOverlay('anticipos')}
        >
          <p className="td-card-title">Anticipos por aplicar</p>
          <p className="td-card-hero td-card-hero--primary font-numeric">
            {anticiposCount} {anticiposCount === 1 ? 'anticipo' : 'anticipos'}
          </p>
          <p className="td-card-sub font-numeric">
            Saldo por aplicar · {formatUsd(data.anticipos_por_aplicar.saldo_usd)}
          </p>

          <div className="td-chart-box td-chart-box--slate">
            <span className="td-chart-label td-chart-label--primary">
              Componentes del saldo por aplicar
            </span>
            <div className="td-anticipos-stage">
              <div className="td-mini-tile">
                <span className="td-mini-tile-label">Anticipos</span>
                <span className="td-mini-tile-value font-numeric">{anticiposCount}</span>
              </div>
              <div className="td-mini-tile">
                <span className="td-mini-tile-label">Saldo por aplicar</span>
                <span className="td-mini-tile-value font-numeric">
                  {formatUsd(data.anticipos_por_aplicar.saldo_usd)}
                </span>
              </div>
            </div>
          </div>

          <span className="td-card-cta">Ver detalle →</span>
        </button>

        {/* 5. Movimientos sin conciliar */}
        <button
          type="button"
          className="td-card"
          data-testid="card-movimientos-sin-conciliar"
          onClick={() => setActiveOverlay('movimientos')}
        >
          <p className="td-card-title">Movimientos sin conciliar</p>
          <p className="td-card-hero td-card-hero--secondary font-numeric">
            {movesCount} {movesCount === 1 ? 'movimiento' : 'movimientos'}
          </p>
          <p className="td-card-sub font-numeric">
            Monto total · {formatUsd(data.movimientos_sin_conciliar.monto_usd)}
          </p>

          <div className="td-chart-box td-chart-box--green">
            <span className="td-chart-label td-chart-label--secondary">Conteo de movimientos</span>
            <div className="td-moves-stage">
              <div className="td-moves-tokens" aria-hidden="true">
                {tokenSlots > 0 ? (
                  Array.from({ length: tokenSlots }).map((_, idx) => (
                    <div key={idx} className="td-move-chip" />
                  ))
                ) : (
                  <div className="td-move-chip td-move-chip--empty" />
                )}
              </div>
              <div className="td-moves-copy">
                <span className="td-moves-copy-title">
                  {movesCount > 6
                    ? `1 ficha = 1 movimiento (+${movesCount - 6})`
                    : '1 ficha = 1 movimiento'}
                </span>
                <span className="td-moves-copy-sub font-numeric">
                  {formatUsd(data.movimientos_sin_conciliar.monto_usd)} en total
                </span>
              </div>
            </div>
          </div>

          <span className="td-card-cta">Ver detalle →</span>
        </button>

        {/* 6. Efectivo en caja */}
        <button
          type="button"
          className="td-card"
          data-testid="card-efectivo-caja"
          onClick={() => setActiveOverlay('efectivo_caja')}
        >
          <p className="td-card-title">Efectivo en caja</p>
          <p className="td-card-hero td-card-hero--secondary font-numeric">
            {formatUsd(data.efectivo_caja.saldo_usd)}
          </p>
          <p className="td-card-sub">Último arqueo · {formattedLastCashDate}</p>

          <div className="td-chart-box td-chart-box--green">
            <span className="td-chart-label td-chart-label--secondary">
              Corte del último arqueo
            </span>
            <div className="td-cash-stage">
              <div className="td-cash-rail" aria-hidden="true">
                <img
                  src="/assets/treasury/corte-caja.svg"
                  alt=""
                  width={14}
                  height={14}
                  className="td-cash-dot"
                />
                <div className="td-cash-line" />
              </div>
              <div className="td-cash-copy">
                <span className="td-cash-date">{formattedLastCashDate}</span>
                <span className="td-cash-amount font-numeric">
                  {formatUsd(data.efectivo_caja.saldo_usd)} en caja
                </span>
                <span className="td-cash-caption">Saldo del último arqueo</span>
              </div>
            </div>
          </div>

          <span className="td-card-cta">Ver detalle →</span>
        </button>
      </div>

      {/* Bottom reference rate note (Figma node 247:46) */}
      <aside className="td-footnote" aria-label="Nota sobre la tasa de referencia">
        <p className="td-footnote-title font-numeric">
          Tasa de referencia · {formatVes(rate)} por USD
        </p>
        <p className="td-footnote-body">
          Los equivalentes en bolívares se calculan con la tasa BCV vigente para el período
          seleccionado.
        </p>
      </aside>

      {overlayModal && typeof document !== 'undefined'
        ? createPortal(overlayModal, document.body)
        : overlayModal}
    </section>
  );
};
