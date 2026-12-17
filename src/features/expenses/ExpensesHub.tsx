import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Edit3,
  FileCheck2,
  PenTool,
  Plus,
  RefreshCw,
  Settings,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import {
  type EkklesiaV2Overview,
  type OrdenPagoEkklesia,
  type SolicitudGastoEkklesia,
  type SolicitudGastoEstado,
} from '../../services/ekklesiaV2Types';
import { ekklesiaV2Api, type EkklesiaV2ActorContext } from '../../services/ekklesiaV2Api';
import {
  EKKLESIA_EXPENSE_MANAGE_ROLES,
  EKKLESIA_FINANCE_VIEW_ROLES,
  hasAnyRole,
  hasRole,
  isMinistryLeaderOnly,
  rolesOrDefault,
} from '../../utils/rolePermissions';
import { formatDateForFrontEnd, formatUsd } from '../../utils/formatters';
import { ExpensesTrendCharts } from './ExpensesTrendCharts';

type HubTab = 'gastos_op' | 'solicitudes' | 'pendientes_firma';

const SOLICITUD_ESTADO_LABEL: Record<
  SolicitudGastoEstado,
  { label: string; bg: string; color: string }
> = {
  solicitada: { label: 'Solicitada', bg: '#eff6ff', color: '#1d4ed8' },
  pendiente_firmas: { label: 'Pendiente firmas', bg: '#fffbeb', color: '#b45309' },
  con_op_emitida: { label: 'Con OP emitida', bg: '#ecfeff', color: '#0e7490' },
  pagada: { label: 'Pagada', bg: '#ecfdf5', color: '#047857' },
  rechazada: { label: 'Rechazada', bg: '#fef2f2', color: '#b91c1c' },
};

export const ExpensesHub: React.FC = () => {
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

  return <ExpensesHubContent navigate={navigate} actor={actor} />;
};

