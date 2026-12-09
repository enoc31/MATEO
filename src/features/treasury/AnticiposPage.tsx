import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, ArrowRightLeft, CheckCircle2, Plus, Undo2 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import {
  actorRoleHolder,
  ekklesiaV2Api,
  type EkklesiaV2ActorContext,
} from '../../services/ekklesiaV2Api';
import { EKKLESIA_EXPENSE_MANAGE_ROLES, hasAnyRole } from '../../utils/rolePermissions';
import {
  roundV2Currency,
  type AnticipoEkklesia,
  type EkklesiaMoneda,
  type EkklesiaV2Overview,
} from '../../services/ekklesiaV2Types';
import { formatUsd } from '../../utils/formatters';

const ADMIN_RETURN_ROLES = new Set(['administrador', 'admin_iglesia', 'super_admin']);

export const AnticiposPage: React.FC = () => {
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
  return <AnticiposContent navigate={navigate} actor={actor} />;
};

export const AnticiposContent: React.FC<{
  navigate: (path: string) => void;
  actor?: EkklesiaV2ActorContext;
}> = ({ navigate, actor }) => {
  const actorOngId = actor?.ongId;
  const canManage = hasAnyRole(actorRoleHolder(actor), EKKLESIA_EXPENSE_MANAGE_ROLES);
  const canReturn = hasAnyRole(actorRoleHolder(actor), ADMIN_RETURN_ROLES);

  const [overview, setOverview] = useState<EkklesiaV2Overview | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Create form
  const [fecha, setFecha] = useState(() => new Date().toISOString().slice(0, 10));
  const [terceroId, setTerceroId] = useState('');
  const [partidaId, setPartidaId] = useState('');
  const [cuentaPagoId, setCuentaPagoId] = useState('');
  const [moneda, setMoneda] = useState<EkklesiaMoneda>('USD');
  const [montoOriginal, setMontoOriginal] = useState('');
  const [tasaBcv, setTasaBcv] = useState('52.5');
  const [descripcion, setDescripcion] = useState('');
  const [referenciaBancaria, setReferenciaBancaria] = useState('');
  const [comprobanteCaja, setComprobanteCaja] = useState('');
  const [autorizarSobregiro, setAutorizarSobregiro] = useState(false);
  const [justificacionSobregiro, setJustificacionSobregiro] = useState('');

  // Apply modal/panel
  const [applyingAnticipo, setApplyingAnticipo] = useState<AnticipoEkklesia | null>(null);
  const [selectedOpId, setSelectedOpId] = useState('');
  const [montoAplicar, setMontoAplicar] = useState('');

  // Return modal/panel (Admin only)
  const [returningAnticipo, setReturningAnticipo] = useState<AnticipoEkklesia | null>(null);
  const [returnCuentaId, setReturnCuentaId] = useState('');
  const [returnRef, setReturnRef] = useState('');
  const [returnComp, setReturnComp] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const data = await ekklesiaV2Api.getOverview(actorOngId);
      setOverview(data);
      setTasaBcv(String(data.tasa_bcv_actual || 52.5));
      if (!terceroId && data.terceros.length > 0) setTerceroId(data.terceros[0].id);
      if (!partidaId && data.partidas.length > 0) setPartidaId(data.partidas[0].id);
      if (!cuentaPagoId) {
        const firstAcc = data.cuentas_pago.find((c) => c.activa);
        if (firstAcc) {
          setCuentaPagoId(firstAcc.id);
          setReturnCuentaId(firstAcc.id);
        }
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudieron cargar los anticipos.');
    } finally {
      setLoading(false);
    }
  }, [actorOngId, cuentaPagoId, partidaId, terceroId]);

  useEffect(() => {
    void load();
  }, [load]);

  const activeAccounts = useMemo(
    () => (overview?.cuentas_pago ?? []).filter((c) => c.activa),
    [overview?.cuentas_pago],
  );
  const selectedCreateAccount = useMemo(
    () => activeAccounts.find((c) => c.id === cuentaPagoId) ?? null,
    [activeAccounts, cuentaPagoId],
  );
  const selectedReturnAccount = useMemo(
    () => activeAccounts.find((c) => c.id === returnCuentaId) ?? null,
    [activeAccounts, returnCuentaId],
  );

  const matchingOpsForApply = useMemo(() => {
    if (!applyingAnticipo || !overview) return [];
    return overview.ordenes_pago.filter(
      (op) =>
        op.tercero_id === applyingAnticipo.tercero_id &&
        (op.estado === 'emitida' || op.estado === 'parcialmente_pagada') &&
        op.saldo_pendiente_usd > 0,
    );
  }, [applyingAnticipo, overview]);

  const selectedApplyOp = useMemo(
    () => matchingOpsForApply.find((op) => op.id === selectedOpId) ?? null,
    [matchingOpsForApply, selectedOpId],
  );

  const partidaChangesOnApply = Boolean(
    applyingAnticipo &&
    selectedApplyOp &&
    selectedApplyOp.partida_id !== applyingAnticipo.partida_id,
  );

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage || !selectedCreateAccount) return;
    setSubmitting(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await ekklesiaV2Api.createAdvance(
        {
          fecha,
          descripcion,
          tercero_id: terceroId,
          partida_id: partidaId,
          cuenta_pago_id: selectedCreateAccount.id,
          moneda_original: moneda,
          monto_original: Number(montoOriginal),
          tasa_bcv: moneda === 'VES' ? Number(tasaBcv) : null,
          ministerio_o_fondo: '',
          referencia_bancaria: selectedCreateAccount.tipo === 'banco' ? referenciaBancaria : null,
          comprobante_caja: selectedCreateAccount.tipo === 'caja' ? comprobanteCaja : null,
          autorizar_sobregiro: autorizarSobregiro,
          justificacion_sobregiro: autorizarSobregiro ? justificacionSobregiro : null,
        },
        actor,
      );
      setSuccessMsg(`Anticipo ${res.anticipo.codigo ?? ''} registrado correctamente.`);
      setMontoOriginal('');
      setDescripcion('');
      setReferenciaBancaria('');
      setComprobanteCaja('');
      await load();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo crear el anticipo.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleApply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!applyingAnticipo || !selectedApplyOp) return;
    setSubmitting(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await ekklesiaV2Api.applyAdvance(
        applyingAnticipo.id,
        {
          fecha: new Date().toISOString().slice(0, 10),
          aplicaciones: [
            {
              orden_pago_id: selectedApplyOp.id,
              monto_aplicado_usd: roundV2Currency(Number(montoAplicar)),
            },
          ],
        },
        actor,
      );
      setSuccessMsg(
        `Anticipo ${res.anticipo.codigo ?? ''} aplicado a ${selectedApplyOp.numero_op}.`,
      );
      setApplyingAnticipo(null);
      setSelectedOpId('');
      setMontoAplicar('');
      await load();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo aplicar el anticipo.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReturn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!returningAnticipo || !canReturn || !selectedReturnAccount) return;
    setSubmitting(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await ekklesiaV2Api.returnAdvance(
        returningAnticipo.id,
        {
          fecha: new Date().toISOString().slice(0, 10),
          cuenta_pago_id: selectedReturnAccount.id,
          referencia_bancaria: selectedReturnAccount.tipo === 'banco' ? returnRef : null,
          comprobante_caja: selectedReturnAccount.tipo === 'caja' ? returnComp : null,
        },
        actor,
      );
      setSuccessMsg(`Saldo del anticipo ${res.anticipo.codigo ?? ''} devuelto correctamente.`);
      setReturningAnticipo(null);
      setReturnRef('');
      setReturnComp('');
      await load();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo devolver el anticipo.');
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
            Anticipos a Proveedores y Beneficiarios
          </h1>
          <p style={{ margin: '0.25rem 0 0', fontSize: '0.88rem', color: '#64748b' }}>
            Comprometen presupuesto al otorgarse y se aplican total o parcialmente a órdenes de
            pago.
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

      {/* Create Advance Form */}
      {canManage && (
        <section
          aria-label="Registrar nuevo anticipo"
          style={{
            background: '#ffffff',
            border: '1px solid var(--border-color)',
            borderRadius: 'var(--radius-md)',
            padding: '1.15rem',
            display: 'grid',
            gap: '0.85rem',
          }}
        >
          <h2
            style={{
              margin: 0,
              fontSize: '1.05rem',
              color: '#0f172a',
              display: 'flex',
              alignItems: 'center',
              gap: '0.4rem',
            }}
          >
            <Plus size={18} color="var(--primary)" /> Registrar Anticipo
          </h2>
          <form
            onSubmit={handleCreate}
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
              gap: '0.75rem',
              alignItems: 'end',
            }}
          >
            <div>
              <label
                htmlFor="ant-fecha"
                style={{
                  display: 'block',
                  fontSize: '0.8rem',
                  fontWeight: 600,
                  marginBottom: '0.2rem',
                }}
              >
                Fecha
              </label>
              <input
                id="ant-fecha"
                type="date"
                required
                value={fecha}
                onChange={(e) => setFecha(e.target.value)}
                style={{
                  width: '100%',
                  padding: '0.45rem',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-color)',
                }}
              />
            </div>

            <div>
              <label
                htmlFor="ant-tercero"
                style={{
                  display: 'block',
                  fontSize: '0.8rem',
                  fontWeight: 600,
                  marginBottom: '0.2rem',
                }}
              >
                Proveedor / Beneficiario
              </label>
              <select
                id="ant-tercero"
                value={terceroId}
                onChange={(e) => setTerceroId(e.target.value)}
                style={{
                  width: '100%',
                  padding: '0.45rem',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-color)',
                }}
              >
                {(overview?.terceros ?? []).map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.nombre}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="ant-partida"
                style={{
                  display: 'block',
                  fontSize: '0.8rem',
                  fontWeight: 600,
                  marginBottom: '0.2rem',
                }}
              >
                Partida presupuestaria
              </label>
              <select
                id="ant-partida"
                value={partidaId}
                onChange={(e) => setPartidaId(e.target.value)}
                style={{
                  width: '100%',
                  padding: '0.45rem',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-color)',
                }}
              >
                {(overview?.partidas ?? []).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.codigo} · {p.nombre}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="ant-cuenta"
                style={{
                  display: 'block',
                  fontSize: '0.8rem',
                  fontWeight: 600,
                  marginBottom: '0.2rem',
                }}
              >
                Cuenta de pago
              </label>
              <select
                id="ant-cuenta"
                value={cuentaPagoId}
                onChange={(e) => setCuentaPagoId(e.target.value)}
                style={{
                  width: '100%',
                  padding: '0.45rem',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-color)',
                }}
              >
                {activeAccounts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nombre} ({c.moneda})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="ant-moneda"
                style={{
                  display: 'block',
                  fontSize: '0.8rem',
                  fontWeight: 600,
                  marginBottom: '0.2rem',
                }}
              >
                Moneda
              </label>
              <select
                id="ant-moneda"
                value={moneda}
                onChange={(e) => setMoneda(e.target.value as EkklesiaMoneda)}
                style={{
                  width: '100%',
                  padding: '0.45rem',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-color)',
                }}
              >
                <option value="USD">USD</option>
                <option value="VES">VES</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="ant-monto"
                style={{
                  display: 'block',
                  fontSize: '0.8rem',
                  fontWeight: 600,
                  marginBottom: '0.2rem',
                }}
              >
                Monto ({moneda})
              </label>
              <input
                id="ant-monto"
                type="number"
                step="0.01"
                min="0.01"
                required
                value={montoOriginal}
                onChange={(e) => setMontoOriginal(e.target.value)}
                className="font-numeric"
                style={{
                  width: '100%',
                  padding: '0.45rem',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-color)',
                }}
              />
            </div>

            {moneda === 'VES' && (
              <div>
                <label
                  htmlFor="ant-tasa"
                  style={{
                    display: 'block',
                    fontSize: '0.8rem',
                    fontWeight: 600,
                    marginBottom: '0.2rem',
                  }}
                >
                  Tasa BCV
                </label>
                <input
                  id="ant-tasa"
                  type="number"
                  step="0.0001"
                  min="0.01"
                  required
                  value={tasaBcv}
                  onChange={(e) => setTasaBcv(e.target.value)}
                  className="font-numeric"
                  style={{
                    width: '100%',
                    padding: '0.45rem',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-color)',
                  }}
                />
              </div>
            )}

            {selectedCreateAccount?.tipo === 'banco' ? (
              <div>
                <label
                  htmlFor="ant-ref"
                  style={{
                    display: 'block',
                    fontSize: '0.8rem',
                    fontWeight: 600,
                    marginBottom: '0.2rem',
                  }}
                >
                  Referencia bancaria
                </label>
                <input
                  id="ant-ref"
                  type="text"
                  required
                  value={referenciaBancaria}
                  onChange={(e) => setReferenciaBancaria(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '0.45rem',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-color)',
                  }}
                />
              </div>
            ) : (
              <div>
                <label
                  htmlFor="ant-comp"
                  style={{
                    display: 'block',
                    fontSize: '0.8rem',
                    fontWeight: 600,
                    marginBottom: '0.2rem',
                  }}
                >
                  Comprobante de caja
                </label>
                <input
                  id="ant-comp"
                  type="text"
                  required
                  value={comprobanteCaja}
                  onChange={(e) => setComprobanteCaja(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '0.45rem',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-color)',
                  }}
                />
              </div>
            )}

            <div style={{ gridColumn: '1 / -1' }}>
              <label
                htmlFor="ant-desc"
                style={{
                  display: 'block',
                  fontSize: '0.8rem',
                  fontWeight: 600,
                  marginBottom: '0.2rem',
                }}
              >
                Descripción del anticipo
              </label>
              <input
                id="ant-desc"
                type="text"
                required
                placeholder="Ej. Anticipo para reparación eléctrica del templo"
                value={descripcion}
                onChange={(e) => setDescripcion(e.target.value)}
                style={{
                  width: '100%',
                  padding: '0.45rem',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-color)',
                }}
              />
            </div>

            <div
              style={{
                gridColumn: '1 / -1',
                display: 'flex',
                flexWrap: 'wrap',
                gap: '0.75rem',
                alignItems: 'center',
              }}
            >
              <label
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                  fontSize: '0.82rem',
                }}
              >
                <input
                  type="checkbox"
                  checked={autorizarSobregiro}
                  onChange={(e) => setAutorizarSobregiro(e.target.checked)}
                />
                Autorizar sobregiro presupuestario
              </label>
              {autorizarSobregiro && (
                <input
                  type="text"
                  required
                  placeholder="Justificación del sobregiro"
                  value={justificacionSobregiro}
                  onChange={(e) => setJustificacionSobregiro(e.target.value)}
                  style={{
                    flex: 1,
                    minWidth: '220px',
                    padding: '0.4rem',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-color)',
                  }}
                />
              )}
              <button
                type="submit"
                disabled={submitting}
                style={{
                  marginLeft: 'auto',
                  padding: '0.55rem 1.1rem',
                  borderRadius: 'var(--radius-sm)',
                  border: 'none',
                  background: 'var(--primary)',
                  color: '#ffffff',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {submitting ? 'Guardando...' : 'Otorgar Anticipo'}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Apply Advance Panel */}
      {applyingAnticipo && (
        <section
          aria-label="Aplicar anticipo a orden de pago"
          style={{
            background: '#faf5ff',
            border: '1.5px solid var(--primary)',
            borderRadius: 'var(--radius-md)',
            padding: '1.1rem',
            display: 'grid',
            gap: '0.75rem',
          }}
        >
          <h2 style={{ margin: 0, fontSize: '1rem', color: 'var(--primary)' }}>
            Aplicar {applyingAnticipo.codigo} · Saldo disponible:{' '}
            <span className="font-numeric">{formatUsd(applyingAnticipo.saldo_por_rendir_usd)}</span>
          </h2>
          {matchingOpsForApply.length === 0 ? (
            <p style={{ margin: 0, fontSize: '0.86rem', color: '#475569' }}>
              No hay órdenes de pago pendientes para{' '}
              {applyingAnticipo.tercero_nombre ?? 'este proveedor'}.
            </p>
          ) : (
            <form onSubmit={handleApply} style={{ display: 'grid', gap: '0.65rem' }}>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                  gap: '0.75rem',
                }}
              >
                <div>
                  <label
                    htmlFor="apply-op"
                    style={{
                      display: 'block',
                      fontSize: '0.8rem',
                      fontWeight: 600,
                      marginBottom: '0.2rem',
                    }}
                  >
                    Orden de Pago del mismo proveedor
                  </label>
                  <select
                    id="apply-op"
                    required
                    value={selectedOpId}
                    onChange={(e) => {
                      setSelectedOpId(e.target.value);
                      const op = matchingOpsForApply.find((o) => o.id === e.target.value);
                      if (op) {
                        const maxAmt = Math.min(
                          op.saldo_pendiente_usd,
                          applyingAnticipo.saldo_por_rendir_usd,
                        );
                        setMontoAplicar(String(maxAmt));
                      }
                    }}
                    style={{
                      width: '100%',
                      padding: '0.45rem',
                      borderRadius: 'var(--radius-sm)',
                      border: '1px solid var(--border-color)',
                    }}
                  >
                    <option value="">Selecciona una OP...</option>
                    {matchingOpsForApply.map((op) => (
                      <option key={op.id} value={op.id}>
                        {op.numero_op} · Pendiente: {formatUsd(op.saldo_pendiente_usd)}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="apply-monto"
                    style={{
                      display: 'block',
                      fontSize: '0.8rem',
                      fontWeight: 600,
                      marginBottom: '0.2rem',
                    }}
                  >
                    Monto a aplicar (USD)
                  </label>
                  <input
                    id="apply-monto"
                    type="number"
                    step="0.01"
                    min="0.01"
                    max={Math.min(
                      selectedApplyOp?.saldo_pendiente_usd ?? applyingAnticipo.saldo_por_rendir_usd,
                      applyingAnticipo.saldo_por_rendir_usd,
                    )}
                    required
                    value={montoAplicar}
                    onChange={(e) => setMontoAplicar(e.target.value)}
                    className="font-numeric"
                    style={{
                      width: '100%',
                      padding: '0.45rem',
                      borderRadius: 'var(--radius-sm)',
                      border: '1px solid var(--border-color)',
                    }}
                  />
                </div>
              </div>

              {partidaChangesOnApply && (
                <div
                  role="note"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.5rem',
                    padding: '0.6rem 0.8rem',
                    background: '#fffbeb',
                    border: '1px solid #fde68a',
                    borderRadius: 'var(--radius-sm)',
                    color: '#b45309',
                    fontSize: '0.82rem',
                    fontWeight: 600,
                  }}
                >
                  <AlertTriangle size={15} />
                  Cambio de partida presupuestaria: la OP pertenece a otra partida distinta a la del
                  anticipo; el compromiso se trasladará automáticamente a la partida de la OP.
                </div>
              )}

              <div style={{ display: 'flex', gap: '0.5rem' }}>
                <button
                  type="submit"
                  disabled={submitting || !selectedOpId}
                  style={{
                    padding: '0.5rem 1rem',
                    borderRadius: 'var(--radius-sm)',
                    border: 'none',
                    background: 'var(--primary)',
                    color: '#ffffff',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  Confirmar aplicación
                </button>
                <button
                  type="button"
                  onClick={() => setApplyingAnticipo(null)}
                  style={{
                    padding: '0.5rem 1rem',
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
        </section>
      )}

      {/* Return Advance Panel (Admin only) */}
      {returningAnticipo && canReturn && (
        <section
          aria-label="Devolver saldo de anticipo"
          style={{
            background: '#eff6ff',
            border: '1.5px solid #2563eb',
            borderRadius: 'var(--radius-md)',
            padding: '1.1rem',
            display: 'grid',
            gap: '0.75rem',
          }}
        >
          <h2 style={{ margin: 0, fontSize: '1rem', color: '#1d4ed8' }}>
            Devolver saldo de {returningAnticipo.codigo}:{' '}
            <span className="font-numeric">
              {formatUsd(returningAnticipo.saldo_por_rendir_usd)}
            </span>
          </h2>
          <form
            onSubmit={handleReturn}
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
              gap: '0.75rem',
              alignItems: 'end',
            }}
          >
            <div>
              <label
                htmlFor="ret-cuenta"
                style={{
                  display: 'block',
                  fontSize: '0.8rem',
                  fontWeight: 600,
                  marginBottom: '0.2rem',
                }}
              >
                Cuenta receptora
              </label>
              <select
                id="ret-cuenta"
                value={returnCuentaId}
                onChange={(e) => setReturnCuentaId(e.target.value)}
                style={{
                  width: '100%',
                  padding: '0.45rem',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-color)',
                }}
              >
                {activeAccounts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nombre} ({c.moneda})
                  </option>
                ))}
              </select>
            </div>
            {selectedReturnAccount?.tipo === 'banco' ? (
              <div>
                <label
                  htmlFor="ret-ref"
                  style={{
                    display: 'block',
                    fontSize: '0.8rem',
                    fontWeight: 600,
                    marginBottom: '0.2rem',
                  }}
                >
                  Referencia de depósito/transferencia
                </label>
                <input
                  id="ret-ref"
                  type="text"
                  required
                  value={returnRef}
                  onChange={(e) => setReturnRef(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '0.45rem',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-color)',
                  }}
                />
              </div>
            ) : (
              <div>
                <label
                  htmlFor="ret-comp"
                  style={{
                    display: 'block',
                    fontSize: '0.8rem',
                    fontWeight: 600,
                    marginBottom: '0.2rem',
                  }}
                >
                  Comprobante de ingreso a caja
                </label>
                <input
                  id="ret-comp"
                  type="text"
                  required
                  value={returnComp}
                  onChange={(e) => setReturnComp(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '0.45rem',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-color)',
                  }}
                />
              </div>
            )}
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <button
                type="submit"
                disabled={submitting}
                style={{
                  padding: '0.5rem 1rem',
                  borderRadius: 'var(--radius-sm)',
                  border: 'none',
                  background: '#1d4ed8',
                  color: '#ffffff',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Confirmar devolución
              </button>
              <button
                type="button"
                onClick={() => setReturningAnticipo(null)}
                style={{
                  padding: '0.5rem 1rem',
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
        </section>
      )}

      {/* Advances List */}
      <section
        aria-label="Listado de anticipos"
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
          Anticipos Registrados ({overview?.anticipos.length ?? 0})
        </h2>

        {loading ? (
          <p style={{ margin: 0, fontSize: '0.88rem', color: '#64748b' }}>Cargando anticipos...</p>
        ) : (overview?.anticipos ?? []).length === 0 ? (
          <p style={{ margin: 0, fontSize: '0.88rem', color: '#64748b' }}>
            No hay anticipos registrados aún.
          </p>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.84rem' }}>
              <thead>
                <tr
                  style={{ textAlign: 'left', borderBottom: '1px solid #e2e8f0', color: '#475569' }}
                >
                  <th style={{ padding: '0.5rem' }}>Código</th>
                  <th style={{ padding: '0.5rem' }}>Fecha</th>
                  <th style={{ padding: '0.5rem' }}>Proveedor / Beneficiario</th>
                  <th style={{ padding: '0.5rem', textAlign: 'right' }}>Monto USD</th>
                  <th style={{ padding: '0.5rem', textAlign: 'right' }}>Saldo disponible</th>
                  <th style={{ padding: '0.5rem' }}>Estado</th>
                  <th style={{ padding: '0.5rem' }}>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {(overview?.anticipos ?? []).map((a) => {
                  const hasSaldo =
                    a.saldo_por_rendir_usd > 0 &&
                    a.estado !== 'devuelto' &&
                    a.estado !== 'aplicado_total' &&
                    a.estado !== 'rendido';
                  return (
                    <tr key={a.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                      <td style={{ padding: '0.5rem', fontWeight: 700 }}>{a.codigo ?? '—'}</td>
                      <td className="font-numeric" style={{ padding: '0.5rem' }}>
                        {a.fecha ?? a.fecha_anticipo}
                      </td>
                      <td style={{ padding: '0.5rem' }}>{a.tercero_nombre ?? '—'}</td>
                      <td
                        className="font-numeric"
                        style={{ padding: '0.5rem', textAlign: 'right' }}
                      >
                        {formatUsd(a.monto_usd)}
                      </td>
                      <td
                        className="font-numeric"
                        style={{ padding: '0.5rem', textAlign: 'right', fontWeight: 700 }}
                      >
                        {formatUsd(a.saldo_por_rendir_usd)}
                      </td>
                      <td style={{ padding: '0.5rem' }}>{a.estado}</td>
                      <td
                        style={{
                          padding: '0.5rem',
                          display: 'flex',
                          gap: '0.4rem',
                          flexWrap: 'wrap',
                        }}
                      >
                        {hasSaldo && canManage && (
                          <button
                            type="button"
                            onClick={() => {
                              setApplyingAnticipo(a);
                              setSelectedOpId('');
                              setMontoAplicar('');
                            }}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '0.25rem',
                              padding: '0.3rem 0.6rem',
                              borderRadius: 'var(--radius-sm)',
                              border: '1px solid var(--primary)',
                              background: '#ffffff',
                              color: 'var(--primary)',
                              fontSize: '0.78rem',
                              fontWeight: 600,
                              cursor: 'pointer',
                            }}
                          >
                            <ArrowRightLeft size={13} />
                            Aplicar a OP
                          </button>
                        )}
                        {hasSaldo && canReturn && (
                          <button
                            type="button"
                            onClick={() => setReturningAnticipo(a)}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '0.25rem',
                              padding: '0.3rem 0.6rem',
                              borderRadius: 'var(--radius-sm)',
                              border: '1px solid #93c5fd',
                              background: '#ffffff',
                              color: '#1d4ed8',
                              fontSize: '0.78rem',
                              fontWeight: 600,
                              cursor: 'pointer',
                            }}
                          >
                            <Undo2 size={13} />
                            Devolver saldo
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

export default AnticiposPage;
