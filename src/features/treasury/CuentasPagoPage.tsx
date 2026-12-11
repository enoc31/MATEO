import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CheckCircle2, Landmark, Plus } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import {
  ekklesiaV2Api,
  type EkklesiaV2ActorContext,
  type PlanCuentaActivoItem,
} from '../../services/ekklesiaV2Api';
import {
  EKKLESIA_EXPENSE_MANAGE_ROLES,
  hasAnyRole,
  rolesOrDefault,
} from '../../utils/rolePermissions';
import type {
  CuentaPagoEkklesia,
  CuentaPagoTipo,
  EkklesiaMoneda,
} from '../../services/ekklesiaV2Types';
import { formatUsd } from '../../utils/formatters';

export const CuentasPagoPage: React.FC = () => {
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
  return <CuentasPagoContent navigate={navigate} actor={actor} />;
};

export const CuentasPagoContent: React.FC<{
  navigate: (path: string) => void;
  actor?: EkklesiaV2ActorContext;
}> = ({ navigate, actor }) => {
  const ongId = actor?.ongId || 'sim-ekklesia-ong';
  const canManage = hasAnyRole(
    rolesOrDefault(actor?.roles, 'tesorero'),
    EKKLESIA_EXPENSE_MANAGE_ROLES,
  );

  const [cuentas, setCuentas] = useState<CuentaPagoEkklesia[]>([]);
  const [planCuentas, setPlanCuentas] = useState<PlanCuentaActivoItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [nombre, setNombre] = useState('');
  const [tipo, setTipo] = useState<CuentaPagoTipo>('banco');
  const [moneda, setMoneda] = useState<EkklesiaMoneda>('USD');
  const [cuentaContableId, setCuentaContableId] = useState('');
  const [numeroCuenta, setNumeroCuenta] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [overview, plan] = await Promise.all([
        ekklesiaV2Api.getOverview(ongId),
        ekklesiaV2Api.listPlanCuentasActivo11x(ongId),
      ]);
      setCuentas(overview.cuentas_pago);
      setPlanCuentas(plan);
      if (!cuentaContableId && plan.length > 0) {
        setCuentaContableId(plan[0].id);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'No se pudieron cargar las cuentas de pago.',
      );
    } finally {
      setLoading(false);
    }
  }, [cuentaContableId, ongId]);

  useEffect(() => {
    void load();
  }, [load]);

  const resetForm = () => {
    setEditingId(undefined);
    setNombre('');
    setTipo('banco');
    setMoneda('USD');
    setNumeroCuenta('');
    if (planCuentas.length > 0) setCuentaContableId(planCuentas[0].id);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage) return;
    setSubmitting(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const saved = await ekklesiaV2Api.saveCuentaPago(ongId, {
        id: editingId,
        nombre,
        tipo,
        moneda,
        cuenta_contable_id: cuentaContableId,
        numero_cuenta: tipo === 'banco' ? numeroCuenta || null : null,
      });
      setSuccessMsg(`Cuenta de pago "${saved.nombre}" guardada.`);
      resetForm();
      await load();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo guardar la cuenta de pago.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggle = async (c: CuentaPagoEkklesia) => {
    if (!canManage) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const updated = await ekklesiaV2Api.toggleCuentaPago(ongId, c.id, !c.activa);
      setSuccessMsg(`Cuenta "${updated.nombre}" ${updated.activa ? 'activada' : 'desactivada'}.`);
      await load();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo cambiar el estado.');
    }
  };

  const resolveCuentaContableLabel = (id: string) => {
    const found = planCuentas.find((p) => p.id === id);
    return found ? `${found.codigo} · ${found.nombre}` : id;
  };

  return (
    <div style={{ display: 'grid', gap: '1.25rem', maxWidth: '1160px', margin: '0 auto' }}>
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
            Cuentas de Pago (Bancos y Cajas)
          </h1>
          <p style={{ margin: '0.25rem 0 0', fontSize: '0.88rem', color: '#64748b' }}>
            Configura las cuentas bancarias y cajas vinculadas a cuentas contables 1.1.x.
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

      {canManage && (
        <section
          aria-label="Formulario cuenta de pago"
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
            <Plus size={18} color="var(--primary)" />
            {editingId ? 'Editar Cuenta de Pago' : 'Nueva Cuenta de Pago'}
          </h2>
          <form
            onSubmit={handleSave}
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
              gap: '0.75rem',
              alignItems: 'end',
            }}
          >
            <div>
              <label
                htmlFor="cp-nombre"
                style={{
                  display: 'block',
                  fontSize: '0.8rem',
                  fontWeight: 600,
                  marginBottom: '0.2rem',
                }}
              >
                Nombre
              </label>
              <input
                id="cp-nombre"
                type="text"
                required
                placeholder="Ej. Banco Provincial (USD)"
                value={nombre}
                onChange={(e) => setNombre(e.target.value)}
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
                htmlFor="cp-tipo"
                style={{
                  display: 'block',
                  fontSize: '0.8rem',
                  fontWeight: 600,
                  marginBottom: '0.2rem',
                }}
              >
                Tipo
              </label>
              <select
                id="cp-tipo"
                value={tipo}
                onChange={(e) => setTipo(e.target.value as CuentaPagoTipo)}
                style={{
                  width: '100%',
                  padding: '0.45rem',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-color)',
                }}
              >
                <option value="banco">Banco</option>
                <option value="caja">Caja / Efectivo</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="cp-moneda"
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
                id="cp-moneda"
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
                htmlFor="cp-contable"
                style={{
                  display: 'block',
                  fontSize: '0.8rem',
                  fontWeight: 600,
                  marginBottom: '0.2rem',
                }}
              >
                Cuenta contable (1.1.x)
              </label>
              <select
                id="cp-contable"
                required
                value={cuentaContableId}
                onChange={(e) => setCuentaContableId(e.target.value)}
                style={{
                  width: '100%',
                  padding: '0.45rem',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-color)',
                }}
              >
                {planCuentas.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.codigo} · {p.nombre}
                  </option>
                ))}
              </select>
            </div>

            {tipo === 'banco' && (
              <div>
                <label
                  htmlFor="cp-numero"
                  style={{
                    display: 'block',
                    fontSize: '0.8rem',
                    fontWeight: 600,
                    marginBottom: '0.2rem',
                  }}
                >
                  Número de cuenta (opcional)
                </label>
                <input
                  id="cp-numero"
                  type="text"
                  value={numeroCuenta}
                  onChange={(e) => setNumeroCuenta(e.target.value)}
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

            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <button
                type="submit"
                disabled={submitting}
                style={{
                  padding: '0.5rem 1rem',
                  borderRadius: 'var(--radius-sm)',
                  border: 'none',
                  background: 'var(--primary)',
                  color: '#ffffff',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {submitting ? 'Guardando...' : editingId ? 'Actualizar' : 'Agregar cuenta'}
              </button>
              {editingId && (
                <button
                  type="button"
                  onClick={resetForm}
                  style={{
                    padding: '0.5rem 0.9rem',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-color)',
                    background: '#ffffff',
                    cursor: 'pointer',
                  }}
                >
                  Cancelar
                </button>
              )}
            </div>
          </form>
        </section>
      )}

      <section
        aria-label="Listado de cuentas de pago"
        style={{
          background: '#ffffff',
          border: '1px solid var(--border-color)',
          borderRadius: 'var(--radius-md)',
          padding: '1.15rem',
          display: 'grid',
          gap: '0.75rem',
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
          <Landmark size={18} color="var(--primary)" /> Cuentas Configuradas ({cuentas.length})
        </h2>

        {loading ? (
          <p style={{ margin: 0, fontSize: '0.88rem', color: '#64748b' }}>Cargando cuentas...</p>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.84rem' }}>
              <thead>
                <tr
                  style={{ textAlign: 'left', borderBottom: '1px solid #e2e8f0', color: '#475569' }}
                >
                  <th style={{ padding: '0.5rem' }}>Nombre</th>
                  <th style={{ padding: '0.5rem' }}>Tipo</th>
                  <th style={{ padding: '0.5rem' }}>Moneda</th>
                  <th style={{ padding: '0.5rem' }}>Cuenta Contable</th>
                  <th style={{ padding: '0.5rem', textAlign: 'right' }}>Saldo USD</th>
                  <th style={{ padding: '0.5rem' }}>Estado</th>
                  <th style={{ padding: '0.5rem' }}>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {cuentas.map((c) => (
                  <tr key={c.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                    <td style={{ padding: '0.5rem', fontWeight: 600 }}>{c.nombre}</td>
                    <td style={{ padding: '0.5rem' }}>{c.tipo === 'banco' ? 'Banco' : 'Caja'}</td>
                    <td style={{ padding: '0.5rem' }}>{c.moneda}</td>
                    <td style={{ padding: '0.5rem', fontSize: '0.8rem', color: '#475569' }}>
                      {resolveCuentaContableLabel(c.cuenta_contable_id)}
                    </td>
                    <td
                      className="font-numeric"
                      style={{ padding: '0.5rem', textAlign: 'right', fontWeight: 600 }}
                    >
                      {formatUsd(c.saldo_actual_usd)}
                    </td>
                    <td style={{ padding: '0.5rem' }}>
                      <span
                        style={{
                          fontSize: '0.75rem',
                          fontWeight: 700,
                          padding: '0.15rem 0.5rem',
                          borderRadius: '999px',
                          background: c.activa ? '#ecfdf5' : '#f1f5f9',
                          color: c.activa ? '#047857' : '#64748b',
                        }}
                      >
                        {c.activa ? 'Activa' : 'Inactiva'}
                      </span>
                    </td>
                    <td style={{ padding: '0.5rem', display: 'flex', gap: '0.4rem' }}>
                      {canManage && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingId(c.id);
                              setNombre(c.nombre);
                              setTipo(c.tipo);
                              setMoneda(c.moneda);
                              setCuentaContableId(c.cuenta_contable_id);
                              setNumeroCuenta(c.numero_cuenta ?? '');
                            }}
                            style={{
                              padding: '0.28rem 0.55rem',
                              borderRadius: 'var(--radius-sm)',
                              border: '1px solid var(--border-color)',
                              background: '#ffffff',
                              fontSize: '0.78rem',
                              cursor: 'pointer',
                            }}
                          >
                            Editar
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleToggle(c)}
                            style={{
                              padding: '0.28rem 0.55rem',
                              borderRadius: 'var(--radius-sm)',
                              border: '1px solid var(--border-color)',
                              background: '#ffffff',
                              fontSize: '0.78rem',
                              cursor: 'pointer',
                            }}
                          >
                            {c.activa ? 'Desactivar' : 'Activar'}
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};

export default CuentasPagoPage;
