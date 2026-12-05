import React, { useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import type { GastoEkklesia } from '../../services/ekklesiaAccountingTypes';
import { formatUsd } from '../../utils/formatters';

export interface EkklesiaVoidExpenseModalProps {
  mode: 'void' | 'reject';
  gasto: GastoEkklesia;
  onClose: () => void;
  onConfirm: (motivo: string) => Promise<void>;
}

export const EkklesiaVoidExpenseModal: React.FC<EkklesiaVoidExpenseModalProps> = ({
  mode,
  gasto,
  onClose,
  onConfirm,
}) => {
  const [motivo, setMotivo] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const isVoid = mode === 'void';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!motivo.trim()) return;
    setErrorMsg(null);
    setSubmitting(true);
    try {
      await onConfirm(motivo.trim());
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo completar la operación.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="void-expense-modal-title"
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
          maxWidth: '500px',
          padding: '1.35rem',
          display: 'grid',
          gap: '0.9rem',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h2
            id="void-expense-modal-title"
            style={{
              margin: 0,
              fontSize: '1.1rem',
              fontWeight: 800,
              color: '#b91c1c',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.4rem',
            }}
          >
            <AlertTriangle size={18} />
            {isVoid ? 'Anular Gasto con Contra-asiento' : 'Rechazar Gasto Pendiente'}
          </h2>
          <button
            type="button"
            className="btn btn-outline"
            onClick={onClose}
            aria-label="Cerrar modal"
            style={{ padding: '0.35rem' }}
          >
            <X size={18} />
          </button>
        </div>

        <p style={{ margin: 0, fontSize: '0.84rem', color: '#475569' }}>
          <strong>{gasto.codigo}</strong> · {gasto.descripcion} (
          <span className="font-numeric">{formatUsd(gasto.monto_usd)}</span>)
        </p>

        {isVoid && (
          <div
            style={{
              padding: '0.7rem 0.85rem',
              borderRadius: '8px',
              backgroundColor: '#fef2f2',
              border: '1px solid #fecaca',
              fontSize: '0.8rem',
              color: '#991b1b',
            }}
          >
            Los asientos contables son inmutables. Esta acción generará un{' '}
            <strong>contra-asiento de reversa</strong> y restaurará el saldo ejecutado del
            presupuesto afectado.
          </div>
        )}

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

        <form onSubmit={(e) => void handleSubmit(e)} style={{ display: 'grid', gap: '0.8rem' }}>
          <label style={{ display: 'grid', gap: '0.3rem', fontSize: '0.82rem', fontWeight: 600 }}>
            {isVoid ? 'Motivo de anulación (obligatorio)' : 'Motivo de rechazo (obligatorio)'}
            <textarea
              className="form-control"
              rows={3}
              placeholder={
                isVoid
                  ? 'Ej: Factura duplicada o monto registrado incorrectamente'
                  : 'Ej: Falta comprobante fiscal o cuenta de gasto incorrecta'
              }
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              required
            />
          </label>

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
              className="btn"
              style={{ backgroundColor: '#dc2626', color: '#ffffff' }}
              disabled={submitting || !motivo.trim()}
            >
              {submitting ? 'Procesando...' : isVoid ? 'Confirmar Anulación' : 'Confirmar Rechazo'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