export const ExpensesHubContent: React.FC<{
  navigate: (path: string) => void;
  actor?: EkklesiaV2ActorContext;
}> = ({ navigate, actor }) => {
  const actorRoles = rolesOrDefault(actor?.roles, 'tesorero');
  const actorOngId = actor?.ongId;
  const actorUserId = actor?.userId;
  // The Líder's own view, unless another role of the Usuario sees the whole hub.
  const isLeader = isMinistryLeaderOnly(actorRoles, EKKLESIA_FINANCE_VIEW_ROLES);
  const canManage = hasAnyRole(actorRoles, EKKLESIA_EXPENSE_MANAGE_ROLES);
  const canSign = canManage || hasRole(actorRoles, 'pastor');
  // A Líder who also sees the whole hub still registers solicitudes from it.
  const canRequest = !canManage && hasRole(actorRoles, 'lider_ministerio');

  const [tab, setTab] = useState<HubTab>('gastos_op');
  const [overview, setOverview] = useState<EkklesiaV2Overview | null>(null);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  // Inline edit non-accounting dialog
  const [editingOp, setEditingOp] = useState<OrdenPagoEkklesia | null>(null);
  const [editDesc, setEditDesc] = useState('');
  const [editNumDoc, setEditNumDoc] = useState('');
  const [editAdjuntoUrl, setEditAdjuntoUrl] = useState('');

  // Reject solicitud dialog
  const [rejectingSol, setRejectingSol] = useState<SolicitudGastoEkklesia | null>(null);
  const [rejectMotivo, setRejectMotivo] = useState('');

  const showMsg = useCallback((msg: string, type: 'success' | 'error' = 'success') => {
    setFeedback({ msg, type });
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await ekklesiaV2Api.getOverview(actorOngId);
      setOverview(data);
    } catch (err) {
      showMsg(err instanceof Error ? err.message : 'Error cargando gastos.', 'error');
    } finally {
      setLoading(false);
    }
  }, [actorOngId, showMsg]);

  useEffect(() => {
    void load();
  }, [load]);

  const ownSolicitudes = useMemo(() => {
    const list = overview?.solicitudes ?? [];
    if (!actorUserId) return list;
    return list.filter((s) => !s.solicitante_id || s.solicitante_id === actorUserId);
  }, [overview?.solicitudes, actorUserId]);

  const solicitudesPorAtender = useMemo(
    () => (overview?.solicitudes ?? []).filter((s) => s.estado === 'solicitada'),
    [overview?.solicitudes],
  );

  const opsPendientesFirma = useMemo(
    () =>
      (overview?.ordenes_pago ?? []).filter(
        (op) =>
          op.estado !== 'anulada' &&
          (op.estado === 'pendiente_firmas' ||
            op.sin_segunda_firma ||
            op.firmas_completadas < op.firmas_requeridas),
      ),
    [overview?.ordenes_pago],
  );

  const handleSign = async (op: OrdenPagoEkklesia) => {
    try {
      await ekklesiaV2Api.signExpense(
        {
          gasto_id: op.gasto_id,
          orden_pago_id: op.id,
          observacion: 'Firma autorizada desde Gastos',
        },
        actor,
      );
      showMsg(`Firma registrada en ${op.numero_op}.`);
      await load();
    } catch (err) {
      showMsg(err instanceof Error ? err.message : 'No se pudo firmar.', 'error');
    }
  };

  const handleEmitOp = async (sol: SolicitudGastoEkklesia) => {
    try {
      const res = await ekklesiaV2Api.emitOpFromRequest(
        sol.id,
        {
          autorizar_sobregiro: Boolean(sol.en_sobregiro),
          justificacion_sobregiro: sol.en_sobregiro ? 'Autorizado en emisión de OP' : null,
          pagar_ahora: false,
          cuenta_pago_id: null,
          referencia_pago: null,
        },
        actor,
      );
      showMsg(`Orden de Pago ${res.orden_pago.numero_op} emitida.`);
      await load();
    } catch (err) {
      showMsg(err instanceof Error ? err.message : 'No se pudo emitir la OP.', 'error');
    }
  };

  const handleConfirmReject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectingSol) return;
    try {
      await ekklesiaV2Api.rejectRequest(rejectingSol.id, { motivo: rejectMotivo }, actor);
      setRejectingSol(null);
      setRejectMotivo('');
      showMsg('Solicitud rechazada.');
      await load();
    } catch (err) {
      showMsg(err instanceof Error ? err.message : 'No se pudo rechazar.', 'error');
    }
  };

  const openEditNonAccounting = (op: OrdenPagoEkklesia) => {
    setEditingOp(op);
    setEditDesc(op.descripcion);
    setEditNumDoc(op.documento.numero_documento);
    setEditAdjuntoUrl(op.documento.adjunto_url);
  };

  const handleSaveNonAccounting = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingOp) return;
    try {
      await ekklesiaV2Api.editNonAccounting(
        {
          gasto_id: editingOp.gasto_id,
          descripcion: editDesc,
          tercero_id: editingOp.tercero_id,
          tercero_nombre: editingOp.tercero_nombre,
          documento: {
            ...editingOp.documento,
            numero_documento: editNumDoc,
            adjunto_url: editAdjuntoUrl,
          },
        },
        actor,
      );
      setEditingOp(null);
      showMsg('Soporte y descripción actualizados sin alterar la contabilidad.');
      await load();
    } catch (err) {
      showMsg(err instanceof Error ? err.message : 'Error editando datos.', 'error');
    }
  };

  if (loading) {
    return <div style={{ padding: '2rem' }}>Cargando módulo de gastos...</div>;
  }

  // Vista exclusiva para lider_ministerio
  if (isLeader) {
    return (
      <div
        style={{
          padding: '1.5rem',
          maxWidth: '1040px',
          margin: '0 auto',
          display: 'grid',
          gap: '1.25rem',
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '0.75rem',
          }}
        >
          <div>
            <h1 style={{ fontSize: '1.5rem' }}>Mis solicitudes de gasto</h1>
            <p style={{ fontSize: '0.88rem', color: '#64748b' }}>
              Seguimiento del estado de tus solicitudes enviadas a tesorería.
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigate('/app/registrar-gasto')}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.45rem',
              padding: '0.6rem 1.1rem',
              borderRadius: 'var(--radius-sm)',
              border: 'none',
              background: 'var(--primary)',
              color: '#ffffff',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            <Plus size={16} /> Registrar solicitud
          </button>
        </div>

        <div
          style={{
            background: '#ffffff',
            border: '1px solid var(--border-color)',
            borderRadius: 'var(--radius-md)',
            padding: '1rem',
            boxShadow: 'var(--shadow-sm)',
          }}
        >
          {ownSolicitudes.length === 0 ? (
            <p style={{ color: '#64748b', textAlign: 'center', padding: '1.5rem 0' }}>
              Aún no has enviado solicitudes de gasto.
            </p>
          ) : (
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.88rem' }}>
              <thead>
                <tr
                  style={{
                    textAlign: 'left',
                    borderBottom: '1px solid var(--border-color)',
                    color: '#64748b',
                  }}
                >
                  <th style={{ padding: '0.55rem' }}>Fecha</th>
                  <th style={{ padding: '0.55rem' }}>Descripción</th>
                  <th style={{ padding: '0.55rem', textAlign: 'right' }}>Monto</th>
                  <th style={{ padding: '0.55rem' }}>Estado</th>
                  <th style={{ padding: '0.55rem' }}>OP</th>
                </tr>
              </thead>
              <tbody>
                {ownSolicitudes.map((sol) => {
                  const st = SOLICITUD_ESTADO_LABEL[sol.estado];
                  return (
                    <tr key={sol.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                      <td style={{ padding: '0.55rem' }}>
                        {formatDateForFrontEnd(sol.fecha_gasto)}
                      </td>
                      <td style={{ padding: '0.55rem', fontWeight: 500 }}>{sol.descripcion}</td>
                      <td
                        className="font-numeric"
                        style={{ padding: '0.55rem', textAlign: 'right', fontWeight: 600 }}
                      >
                        {formatUsd(sol.monto_usd)}
                      </td>
                      <td style={{ padding: '0.55rem' }}>
                        <span
                          style={{
                            background: st.bg,
                            color: st.color,
                            padding: '0.2rem 0.6rem',
                            borderRadius: '999px',
                            fontSize: '0.78rem',
                            fontWeight: 700,
                          }}
                        >
                          {st.label}
                        </span>
                      </td>
                      <td className="font-numeric" style={{ padding: '0.55rem' }}>
                        {sol.orden_pago_codigo || '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      style={{
        padding: '1.5rem',
        maxWidth: '1220px',
        margin: '0 auto',
        display: 'grid',
        gap: '1.25rem',
      }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '0.75rem',
        }}
      >
        <div>
          <h1 style={{ fontSize: '1.5rem' }}>Gastos y Órdenes de Pago</h1>
          <p style={{ fontSize: '0.88rem', color: '#64748b' }}>
            Gestión de órdenes de pago, solicitudes de ministerios y firmas autorizadas.
          </p>
        </div>

        <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => void load()}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.35rem',
              padding: '0.55rem 0.9rem',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--border-color)',
              background: '#ffffff',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <RefreshCw size={15} /> Actualizar
          </button>

          {canManage && (
            <>
              <button
                type="button"
                onClick={() => navigate('/app/configuracion-gastos')}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                  padding: '0.55rem 0.95rem',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-color)',
                  background: '#ffffff',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                <Settings size={16} /> Configuración
              </button>

              <button
                type="button"
                onClick={() => navigate('/app/registrar-gasto')}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                  padding: '0.55rem 1.1rem',
                  borderRadius: 'var(--radius-sm)',
                  border: 'none',
                  background: 'var(--primary)',
                  color: '#ffffff',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                <Plus size={16} /> Registrar gasto
              </button>
            </>
          )}

          {canRequest && (
            <button
              type="button"
              onClick={() => navigate('/app/registrar-gasto')}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.4rem',
                padding: '0.55rem 1.1rem',
                borderRadius: 'var(--radius-sm)',
                border: 'none',
                background: 'var(--primary)',
                color: '#ffffff',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              <Plus size={16} /> Registrar solicitud
            </button>
          )}
        </div>
      </div>

      {feedback && (
        <div
          role="status"
          style={{
            padding: '0.8rem 1rem',
            borderRadius: 'var(--radius-sm)',
            background: feedback.type === 'success' ? '#ecfdf5' : '#fef2f2',
            border: `1px solid ${feedback.type === 'success' ? '#a7f3d0' : '#fecaca'}`,
            color: feedback.type === 'success' ? '#065f46' : '#991b1b',
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            fontWeight: 600,
          }}
        >
          <CheckCircle2 size={17} /> {feedback.msg}
        </div>
      )}

      <div role="tablist" style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'gastos_op'}
          onClick={() => setTab('gastos_op')}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.4rem',
            padding: '0.55rem 0.95rem',
            borderRadius: 'var(--radius-sm)',
            border:
              tab === 'gastos_op' ? '1px solid var(--primary)' : '1px solid var(--border-color)',
            background: tab === 'gastos_op' ? 'var(--primary)' : '#ffffff',
            color: tab === 'gastos_op' ? '#ffffff' : 'var(--neutral-dark)',
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          <FileCheck2 size={16} /> Gastos y OP ({overview?.ordenes_pago.length ?? 0})
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={tab === 'solicitudes'}
          onClick={() => setTab('solicitudes')}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.4rem',
            padding: '0.55rem 0.95rem',
            borderRadius: 'var(--radius-sm)',
            border:
              tab === 'solicitudes' ? '1px solid var(--primary)' : '1px solid var(--border-color)',
            background: tab === 'solicitudes' ? 'var(--primary)' : '#ffffff',
            color: tab === 'solicitudes' ? '#ffffff' : 'var(--neutral-dark)',
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          <ClipboardList size={16} /> Solicitudes por atender ({solicitudesPorAtender.length})
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={tab === 'pendientes_firma'}
          onClick={() => setTab('pendientes_firma')}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.4rem',
            padding: '0.55rem 0.95rem',
            borderRadius: 'var(--radius-sm)',
            border:
              tab === 'pendientes_firma'
                ? '1px solid var(--primary)'
                : '1px solid var(--border-color)',
            background: tab === 'pendientes_firma' ? 'var(--primary)' : '#ffffff',
            color: tab === 'pendientes_firma' ? '#ffffff' : 'var(--neutral-dark)',
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          <PenTool size={16} /> Pendientes de firma ({opsPendientesFirma.length})
        </button>
      </div>

      {tab === 'gastos_op' && overview && <ExpensesTrendCharts overview={overview} />}

      <div
        style={{
          background: '#ffffff',
          border: '1px solid var(--border-color)',
          borderRadius: 'var(--radius-md)',
          padding: '1rem',
          boxShadow: 'var(--shadow-sm)',
          overflowX: 'auto',
        }}
      >
        {tab === 'gastos_op' && (
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.86rem' }}>
            <thead>
              <tr
                style={{
                  textAlign: 'left',
                  borderBottom: '1px solid var(--border-color)',
                  color: '#64748b',
                }}
              >
                <th style={{ padding: '0.55rem' }}>N° OP</th>
                <th style={{ padding: '0.55rem' }}>Fecha</th>
                <th style={{ padding: '0.55rem' }}>Descripción / Proveedor</th>
                <th style={{ padding: '0.55rem', textAlign: 'right' }}>Monto</th>
                <th style={{ padding: '0.55rem', textAlign: 'right' }}>Saldo pendiente</th>
                <th style={{ padding: '0.55rem' }}>Estado / Alertas</th>
                <th style={{ padding: '0.55rem' }}>Acciones</th>
              </tr>
            </thead>
            <tbody>
              {(overview?.ordenes_pago ?? []).length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    style={{ textAlign: 'center', padding: '1.5rem', color: '#64748b' }}
                  >
                    No hay órdenes de pago registradas aún.
                  </td>
                </tr>
              ) : (
                (overview?.ordenes_pago ?? []).map((op) => (
                  <tr key={op.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                    <td className="font-numeric" style={{ padding: '0.55rem', fontWeight: 700 }}>
                      {op.numero_op}
                    </td>
                    <td style={{ padding: '0.55rem' }}>
                      {formatDateForFrontEnd(op.fecha_emision)}
                    </td>
                    <td style={{ padding: '0.55rem' }}>
                      <div style={{ fontWeight: 600 }}>{op.descripcion}</div>
                      {op.tercero_nombre && (
                        <div style={{ fontSize: '0.78rem', color: '#64748b' }}>
                          {op.tercero_nombre}
                        </div>
                      )}
                    </td>
                    <td
                      className="font-numeric"
                      style={{ padding: '0.55rem', textAlign: 'right', fontWeight: 600 }}
                    >
                      {formatUsd(op.monto_usd)}
                    </td>
                    <td
                      className="font-numeric"
                      style={{ padding: '0.55rem', textAlign: 'right', fontWeight: 600 }}
                    >
                      {formatUsd(op.saldo_pendiente_usd)}
                    </td>
                    <td style={{ padding: '0.55rem' }}>
                      <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                        <span
                          style={{
                            background: '#f1f5f9',
                            color: '#0f172a',
                            padding: '0.15rem 0.5rem',
                            borderRadius: '999px',
                            fontSize: '0.75rem',
                            fontWeight: 700,
                            textTransform: 'capitalize',
                          }}
                        >
                          {op.estado.replace('_', ' ')}
                        </span>
                        {op.sin_segunda_firma && (
                          <span
                            style={{
                              background: '#fffbeb',
                              color: '#b45309',
                              padding: '0.15rem 0.5rem',
                              borderRadius: '999px',
                              fontSize: '0.75rem',
                              fontWeight: 700,
                            }}
                          >
                            Sin segunda firma
                          </span>
                        )}
                        {op.en_sobregiro && (
                          <span
                            style={{
                              background: '#fef2f2',
                              color: '#b91c1c',
                              padding: '0.15rem 0.5rem',
                              borderRadius: '999px',
                              fontSize: '0.75rem',
                              fontWeight: 700,
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '0.2rem',
                            }}
                          >
                            <AlertTriangle size={12} /> En sobregiro
                          </span>
                        )}
                      </div>
                    </td>
                    <td style={{ padding: '0.55rem' }}>
                      <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                        {canSign &&
                          op.estado !== 'anulada' &&
                          op.firmas_completadas < op.firmas_requeridas && (
                            <button
                              type="button"
                              onClick={() => void handleSign(op)}
                              style={{
                                padding: '0.3rem 0.55rem',
                                borderRadius: 'var(--radius-sm)',
                                border: '1px solid var(--primary)',
                                background: '#ffffff',
                                color: 'var(--primary)',
                                fontSize: '0.78rem',
                                fontWeight: 600,
                                cursor: 'pointer',
                              }}
                            >
                              Firmar
                            </button>
                          )}
                        {canManage && op.estado !== 'anulada' && (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                navigate(`/app/registrar-gasto?corregir=${op.gasto_id}`)
                              }
                              style={{
                                padding: '0.3rem 0.55rem',
                                borderRadius: 'var(--radius-sm)',
                                border: '1px solid var(--border-color)',
                                background: '#ffffff',
                                fontSize: '0.78rem',
                                fontWeight: 600,
                                cursor: 'pointer',
                              }}
                            >
                              Corregir
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditNonAccounting(op)}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '0.25rem',
                                padding: '0.3rem 0.55rem',
                                borderRadius: 'var(--radius-sm)',
                                border: '1px solid var(--border-color)',
                                background: '#ffffff',
                                fontSize: '0.78rem',
                                fontWeight: 600,
                                cursor: 'pointer',
                              }}
                            >
                              <Edit3 size={12} /> Editar soporte/descripción
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        )}

        {tab === 'solicitudes' && (
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.86rem' }}>
            <thead>
              <tr
                style={{
                  textAlign: 'left',
                  borderBottom: '1px solid var(--border-color)',
                  color: '#64748b',
                }}
              >
                <th style={{ padding: '0.55rem' }}>Fecha</th>
                <th style={{ padding: '0.55rem' }}>Ministerio</th>
                <th style={{ padding: '0.55rem' }}>Descripción</th>
                <th style={{ padding: '0.55rem', textAlign: 'right' }}>Monto</th>
                <th style={{ padding: '0.55rem' }}>Acciones</th>
              </tr>
            </thead>
            <tbody>
              {solicitudesPorAtender.length === 0 ? (
                <tr>
                  <td
                    colSpan={5}
                    style={{ textAlign: 'center', padding: '1.5rem', color: '#64748b' }}
                  >
                    No hay solicitudes pendientes por atender.
                  </td>
                </tr>
              ) : (
                solicitudesPorAtender.map((sol) => (
                  <tr key={sol.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                    <td style={{ padding: '0.55rem' }}>{formatDateForFrontEnd(sol.fecha_gasto)}</td>
                    <td style={{ padding: '0.55rem' }}>{sol.ministerio_o_fondo}</td>
                    <td style={{ padding: '0.55rem', fontWeight: 600 }}>{sol.descripcion}</td>
                    <td
                      className="font-numeric"
                      style={{ padding: '0.55rem', textAlign: 'right', fontWeight: 600 }}
                    >
                      {formatUsd(sol.monto_usd)}
                    </td>
                    <td style={{ padding: '0.55rem', display: 'flex', gap: '0.4rem' }}>
                      {canManage && (
                        <>
                          <button
                            type="button"
                            onClick={() => void handleEmitOp(sol)}
                            style={{
                              padding: '0.35rem 0.7rem',
                              borderRadius: 'var(--radius-sm)',
                              border: 'none',
                              background: 'var(--primary)',
                              color: '#ffffff',
                              fontWeight: 600,
                              fontSize: '0.8rem',
                              cursor: 'pointer',
                            }}
                          >
                            Emitir OP
                          </button>
                          <button
                            type="button"
                            onClick={() => setRejectingSol(sol)}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '0.25rem',
                              padding: '0.35rem 0.7rem',
                              borderRadius: 'var(--radius-sm)',
                              border: '1px solid #fecaca',
                              background: '#fef2f2',
                              color: '#b91c1c',
                              fontWeight: 600,
                              fontSize: '0.8rem',
                              cursor: 'pointer',
                            }}
                          >
                            <XCircle size={13} /> Rechazar
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        )}

        {tab === 'pendientes_firma' && (
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.86rem' }}>
            <thead>
              <tr
                style={{
                  textAlign: 'left',
                  borderBottom: '1px solid var(--border-color)',
                  color: '#64748b',
                }}
              >
                <th style={{ padding: '0.55rem' }}>N° OP</th>
                <th style={{ padding: '0.55rem' }}>Descripción</th>
                <th style={{ padding: '0.55rem', textAlign: 'right' }}>Monto</th>
                <th style={{ padding: '0.55rem' }}>Firmas</th>
                <th style={{ padding: '0.55rem' }}>Acción</th>
              </tr>
            </thead>
            <tbody>
              {opsPendientesFirma.length === 0 ? (
                <tr>
                  <td
                    colSpan={5}
                    style={{ textAlign: 'center', padding: '1.5rem', color: '#64748b' }}
                  >
                    No hay órdenes pendientes de firma.
                  </td>
                </tr>
              ) : (
                opsPendientesFirma.map((op) => (
                  <tr key={op.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                    <td className="font-numeric" style={{ padding: '0.55rem', fontWeight: 700 }}>
                      {op.numero_op}
                    </td>
                    <td style={{ padding: '0.55rem' }}>{op.descripcion}</td>
                    <td
                      className="font-numeric"
                      style={{ padding: '0.55rem', textAlign: 'right', fontWeight: 600 }}
                    >
                      {formatUsd(op.monto_usd)}
                    </td>
                    <td className="font-numeric" style={{ padding: '0.55rem' }}>
                      {op.firmas_completadas} / {op.firmas_requeridas}
                    </td>
                    <td style={{ padding: '0.55rem' }}>
                      {canSign && (
                        <button
                          type="button"
                          onClick={() => void handleSign(op)}
                          style={{
                            padding: '0.35rem 0.75rem',
                            borderRadius: 'var(--radius-sm)',
                            border: 'none',
                            background: 'var(--primary)',
                            color: '#ffffff',
                            fontWeight: 600,
                            fontSize: '0.8rem',
                            cursor: 'pointer',
                          }}
                        >
                          Firmar
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        )}
      </div>

      {/* Modal edición no contable */}
      {editingOp && (
        <div
          role="dialog"
          aria-label="Editar soporte y descripción"
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.45)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '1rem',
            zIndex: 50,
          }}
        >
          <form
            onSubmit={handleSaveNonAccounting}
            style={{
              background: '#ffffff',
              borderRadius: 'var(--radius-md)',
              padding: '1.25rem',
              width: '100%',
              maxWidth: '460px',
              display: 'grid',
              gap: '0.85rem',
            }}
          >
            <h2 style={{ fontSize: '1.15rem' }}>
              Editar soporte / descripción ({editingOp.numero_op})
            </h2>
            <div>
              <label htmlFor="edit-desc" style={{ fontSize: '0.82rem', fontWeight: 600 }}>
                Descripción
              </label>
              <input
                id="edit-desc"
                type="text"
                required
                value={editDesc}
                onChange={(e) => setEditDesc(e.target.value)}
                style={{
                  width: '100%',
                  padding: '0.5rem',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-color)',
                }}
              />
            </div>
            <div>
              <label htmlFor="edit-num-doc" style={{ fontSize: '0.82rem', fontWeight: 600 }}>
                Número de documento
              </label>
              <input
                id="edit-num-doc"
                type="text"
                required
                value={editNumDoc}
                onChange={(e) => setEditNumDoc(e.target.value)}
                style={{
                  width: '100%',
                  padding: '0.5rem',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-color)',
                }}
              />
            </div>
            <div>
              <label htmlFor="edit-adjunto" style={{ fontSize: '0.82rem', fontWeight: 600 }}>
                URL adjunto
              </label>
              <input
                id="edit-adjunto"
                type="text"
                required
                value={editAdjuntoUrl}
                onChange={(e) => setEditAdjuntoUrl(e.target.value)}
                style={{
                  width: '100%',
                  padding: '0.5rem',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-color)',
                }}
              />
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
              <button
                type="button"
                onClick={() => setEditingOp(null)}
                style={{ padding: '0.45rem 0.9rem' }}
              >
                Cancelar
              </button>
              <button
                type="submit"
                style={{
                  padding: '0.45rem 0.9rem',
                  background: 'var(--primary)',
                  color: '#ffffff',
                  border: 'none',
                  borderRadius: 'var(--radius-sm)',
                  fontWeight: 600,
                }}
              >
                Guardar cambios
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal rechazo solicitud */}
      {rejectingSol && (
        <div
          role="dialog"
          aria-label="Rechazar solicitud"
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.45)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '1rem',
            zIndex: 50,
          }}
        >
          <form
            onSubmit={handleConfirmReject}
            style={{
              background: '#ffffff',
              borderRadius: 'var(--radius-md)',
              padding: '1.25rem',
              width: '100%',
              maxWidth: '420px',
              display: 'grid',
              gap: '0.85rem',
            }}
          >
            <h2 style={{ fontSize: '1.1rem' }}>Rechazar solicitud</h2>
            <input
              type="text"
              required
              value={rejectMotivo}
              onChange={(e) => setRejectMotivo(e.target.value)}
              placeholder="Motivo del rechazo..."
              style={{
                width: '100%',
                padding: '0.5rem',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-color)',
              }}
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
              <button type="button" onClick={() => setRejectingSol(null)}>
                Cancelar
              </button>
              <button
                type="submit"
                style={{
                  padding: '0.45rem 0.9rem',
                  background: 'var(--danger)',
                  color: '#ffffff',
                  border: 'none',
                  borderRadius: 'var(--radius-sm)',
                  fontWeight: 600,
                }}
              >
                Confirmar rechazo
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
