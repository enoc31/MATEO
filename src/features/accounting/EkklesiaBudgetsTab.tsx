import React, { useMemo, useState } from 'react';
import { AlertTriangle, Edit3, Plus, Scale, Search, X } from 'lucide-react';
import type {
  PeriodoTipo,
  PlanCuentaEkklesia,
  PresupuestoEkklesia,
  UpsertPresupuestoEkklesiaCommand,
} from '../../services/ekklesiaAccountingTypes';
import { formatUsd } from '../../utils/formatters';
import '../../components/DataTable.css';

export interface EkklesiaBudgetsTabProps {
  presupuestos: PresupuestoEkklesia[];
  cuentas: PlanCuentaEkklesia[];
  canManage: boolean;
  onSaveBudget: (cmd: UpsertPresupuestoEkklesiaCommand) => Promise<void>;
}

function getBarColor(pct: number): string {
  if (pct > 100) return '#dc2626';
  if (pct >= 80) return '#d97706';
  return '#059669';
}

export const EkklesiaBudgetsTab: React.FC<EkklesiaBudgetsTabProps> = ({
  presupuestos,
  cuentas,
  canManage,
  onSaveBudget,
}) => {
  const [periodoFilter, setPeriodoFilter] = useState('todos');
  const [searchTerm, setSearchTerm] = useState('');

  const [showModal, setShowModal] = useState(false);
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [cuentaGastoId, setCuentaGastoId] = useState('');
  const [tipoPeriodo, setTipoPeriodo] = useState<PeriodoTipo>('mensual');
  const [periodo, setPeriodo] = useState(() => new Date().toISOString().slice(0, 7));
  const [ministerioOFondo, setMinisterioOFondo] = useState('');
  const [montoAsignado, setMontoAsignado] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const cuentaById = useMemo(() => new Map(cuentas.map((c) => [c.id, c])), [cuentas]);
  const budgetableAccounts = useMemo(
    () => cuentas.filter((c) => c.activa && c.es_imputable && c.tipo === 'gasto'),
    [cuentas],
  );

  const periodos = useMemo(() => {
    const set = new Set<string>();
    presupuestos.forEach((p) => set.add(p.periodo));
    return Array.from(set).sort().reverse();
  }, [presupuestos]);

  const filtered = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return presupuestos.filter((p) => {
      if (periodoFilter !== 'todos' && p.periodo !== periodoFilter) return false;
      if (q) {
        const cta = cuentaById.get(p.cuenta_gasto_id);
        const hay =
          `${cta?.codigo ?? ''} ${cta?.nombre ?? ''} ${p.ministerio_o_fondo} ${p.periodo}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [presupuestos, periodoFilter, searchTerm, cuentaById]);

  const totalAsignado = useMemo(
    () => filtered.reduce((s, p) => s + p.monto_asignado, 0),
    [filtered],
  );
  const totalEjecutado = useMemo(
    () => filtered.reduce((s, p) => s + p.monto_ejecutado, 0),
    [filtered],
  );
  const saldoDisponible = totalAsignado - totalEjecutado;
  const countSobregiro = useMemo(
    () => filtered.filter((p) => p.monto_ejecutado > p.monto_asignado).length,
    [filtered],
  );

  const openCreateModal = () => {
    setEditingId(undefined);
    setCuentaGastoId(budgetableAccounts[0]?.id ?? '');
    setTipoPeriodo('mensual');
    setPeriodo(new Date().toISOString().slice(0, 7));
    setMinisterioOFondo('');
    setMontoAsignado('');
    setErrorMsg(null);
    setShowModal(true);
  };

  const openEditModal = (item: PresupuestoEkklesia) => {
    setEditingId(item.id);
    setCuentaGastoId(item.cuenta_gasto_id);
    setTipoPeriodo(item.tipo_periodo);
    setPeriodo(item.periodo);
    setMinisterioOFondo(item.ministerio_o_fondo);
    setMontoAsignado(String(item.monto_asignado));
    setErrorMsg(null);
    setShowModal(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(montoAsignado);
    if (!cuentaGastoId || !Number.isFinite(num) || num < 0) {
      setErrorMsg('Ingrese un monto asignado válido (>= 0).');
      return;
    }
    const validPeriodo =
      tipoPeriodo === 'mensual'
        ? /^\d{4}-(0[1-9]|1[0-2])$/.test(periodo.trim())
        : /^\d{4}$/.test(periodo.trim());
    if (!validPeriodo) {
      setErrorMsg(
        tipoPeriodo === 'mensual'
          ? 'El período mensual debe tener formato YYYY-MM (ej: 2026-12).'
          : 'El período anual debe tener formato YYYY (ej: 2026).',
      );
      return;
    }

    setErrorMsg(null);
    setSubmitting(true);
    try {
      await onSaveBudget({
        id: editingId,
        cuenta_gasto_id: cuentaGastoId,
        tipo_periodo: tipoPeriodo,
        periodo: periodo.trim(),
        ministerio_o_fondo: ministerioOFondo.trim(),
        monto_asignado: num,
      });
      setShowModal(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo guardar el presupuesto.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div style={{ display: 'grid', gap: '1rem' }} data-testid="ekklesia-budgets-tab">
      {/* KPIs */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
          gap: '0.9rem',
        }}
      >
        <div className="card" style={{ padding: '1rem' }}>
          <div style={{ fontSize: '0.75rem', color: '#64748b', fontWeight: 700 }}>
            TOTAL ASIGNADO (USD)
          </div>
          <div
            className="font-numeric"
            style={{
              fontSize: '1.4rem',
              fontWeight: 800,
              color: 'var(--primary)',
              marginTop: '0.2rem',
            }}
          >
            {formatUsd(totalAsignado)}
          </div>
        </div>

        <div className="card" style={{ padding: '1rem' }}>
          <div style={{ fontSize: '0.75rem', color: '#64748b', fontWeight: 700 }}>
            TOTAL EJECUTADO (USD)
          </div>
          <div
            className="font-numeric"
            style={{ fontSize: '1.4rem', fontWeight: 800, color: '#0f172a', marginTop: '0.2rem' }}
          >
            {formatUsd(totalEjecutado)}
          </div>
        </div>

        <div className="card" style={{ padding: '1rem' }}>
          <div style={{ fontSize: '0.75rem', color: '#64748b', fontWeight: 700 }}>
            SALDO DISPONIBLE (USD)
          </div>
          <div
            className="font-numeric"
            style={{
              fontSize: '1.4rem',
              fontWeight: 800,
              color: saldoDisponible < 0 ? '#dc2626' : '#059669',
              marginTop: '0.2rem',
            }}
          >
            {formatUsd(saldoDisponible)}
          </div>
        </div>

        <div className="card" style={{ padding: '1rem' }}>
          <div style={{ fontSize: '0.75rem', color: '#64748b', fontWeight: 700 }}>
            PARTIDAS EN SOBREGIRO
          </div>
          <div
            className="font-numeric"
            style={{
              fontSize: '1.4rem',
              fontWeight: 800,
              color: countSobregiro > 0 ? '#dc2626' : '#64748b',
              marginTop: '0.2rem',
              display: 'flex',
              alignItems: 'center',
              gap: '0.35rem',
            }}
          >
            <AlertTriangle size={18} /> {countSobregiro}
          </div>
        </div>
      </div>

      {/* Table */}
      <div className="mdt-card">
        <div className="mdt-toolbar" style={{ flexWrap: 'wrap', gap: '0.6rem' }}>
          <div className="mdt-toolbar-left" style={{ flexWrap: 'wrap', gap: '0.5rem' }}>
            <div className="mdt-search-box">
              <Search size={16} className="mdt-search-icon" />
              <input
                type="text"
                className="mdt-search-input"
                placeholder="Buscar cuenta 5.x o ministerio..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                aria-label="Buscar presupuesto"
              />
            </div>

            <select
              className="mdt-filter-select"
              aria-label="Filtrar por período presupuestario"
              value={periodoFilter}
              onChange={(e) => setPeriodoFilter(e.target.value)}
            >
              <option value="todos">Todos los períodos</option>
              {periodos.map((per) => (
                <option key={per} value={per}>
                  {per}
                </option>
              ))}
            </select>
          </div>

          <div className="mdt-toolbar-actions">
            {canManage && (
              <button
                type="button"
                className="btn btn-primary"
                onClick={openCreateModal}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.35rem',
                  fontSize: '0.84rem',
                }}
              >
                <Plus size={15} /> Asignar Presupuesto
              </button>
            )}
          </div>
        </div>

        {filtered.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '2.5rem', color: '#64748b' }}>
            <Scale size={36} style={{ margin: '0 auto 0.6rem', opacity: 0.35 }} />
            <p style={{ fontWeight: 700, margin: 0 }}>No hay presupuestos configurados</p>
            <p style={{ fontSize: '0.85rem', marginTop: '0.25rem' }}>
              Asigna montos mensuales o anuales a las cuentas de gasto 5.x.x para activar el control
              presupuestario.
            </p>
          </div>
        ) : (
          <div className="mdt-table-scroll">
            <table className="mdt-table">
              <thead>
                <tr>
                  <th>Cuenta de Gasto (5.x.x)</th>
                  <th>Período / Ministerio</th>
                  <th className="mdt-align-right">Asignado</th>
                  <th className="mdt-align-right">Ejecutado</th>
                  <th className="mdt-align-right">Disponible</th>
                  <th style={{ minWidth: '170px' }}>Ejecución</th>
                  {canManage && <th className="mdt-align-right">Acciones</th>}
                </tr>
              </thead>
              <tbody>
                {filtered.map((item) => {
                  const cta = cuentaById.get(item.cuenta_gasto_id);
                  const saldo = item.monto_asignado - item.monto_ejecutado;
                  const pct =
                    item.monto_asignado > 0
                      ? (item.monto_ejecutado / item.monto_asignado) * 100
                      : item.monto_ejecutado > 0
                        ? 100.1
                        : 0;
                  const isOverdraft = item.monto_ejecutado > item.monto_asignado;
                  const barColor = getBarColor(pct);

                  return (
                    <tr key={item.id} className="mdt-row">
                      <td>
                        <div className="mdt-primary-text">
                          <span className="font-numeric" style={{ color: 'var(--primary)' }}>
                            {cta?.codigo ?? '5.x'}
                          </span>{' '}
                          {cta?.nombre ?? item.cuenta_gasto_id}
                        </div>
                      </td>
                      <td>
                        <div className="mdt-primary-text font-numeric">{item.periodo}</div>
                        <div className="mdt-secondary-text">
                          {item.tipo_periodo === 'mensual' ? 'Mensual' : 'Anual'} ·{' '}
                          {item.ministerio_o_fondo || 'Presupuesto General'}
                        </div>
                      </td>
                      <td className="mdt-align-right mdt-nowrap font-numeric">
                        {formatUsd(item.monto_asignado)}
                      </td>
                      <td className="mdt-align-right mdt-nowrap font-numeric">
                        {formatUsd(item.monto_ejecutado)}
                      </td>
                      <td
                        className="mdt-align-right mdt-nowrap font-numeric"
                        style={{ fontWeight: 700, color: saldo < 0 ? '#dc2626' : '#059669' }}
                      >
                        {formatUsd(saldo)}
                      </td>
                      <td>
                        <div style={{ display: 'grid', gap: '0.25rem' }}>
                          <div
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              fontSize: '0.74rem',
                              fontWeight: 700,
                            }}
                          >
                            <span className="font-numeric" style={{ color: barColor }}>
                              {pct.toFixed(1)}%
                            </span>
                            {isOverdraft && (
                              <span
                                style={{
                                  fontSize: '0.68rem',
                                  fontWeight: 800,
                                  padding: '0.05rem 0.4rem',
                                  borderRadius: '999px',
                                  backgroundColor: '#fee2e2',
                                  color: '#b91c1c',
                                }}
                              >
                                Sobregiro
                              </span>
                            )}
                          </div>
                          <div
                            style={{
                              height: '7px',
                              borderRadius: '999px',
                              backgroundColor: '#e2e8f0',
                              overflow: 'hidden',
                            }}
                          >
                            <div
                              style={{
                                width: `${Math.min(100, Math.max(0, pct))}%`,
                                height: '100%',
                                backgroundColor: barColor,
                                borderRadius: '999px',
                              }}
                            />
                          </div>
                        </div>
                      </td>
                      {canManage && (
                        <td>
                          <div
                            className="mdt-actions-cell"
                            style={{ display: 'flex', justifyContent: 'flex-end' }}
                          >
                            <button
                              type="button"
                              className="btn btn-outline"
                              style={{
                                padding: '0.25rem 0.55rem',
                                fontSize: '0.75rem',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '0.2rem',
                              }}
                              onClick={() => openEditModal(item)}
                            >
                              <Edit3 size={12} /> Editar
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {showModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="budget-modal-title"
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.55)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '1rem',
            zIndex: 1000,
          }}
        >
          <form
            className="card"
            onSubmit={(e) => void handleSubmit(e)}
            style={{
              width: '100%',
              maxWidth: '480px',
              padding: '1.35rem',
              display: 'grid',
              gap: '0.85rem',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h2
                id="budget-modal-title"
                style={{ margin: 0, fontSize: '1.1rem', fontWeight: 800, color: 'var(--primary)' }}
              >
                {editingId ? 'Editar Presupuesto Ekklesia' : 'Asignar Presupuesto Ekklesia'}
              </h2>
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => setShowModal(false)}
                aria-label="Cerrar modal de presupuesto"
                style={{ padding: '0.3rem' }}
              >
                <X size={17} />
              </button>
            </div>

            {errorMsg && (
              <div
                role="alert"
                style={{
                  padding: '0.65rem 0.85rem',
                  borderRadius: '8px',
                  backgroundColor: '#fee2e2',
                  color: '#b91c1c',
                  fontSize: '0.82rem',
                  fontWeight: 600,
                }}
              >
                {errorMsg}
              </div>
            )}

            <label style={{ display: 'grid', gap: '0.3rem', fontSize: '0.82rem', fontWeight: 600 }}>
              Cuenta de Gasto (5.x.x)
              <select
                className="form-control"
                value={cuentaGastoId}
                onChange={(e) => setCuentaGastoId(e.target.value)}
                disabled={Boolean(editingId)}
                required
              >
                {budgetableAccounts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.codigo} — {c.nombre}
                  </option>
                ))}
              </select>
            </label>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
              <label
                style={{ display: 'grid', gap: '0.3rem', fontSize: '0.82rem', fontWeight: 600 }}
              >
                Tipo de Período
                <select
                  className="form-control"
                  value={tipoPeriodo}
                  onChange={(e) => {
                    const next = e.target.value as PeriodoTipo;
                    setTipoPeriodo(next);
                    setPeriodo(
                      next === 'mensual'
                        ? new Date().toISOString().slice(0, 7)
                        : new Date().toISOString().slice(0, 4),
                    );
                  }}
                >
                  <option value="mensual">Mensual (YYYY-MM)</option>
                  <option value="anual">Anual (YYYY)</option>
                </select>
              </label>

              <label
                style={{ display: 'grid', gap: '0.3rem', fontSize: '0.82rem', fontWeight: 600 }}
              >
                Período
                <input
                  type="text"
                  className="form-control font-numeric"
                  placeholder={tipoPeriodo === 'mensual' ? '2026-12' : '2026'}
                  value={periodo}
                  onChange={(e) => setPeriodo(e.target.value)}
                  required
                />
              </label>
            </div>

            <label style={{ display: 'grid', gap: '0.3rem', fontSize: '0.82rem', fontWeight: 600 }}>
              Ministerio / Fondo (opcional, vacío = General)
              <input
                type="text"
                className="form-control"
                placeholder="Ej: Alabanza, Misiones"
                value={ministerioOFondo}
                onChange={(e) => setMinisterioOFondo(e.target.value)}
              />
            </label>

            <label style={{ display: 'grid', gap: '0.3rem', fontSize: '0.82rem', fontWeight: 600 }}>
              Monto Asignado (USD)
              <input
                type="number"
                step="0.01"
                min="0"
                className="form-control font-numeric"
                placeholder="500.00"
                value={montoAsignado}
                onChange={(e) => setMontoAsignado(e.target.value)}
                required
              />
            </label>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => setShowModal(false)}
                disabled={submitting}
              >
                Cancelar
              </button>
              <button type="submit" className="btn btn-primary" disabled={submitting}>
                {submitting ? 'Guardando...' : 'Guardar Presupuesto'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
