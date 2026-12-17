import React, { useMemo, useState } from 'react';
import { AlertTriangle, BookOpen, CheckCircle2, Info, Scale, X } from 'lucide-react';
import {
  buildExpenseJournalPreview,
  calculateBudgetImpact,
  computeAmountUsd,
  findMatchingBudget,
  type GastoModalidadPago,
  type MonedaEkklesia,
  type PlanCuentaEkklesia,
  type PresupuestoEkklesia,
  type RegisterEkklesiaExpenseCommand,
} from '../../services/ekklesiaAccountingTypes';
import { formatUsd, formatVes } from '../../utils/formatters';
import { isMinistryLeaderOnly } from '../../utils/rolePermissions';

export interface EkklesiaExpenseFormModalProps {
  cuentas: PlanCuentaEkklesia[];
  presupuestos: PresupuestoEkklesia[];
  latestBcvRate: number | null;
  /** Roles de sistema del Usuario. */
  userRoles: readonly string[];
  onClose: () => void;
  onSubmit: (cmd: RegisterEkklesiaExpenseCommand) => Promise<void>;
}

export const EkklesiaExpenseFormModal: React.FC<EkklesiaExpenseFormModalProps> = ({
  cuentas,
  presupuestos,
  latestBcvRate,
  userRoles,
  onClose,
  onSubmit,
}) => {
  const isLeader = isMinistryLeaderOnly({ roles: userRoles });

  const expenseAccounts = useMemo(
    () =>
      cuentas.filter(
        (c) => c.activa && c.es_imputable && c.tipo === 'gasto' && c.codigo !== '5.5.05',
      ),
    [cuentas],
  );
  const cashAccounts = useMemo(
    () =>
      cuentas.filter(
        (c) => c.activa && c.es_imputable && c.tipo === 'activo' && c.codigo.startsWith('1.1.'),
      ),
    [cuentas],
  );
  const payableAccounts = useMemo(
    () =>
      cuentas.filter(
        (c) => c.activa && c.es_imputable && c.tipo === 'pasivo' && c.codigo.startsWith('2.1.'),
      ),
    [cuentas],
  );

  const [fechaGasto, setFechaGasto] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [descripcion, setDescripcion] = useState('');
  const [proveedor, setProveedor] = useState('');
  const [ministerioOFondo, setMinisterioOFondo] = useState('');
  const [cuentaGastoId, setCuentaGastoId] = useState<string>(() => expenseAccounts[0]?.id ?? '');
  const [modalidadPago, setModalidadPago] = useState<GastoModalidadPago>('contado');
  const [cuentaContrapartidaId, setCuentaContrapartidaId] = useState<string>(
    () => cashAccounts[0]?.id ?? '',
  );
  const [monedaOriginal, setMonedaOriginal] = useState<MonedaEkklesia>('USD');
  const [montoOriginal, setMontoOriginal] = useState<string>('');
  const [tasaBcv, setTasaBcv] = useState<string>(() =>
    latestBcvRate ? String(latestBcvRate) : '',
  );
  const [referenciaPago, setReferenciaPago] = useState('');
  const [comprobanteUrl, setComprobanteUrl] = useState('');
  const [autorizarSobregiro, setAutorizarSobregiro] = useState(false);
  const [justificacionSobregiro, setJustificacionSobregiro] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const counterpartOptions = modalidadPago === 'contado' ? cashAccounts : payableAccounts;

  const handleModalidadChange = (next: GastoModalidadPago) => {
    setModalidadPago(next);
    const nextList = next === 'contado' ? cashAccounts : payableAccounts;
    setCuentaContrapartidaId(nextList[0]?.id ?? '');
  };

  const parsedMonto = Number(montoOriginal);
  const parsedTasa = tasaBcv.trim() ? Number(tasaBcv) : null;
  const montoUsd = useMemo(
    () =>
      computeAmountUsd(monedaOriginal, Number.isFinite(parsedMonto) ? parsedMonto : 0, parsedTasa),
    [monedaOriginal, parsedMonto, parsedTasa],
  );

  const selectedExpenseAcct = useMemo(
    () => expenseAccounts.find((c) => c.id === cuentaGastoId) ?? null,
    [expenseAccounts, cuentaGastoId],
  );
  const selectedCounterpartAcct = useMemo(
    () => counterpartOptions.find((c) => c.id === cuentaContrapartidaId) ?? null,
    [counterpartOptions, cuentaContrapartidaId],
  );

  const journalPreview = useMemo(() => {
    if (!selectedExpenseAcct || !selectedCounterpartAcct || montoUsd <= 0) return null;
    return buildExpenseJournalPreview({
      kind: 'gasto',
      descripcion: descripcion.trim() || 'Registro de gasto',
      montoUsd,
      cuentaGasto: selectedExpenseAcct,
      cuentaContrapartida: selectedCounterpartAcct,
    });
  }, [selectedExpenseAcct, selectedCounterpartAcct, montoUsd, descripcion]);

  const matchedBudget = useMemo(
    () => findMatchingBudget(presupuestos, cuentaGastoId, fechaGasto, ministerioOFondo),
    [presupuestos, cuentaGastoId, fechaGasto, ministerioOFondo],
  );

  const budgetImpact = useMemo(
    () => calculateBudgetImpact(matchedBudget, montoUsd),
    [matchedBudget, montoUsd],
  );

  const requiresOverdraftApproval = !isLeader && budgetImpact.enSobregiro && montoUsd > 0;
  const canSubmit =
    !submitting &&
    Boolean(descripcion.trim()) &&
    Boolean(cuentaGastoId) &&
    Boolean(cuentaContrapartidaId) &&
    montoUsd > 0 &&
    (!requiresOverdraftApproval || (autorizarSobregiro && Boolean(justificacionSobregiro.trim())));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!canSubmit) return;

    setSubmitting(true);
    try {
      await onSubmit({
        fecha_gasto: fechaGasto,
        descripcion: descripcion.trim(),
        cuenta_gasto_id: cuentaGastoId,
        cuenta_contrapartida_id: cuentaContrapartidaId,
        modalidad_pago: modalidadPago,
        moneda_original: monedaOriginal,
        monto_original: parsedMonto,
        tasa_bcv: monedaOriginal === 'VES' ? parsedTasa : null,
        proveedor: proveedor.trim() || null,
        ministerio_o_fondo: ministerioOFondo.trim(),
        referencia_pago: referenciaPago.trim() || null,
        comprobante_url: comprobanteUrl.trim() || null,
        autorizar_sobregiro: requiresOverdraftApproval ? autorizarSobregiro : false,
        justificacion_sobregiro: requiresOverdraftApproval ? justificacionSobregiro.trim() : null,
      });
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo registrar el gasto.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="ekklesia-expense-modal-title"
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
      <div
        className="card"
        style={{
          width: '100%',
          maxWidth: '780px',
          maxHeight: '92vh',
          overflowY: 'auto',
          padding: '1.5rem',
          display: 'grid',
          gap: '1rem',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <h2
              id="ekklesia-expense-modal-title"
              style={{ margin: 0, fontSize: '1.2rem', fontWeight: 800, color: 'var(--primary)' }}
            >
              Registrar Gasto Ekklesia
            </h2>
            <p style={{ margin: '0.2rem 0 0', fontSize: '0.82rem', color: '#64748b' }}>
              Imputación automática por partida doble y control presupuestario atómico.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-outline"
            onClick={onClose}
            aria-label="Cerrar formulario de gasto"
            style={{ padding: '0.35rem' }}
          >
            <X size={18} />
          </button>
        </div>

        {isLeader && (
          <div
            style={{
              display: 'flex',
              gap: '0.6rem',
              alignItems: 'flex-start',
              padding: '0.75rem 0.9rem',
              borderRadius: '10px',
              backgroundColor: '#eff6ff',
              border: '1px solid #bfdbfe',
              color: '#1e40af',
              fontSize: '0.84rem',
            }}
          >
            <Info size={18} style={{ flexShrink: 0, marginTop: '0.1rem' }} />
            <span>
              Tu rol de <strong>Líder de Ministerio</strong> enviará este gasto en estado{' '}
              <strong>Pendiente de Aprobación</strong>. El asiento contable y la rebaja
              presupuestaria se ejecutarán cuando Tesorería lo apruebe.
            </span>
          </div>
        )}

        {errorMsg && (
          <div
            role="alert"
            style={{
              padding: '0.75rem 0.9rem',
              borderRadius: '10px',
              backgroundColor: '#fee2e2',
              color: '#b91c1c',
              fontSize: '0.85rem',
              fontWeight: 600,
            }}
          >
            {errorMsg}
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} style={{ display: 'grid', gap: '0.9rem' }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: '0.75rem' }}>
            <label style={{ display: 'grid', gap: '0.3rem', fontSize: '0.82rem', fontWeight: 600 }}>
              Fecha del gasto
              <input
                type="date"
                className="form-control"
                value={fechaGasto}
                onChange={(e) => setFechaGasto(e.target.value)}
                required
              />
            </label>
            <label style={{ display: 'grid', gap: '0.3rem', fontSize: '0.82rem', fontWeight: 600 }}>
              Descripción / Concepto
              <input
                type="text"
                className="form-control"
                placeholder="Ej: Pago factura de electricidad del templo"
                value={descripcion}
                onChange={(e) => setDescripcion(e.target.value)}
                required
              />
            </label>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
            <label style={{ display: 'grid', gap: '0.3rem', fontSize: '0.82rem', fontWeight: 600 }}>
              Cuenta de Gasto (5.x.x)
              <select
                className="form-control"
                value={cuentaGastoId}
                onChange={(e) => setCuentaGastoId(e.target.value)}
                required
              >
                {expenseAccounts.map((cta) => (
                  <option key={cta.id} value={cta.id}>
                    {cta.codigo} — {cta.nombre}
                  </option>
                ))}
              </select>
            </label>

            <label style={{ display: 'grid', gap: '0.3rem', fontSize: '0.82rem', fontWeight: 600 }}>
              Modalidad de Pago
              <select
                className="form-control"
                value={modalidadPago}
                onChange={(e) => handleModalidadChange(e.target.value as GastoModalidadPago)}
              >
                <option value="contado">Pagado de Contado (Caja / Banco 1.1.x)</option>
                <option value="por_pagar">Devengado / Por Pagar (CxP 2.1.x)</option>
              </select>
            </label>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
            <label style={{ display: 'grid', gap: '0.3rem', fontSize: '0.82rem', fontWeight: 600 }}>
              Cuenta Contrapartida ({modalidadPago === 'contado' ? '1.1.x' : '2.1.x'})
              <select
                className="form-control"
                value={cuentaContrapartidaId}
                onChange={(e) => setCuentaContrapartidaId(e.target.value)}
                required
              >
                {counterpartOptions.map((cta) => (
                  <option key={cta.id} value={cta.id}>
                    {cta.codigo} — {cta.nombre}
                  </option>
                ))}
              </select>
            </label>

            <label style={{ display: 'grid', gap: '0.3rem', fontSize: '0.82rem', fontWeight: 600 }}>
              Proveedor / Beneficiario (opcional)
              <input
                type="text"
                className="form-control"
                placeholder="Ej: Corpoelec, Ferretería Central"
                value={proveedor}
                onChange={(e) => setProveedor(e.target.value)}
              />
            </label>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: monedaOriginal === 'VES' ? '1fr 1fr 1fr' : '1fr 1fr',
              gap: '0.75rem',
            }}
          >
            <label style={{ display: 'grid', gap: '0.3rem', fontSize: '0.82rem', fontWeight: 600 }}>
              Moneda
              <select
                className="form-control"
                value={monedaOriginal}
                onChange={(e) => setMonedaOriginal(e.target.value as MonedaEkklesia)}
              >
                <option value="USD">Dólares (USD)</option>
                <option value="VES">Bolívares (VES)</option>
              </select>
            </label>

            <label style={{ display: 'grid', gap: '0.3rem', fontSize: '0.82rem', fontWeight: 600 }}>
              Monto ({monedaOriginal})
              <input
                type="number"
                step="0.01"
                min="0.01"
                className="form-control font-numeric"
                placeholder="0.00"
                value={montoOriginal}
                onChange={(e) => setMontoOriginal(e.target.value)}
                required
              />
            </label>

            {monedaOriginal === 'VES' && (
              <label
                style={{ display: 'grid', gap: '0.3rem', fontSize: '0.82rem', fontWeight: 600 }}
              >
                Tasa BCV (Bs/USD)
                <input
                  type="number"
                  step="0.0001"
                  min="0.0001"
                  className="form-control font-numeric"
                  placeholder="Ej: 52.5000"
                  value={tasaBcv}
                  onChange={(e) => setTasaBcv(e.target.value)}
                  required
                />
              </label>
            )}
          </div>

          {monedaOriginal === 'VES' && montoUsd > 0 && (
            <div style={{ fontSize: '0.82rem', color: '#475569' }}>
              Equivalente contable funcional:{' '}
              <strong className="font-numeric" style={{ color: 'var(--primary)' }}>
                {formatUsd(montoUsd)}
              </strong>{' '}
              ({formatVes(parsedMonto)} ÷ {parsedTasa})
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '0.75rem' }}>
            <label style={{ display: 'grid', gap: '0.3rem', fontSize: '0.82rem', fontWeight: 600 }}>
              Ministerio / Fondo (opcional)
              <input
                type="text"
                className="form-control"
                placeholder="Ej: Alabanza, Misiones"
                value={ministerioOFondo}
                onChange={(e) => setMinisterioOFondo(e.target.value)}
              />
            </label>
            <label style={{ display: 'grid', gap: '0.3rem', fontSize: '0.82rem', fontWeight: 600 }}>
              Referencia de pago
              <input
                type="text"
                className="form-control"
                placeholder="Nro. transferencia / factura"
                value={referenciaPago}
                onChange={(e) => setReferenciaPago(e.target.value)}
              />
            </label>
            <label style={{ display: 'grid', gap: '0.3rem', fontSize: '0.82rem', fontWeight: 600 }}>
              URL comprobante (opcional)
              <input
                type="url"
                className="form-control"
                placeholder="https://..."
                value={comprobanteUrl}
                onChange={(e) => setComprobanteUrl(e.target.value)}
              />
            </label>
          </div>

          {/* Live Double-Entry Journal Preview */}
          {journalPreview && (
            <div
              data-testid="journal-preview"
              style={{
                border: '1px solid #cbd5e1',
                borderRadius: '10px',
                padding: '0.85rem',
                backgroundColor: '#f8fafc',
                display: 'grid',
                gap: '0.5rem',
              }}
            >
              <div
                style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
              >
                <span
                  style={{
                    fontSize: '0.82rem',
                    fontWeight: 700,
                    color: 'var(--primary)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.4rem',
                  }}
                >
                  <BookOpen size={15} /> Vista Previa — Asiento de Partida Doble
                </span>
                <span
                  style={{
                    fontSize: '0.75rem',
                    fontWeight: 700,
                    color: journalPreview.estaCuadrado ? '#065f46' : '#b91c1c',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.25rem',
                  }}
                >
                  <CheckCircle2 size={14} />{' '}
                  {journalPreview.estaCuadrado ? 'Cuadre exacto' : 'Descuadrado'}
                </span>
              </div>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem' }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid #cbd5e1', color: '#475569' }}>
                    <th style={{ textAlign: 'left', padding: '0.3rem 0.25rem' }}>Cuenta</th>
                    <th style={{ textAlign: 'right', padding: '0.3rem 0.25rem' }}>Debe (USD)</th>
                    <th style={{ textAlign: 'right', padding: '0.3rem 0.25rem' }}>Haber (USD)</th>
                  </tr>
                </thead>
                <tbody>
                  {journalPreview.lineas.map((l, idx) => (
                    <tr
                      key={`${l.cuenta_codigo}-${idx}`}
                      style={{ borderBottom: '1px solid #e2e8f0' }}
                    >
                      <td style={{ padding: '0.35rem 0.25rem' }}>
                        <strong>{l.cuenta_codigo}</strong> {l.cuenta_nombre}
                      </td>
                      <td
                        className="font-numeric"
                        style={{ textAlign: 'right', padding: '0.35rem 0.25rem' }}
                      >
                        {l.debe > 0 ? formatUsd(l.debe) : '—'}
                      </td>
                      <td
                        className="font-numeric"
                        style={{ textAlign: 'right', padding: '0.35rem 0.25rem' }}
                      >
                        {l.haber > 0 ? formatUsd(l.haber) : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr style={{ fontWeight: 800 }}>
                    <td style={{ padding: '0.35rem 0.25rem' }}>Totales</td>
                    <td
                      className="font-numeric"
                      style={{ textAlign: 'right', padding: '0.35rem 0.25rem' }}
                    >
                      {formatUsd(journalPreview.totalDebe)}
                    </td>
                    <td
                      className="font-numeric"
                      style={{ textAlign: 'right', padding: '0.35rem 0.25rem' }}
                    >
                      {formatUsd(journalPreview.totalHaber)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}

          {/* Live Budget Impact Preview */}
          {montoUsd > 0 && (
            <div
              data-testid="budget-impact-preview"
              style={{
                border: `1px solid ${budgetImpact.enSobregiro ? '#fca5a5' : '#bbf7d0'}`,
                borderRadius: '10px',
                padding: '0.85rem',
                backgroundColor: budgetImpact.enSobregiro ? '#fef2f2' : '#f0fdf4',
                display: 'grid',
                gap: '0.5rem',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  fontSize: '0.82rem',
                  fontWeight: 700,
                  color: budgetImpact.enSobregiro ? '#991b1b' : '#166534',
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                  {budgetImpact.enSobregiro ? <AlertTriangle size={15} /> : <Scale size={15} />}
                  Impacto Presupuestario{' '}
                  {budgetImpact.periodo
                    ? `(${budgetImpact.periodo})`
                    : '(Sin presupuesto asignado)'}
                </span>
                {budgetImpact.enSobregiro && (
                  <span style={{ fontWeight: 800 }}>
                    SOBREGIRO: {formatUsd(budgetImpact.montoSobregiro)}
                  </span>
                )}
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(4, 1fr)',
                  gap: '0.5rem',
                  fontSize: '0.78rem',
                }}
              >
                <div>
                  <div style={{ color: '#64748b' }}>Asignado</div>
                  <div className="font-numeric" style={{ fontWeight: 700 }}>
                    {formatUsd(budgetImpact.montoAsignado)}
                  </div>
                </div>
                <div>
                  <div style={{ color: '#64748b' }}>Ejecutado</div>
                  <div className="font-numeric" style={{ fontWeight: 700 }}>
                    {formatUsd(budgetImpact.montoEjecutadoAntes)}
                  </div>
                </div>
                <div>
                  <div style={{ color: '#64748b' }}>Saldo Antes</div>
                  <div className="font-numeric" style={{ fontWeight: 700 }}>
                    {formatUsd(budgetImpact.saldoAntes)}
                  </div>
                </div>
                <div>
                  <div style={{ color: '#64748b' }}>Saldo Después</div>
                  <div
                    className="font-numeric"
                    style={{
                      fontWeight: 800,
                      color: budgetImpact.saldoDespues < 0 ? '#dc2626' : '#059669',
                    }}
                  >
                    {formatUsd(budgetImpact.saldoDespues)}
                  </div>
                </div>
              </div>

              {requiresOverdraftApproval && (
                <div style={{ display: 'grid', gap: '0.5rem', marginTop: '0.25rem' }}>
                  <label
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.45rem',
                      fontSize: '0.82rem',
                      fontWeight: 700,
                      color: '#991b1b',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={autorizarSobregiro}
                      onChange={(e) => setAutorizarSobregiro(e.target.checked)}
                    />
                    Autorizo ejecutar este gasto en sobregiro presupuestario
                  </label>
                  <textarea
                    className="form-control"
                    rows={2}
                    placeholder="Justificación obligatoria del sobregiro (visible para Pastor y Auditoría)..."
                    value={justificacionSobregiro}
                    onChange={(e) => setJustificacionSobregiro(e.target.value)}
                    required
                  />
                </div>
              )}
            </div>
          )}

          <div
            style={{
              display: 'flex',
              justifyContent: 'flex-end',
              gap: '0.5rem',
              marginTop: '0.25rem',
            }}
          >
            <button
              type="button"
              className="btn btn-outline"
              onClick={onClose}
              disabled={submitting}
            >
              Cancelar
            </button>
            <button type="submit" className="btn btn-primary" disabled={!canSubmit}>
              {submitting
                ? 'Guardando...'
                : isLeader
                  ? 'Enviar a Aprobación'
                  : 'Contabilizar Gasto'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
