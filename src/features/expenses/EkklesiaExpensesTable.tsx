import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  CreditCard,
  Receipt,
  Search,
  X,
} from 'lucide-react';
import type {
  AsientoContable,
  GastoEkklesia,
  GastoEkklesiaEstado,
  PlanCuentaEkklesia,
} from '../../services/ekklesiaAccountingTypes';
import { formatDateForFrontEnd, formatUsd, formatVes } from '../../utils/formatters';
import '../../components/DataTable.css';

export interface EkklesiaExpensesTableProps {
  gastos: GastoEkklesia[];
  cuentas: PlanCuentaEkklesia[];
  asientos: AsientoContable[];
  canManage: boolean;
  onApprove: (gasto: GastoEkklesia) => void;
  onReject: (gasto: GastoEkklesia) => void;
  onPay: (gasto: GastoEkklesia) => void;
  onVoid: (gasto: GastoEkklesia) => void;
  emptyTitle?: string;
  emptySubtitle?: string;
}

const STATUS_META: Record<GastoEkklesiaEstado, { label: string; pillClass: string }> = {
  pendiente_aprobacion: { label: 'Por Aprobar', pillClass: 'mdt-pill--pending' },
  contabilizado: { label: 'Contabilizado', pillClass: 'mdt-pill--baptized' },
  pendiente_pago: { label: 'Por Pagar (CxP)', pillClass: 'mdt-pill--pending' },
  pagado: { label: 'Pagado', pillClass: 'mdt-pill--baptized' },
  rechazado: { label: 'Rechazado', pillClass: 'mdt-pill--danger' },
  anulado: { label: 'Anulado', pillClass: 'mdt-pill--danger' },
};

