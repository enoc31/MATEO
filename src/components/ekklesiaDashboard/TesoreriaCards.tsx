import React from 'react';
import {
  ArrowDownCircle,
  ArrowUpCircle,
  Banknote,
  Clock,
  Landmark,
  Scale,
  Wallet,
} from 'lucide-react';
import type { DashboardPeriodo, TesoreriaDashboardData } from '../../services/ekklesiaV2Types';
import { formatUsd, formatVes } from '../../utils/formatters';

export interface TesoreriaCardsProps {
  data: TesoreriaDashboardData;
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

export const TesoreriaCards: React.FC<TesoreriaCardsProps> = ({
  data,
  periodo,
  onPeriodoChange,
  onNavigate,
}) => {
  const rate = data.tasa_bcv || 1;
  const maxFlujo = Math.max(data.flujo_caja.entradas_usd, data.flujo_caja.salidas_usd, 1);

  return (
    <section aria-label="Indicadores de Tesorería" style={{ display: 'grid', gap: '1rem' }}>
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
          gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))',
          gap: '1rem',
        }}
      >
        {/* 6. Destacada: Flujo de caja del mes: entradas contra salidas */}
        <article style={cardStyle(true)} data-testid="card-flujo-caja" data-highlight="true">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--primary)' }}>
              Flujo de caja del mes: entradas contra salidas
            </span>
            <span
              style={{
                fontSize: '0.72rem',
                fontWeight: 700,
                background: 'rgba(113, 75, 103, 0.1)',
                color: 'var(--primary)',
                padding: '0.2rem 0.5rem',
                borderRadius: '999px',
              }}
            >
              Destacada
            </span>
          </div>

          <div style={{ display: 'grid', gap: '0.55rem' }}>
            <div>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  fontSize: '0.82rem',
                }}
              >
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.35rem',
                    color: '#047857',
                    fontWeight: 600,
                  }}
                >
                  <ArrowUpCircle size={15} /> Entradas
                </span>
                <span className="font-numeric" style={{ fontWeight: 700, color: '#047857' }}>
                  {formatUsd(data.flujo_caja.entradas_usd)}
                </span>
              </div>
              <div
                style={{
                  height: '7px',
                  background: '#e2e8f0',
                  borderRadius: '999px',
                  overflow: 'hidden',
                  marginTop: '0.2rem',
                }}
              >
                <div
                  style={{
                    width: `${Math.min(100, Math.round((data.flujo_caja.entradas_usd / maxFlujo) * 100))}%`,
                    height: '100%',
                    background: '#10b981',
                  }}
                />
              </div>
              <div
                className="font-numeric"
                style={{ fontSize: '0.73rem', color: '#64748b', textAlign: 'right' }}
              >
                {formatVes(data.flujo_caja.entradas_usd * rate)}
              </div>
            </div>

            <div>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  fontSize: '0.82rem',
                }}
              >
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.35rem',
                    color: '#b91c1c',
                    fontWeight: 600,
                  }}
                >
                  <ArrowDownCircle size={15} /> Salidas
                </span>
                <span className="font-numeric" style={{ fontWeight: 700, color: '#b91c1c' }}>
                  {formatUsd(data.flujo_caja.salidas_usd)}
                </span>
              </div>
              <div
                style={{
                  height: '7px',
                  background: '#e2e8f0',
                  borderRadius: '999px',
                  overflow: 'hidden',
                  marginTop: '0.2rem',
                }}
              >
                <div
                  style={{
                    width: `${Math.min(100, Math.round((data.flujo_caja.salidas_usd / maxFlujo) * 100))}%`,
                    height: '100%',
                    background: '#ef4444',
                  }}
                />
              </div>
              <div
                className="font-numeric"
                style={{ fontSize: '0.73rem', color: '#64748b', textAlign: 'right' }}
              >
                {formatVes(data.flujo_caja.salidas_usd * rate)}
              </div>
            </div>
          </div>

          <div
            style={{
              borderTop: '1px solid #f1f5f9',
              paddingTop: '0.55rem',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'baseline',
            }}
          >
            <span style={{ fontSize: '0.8rem', fontWeight: 600, color: '#475569' }}>
              Balance neto
            </span>
            <div style={{ textAlign: 'right' }}>
              <div
                className="font-numeric"
                style={{
                  fontWeight: 700,
                  fontSize: '1.05rem',
                  color: data.flujo_caja.neto_usd >= 0 ? '#047857' : '#b91c1c',
                }}
              >
                {formatUsd(data.flujo_caja.neto_usd)}
              </div>
              <div className="font-numeric" style={{ fontSize: '0.74rem', color: '#64748b' }}>
                {formatVes(data.flujo_caja.neto_usd * rate)}
              </div>
            </div>
          </div>
        </article>

        {/* 1. Saldos por cuenta de pago con total USD */}
        <article style={cardStyle(false)} data-testid="card-saldos-cuentas">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '0.85rem', fontWeight: 700, color: '#0f172a' }}>
              Saldos por cuenta de pago
            </span>
            <Landmark size={18} color="var(--primary)" />
          </div>
          <div>
            <div
              className="font-numeric"
              style={{ fontSize: '1.35rem', fontWeight: 700, color: '#0f172a' }}
            >
              {formatUsd(data.total_saldos_usd)}
            </div>
            <div className="font-numeric" style={{ fontSize: '0.78rem', color: '#64748b' }}>
              Total equivalente: {formatVes(data.total_saldos_usd * rate)}
            </div>
          </div>
          <div style={{ display: 'grid', gap: '0.35rem', maxHeight: '140px', overflowY: 'auto' }}>
            {data.cuentas_saldo.map((c) => (
              <div
                key={c.id}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  fontSize: '0.8rem',
                  padding: '0.25rem 0',
                  borderBottom: '1px solid #f1f5f9',
                }}
              >
                <span style={{ color: '#334155' }}>
                  {c.nombre} <span style={{ color: '#64748b' }}>({c.moneda})</span>
                </span>
                <span className="font-numeric" style={{ fontWeight: 600 }}>
                  {formatUsd(c.saldo_usd)}
                </span>
              </div>
            ))}
          </div>
          {onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('/app/cuentas-pago')}
              style={{
                marginTop: 'auto',
                alignSelf: 'flex-start',
                background: 'none',
                border: 'none',
                padding: 0,
                color: 'var(--primary)',
                fontWeight: 600,
                fontSize: '0.8rem',
                cursor: 'pointer',
              }}
            >
              Gestionar cuentas de pago →
            </button>
          )}
        </article>

        {/* 2. Pagos pendientes (cantidad, monto y más antiguos) */}
        <article style={cardStyle(false)} data-testid="card-pagos-pendientes">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '0.85rem', fontWeight: 700, color: '#0f172a' }}>
              Pagos pendientes (OP)
            </span>
            <Clock size={18} color="#d97706" />
          </div>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.6rem' }}>
            <span
              className="font-numeric"
              style={{ fontSize: '1.35rem', fontWeight: 700, color: '#b45309' }}
            >
              {data.pagos_pendientes.cantidad}
            </span>
            <span
              className="font-numeric"
              style={{ fontSize: '0.95rem', fontWeight: 600, color: '#475569' }}
            >
              · {formatUsd(data.pagos_pendientes.monto_usd)}
            </span>
          </div>
          <div className="font-numeric" style={{ fontSize: '0.78rem', color: '#64748b' }}>
            {formatVes(data.pagos_pendientes.monto_usd * rate)}
          </div>
          {data.pagos_pendientes.mas_antiguas.length > 0 ? (
            <div style={{ display: 'grid', gap: '0.3rem', fontSize: '0.78rem' }}>
              <span style={{ fontWeight: 600, color: '#64748b' }}>Más antiguas:</span>
              {data.pagos_pendientes.mas_antiguas.map((op) => (
                <div
                  key={op.id}
                  style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem' }}
                >
                  <span style={{ color: '#334155' }}>
                    {op.numero_op} · {op.tercero_nombre ?? 'Sin proveedor'} ({op.fecha_emision})
                  </span>
                  <span className="font-numeric" style={{ fontWeight: 600 }}>
                    {formatUsd(op.saldo_pendiente_usd)}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p style={{ margin: 0, fontSize: '0.8rem', color: '#64748b' }}>
              Sin órdenes de pago pendientes.
            </p>
          )}
          {onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('/app/pagos-pendientes')}
              style={{
                marginTop: 'auto',
                alignSelf: 'flex-start',
                background: 'none',
                border: 'none',
                padding: 0,
                color: 'var(--primary)',
                fontWeight: 600,
                fontSize: '0.8rem',
                cursor: 'pointer',
              }}
            >
              Ir a pagos pendientes →
            </button>
          )}
        </article>

        {/* 3. Anticipos con saldo por aplicar */}
        <article style={cardStyle(false)} data-testid="card-anticipos-saldo">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '0.85rem', fontWeight: 700, color: '#0f172a' }}>
              Anticipos con saldo por aplicar
            </span>
            <Wallet size={18} color="#2563eb" />
          </div>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.6rem' }}>
            <span
              className="font-numeric"
              style={{ fontSize: '1.35rem', fontWeight: 700, color: '#1d4ed8' }}
            >
              {data.anticipos_por_aplicar.cantidad}
            </span>
            <span
              className="font-numeric"
              style={{ fontSize: '0.95rem', fontWeight: 600, color: '#475569' }}
            >
              · {formatUsd(data.anticipos_por_aplicar.saldo_usd)}
            </span>
          </div>
          <div className="font-numeric" style={{ fontSize: '0.78rem', color: '#64748b' }}>
            {formatVes(data.anticipos_por_aplicar.saldo_usd * rate)}
          </div>
          {onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('/app/anticipos')}
              style={{
                marginTop: 'auto',
                alignSelf: 'flex-start',
                background: 'none',
                border: 'none',
                padding: 0,
                color: 'var(--primary)',
                fontWeight: 600,
                fontSize: '0.8rem',
                cursor: 'pointer',
              }}
            >
              Gestionar anticipos →
            </button>
          )}
        </article>

        {/* 4. Movimientos bancarios sin conciliar */}
        <article style={cardStyle(false)} data-testid="card-movimientos-sin-conciliar">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '0.85rem', fontWeight: 700, color: '#0f172a' }}>
              Movimientos bancarios sin conciliar
            </span>
            <Scale size={18} color="#0d9488" />
          </div>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.6rem' }}>
            <span
              className="font-numeric"
              style={{ fontSize: '1.35rem', fontWeight: 700, color: '#0f766e' }}
            >
              {data.movimientos_sin_conciliar.cantidad}
            </span>
            <span
              className="font-numeric"
              style={{ fontSize: '0.95rem', fontWeight: 600, color: '#475569' }}
            >
              · {formatUsd(data.movimientos_sin_conciliar.monto_usd)}
            </span>
          </div>
          <div className="font-numeric" style={{ fontSize: '0.78rem', color: '#64748b' }}>
            {formatVes(data.movimientos_sin_conciliar.monto_usd * rate)}
          </div>
          {onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('/app/reconciliation')}
              style={{
                marginTop: 'auto',
                alignSelf: 'flex-start',
                background: 'none',
                border: 'none',
                padding: 0,
                color: 'var(--primary)',
                fontWeight: 600,
                fontSize: '0.8rem',
                cursor: 'pointer',
              }}
            >
              Conciliar bancos →
            </button>
          )}
        </article>

        {/* 5. Efectivo: saldo en caja y fecha del último arqueo */}
        <article style={cardStyle(false)} data-testid="card-efectivo-caja">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '0.85rem', fontWeight: 700, color: '#0f172a' }}>
              Efectivo: saldo en caja y último arqueo
            </span>
            <Banknote size={18} color="#059669" />
          </div>
          <div>
            <div
              className="font-numeric"
              style={{ fontSize: '1.35rem', fontWeight: 700, color: '#047857' }}
            >
              {formatUsd(data.efectivo_caja.saldo_usd)}
            </div>
            <div className="font-numeric" style={{ fontSize: '0.78rem', color: '#64748b' }}>
              {formatVes(data.efectivo_caja.saldo_usd * rate)}
            </div>
          </div>
          <div style={{ fontSize: '0.8rem', color: '#475569' }}>
            Último arqueo:{' '}
            <strong className="font-numeric">
              {data.efectivo_caja.ultimo_arqueo_fecha ?? 'Sin registros'}
            </strong>
          </div>
          {onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('/app/arqueo-efectivo')}
              style={{
                marginTop: 'auto',
                alignSelf: 'flex-start',
                background: 'none',
                border: 'none',
                padding: 0,
                color: 'var(--primary)',
                fontWeight: 600,
                fontSize: '0.8rem',
                cursor: 'pointer',
              }}
            >
              Ver arqueo de efectivo →
            </button>
          )}
        </article>
      </div>
    </section>
  );
};
