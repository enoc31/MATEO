import React from 'react';
import {
  AlertTriangle,
  ArrowDownCircle,
  ArrowUpCircle,
  CheckCircle2,
  ClipboardList,
  Gauge,
  ShieldAlert,
} from 'lucide-react';
import type { DashboardPeriodo, EkklesiaV2DashboardData } from '../../services/ekklesiaV2Types';
import { formatUsd, formatVes } from '../../utils/formatters';

export interface IngresosGastosCardsProps {
  data: EkklesiaV2DashboardData;
  periodo: DashboardPeriodo;
  onPeriodoChange: (periodo: DashboardPeriodo) => void;
  onNavigate?: (path: string) => void;
}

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
}) => {
  const rate = data.tasa_bcv || 1;
  const sem = SEMAFORO_STYLES[data.ejecucion_global.semaforo];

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
          <ul style={{ listStyle: 'none', display: 'grid', gap: '0.35rem', fontSize: '0.83rem' }}>
            {data.gastos_por_partida.slice(0, 5).map((g) => (
              <li key={g.partida_id} style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: '#334155' }}>{g.partida_nombre}</span>
                <span className="font-numeric" style={{ fontWeight: 600 }}>
                  {formatUsd(g.ejecutado_usd)}
                </span>
              </li>
            ))}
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
    </section>
  );
};
