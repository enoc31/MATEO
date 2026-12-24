import React, { useMemo, useState } from 'react';
import { BookOpen, CheckCircle2, ChevronDown, ChevronRight, RotateCcw, Search } from 'lucide-react';
import {
  isJournalBalanced,
  type AsientoContable,
  type AsientoEstado,
  type AsientoTipo,
} from '../../services/ekklesiaAccountingTypes';
import { formatDateForFrontEnd, formatUsd } from '../../utils/formatters';
import '../../components/DataTable.css';

export interface JournalLedgerTabProps {
  asientos: AsientoContable[];
}

const TIPO_LABEL: Record<AsientoTipo, string> = {
  gasto: 'Gasto',
  pago_cxp: 'Pago CxP',
  reversa: 'Reversa',
  manual: 'Manual',
  anticipo: 'Anticipo',
  aplicacion_anticipo: 'Aplicación Anticipo',
  devolucion_anticipo: 'Devolución Anticipo',
};

function getTipoPillClass(tipo: AsientoTipo): string {
  if (tipo === 'reversa' || tipo === 'devolucion_anticipo') return 'mdt-pill--pending';
  return 'mdt-pill--baptized';
}

export const JournalLedgerTab: React.FC<JournalLedgerTabProps> = ({ asientos }) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [tipoFilter, setTipoFilter] = useState<'todos' | AsientoTipo>('todos');
  const [estadoFilter, setEstadoFilter] = useState<'todos' | AsientoEstado>('todos');
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => {
    const initial = new Set<string>();
    if (asientos[0]) initial.add(asientos[0].id);
    return initial;
  });

  const numeroById = useMemo(
    () => new Map(asientos.map((a) => [a.id, a.numero_asiento])),
    [asientos],
  );

  const filtered = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return asientos.filter((a) => {
      if (tipoFilter !== 'todos' && a.tipo !== tipoFilter) return false;
      if (estadoFilter !== 'todos' && a.estado !== estadoFilter) return false;
      if (q) {
        const lineText = (a.lineas ?? [])
          .map((l) => `${l.cuenta_codigo ?? ''} ${l.cuenta_nombre ?? ''}`)
          .join(' ');
        const hay = `#${a.numero_asiento} ${a.descripcion} ${a.tipo} ${lineText}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [asientos, searchTerm, tipoFilter, estadoFilter]);

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div className="mdt-wrapper" data-testid="journal-ledger-tab">
      <div className="mdt-card">
        <div className="mdt-toolbar" style={{ flexWrap: 'wrap', gap: '0.6rem' }}>
          <div className="mdt-toolbar-left" style={{ flexWrap: 'wrap', gap: '0.5rem' }}>
            <div className="mdt-search-box">
              <Search size={16} className="mdt-search-icon" />
              <input
                type="text"
                className="mdt-search-input"
                placeholder="Buscar asiento por número, descripción o cuenta..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                aria-label="Buscar en libro diario"
              />
            </div>

            <select
              className="mdt-filter-select"
              aria-label="Filtrar por tipo de asiento"
              value={tipoFilter}
              onChange={(e) => setTipoFilter(e.target.value as 'todos' | AsientoTipo)}
            >
              <option value="todos">Todos los tipos</option>
              <option value="gasto">Gasto</option>
              <option value="pago_cxp">Pago CxP</option>
              <option value="anticipo">Anticipo</option>
              <option value="aplicacion_anticipo">Aplicación Anticipo</option>
              <option value="devolucion_anticipo">Devolución Anticipo</option>
              <option value="reversa">Reversa</option>
              <option value="manual">Manual</option>
            </select>

            <select
              className="mdt-filter-select"
              aria-label="Filtrar por estado de asiento"
              value={estadoFilter}
              onChange={(e) => setEstadoFilter(e.target.value as 'todos' | AsientoEstado)}
            >
              <option value="todos">Todos los estados</option>
              <option value="contabilizado">Contabilizado</option>
              <option value="anulado">Anulado</option>
            </select>
          </div>

          <div className="mdt-summary mdt-nowrap">
            <strong>{filtered.length}</strong> asientos en el Libro Diario
          </div>
        </div>

        {filtered.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '2.75rem', color: '#64748b' }}>
            <BookOpen size={38} style={{ margin: '0 auto 0.6rem', opacity: 0.35 }} />
            <p style={{ fontWeight: 700, margin: 0 }}>No hay asientos contables para mostrar</p>
            <p style={{ fontSize: '0.85rem', marginTop: '0.25rem' }}>
              Al contabilizar o pagar gastos desde el módulo de Gastos, sus asientos de partida
              doble aparecerán aquí automáticamente.
            </p>
          </div>
        ) : (
          <div className="mdt-table-scroll">
            <table className="mdt-table">
              <thead>
                <tr>
                  <th style={{ width: '36px' }} aria-label="Expandir líneas" />
                  <th>Asiento / Fecha</th>
                  <th>Descripción y Trazabilidad</th>
                  <th>Tipo</th>
                  <th>Estado</th>
                  <th className="mdt-align-right">Total Debe</th>
                  <th className="mdt-align-right">Total Haber</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((asiento) => {
                  const isExpanded = expandedIds.has(asiento.id);
                  const lineas = asiento.lineas ?? [];
                  const totalDebe = lineas.reduce((s, l) => s + l.debe, 0);
                  const totalHaber = lineas.reduce((s, l) => s + l.haber, 0);
                  const balanced = isJournalBalanced(lineas);
                  const reversedNum = asiento.asiento_reversa_id
                    ? numeroById.get(asiento.asiento_reversa_id)
                    : undefined;

                  return (
                    <React.Fragment key={asiento.id}>
                      <tr className="mdt-row">
                        <td>
                          <button
                            type="button"
                            className={`mdt-expand-btn ${isExpanded ? 'mdt-expand-btn--open' : ''}`}
                            onClick={() => toggleExpand(asiento.id)}
                            aria-expanded={isExpanded}
                            aria-label={`Ver líneas del asiento #${asiento.numero_asiento}`}
                          >
                            {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                          </button>
                        </td>
                        <td className="mdt-nowrap">
                          <div className="mdt-primary-text font-numeric">
                            #{asiento.numero_asiento}
                          </div>
                          <div className="mdt-secondary-text">
                            {formatDateForFrontEnd(asiento.fecha)}
                          </div>
                        </td>
                        <td>
                          <div className="mdt-primary-text">{asiento.descripcion}</div>
                          <div
                            className="mdt-secondary-text"
                            style={{
                              display: 'flex',
                              gap: '0.5rem',
                              alignItems: 'center',
                              flexWrap: 'wrap',
                            }}
                          >
                            {reversedNum !== undefined && (
                              <span
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '0.2rem',
                                  color: '#b45309',
                                  fontWeight: 700,
                                }}
                              >
                                <RotateCcw size={12} /> Reversa de asiento #{reversedNum}
                              </span>
                            )}
                            {balanced && (
                              <span
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '0.2rem',
                                  color: '#059669',
                                  fontWeight: 600,
                                }}
                              >
                                <CheckCircle2 size={12} /> Debe = Haber
                              </span>
                            )}
                          </div>
                        </td>
                        <td>
                          <span className={`mdt-pill ${getTipoPillClass(asiento.tipo)}`}>
                            <span className="mdt-pill-dot" />
                            {TIPO_LABEL[asiento.tipo]}
                          </span>
                        </td>
                        <td>
                          <span
                            className={`mdt-pill ${asiento.estado === 'anulado' ? 'mdt-pill--danger' : 'mdt-pill--baptized'}`}
                          >
                            <span className="mdt-pill-dot" />
                            {asiento.estado === 'anulado' ? 'Anulado' : 'Contabilizado'}
                          </span>
                        </td>
                        <td className="mdt-align-right mdt-nowrap font-numeric">
                          <strong>{formatUsd(totalDebe)}</strong>
                        </td>
                        <td className="mdt-align-right mdt-nowrap font-numeric">
                          <strong>{formatUsd(totalHaber)}</strong>
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr className="mdt-expanded-row">
                          <td colSpan={7}>
                            <div style={{ padding: '0.35rem 0' }}>
                              <table
                                style={{
                                  width: '100%',
                                  borderCollapse: 'collapse',
                                  fontSize: '0.8rem',
                                  backgroundColor: '#ffffff',
                                  borderRadius: '8px',
                                  overflow: 'hidden',
                                }}
                              >
                                <thead>
                                  <tr
                                    style={{
                                      borderBottom: '1px solid #cbd5e1',
                                      backgroundColor: '#f8fafc',
                                      color: '#475569',
                                    }}
                                  >
                                    <th style={{ textAlign: 'left', padding: '0.45rem 0.65rem' }}>
                                      Cuenta Contable
                                    </th>
                                    <th style={{ textAlign: 'left', padding: '0.45rem 0.65rem' }}>
                                      Detalle
                                    </th>
                                    <th style={{ textAlign: 'right', padding: '0.45rem 0.65rem' }}>
                                      Debe (USD)
                                    </th>
                                    <th style={{ textAlign: 'right', padding: '0.45rem 0.65rem' }}>
                                      Haber (USD)
                                    </th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {lineas.map((l) => (
                                    <tr key={l.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                                      <td style={{ padding: '0.4rem 0.65rem' }}>
                                        <strong>{l.cuenta_codigo ?? '—'}</strong>{' '}
                                        {l.cuenta_nombre ?? l.cuenta_id}
                                      </td>
                                      <td style={{ padding: '0.4rem 0.65rem', color: '#475569' }}>
                                        {l.descripcion || '—'}
                                      </td>
                                      <td
                                        className="font-numeric"
                                        style={{ textAlign: 'right', padding: '0.4rem 0.65rem' }}
                                      >
                                        {l.debe > 0 ? formatUsd(l.debe) : '—'}
                                      </td>
                                      <td
                                        className="font-numeric"
                                        style={{ textAlign: 'right', padding: '0.4rem 0.65rem' }}
                                      >
                                        {l.haber > 0 ? formatUsd(l.haber) : '—'}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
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