export const EkklesiaExpensesTable: React.FC<EkklesiaExpensesTableProps> = ({
  gastos,
  cuentas,
  asientos,
  canManage,
  onApprove,
  onReject,
  onPay,
  onVoid,
  emptyTitle = 'No hay gastos registrados',
  emptySubtitle = 'Registra un nuevo gasto para ver su asiento contable y rebaja presupuestaria.',
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());

  const cuentaById = useMemo(() => new Map(cuentas.map((c) => [c.id, c])), [cuentas]);
  const asientosByGastoId = useMemo(() => {
    const map = new Map<string, AsientoContable[]>();
    for (const a of asientos) {
      if (a.origen_id) {
        const list = map.get(a.origen_id) ?? [];
        list.push(a);
        map.set(a.origen_id, list);
      }
    }
    return map;
  }, [asientos]);

  const filtered = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return gastos;
    return gastos.filter((g) => {
      const ctaGasto = cuentaById.get(g.cuenta_gasto_id);
      const hay = [
        g.codigo,
        g.descripcion,
        g.proveedor,
        g.ministerio_o_fondo,
        ctaGasto?.codigo,
        ctaGasto?.nombre,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [gastos, searchTerm, cuentaById]);

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const totalUsd = useMemo(
    () =>
      filtered
        .filter((g) => g.estado !== 'rechazado' && g.estado !== 'anulado')
        .reduce((acc, g) => acc + g.monto_usd, 0),
    [filtered],
  );

  return (
    <div className="mdt-wrapper">
      <div className="mdt-card">
        <div className="mdt-toolbar">
          <div className="mdt-toolbar-left">
            <div className="mdt-search-box">
              <Search size={16} className="mdt-search-icon" />
              <input
                type="text"
                className="mdt-search-input"
                placeholder="Buscar por código, descripción, cuenta 5.x o proveedor..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                aria-label="Buscar gastos Ekklesia"
              />
            </div>
          </div>
          <div className="mdt-summary mdt-nowrap">
            Total vigente: <strong className="font-numeric">{formatUsd(totalUsd)}</strong> (
            {filtered.length} registros)
          </div>
        </div>

        {filtered.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '2.75rem', color: '#64748b' }}>
            <Receipt size={38} style={{ margin: '0 auto 0.6rem', opacity: 0.35 }} />
            <p style={{ fontWeight: 700, margin: 0 }}>{emptyTitle}</p>
            <p style={{ fontSize: '0.85rem', marginTop: '0.25rem' }}>{emptySubtitle}</p>
          </div>
        ) : (
          <div className="mdt-table-scroll">
            <table className="mdt-table">
              <thead>
                <tr>
                  <th style={{ width: '36px' }} aria-label="Expandir detalle" />
                  <th>Fecha / Código</th>
                  <th>Concepto / Proveedor</th>
                  <th>Cuenta Contable</th>
                  <th>Estado</th>
                  <th className="mdt-align-right">Monto</th>
                  {canManage && <th className="mdt-align-right">Acciones</th>}
                </tr>
              </thead>
              <tbody>
                {filtered.map((g) => {
                  const isExpanded = expandedIds.has(g.id);
                  const ctaGasto = cuentaById.get(g.cuenta_gasto_id);
                  const ctaContra = cuentaById.get(g.cuenta_contrapartida_id);
                  const meta = STATUS_META[g.estado];
                  const relatedAsientos = asientosByGastoId.get(g.id) ?? [];

                  return (
                    <React.Fragment key={g.id}>
                      <tr className="mdt-row">
                        <td>
                          <button
                            type="button"
                            className={`mdt-expand-btn ${isExpanded ? 'mdt-expand-btn--open' : ''}`}
                            onClick={() => toggleExpand(g.id)}
                            aria-expanded={isExpanded}
                            aria-label={`Ver detalle contable de ${g.codigo || g.descripcion}`}
                          >
                            {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                          </button>
                        </td>
                        <td className="mdt-nowrap">
                          <div className="mdt-primary-text">
                            {formatDateForFrontEnd(g.fecha_gasto)}
                          </div>
                          <div className="mdt-secondary-text">{g.codigo || '—'}</div>
                        </td>
                        <td>
                          <div
                            className="mdt-primary-text"
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '0.4rem',
                              flexWrap: 'wrap',
                            }}
                          >
                            <span>{g.descripcion}</span>
                            {g.en_sobregiro && (
                              <span
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '0.2rem',
                                  fontSize: '0.7rem',
                                  fontWeight: 800,
                                  padding: '0.1rem 0.45rem',
                                  borderRadius: '999px',
                                  backgroundColor: '#fee2e2',
                                  color: '#b91c1c',
                                }}
                              >
                                <AlertTriangle size={11} /> Sobregiro
                              </span>
                            )}
                          </div>
                          <div className="mdt-secondary-text">
                            {g.proveedor || 'Sin proveedor'}
                            {g.ministerio_o_fondo ? ` · ${g.ministerio_o_fondo}` : ''}
                          </div>
                        </td>
                        <td>
                          <div className="mdt-primary-text">
                            {ctaGasto ? `${ctaGasto.codigo} ${ctaGasto.nombre}` : g.cuenta_gasto_id}
                          </div>
                          <div className="mdt-secondary-text">
                            vs{' '}
                            {ctaContra
                              ? `${ctaContra.codigo} ${ctaContra.nombre}`
                              : g.modalidad_pago}
                          </div>
                        </td>
                        <td>
                          <span className={`mdt-pill ${meta.pillClass}`}>
                            <span className="mdt-pill-dot" />
                            {meta.label}
                          </span>
                        </td>
                        <td className="mdt-align-right mdt-nowrap">
                          <div className="mdt-primary-text font-numeric">
                            {formatUsd(g.monto_usd)}
                          </div>
                          <div className="mdt-secondary-text font-numeric">
                            {g.moneda_original === 'VES'
                              ? `${formatVes(g.monto_original)} @ ${g.tasa_bcv}`
                              : 'USD'}
                          </div>
                        </td>
                        {canManage && (
                          <td>
                            <div
                              className="mdt-actions-cell"
                              style={{
                                display: 'flex',
                                gap: '0.35rem',
                                justifyContent: 'flex-end',
                              }}
                            >
                              {g.estado === 'pendiente_aprobacion' && (
                                <>
                                  <button
                                    type="button"
                                    className="btn btn-primary"
                                    style={{
                                      padding: '0.3rem 0.6rem',
                                      fontSize: '0.76rem',
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: '0.25rem',
                                    }}
                                    onClick={() => onApprove(g)}
                                  >
                                    <Check size={13} /> Aprobar
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-outline"
                                    style={{
                                      padding: '0.3rem 0.6rem',
                                      fontSize: '0.76rem',
                                      color: '#dc2626',
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: '0.25rem',
                                    }}
                                    onClick={() => onReject(g)}
                                  >
                                    <X size={13} /> Rechazar
                                  </button>
                                </>
                              )}

                              {g.estado === 'pendiente_pago' && (
                                <button
                                  type="button"
                                  className="btn btn-primary"
                                  style={{
                                    padding: '0.3rem 0.65rem',
                                    fontSize: '0.76rem',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '0.25rem',
                                  }}
                                  onClick={() => onPay(g)}
                                >
                                  <CreditCard size={13} /> Registrar Pago
                                </button>
                              )}

                              {(g.estado === 'contabilizado' ||
                                g.estado === 'pendiente_pago' ||
                                g.estado === 'pagado') && (
                                <button
                                  type="button"
                                  className="btn btn-outline"
                                  style={{
                                    padding: '0.3rem 0.6rem',
                                    fontSize: '0.76rem',
                                    color: '#b91c1c',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '0.25rem',
                                  }}
                                  onClick={() => onVoid(g)}
                                >
                                  <Ban size={13} /> Anular
                                </button>
                              )}
                            </div>
                          </td>
                        )}
                      </tr>

                      {isExpanded && (
                        <tr className="mdt-expanded-row">
                          <td colSpan={canManage ? 7 : 6}>
                            <div style={{ display: 'grid', gap: '0.75rem', padding: '0.35rem 0' }}>
                              <div className="mdt-expanded-grid">
                                <div>
                                  <div className="mdt-expanded-label">Modalidad / Referencia</div>
                                  <div className="mdt-expanded-value">
                                    {g.modalidad_pago === 'contado' ? 'Contado' : 'Por Pagar (CxP)'}
                                    {g.referencia_pago ? ` · Ref: ${g.referencia_pago}` : ''}
                                  </div>
                                </div>
                                {g.justificacion_sobregiro && (
                                  <div>
                                    <div className="mdt-expanded-label">
                                      Justificación Sobregiro
                                    </div>
                                    <div
                                      className="mdt-expanded-value"
                                      style={{ color: '#991b1b' }}
                                    >
                                      {g.justificacion_sobregiro}
                                    </div>
                                  </div>
                                )}
                                {g.motivo_rechazo && (
                                  <div>
                                    <div className="mdt-expanded-label">Motivo de Rechazo</div>
                                    <div
                                      className="mdt-expanded-value"
                                      style={{ color: '#991b1b' }}
                                    >
                                      {g.motivo_rechazo}
                                    </div>
                                  </div>
                                )}
                                {g.motivo_anulacion && (
                                  <div>
                                    <div className="mdt-expanded-label">Motivo de Anulación</div>
                                    <div
                                      className="mdt-expanded-value"
                                      style={{ color: '#991b1b' }}
                                    >
                                      {g.motivo_anulacion}
                                    </div>
                                  </div>
                                )}
                              </div>

                              <div>
                                <div
                                  style={{
                                    fontSize: '0.78rem',
                                    fontWeight: 700,
                                    color: 'var(--primary)',
                                    marginBottom: '0.35rem',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '0.35rem',
                                  }}
                                >
                                  <BookOpen size={14} /> Asientos Contables Generados (
                                  {relatedAsientos.length})
                                </div>
                                {relatedAsientos.length === 0 ? (
                                  <div style={{ fontSize: '0.8rem', color: '#64748b' }}>
                                    Sin asientos contables generados aún.
                                  </div>
                                ) : (
                                  <div style={{ display: 'grid', gap: '0.5rem' }}>
                                    {relatedAsientos.map((asiento) => (
                                      <div
                                        key={asiento.id}
                                        style={{
                                          border: '1px solid #e2e8f0',
                                          borderRadius: '8px',
                                          padding: '0.6rem 0.75rem',
                                          backgroundColor: '#ffffff',
                                        }}
                                      >
                                        <div
                                          style={{
                                            display: 'flex',
                                            justifyContent: 'space-between',
                                            fontSize: '0.78rem',
                                            fontWeight: 700,
                                            marginBottom: '0.35rem',
                                          }}
                                        >
                                          <span>
                                            Asiento #{asiento.numero_asiento} ({asiento.tipo}) —{' '}
                                            {asiento.descripcion}
                                          </span>
                                          <span
                                            style={{
                                              color:
                                                asiento.estado === 'anulado'
                                                  ? '#dc2626'
                                                  : '#059669',
                                            }}
                                          >
                                            {asiento.estado.toUpperCase()}
                                          </span>
                                        </div>
                                        <table
                                          style={{
                                            width: '100%',
                                            borderCollapse: 'collapse',
                                            fontSize: '0.76rem',
                                          }}
                                        >
                                          <tbody>
                                            {(asiento.lineas ?? []).map((linea) => (
                                              <tr key={linea.id}>
                                                <td style={{ padding: '0.18rem 0' }}>
                                                  <strong>{linea.cuenta_codigo}</strong>{' '}
                                                  {linea.cuenta_nombre}
                                                </td>
                                                <td
                                                  className="font-numeric"
                                                  style={{ textAlign: 'right', width: '110px' }}
                                                >
                                                  {linea.debe > 0 ? formatUsd(linea.debe) : '—'}
                                                </td>
                                                <td
                                                  className="font-numeric"
                                                  style={{ textAlign: 'right', width: '110px' }}
                                                >
                                                  {linea.haber > 0 ? formatUsd(linea.haber) : '—'}
                                                </td>
                                              </tr>
                                            ))}
                                          </tbody>
                                        </table>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
