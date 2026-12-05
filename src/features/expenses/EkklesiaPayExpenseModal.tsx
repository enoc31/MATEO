import React, { useMemo, useState } from 'react';
import { ArrowLeftRight, CheckCircle2, X } from 'lucide-react';
import {
  buildExpenseJournalPreview,
  computeAmountUsd,
  type GastoEkklesia,
  type PayEkklesiaExpenseCommand,
  type PlanCuentaEkklesia,
} from '../../services/ekklesiaAccountingTypes';
import { formatUsd, formatVes } from '../../utils/formatters';

export interface EkklesiaPayExpenseModalProps {
  gasto: GastoEkklesia;
  cuentas: PlanCuentaEkklesia[];
  latestBcvRate: number | null;
  onClose: () => void;
  onSubmit: (cmd: PayEkklesiaExpenseCommand) => Promise<void>;
}

export const EkklesiaPayExpenseModal: React.FC<EkklesiaPayExpenseModalProps> = ({
  gasto,
  cuentas,
  latestBcvRate,
  onClose,
  onSubmit,
}) => {
  const bankAccounts = useMemo(
    () =>
      cuentas.filter(
        (c) => c.activa && c.es_imputable && c.tipo === 'activo' && c.codigo.startsWith('1.1.'),
      ),
    [cuentas],
  );
  const passiveAccount = useMemo(
    () => cuentas.find((c) => c.id === gasto.cuenta_contrapartida_id) ?? null,
    [cuentas, gasto.cuenta_contrapartida_id],
  );

  const [cuentaBancoId, setCuentaBancoId] = useState<string>(() => bankAccounts[0]?.id ?? '');
  const [fechaPago, setFechaPago] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [tasaBcvPago, setTasaBcvPago] = useState<string>(() =>
    String(latestBcvRate ?? gasto.tasa_bcv ?? ''),
  );
  const [referenciaPago, setReferenciaPago] = useState<string>(gasto.referencia_pago ?? '');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const selectedBank = useMemo(
    () => bankAccounts.find((c) => c.id === cuentaBancoId) ?? null,
    [bankAccounts, cuentaBancoId],
  );

  const parsedTasa = tasaBcvPago.trim() ? Number(tasaBcvPago) : null;
  const montoUsdPago = useMemo(() => {
    if (gasto.moneda_original === 'VES') {
      return computeAmountUsd('VES', gasto.monto_original, parsedTasa ?? gasto.tasa_bcv);
    }
    return gasto.monto_usd;
  }, [gasto, parsedTasa]);

  const preview = useMemo(() => {
    if (!passiveAccount || !selectedBank || montoUsdPago <= 0) return null;
    return buildExpenseJournalPreview({
      kind: 'pago_cxp',
      descripcion: gasto.descripcion,
      montoUsdOriginal: gasto.monto_usd,
      montoUsdPago,
      cuentaPasivo: passiveAccount,
      cuentaBanco: selectedBank,
    });
  }, [passiveAccount, selectedBank, gasto, montoUsdPago]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!cuentaBancoId || montoUsdPago <= 0) return;

    setSubmitting(true);
    try {
      await onSubmit({
        cuenta_banco_id: cuentaBancoId,
        fecha_pago: fechaPago,
        tasa_bcv_pago: gasto.moneda_original === 'VES' ? parsedTasa : null,
        referencia_pago: referenciaPago.trim() || null,
      });
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo registrar el pago.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="pay-cxp-modal-title"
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
          maxWidth: '620px',
          padding: '1.4rem',
          display: 'grid',
          gap: '1rem',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <h2
              id="pay-cxp-modal-title"
              style={{ margin: 0, fontSize: '1.15rem', fontWeight: 800, color: 'var(--primary)' }}
            >
              Registrar Pago de Cuenta por Pagar
            </h2>
            <p style={{ margin: '0.2rem 0 0', fontSize: '0.82rem', color: '#64748b' }}>
              {gasto.codigo} · {gasto.descripcion} ({formatUsd(gasto.monto_usd)})
              {gasto.moneda_original === 'VES' ? ` · ${formatVes(gasto.monto_original)}` : ''}
            </p>
          </div>
          <button
            type="button"
            className="btn btn-outline"
            onClick={onClose}
            aria-label="Cerrar modal de pago"
            style={{ padding: '0.35rem' }}
          >
            <X size={18} />
          </button>
        </div>

        {errorMsg && (
          <div
            role="alert"
            style={{
              padding: '0.7rem 0.9rem',
              borderRadius: '8px',
              backgroundColor: '#fee2e2',
              color: '#b91c1c',
              fontSize: '0.84rem',
              fontWeight: 600,
            }}
          >
            {errorMsg}
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} style={{ display: 'grid', gap: '0.85rem' }}>
          <label style={{ display: 'grid', gap: '0.3rem', fontSize: '0.82rem', fontWeight: 600 }}>
            Cuenta de Caja / Banco (1.1.x)
            <select
              className="form-control"
              value={cuentaBancoId}
              onChange={(e) => setCuentaBancoId(e.target.value)}
              required
            >
              {bankAccounts.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.codigo} — {c.nombre}
                </option>
              ))}
            </select>
          </label>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
            <label style={{ display: 'grid', gap: '0.3rem', fontSize: '0.82rem', fontWeight: 600 }}>
              Fecha de Pago
              <input
                type="date"
                className="form-control"
                value={fechaPago}
                onChange={(e) => setFechaPago(e.target.value)}
                required
              />
            </label>
            <label style={{ display: 'grid', gap: '0.3rem', fontSize: '0.82rem', fontWeight: 600 }}>
              Referencia Bancaria
              <input
                type="text"
                className="form-control"
                placeholder="Ej: TRF-88412"
                value={referenciaPago}
                onChange={(e) => setReferenciaPago(e.target.value)}
              />
            </label>
          </div>

          {gasto.moneda_original === 'VES' && (
            <label style={{ display: 'grid', gap: '0.3rem', fontSize: '0.82rem', fontWeight: 600 }}>
              Tasa BCV al Pagar (original: {gasto.tasa_bcv})
              <input
                type="number"
                step="0.0001"
                min="0.0001"
                className="form-control font-numeric"
                value={tasaBcvPago}
                onChange={(e) => setTasaBcvPago(e.target.value)}
                required
              />
            </label>
          )}

          {preview && (
            <div
              data-testid="pay-journal-preview"
              style={{
                border: '1px solid #cbd5e1',
                borderRadius: '10px',
                padding: '0.8rem',
                backgroundColor: '#f8fafc',
                display: 'grid',
                gap: '0.45rem',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem' }}>
                <strong
                  style={{
                    color: 'var(--primary)',
                    display: 'inline-flex',
                    gap: '0.35rem',
                    alignItems: 'center',
                  }}
                >
                  <ArrowLeftRight size={14} /> Asiento de Liquidación CxP
                </strong>
                {preview.diferencialCambiarioUsd !== 0 && (
                  <span
                    className="font-numeric"
                    style={{
                      fontWeight: 700,
                      color: (preview.diferencialCambiarioUsd ?? 0) < 0 ? '#059669' : '#dc2626',
                    }}
                  >
                    {(preview.diferencialCambiarioUsd ?? 0) < 0
                      ? `Ganancia Cambiaria: ${formatUsd(Math.abs(preview.diferencialCambiarioUsd ?? 0))}`
                      : `Pérdida Cambiaria: ${formatUsd(preview.diferencialCambiarioUsd ?? 0)}`}
                  </span>
                )}
              </div>

              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.78rem' }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid #cbd5e1', color: '#475569' }}>
                    <th style={{ textAlign: 'left', padding: '0.25rem' }}>Cuenta</th>
                    <th style={{ textAlign: 'right', padding: '0.25rem' }}>Debe</th>
                    <th style={{ textAlign: 'right', padding: '0.25rem' }}>Haber</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.lineas.map((l, idx) => (
                    <tr
                      key={`${l.cuenta_codigo}-${idx}`}
                      style={{ borderBottom: '1px solid #e2e8f0' }}
                    >
                      <td style={{ padding: '0.3rem 0.25rem' }}>
                        <strong>{l.cuenta_codigo}</strong> {l.cuenta_nombre}
                      </td>
                      <td
                        className="font-numeric"
                        style={{ textAlign: 'right', padding: '0.3rem 0.25rem' }}
                      >
                        {l.debe > 0 ? formatUsd(l.debe) : '—'}
                      </td>
                      <td
                        className="font-numeric"
                        style={{ textAlign: 'right', padding: '0.3rem 0.25rem' }}
                      >
                        {l.haber > 0 ? formatUsd(l.haber) : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div
                style={{
                  fontSize: '0.75rem',
                  color: '#065f46',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.25rem',
                  justifyContent: 'flex-end',
                  fontWeight: 700,
                }}
              >
                <CheckCircle2 size={13} /> Cuadre: {formatUsd(preview.totalDebe)} ={' '}
                {formatUsd(preview.totalHaber)}
              </div>
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
            <button
              type="button"
              className="btn btn-outline"
              onClick={onClose}
              disabled={submitting}
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={submitting || !cuentaBancoId || montoUsdPago <= 0}
            >
              {submitting ? 'Registrando pago...' : 'Confirmar Pago'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
