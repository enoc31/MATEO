import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, RotateCcw, Wallet } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { ekklesiaV2Api, type EkklesiaV2ActorContext } from '../../services/ekklesiaV2Api';
import {
  EKKLESIA_EXPENSE_MANAGE_ROLES,
  hasAnyRole,
  rolesOrDefault,
} from '../../utils/rolePermissions';
import {
  roundV2Currency,
  type EkklesiaV2Overview,
  type OrdenPagoEkklesia,
  type PagoEkklesia,
} from '../../services/ekklesiaV2Types';
import { formatUsd, formatVes } from '../../utils/formatters';

export const PagosPendientesPage: React.FC = () => {
  const navigate = useNavigate();
  const { profile, activeOng } = useAuth();
  const actor: EkklesiaV2ActorContext = useMemo(
    () => ({
      userId: profile?.id ?? null,
      roles: profile?.roles ?? ['tesorero'],
      ongId: activeOng?.id ?? profile?.ong_id ?? null,
    }),
    [profile?.id, profile?.roles, profile?.ong_id, activeOng?.id],
  );
  return <PagosPendientesContent navigate={navigate} actor={actor} />;
};

export const PagosPendientesContent: React.FC<{
  navigate: (path: string) => void;
  actor?: EkklesiaV2ActorContext;
}> = ({ navigate, actor }) => {
  const actorOngId = actor?.ongId;
  const canManage = hasAnyRole(
    rolesOrDefault(actor?.roles, 'tesorero'),
    EKKLESIA_EXPENSE_MANAGE_ROLES,
  );

  const [overview, setOverview] = useState<EkklesiaV2Overview | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Selection & payment form state
  const [selectedOps, setSelectedOps] = useState<Record<string, number>>({});
  const [fechaPago, setFechaPago] = useState(() => new Date().toISOString().slice(0, 10));
  const [cuentaPagoId, setCuentaPagoId] = useState('');
  const [referenciaBancaria, setReferenciaBancaria] = useState('');
  const [comprobanteCaja, setComprobanteCaja] = useState('');
  const [tasaBcvPago, setTasaBcvPago] = useState<number>(52.5);
  const [montoPagadoMoneda, setMontoPagadoMoneda] = useState<string>('');

  // Reversal state
  const [reversingPago, setReversingPago] = useState<PagoEkklesia | null>(null);
  const [motivoReversa, setMotivoReversa] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const data = await ekklesiaV2Api.getOverview(actorOngId);
      setOverview(data);
      setTasaBcvPago(data.tasa_bcv_actual || 52.5);
      // Reads the account here and not from `load`, which would load again when it changes.
      const firstActive = data.cuentas_pago.find((c) => c.activa);
      setCuentaPagoId((actual) => actual || (firstActive?.id ?? ''));
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'No se pudieron cargar los pagos pendientes.',
      );
    } finally {
      setLoading(false);
    }
  }, [actorOngId]);

  useEffect(() => {
    void load();
  }, [load]);

  const pendingOps = useMemo(
    () =>
      (overview?.ordenes_pago ?? []).filter(
        (op) => op.estado === 'emitida' || op.estado === 'parcialmente_pagada',
      ),
    [overview?.ordenes_pago],
  );

  const selectedIds = useMemo(() => Object.keys(selectedOps), [selectedOps]);
  const selectedTerceroId = useMemo(() => {
    if (selectedIds.length === 0) return null;
    const first = pendingOps.find((op) => op.id === selectedIds[0]);
    return first?.tercero_id ?? null;
  }, [pendingOps, selectedIds]);

  const activeAccounts = useMemo(
    () => (overview?.cuentas_pago ?? []).filter((c) => c.activa),
    [overview?.cuentas_pago],
  );

  const selectedAccount = useMemo(
    () => activeAccounts.find((c) => c.id === cuentaPagoId) ?? null,
    [activeAccounts, cuentaPagoId],
  );

  const totalAplicadoUsd = useMemo(
    () => roundV2Currency(selectedIds.reduce((acc, id) => acc + (Number(selectedOps[id]) || 0), 0)),
    [selectedIds, selectedOps],
  );

  const tasaSistema = overview?.tasa_bcv_actual ?? 52.5;
  const tasaEditada =
    selectedAccount?.moneda === 'VES' && Math.abs(tasaBcvPago - tasaSistema) > 0.0001;

  const computedPaidUsd = useMemo(() => {
    if (!selectedAccount || totalAplicadoUsd <= 0) return 0;
    const parsedMoneda = Number(montoPagadoMoneda);
    if (selectedAccount.moneda === 'VES') {
      const monedaAmt =
        Number.isFinite(parsedMoneda) && parsedMoneda > 0
          ? parsedMoneda
          : roundV2Currency(totalAplicadoUsd * (tasaBcvPago || 1));
      return tasaBcvPago > 0 ? roundV2Currency(monedaAmt / tasaBcvPago) : 0;
    }
    return Number.isFinite(parsedMoneda) && parsedMoneda > 0
      ? roundV2Currency(parsedMoneda)
      : totalAplicadoUsd;
  }, [montoPagadoMoneda, selectedAccount, tasaBcvPago, totalAplicadoUsd]);

  const diferencialUsd = useMemo(
    () => roundV2Currency(computedPaidUsd - totalAplicadoUsd),
    [computedPaidUsd, totalAplicadoUsd],
  );

  const hasUnsignedOp = useMemo(
    () => selectedIds.some((id) => pendingOps.find((op) => op.id === id)?.sin_segunda_firma),
    [pendingOps, selectedIds],
  );

  const toggleOp = (op: OrdenPagoEkklesia) => {
    setSelectedOps((prev) => {
      if (prev[op.id] !== undefined) {
        const next = { ...prev };
        delete next[op.id];
        return next;
      }
      return { ...prev, [op.id]: op.saldo_pendiente_usd };
    });
  };

  const handleAmountChange = (op: OrdenPagoEkklesia, raw: string) => {
    const num = Number(raw);
    if (!Number.isFinite(num) || num < 0) return;
    const clamped = Math.min(op.saldo_pendiente_usd, roundV2Currency(num));
    setSelectedOps((prev) => ({ ...prev, [op.id]: clamped }));
  };

  const handlePaySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage || !selectedAccount || selectedIds.length === 0) return;
    setSubmitting(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const aplicaciones = selectedIds
        .map((id) => ({
          orden_pago_id: id,
          monto_aplicado_usd: roundV2Currency(Number(selectedOps[id]) || 0),
        }))
        .filter((a) => a.monto_aplicado_usd > 0);

      const parsedMoneda = Number(montoPagadoMoneda);
      const res = await ekklesiaV2Api.executePayOp(
        {
          fecha_pago: fechaPago,
          cuenta_pago_id: selectedAccount.id,
          aplicaciones,
          tasa_bcv_pago: selectedAccount.moneda === 'VES' ? tasaBcvPago : null,
          referencia_bancaria: selectedAccount.tipo === 'banco' ? referenciaBancaria : null,
          comprobante_caja: selectedAccount.tipo === 'caja' ? comprobanteCaja : null,
          monto_pagado_moneda:
            Number.isFinite(parsedMoneda) && parsedMoneda > 0 ? parsedMoneda : null,
        },
        actor,
      );

      setSuccessMsg(
        `Pago ${res.pago.codigo ?? ''} ejecutado por ${formatUsd(res.pago.monto_pagado_usd ?? res.pago.monto_usd)}.`,
      );
      setSelectedOps({});
      setReferenciaBancaria('');
      setComprobanteCaja('');
      setMontoPagadoMoneda('');
      await load();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo ejecutar el pago.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmReverse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reversingPago) return;
    setSubmitting(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await ekklesiaV2Api.reversePayment(reversingPago.id, { motivo: motivoReversa }, actor);
      setSuccessMsg(
        `Pago ${reversingPago.codigo ?? reversingPago.referencia_pago} reversado. El saldo de la OP fue restaurado.`,
      );
      setReversingPago(null);
      setMotivoReversa('');
      await load();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo reversar el pago.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div style={{ display: 'grid', gap: '1.25rem', maxWidth: '1240px', margin: '0 auto' }}>
      <header
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '0.75rem',
        }}
      >
        <div>
          <h1 style={{ margin: 0, fontSize: '1.5rem', color: '#0f172a' }}>
            Pagos Pendientes (Órdenes de Pago)
          </h1>
          <p style={{ margin: '0.25rem 0 0', fontSize: '0.88rem', color: '#64748b' }}>
            Selecciona una o varias OP del mismo proveedor, realiza abonos parciales y registra la
            referencia única.
          </p>
        </div>
        <button
          type="button"
          onClick={() => navigate('/app/tesoreria')}
          style={{
            padding: '0.5rem 0.9rem',
            borderRadius: 'var(--radius-sm)',
            border: '1px solid var(--border-color)',
            background: '#ffffff',
            color: '#0f172a',
            fontWeight: 600,
            fontSize: '0.85rem',
            cursor: 'pointer',
          }}
        >
          Volver al Tablero
        </button>
      </header>

      {errorMsg && (
        <div
          role="alert"
          style={{
            padding: '0.85rem 1rem',
            borderRadius: 'var(--radius-sm)',
            background: '#fef2f2',
            border: '1px solid #fecaca',
            color: '#b91c1c',
            fontSize: '0.88rem',
          }}
        >
          {errorMsg}
        </div>
      )}

      {successMsg && (
        <div
          role="status"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            padding: '0.85rem 1rem',
            borderRadius: 'var(--radius-sm)',
            background: '#ecfdf5',
            border: '1px solid #a7f3d0',
            color: '#047857',
            fontSize: '0.88rem',
            fontWeight: 600,
          }}
        >
          <CheckCircle2 size={16} />
          {successMsg}
        </div>
      )}

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))',
          gap: '1.25rem',
          alignItems: 'start',
        }}
      >
        {/* Pending OPs table */}
        <section
          aria-label="Órdenes de pago pendientes"
          style={{
            background: '#ffffff',
            border: '1px solid var(--border-color)',
            borderRadius: 'var(--radius-md)',
            padding: '1.1rem',
            display: 'grid',
            gap: '0.75rem',
          }}
        >
          <h2 style={{ margin: 0, fontSize: '1.05rem', color: '#0f172a' }}>
            Órdenes de Pago por Pagar ({pendingOps.length})
          </h2>

          {loading ? (
            <p style={{ color: '#64748b', fontSize: '0.88rem' }}>Cargando órdenes de pago...</p>
          ) : pendingOps.length === 0 ? (
            <p style={{ color: '#64748b', fontSize: '0.88rem' }}>
              No hay órdenes de pago pendientes de pago.
            </p>
          ) : (
            <div style={{ display: 'grid', gap: '0.6rem' }}>
              {pendingOps.map((op) => {
                const isSelected = selectedOps[op.id] !== undefined;
                const differentVendor =
                  selectedIds.length > 0 && selectedTerceroId !== op.tercero_id;
                return (
                  <div
                    key={op.id}
                    data-testid={`op-row-${op.numero_op}`}
                    style={{
                      border: isSelected
                        ? '1.5px solid var(--primary)'
                        : '1px solid var(--border-color)',
                      borderRadius: 'var(--radius-sm)',
                      padding: '0.75rem',
                      opacity: differentVendor ? 0.55 : 1,
                      display: 'grid',
                      gap: '0.45rem',
                      background: isSelected ? '#faf5ff' : '#ffffff',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: '0.5rem',
                      }}
                    >
                      <label
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.5rem',
                          cursor: differentVendor || !canManage ? 'not-allowed' : 'pointer',
                          fontWeight: 700,
                          fontSize: '0.9rem',
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={isSelected}
                          disabled={differentVendor || !canManage}
                          onChange={() => toggleOp(op)}
                          aria-label={`Seleccionar ${op.numero_op}`}
                        />
                        <span>{op.numero_op}</span>
                      </label>
                      <div style={{ display: 'flex', gap: '0.35rem', alignItems: 'center' }}>
                        {op.sin_segunda_firma && (
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '0.25rem',
                              fontSize: '0.72rem',
                              fontWeight: 700,
                              background: '#fffbeb',
                              color: '#b45309',
                              border: '1px solid #fde68a',
                              padding: '0.15rem 0.45rem',
                              borderRadius: '999px',
                            }}
                          >
                            <AlertTriangle size={12} /> Sin segunda firma
                          </span>
                        )}
                        <span
                          style={{
                            fontSize: '0.72rem',
                            fontWeight: 600,
                            background: '#f1f5f9',
                            color: '#334155',
                            padding: '0.15rem 0.45rem',
                            borderRadius: '999px',
                          }}
                        >
                          {op.estado === 'parcialmente_pagada' ? 'Parcial' : 'Emitida'}
                        </span>
                      </div>
                    </div>

                    <div style={{ fontSize: '0.83rem', color: '#334155' }}>
                      <strong>{op.tercero_nombre ?? 'Sin proveedor'}</strong> · {op.descripcion}
                    </div>

                    <div
                      style={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        justifyContent: 'space-between',
                        gap: '0.5rem',
                        fontSize: '0.8rem',
                        color: '#475569',
                      }}
                    >
                      <span className="font-numeric">
                        Total: {formatUsd(op.monto_usd)} · Pagado: {formatUsd(op.monto_pagado_usd)}
                      </span>
                      <span className="font-numeric" style={{ fontWeight: 700, color: '#0f172a' }}>
                        Saldo pendiente: {formatUsd(op.saldo_pendiente_usd)}
                      </span>
                    </div>

                    {isSelected && (
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '0.5rem',
                          marginTop: '0.25rem',
                          paddingTop: '0.45rem',
                          borderTop: '1px dashed #cbd5e1',
                        }}
                      >
                        <label
                          htmlFor={`abono-${op.id}`}
                          style={{ fontSize: '0.8rem', fontWeight: 600, color: '#334155' }}
                        >
                          Monto a pagar (USD):
                        </label>
                        <input
                          id={`abono-${op.id}`}
                          type="number"
                          step="0.01"
                          min="0.01"
                          max={op.saldo_pendiente_usd}
                          value={selectedOps[op.id] ?? 0}
                          onChange={(e) => handleAmountChange(op, e.target.value)}
                          className="font-numeric"
                          style={{
                            width: '130px',
                            padding: '0.35rem 0.5rem',
                            borderRadius: 'var(--radius-sm)',
                            border: '1px solid var(--border-color)',
                            textAlign: 'right',
                            fontWeight: 600,
                          }}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Execute Payment Form */}
        <section
          aria-label="Formulario de ejecución de pago"
          style={{
            background: '#ffffff',
            border: '1px solid var(--border-color)',
            borderRadius: 'var(--radius-md)',
            padding: '1.15rem',
            display: 'grid',
            gap: '0.85rem',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Wallet size={18} color="var(--primary)" />
            <h2 style={{ margin: 0, fontSize: '1.05rem', color: '#0f172a' }}>Ejecutar Pago</h2>
          </div>

          {hasUnsignedOp && (
            <div
              role="note"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.5rem',
                padding: '0.65rem 0.8rem',
                background: '#fffbeb',
                border: '1px solid #fde68a',
                borderRadius: 'var(--radius-sm)',
                color: '#b45309',
                fontSize: '0.82rem',
                fontWeight: 600,
              }}
            >
              <AlertTriangle size={16} />
              Advertencia: al menos una OP seleccionada está marcada como &quot;Sin segunda
              firma&quot;.
            </div>
          )}

          <form onSubmit={handlePaySubmit} style={{ display: 'grid', gap: '0.75rem' }}>
            <div>
              <label
                htmlFor="pago-fecha"
                style={{
                  display: 'block',
                  fontSize: '0.82rem',
                  fontWeight: 600,
                  marginBottom: '0.25rem',
                }}
              >
                Fecha de pago
              </label>
              <input
                id="pago-fecha"
                type="date"
                required
                value={fechaPago}
                onChange={(e) => setFechaPago(e.target.value)}
                style={{
                  width: '100%',
                  padding: '0.45rem 0.6rem',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-color)',
                }}
              />
            </div>

            <div>
              <label
                htmlFor="pago-cuenta"
                style={{
                  display: 'block',
                  fontSize: '0.82rem',
                  fontWeight: 600,
                  marginBottom: '0.25rem',
                }}
              >
                Cuenta de pago (bancos y cajas)
              </label>
              <select
                id="pago-cuenta"
                value={cuentaPagoId}
                onChange={(e) => setCuentaPagoId(e.target.value)}
                style={{
                  width: '100%',
                  padding: '0.45rem 0.6rem',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-color)',
                }}
              >
                {activeAccounts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nombre} · {c.tipo === 'banco' ? 'Banco' : 'Caja'} ({c.moneda})
                  </option>
                ))}
              </select>
            </div>

            {selectedAccount?.tipo === 'banco' ? (
              <div>
                <label
                  htmlFor="pago-referencia"
                  style={{
                    display: 'block',
                    fontSize: '0.82rem',
                    fontWeight: 600,
                    marginBottom: '0.25rem',
                  }}
                >
                  Referencia bancaria (única por cuenta)
                </label>
                <input
                  id="pago-referencia"
                  type="text"
                  required
                  placeholder="Ej. TRF-004921"
                  value={referenciaBancaria}
                  onChange={(e) => setReferenciaBancaria(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '0.45rem 0.6rem',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-color)',
                  }}
                />
              </div>
            ) : (
              <div>
                <label
                  htmlFor="pago-comprobante"
                  style={{
                    display: 'block',
                    fontSize: '0.82rem',
                    fontWeight: 600,
                    marginBottom: '0.25rem',
                  }}
                >
                  Número de comprobante de caja
                </label>
                <input
                  id="pago-comprobante"
                  type="text"
                  required
                  placeholder="Ej. CAJ-2026-014"
                  value={comprobanteCaja}
                  onChange={(e) => setComprobanteCaja(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '0.45rem 0.6rem',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-color)',
                  }}
                />
              </div>
            )}

            {selectedAccount?.moneda === 'VES' && (
              <>
                <div>
                  <label
                    htmlFor="pago-tasa-bcv"
                    style={{
                      display: 'block',
                      fontSize: '0.82rem',
                      fontWeight: 600,
                      marginBottom: '0.25rem',
                    }}
                  >
                    Tasa BCV del día (Bs. / USD)
                  </label>
                  <input
                    id="pago-tasa-bcv"
                    type="number"
                    step="0.0001"
                    min="0.01"
                    required
                    value={tasaBcvPago}
                    onChange={(e) => setTasaBcvPago(Number(e.target.value))}
                    className="font-numeric"
                    style={{
                      width: '100%',
                      padding: '0.45rem 0.6rem',
                      borderRadius: 'var(--radius-sm)',
                      border: '1px solid var(--border-color)',
                    }}
                  />
                  {tasaEditada && (
                    <p style={{ margin: '0.25rem 0 0', fontSize: '0.76rem', color: '#b45309' }}>
                      Aviso: estás usando una tasa manual distinta a la tasa BCV del sistema (
                      {tasaSistema}).
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="pago-monto-moneda"
                    style={{
                      display: 'block',
                      fontSize: '0.82rem',
                      fontWeight: 600,
                      marginBottom: '0.25rem',
                    }}
                  >
                    Monto desembolsado en Bs. (opcional)
                  </label>
                  <input
                    id="pago-monto-moneda"
                    type="number"
                    step="0.01"
                    min="0.01"
                    placeholder={String(roundV2Currency(totalAplicadoUsd * (tasaBcvPago || 1)))}
                    value={montoPagadoMoneda}
                    onChange={(e) => setMontoPagadoMoneda(e.target.value)}
                    className="font-numeric"
                    style={{
                      width: '100%',
                      padding: '0.45rem 0.6rem',
                      borderRadius: 'var(--radius-sm)',
                      border: '1px solid var(--border-color)',
                    }}
                  />
                </div>
              </>
            )}

            <div
              style={{
                background: '#f8fafc',
                border: '1px solid #e2e8f0',
                borderRadius: 'var(--radius-sm)',
                padding: '0.75rem',
                display: 'grid',
                gap: '0.3rem',
                fontSize: '0.84rem',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>Total aplicado a OP:</span>
                <strong className="font-numeric">{formatUsd(totalAplicadoUsd)}</strong>
              </div>
              {selectedAccount?.moneda === 'VES' && totalAplicadoUsd > 0 && (
                <>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>Equivalente pagado:</span>
                    <strong className="font-numeric">
                      {formatUsd(computedPaidUsd)} ({formatVes(computedPaidUsd * tasaBcvPago)})
                    </strong>
                  </div>
                  <div
                    data-testid="fx-diff-preview"
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      color:
                        diferencialUsd === 0
                          ? '#475569'
                          : diferencialUsd < 0
                            ? '#047857'
                            : '#b91c1c',
                      fontWeight: 600,
                    }}
                  >
                    <span>Diferencia por tasa de cambio:</span>
                    <span className="font-numeric">{formatUsd(diferencialUsd)}</span>
                  </div>
                </>
              )}
            </div>

            <button
              type="submit"
              disabled={
                !canManage || submitting || selectedIds.length === 0 || totalAplicadoUsd <= 0
              }
              style={{
                padding: '0.65rem 1rem',
                borderRadius: 'var(--radius-sm)',
                border: 'none',
                background: 'var(--primary)',
                color: '#ffffff',
                fontWeight: 700,
                cursor:
                  !canManage || submitting || selectedIds.length === 0 ? 'not-allowed' : 'pointer',
                opacity: !canManage || submitting || selectedIds.length === 0 ? 0.6 : 1,
              }}
            >
              {submitting ? 'Procesando pago...' : 'Confirmar y Ejecutar Pago'}
            </button>
          </form>
        </section>
      </div>

      {/* Payment history & Reverse action */}
      <section
        aria-label="Historial de pagos ejecutados"
        style={{
          background: '#ffffff',
          border: '1px solid var(--border-color)',
          borderRadius: 'var(--radius-md)',
          padding: '1.15rem',
          display: 'grid',
          gap: '0.75rem',
        }}
      >
        <h2 style={{ margin: 0, fontSize: '1.05rem', color: '#0f172a' }}>
          Historial de Pagos ({overview?.pagos.length ?? 0})
        </h2>

        {reversingPago && (
          <form
            onSubmit={handleConfirmReverse}
            style={{
              background: '#fef2f2',
              border: '1px solid #fecaca',
              borderRadius: 'var(--radius-sm)',
              padding: '0.85rem',
              display: 'grid',
              gap: '0.5rem',
            }}
          >
            <strong style={{ fontSize: '0.88rem', color: '#991b1b' }}>
              Reversar pago {reversingPago.codigo ?? reversingPago.referencia_pago}
            </strong>
            <label htmlFor="motivo-reversa" style={{ fontSize: '0.82rem', color: '#7f1d1d' }}>
              Motivo obligatorio del reverso:
            </label>
            <input
              id="motivo-reversa"
              type="text"
              required
              placeholder="Ej. Transferencia rechazada por el banco"
              value={motivoReversa}
              onChange={(e) => setMotivoReversa(e.target.value)}
              style={{
                padding: '0.45rem 0.6rem',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid #fca5a5',
              }}
            />
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <button
                type="submit"
                disabled={submitting}
                style={{
                  padding: '0.45rem 0.85rem',
                  borderRadius: 'var(--radius-sm)',
                  border: 'none',
                  background: '#dc2626',
                  color: '#ffffff',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Confirmar reverso
              </button>
              <button
                type="button"
                onClick={() => {
                  setReversingPago(null);
                  setMotivoReversa('');
                }}
                style={{
                  padding: '0.45rem 0.85rem',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-color)',
                  background: '#ffffff',
                  cursor: 'pointer',
                }}
              >
                Cancelar
              </button>
            </div>
          </form>
        )}

        {(overview?.pagos ?? []).length === 0 ? (
          <p style={{ margin: 0, fontSize: '0.88rem', color: '#64748b' }}>
            Aún no hay pagos registrados en Tesorería.
          </p>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.84rem' }}>
              <thead>
                <tr
                  style={{ textAlign: 'left', borderBottom: '1px solid #e2e8f0', color: '#475569' }}
                >
                  <th style={{ padding: '0.5rem' }}>Fecha</th>
                  <th style={{ padding: '0.5rem' }}>Código</th>
                  <th style={{ padding: '0.5rem' }}>Cuenta</th>
                  <th style={{ padding: '0.5rem' }}>Referencia / Comprobante</th>
                  <th style={{ padding: '0.5rem', textAlign: 'right' }}>Monto USD</th>
                  <th style={{ padding: '0.5rem' }}>Estado</th>
                  <th style={{ padding: '0.5rem' }}>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {(overview?.pagos ?? []).map((p) => {
                  const isReversed = p.estado === 'reversado';
                  return (
                    <tr key={p.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                      <td className="font-numeric" style={{ padding: '0.5rem' }}>
                        {p.fecha_pago}
                      </td>
                      <td style={{ padding: '0.5rem', fontWeight: 600 }}>{p.codigo ?? '—'}</td>
                      <td style={{ padding: '0.5rem' }}>{p.cuenta_pago_nombre ?? '—'}</td>
                      <td className="font-numeric" style={{ padding: '0.5rem' }}>
                        {p.referencia_bancaria ?? p.comprobante_caja ?? p.referencia_pago}
                      </td>
                      <td
                        className="font-numeric"
                        style={{ padding: '0.5rem', textAlign: 'right', fontWeight: 600 }}
                      >
                        {formatUsd(p.monto_pagado_usd ?? p.monto_usd)}
                      </td>
                      <td style={{ padding: '0.5rem' }}>
                        <span
                          style={{
                            fontSize: '0.75rem',
                            fontWeight: 700,
                            padding: '0.15rem 0.5rem',
                            borderRadius: '999px',
                            background: isReversed ? '#fef2f2' : '#ecfdf5',
                            color: isReversed ? '#b91c1c' : '#047857',
                          }}
                        >
                          {isReversed ? 'Reversado' : 'Ejecutado'}
                        </span>
                      </td>
                      <td style={{ padding: '0.5rem' }}>
                        {!isReversed && canManage && (
                          <button
                            type="button"
                            onClick={() => setReversingPago(p)}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '0.25rem',
                              padding: '0.3rem 0.6rem',
                              borderRadius: 'var(--radius-sm)',
                              border: '1px solid #fecaca',
                              background: '#ffffff',
                              color: '#b91c1c',
                              fontSize: '0.78rem',
                              fontWeight: 600,
                              cursor: 'pointer',
                            }}
                          >
                            <RotateCcw size={13} />
                            Reversar pago
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};

export default PagosPendientesPage;
