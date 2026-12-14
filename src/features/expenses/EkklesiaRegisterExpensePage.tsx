import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileText,
  Plus,
  Upload,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import {
  calculatePartidaBudgetImpact,
  computeV2AmountUsd,
  type EkklesiaMoneda,
  type EkklesiaV2Overview,
  type TipoDocumentoSoporte,
} from '../../services/ekklesiaV2Types';
import { ekklesiaV2Api, type EkklesiaV2ActorContext } from '../../services/ekklesiaV2Api';
import {
  EKKLESIA_EXPENSE_MANAGE_ROLES,
  hasAnyRole,
  isMinistryLeaderOnly,
  rolesOrDefault,
} from '../../utils/rolePermissions';
import { formatUsd, formatVes } from '../../utils/formatters';
import { getPartidaHierarchyLabel, isImputableBudgetNode } from '../../utils/budgetSummaryPdf';

interface CorrectionLocationState {
  corregirGastoId?: string;
}

export const EkklesiaRegisterExpensePage: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const { profile, activeOng } = useAuth();

  const actor: EkklesiaV2ActorContext = useMemo(
    () => ({
      userId: profile?.id ?? null,
      roles: profile?.roles ?? ['tesorero'],
      ongId: activeOng?.id ?? profile?.ong_id ?? null,
    }),
    [profile?.id, profile?.roles, profile?.ong_id, activeOng?.id],
  );

  const state = (location.state as CorrectionLocationState | null) ?? null;
  const corregirGastoId = searchParams.get('corregir') || state?.corregirGastoId || null;

  return (
    <EkklesiaRegisterExpenseContent
      navigate={navigate}
      actor={actor}
      corregirGastoId={corregirGastoId}
    />
  );
};

export const EkklesiaRegisterExpenseContent: React.FC<{
  navigate: (path: string) => void;
  actor?: EkklesiaV2ActorContext;
  corregirGastoId?: string | null;
  search?: string;
}> = ({ navigate, actor, corregirGastoId: corregirGastoIdProp = null, search }) => {
  const corregirGastoId = useMemo(
    () => corregirGastoIdProp || (search ? new URLSearchParams(search).get('corregir') : null),
    [corregirGastoIdProp, search],
  );
  const actorRoles = rolesOrDefault(actor?.roles, 'tesorero');
  const actorOngId = actor?.ongId;
  const isLeader = isMinistryLeaderOnly(actorRoles);
  const canPayNow = hasAnyRole(actorRoles, EKKLESIA_EXPENSE_MANAGE_ROLES);

  const today = new Date().toISOString().slice(0, 10);

  const [overview, setOverview] = useState<EkklesiaV2Overview | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [tipoGastoId, setTipoGastoId] = useState('');
  const [partidaId, setPartidaId] = useState('');
  const [terceroId, setTerceroId] = useState('');
  const [terceroSearch, setTerceroSearch] = useState('');
  const [showQuickTercero, setShowQuickTercero] = useState(false);
  const [quickTerceroNombre, setQuickTerceroNombre] = useState('');
  const [quickTerceroRif, setQuickTerceroRif] = useState('');
  const [quickTerceroTipo, setQuickTerceroTipo] = useState<'proveedor' | 'beneficiario'>(
    'proveedor',
  );

  const [ministerioFondo, setMinisterioFondo] = useState('General');
  const [descripcion, setDescripcion] = useState('');
  const [moneda, setMoneda] = useState<EkklesiaMoneda>('USD');
  const [montoStr, setMontoStr] = useState('');
  const [tasaBcvStr, setTasaBcvStr] = useState('52.5');
  const [fechaGasto, setFechaGasto] = useState(today);

  const [tipoDoc, setTipoDoc] = useState<TipoDocumentoSoporte>('factura');
  const [numDoc, setNumDoc] = useState('');
  const [fechaDoc, setFechaDoc] = useState(today);
  const [adjuntoUrl, setAdjuntoUrl] = useState('');
  const [nombreArchivo, setNombreArchivo] = useState<string | null>(null);

  const [pagarAhora, setPagarAhora] = useState(false);
  const [cuentaPagoId, setCuentaPagoId] = useState('');
  const [referenciaPago, setReferenciaPago] = useState('');
  const [autorizarSobregiro, setAutorizarSobregiro] = useState(false);
  const [justificacionSobregiro, setJustificacionSobregiro] = useState('');
  const [motivoCorreccion, setMotivoCorreccion] = useState('');
  const [showAsiento, setShowAsiento] = useState(false);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const data = await ekklesiaV2Api.getOverview(actorOngId);
      setOverview(data);
      setTasaBcvStr(String(data.tasa_bcv_actual || 52.5));

      if (corregirGastoId) {
        const target = data.ordenes_pago.find((o) => o.gasto_id === corregirGastoId);
        if (target) {
          setTipoGastoId(target.tipo_gasto_id);
          setPartidaId(target.partida_id);
          setTerceroId(target.tercero_id || '');
          setTerceroSearch(target.tercero_nombre || '');
          setDescripcion(target.descripcion);
          setMoneda(target.moneda_original);
          setMontoStr(String(target.monto_original));
          if (target.tasa_bcv) setTasaBcvStr(String(target.tasa_bcv));
          setFechaGasto(target.fecha_emision || today);
          setTipoDoc(target.documento.tipo_documento);
          setNumDoc(target.documento.numero_documento);
          setFechaDoc(target.documento.fecha_documento);
          setAdjuntoUrl(target.documento.adjunto_url);
          setNombreArchivo(target.documento.nombre_archivo ?? null);
          return;
        }
      }

      if (data.tipos_gasto.length > 0) {
        setTipoGastoId(data.tipos_gasto[0].id);
        setPartidaId(data.tipos_gasto[0].partida_id);
      }
      if (data.cuentas_pago.length > 0) {
        setCuentaPagoId(data.cuentas_pago[0].id);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error cargando catálogos de gasto.');
    } finally {
      setLoading(false);
    }
  }, [actorOngId, corregirGastoId, today]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const handleTipoGastoChange = (newTipoId: string) => {
    setTipoGastoId(newTipoId);
    const found = overview?.tipos_gasto.find((t) => t.id === newTipoId);
    if (found) {
      setPartidaId(found.partida_id);
    }
  };

  const filteredTerceros = useMemo(() => {
    const list = overview?.terceros ?? [];
    const q = terceroSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (t) =>
        t.nombre.toLowerCase().includes(q) ||
        (t.rif_o_cedula && t.rif_o_cedula.toLowerCase().includes(q)),
    );
  }, [overview?.terceros, terceroSearch]);

  const montoUsd = useMemo(() => {
    const num = Number(montoStr);
    const rate = Number(tasaBcvStr);
    if (!Number.isFinite(num) || num <= 0) return 0;
    try {
      return computeV2AmountUsd(moneda, num, moneda === 'VES' ? rate : null);
    } catch {
      return 0;
    }
  }, [moneda, montoStr, tasaBcvStr]);

  const selectedPresupuesto = useMemo(
    () => overview?.presupuestos.find((b) => b.partida_id === partidaId) ?? null,
    [overview?.presupuestos, partidaId],
  );

  const budgetImpact = useMemo(
    () => calculatePartidaBudgetImpact(selectedPresupuesto, montoUsd),
    [selectedPresupuesto, montoUsd],
  );

  const selectedPartida = overview?.partidas.find((p) => p.id === partidaId);
  const selectedCuentaPago = overview?.cuentas_pago.find((c) => c.id === cuentaPagoId);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setNombreArchivo(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setAdjuntoUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleQuickCreateTercero = async () => {
    if (!quickTerceroNombre.trim()) {
      setErrorMsg('Escribe el nombre del proveedor o beneficiario.');
      return;
    }
    try {
      const ongId = actor?.ongId || 'sim-ekklesia-ong';
      const created = await ekklesiaV2Api.upsertTercero(ongId, {
        tipo: quickTerceroTipo,
        nombre: quickTerceroNombre.trim(),
        rif_o_cedula: quickTerceroRif.trim() || null,
      });
      setOverview((prev) => (prev ? { ...prev, terceros: [created, ...prev.terceros] } : prev));
      setTerceroId(created.id);
      setTerceroSearch(created.nombre);
      setQuickTerceroNombre('');
      setQuickTerceroRif('');
      setShowQuickTercero(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo crear el proveedor.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (budgetImpact.enSobregiro && canPayNow && !isLeader && !autorizarSobregiro) {
      setErrorMsg(
        'La partida quedará en sobregiro. Marca la autorización e indica la justificación.',
      );
      return;
    }

    setSubmitting(true);
    try {
      const selectedTercero = overview?.terceros.find((t) => t.id === terceroId);
      const docPayload = {
        tipo_documento: tipoDoc,
        numero_documento: numDoc.trim(),
        fecha_documento: fechaDoc,
        adjunto_url: adjuntoUrl.trim(),
        nombre_archivo: nombreArchivo,
      };
      const montoOriginal = Number(montoStr);
      const tasaBcv = moneda === 'VES' ? Number(tasaBcvStr) : null;

      if (isLeader) {
        const res = await ekklesiaV2Api.submitLeaderRequest(
          {
            tipo_gasto_id: tipoGastoId,
            partida_id: partidaId,
            tercero_id: terceroId || null,
            tercero_nombre: selectedTercero?.nombre ?? (terceroSearch.trim() || null),
            ministerio_o_fondo: ministerioFondo.trim() || 'General',
            descripcion: descripcion.trim(),
            moneda_original: moneda,
            monto_original: montoOriginal,
            tasa_bcv: tasaBcv,
            fecha_gasto: fechaGasto,
            documento: docPayload,
          },
          actor,
        );
        setSuccessMsg(`Solicitud ${res.solicitud.codigo || ''} enviada para revisión.`);
      } else if (corregirGastoId) {
        const res = await ekklesiaV2Api.correctExpense(
          {
            gasto_id: corregirGastoId,
            motivo_correccion: motivoCorreccion.trim(),
            nuevo_gasto: {
              tipo_gasto_id: tipoGastoId,
              partida_id: partidaId,
              tercero_id: terceroId || null,
              tercero_nombre: selectedTercero?.nombre ?? (terceroSearch.trim() || null),
              descripcion: descripcion.trim(),
              moneda_original: moneda,
              monto_original: montoOriginal,
              tasa_bcv: tasaBcv,
              fecha_gasto: fechaGasto,
              documento: docPayload,
              pagar_ahora: pagarAhora,
              cuenta_pago_id: pagarAhora ? cuentaPagoId : null,
              referencia_pago: pagarAhora ? referenciaPago.trim() : null,
              autorizar_sobregiro: autorizarSobregiro,
              justificacion_sobregiro: autorizarSobregiro ? justificacionSobregiro.trim() : null,
            },
          },
          actor,
        );
        setSuccessMsg(`Gasto corregido. Nueva orden emitida: ${res.nueva_orden_pago.numero_op}.`);
      } else {
        const res = await ekklesiaV2Api.registerDirectExpense(
          {
            tipo_gasto_id: tipoGastoId,
            partida_id: partidaId,
            tercero_id: terceroId || null,
            tercero_nombre: selectedTercero?.nombre ?? (terceroSearch.trim() || null),
            descripcion: descripcion.trim(),
            moneda_original: moneda,
            monto_original: montoOriginal,
            tasa_bcv: tasaBcv,
            fecha_gasto: fechaGasto,
            documento: docPayload,
            pagar_ahora: pagarAhora,
            cuenta_pago_id: pagarAhora ? cuentaPagoId : null,
            referencia_pago: pagarAhora ? referenciaPago.trim() : null,
            autorizar_sobregiro: autorizarSobregiro,
            justificacion_sobregiro: autorizarSobregiro ? justificacionSobregiro.trim() : null,
          },
          actor,
        );
        setSuccessMsg(
          `Orden de Pago ${res.orden_pago.numero_op} registrada correctamente${res.pago ? ' y pagada' : ''}.`,
        );
      }

      setTimeout(() => navigate('/app/expenses'), 800);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo completar el registro.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div style={{ padding: '2rem', maxWidth: '880px', margin: '0 auto' }}>
        <p>Cargando formulario de gastos...</p>
      </div>
    );
  }

  return (
    <div
      style={{
        padding: '1.5rem',
        maxWidth: '920px',
        margin: '0 auto',
        display: 'grid',
        gap: '1.25rem',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '0.75rem',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          <button
            type="button"
            onClick={() => navigate('/app/expenses')}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.4rem',
              padding: '0.45rem 0.85rem',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--border-color)',
              background: '#ffffff',
              cursor: 'pointer',
              fontWeight: 600,
            }}
          >
            <ArrowLeft size={16} /> Volver a Gastos
          </button>
          <div>
            <h1 style={{ fontSize: '1.45rem' }}>
              {corregirGastoId
                ? 'Corregir gasto (contra-asiento)'
                : isLeader
                  ? 'Registrar solicitud de gasto'
                  : 'Registrar gasto'}
            </h1>
            <p style={{ fontSize: '0.85rem', color: '#64748b' }}>
              Flujo simplificado con imputación automática a partida y documento soporte
              obligatorio.
            </p>
          </div>
        </div>
      </div>

      {errorMsg && (
        <div
          role="alert"
          style={{
            padding: '0.85rem 1rem',
            borderRadius: 'var(--radius-sm)',
            background: '#fef2f2',
            border: '1px solid #fecaca',
            color: '#991b1b',
            fontWeight: 500,
          }}
        >
          {errorMsg}
        </div>
      )}

      {successMsg && (
        <div
          role="status"
          style={{
            padding: '0.85rem 1rem',
            borderRadius: 'var(--radius-sm)',
            background: '#ecfdf5',
            border: '1px solid #a7f3d0',
            color: '#065f46',
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            fontWeight: 600,
          }}
        >
          <CheckCircle2 size={18} /> {successMsg}
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        style={{
          background: '#ffffff',
          border: '1px solid var(--border-color)',
          borderRadius: 'var(--radius-md)',
          padding: '1.5rem',
          boxShadow: 'var(--shadow-sm)',
          display: 'grid',
          gap: '1.25rem',
        }}
      >
        {corregirGastoId && (
          <div
            style={{
              background: '#fffbeb',
              border: '1px solid #fde68a',
              padding: '0.9rem',
              borderRadius: 'var(--radius-sm)',
            }}
          >
            <label
              htmlFor="motivo-correccion"
              style={{
                display: 'block',
                fontWeight: 600,
                fontSize: '0.88rem',
                marginBottom: '0.35rem',
              }}
            >
              Motivo de la corrección *
            </label>
            <input
              id="motivo-correccion"
              type="text"
              required
              value={motivoCorreccion}
              onChange={(e) => setMotivoCorreccion(e.target.value)}
              placeholder="Ej: Error en monto de factura o partida asignada"
              style={{
                width: '100%',
                padding: '0.55rem 0.75rem',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-color)',
              }}
            />
          </div>
        )}

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
            gap: '1rem',
          }}
        >
          <div>
            <label
              htmlFor="tipo-gasto"
              style={{
                display: 'block',
                fontWeight: 600,
                fontSize: '0.88rem',
                marginBottom: '0.35rem',
              }}
            >
              Tipo de gasto *
            </label>
            <select
              id="tipo-gasto"
              value={tipoGastoId}
              onChange={(e) => handleTipoGastoChange(e.target.value)}
              style={{
                width: '100%',
                padding: '0.55rem 0.75rem',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-color)',
              }}
            >
              {(overview?.tipos_gasto ?? []).map((t) => (
                <option key={t.id} value={t.id}>
                  {t.nombre}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="partida-gasto"
              style={{
                display: 'block',
                fontWeight: 600,
                fontSize: '0.88rem',
                marginBottom: '0.35rem',
              }}
            >
              Partida presupuestaria *
            </label>
            <select
              id="partida-gasto"
              value={partidaId}
              onChange={(e) => setPartidaId(e.target.value)}
              style={{
                width: '100%',
                padding: '0.55rem 0.75rem',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-color)',
              }}
            >
              {(() => {
                const all = (overview?.partidas ?? []).filter((p) => p.activa);
                const byId = new Map(all.map((p) => [p.id, p]));
                return all
                  .filter((p) => isImputableBudgetNode(p, all))
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {getPartidaHierarchyLabel(p, byId)}
                    </option>
                  ));
              })()}
            </select>
          </div>
        </div>

        {/* Proveedor / Beneficiario con búsqueda y creación rápida inline */}
        <div style={{ display: 'grid', gap: '0.5rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <label htmlFor="tercero-search" style={{ fontWeight: 600, fontSize: '0.88rem' }}>
              Proveedor o beneficiario
            </label>
            <button
              type="button"
              onClick={() => setShowQuickTercero((prev) => !prev)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.3rem',
                background: 'none',
                border: 'none',
                color: 'var(--primary)',
                fontWeight: 600,
                fontSize: '0.83rem',
                cursor: 'pointer',
              }}
            >
              <Plus size={14} /> Nuevo proveedor/beneficiario
            </button>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
            <input
              id="tercero-search"
              type="text"
              value={terceroSearch}
              onChange={(e) => setTerceroSearch(e.target.value)}
              placeholder="Buscar por nombre o RIF/Cédula..."
              style={{
                width: '100%',
                padding: '0.55rem 0.75rem',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-color)',
              }}
            />
            <select
              aria-label="Seleccionar proveedor o beneficiario"
              value={terceroId}
              onChange={(e) => {
                setTerceroId(e.target.value);
                const found = overview?.terceros.find((t) => t.id === e.target.value);
                if (found) setTerceroSearch(found.nombre);
              }}
              style={{
                width: '100%',
                padding: '0.55rem 0.75rem',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-color)',
              }}
            >
              <option value="">-- Sin proveedor específico --</option>
              {filteredTerceros.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.nombre} {t.rif_o_cedula ? `(${t.rif_o_cedula})` : ''}
                </option>
              ))}
            </select>
          </div>

          {showQuickTercero && (
            <div
              data-testid="quick-tercero-panel"
              style={{
                background: '#f8fafc',
                border: '1px solid var(--border-color)',
                borderRadius: 'var(--radius-sm)',
                padding: '0.85rem',
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
                gap: '0.6rem',
                alignItems: 'end',
              }}
            >
              <div>
                <label
                  htmlFor="quick-tercero-nombre"
                  style={{ fontSize: '0.78rem', fontWeight: 600 }}
                >
                  Nombre *
                </label>
                <input
                  id="quick-tercero-nombre"
                  type="text"
                  value={quickTerceroNombre}
                  onChange={(e) => setQuickTerceroNombre(e.target.value)}
                  placeholder="Ej: Ferretería El Sol"
                  style={{
                    width: '100%',
                    padding: '0.45rem',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-color)',
                  }}
                />
              </div>
              <div>
                <label htmlFor="quick-tercero-rif" style={{ fontSize: '0.78rem', fontWeight: 600 }}>
                  RIF / Cédula
                </label>
                <input
                  id="quick-tercero-rif"
                  type="text"
                  value={quickTerceroRif}
                  onChange={(e) => setQuickTerceroRif(e.target.value)}
                  placeholder="J-12345678-0"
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
                  htmlFor="quick-tercero-tipo"
                  style={{ fontSize: '0.78rem', fontWeight: 600 }}
                >
                  Tipo
                </label>
                <select
                  id="quick-tercero-tipo"
                  value={quickTerceroTipo}
                  onChange={(e) =>
                    setQuickTerceroTipo(e.target.value as 'proveedor' | 'beneficiario')
                  }
                  style={{
                    width: '100%',
                    padding: '0.45rem',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-color)',
                  }}
                >
                  <option value="proveedor">Proveedor</option>
                  <option value="beneficiario">Beneficiario</option>
                </select>
              </div>
              <button
                type="button"
                onClick={handleQuickCreateTercero}
                style={{
                  padding: '0.5rem 0.85rem',
                  borderRadius: 'var(--radius-sm)',
                  border: 'none',
                  background: 'var(--primary)',
                  color: '#ffffff',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Guardar proveedor
              </button>
            </div>
          )}
        </div>

        {isLeader && (
          <div>
            <label
              htmlFor="ministerio-fondo"
              style={{
                display: 'block',
                fontWeight: 600,
                fontSize: '0.88rem',
                marginBottom: '0.35rem',
              }}
            >
              Ministerio o fondo solicitante *
            </label>
            <input
              id="ministerio-fondo"
              type="text"
              required
              value={ministerioFondo}
              onChange={(e) => setMinisterioFondo(e.target.value)}
              style={{
                width: '100%',
                padding: '0.55rem 0.75rem',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-color)',
              }}
            />
          </div>
        )}

        <div>
          <label
            htmlFor="descripcion-gasto"
            style={{
              display: 'block',
              fontWeight: 600,
              fontSize: '0.88rem',
              marginBottom: '0.35rem',
            }}
          >
            Descripción del gasto *
          </label>
          <input
            id="descripcion-gasto"
            type="text"
            required
            value={descripcion}
            onChange={(e) => setDescripcion(e.target.value)}
            placeholder="Ej: Compra de insumos de limpieza para el templo"
            style={{
              width: '100%',
              padding: '0.55rem 0.75rem',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--border-color)',
            }}
          />
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
            gap: '0.85rem',
          }}
        >
          <div>
            <label
              htmlFor="monto-gasto"
              style={{
                display: 'block',
                fontWeight: 600,
                fontSize: '0.88rem',
                marginBottom: '0.35rem',
              }}
            >
              Monto *
            </label>
            <input
              id="monto-gasto"
              type="number"
              step="0.01"
              min="0.01"
              required
              value={montoStr}
              onChange={(e) => setMontoStr(e.target.value)}
              placeholder="0.00"
              className="font-numeric"
              style={{
                width: '100%',
                padding: '0.55rem 0.75rem',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-color)',
              }}
            />
          </div>

          <div>
            <label
              htmlFor="moneda-gasto"
              style={{
                display: 'block',
                fontWeight: 600,
                fontSize: '0.88rem',
                marginBottom: '0.35rem',
              }}
            >
              Moneda *
            </label>
            <select
              id="moneda-gasto"
              value={moneda}
              onChange={(e) => setMoneda(e.target.value as EkklesiaMoneda)}
              style={{
                width: '100%',
                padding: '0.55rem 0.75rem',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-color)',
              }}
            >
              <option value="USD">USD ($)</option>
              <option value="VES">VES (Bs.)</option>
            </select>
          </div>

          <div>
            <label
              htmlFor="tasa-bcv"
              style={{
                display: 'block',
                fontWeight: 600,
                fontSize: '0.88rem',
                marginBottom: '0.35rem',
              }}
            >
              Tasa BCV {moneda === 'VES' ? '*' : '(ref.)'}
            </label>
            <input
              id="tasa-bcv"
              type="number"
              step="0.01"
              min="0.01"
              value={tasaBcvStr}
              onChange={(e) => setTasaBcvStr(e.target.value)}
              className="font-numeric"
              style={{
                width: '100%',
                padding: '0.55rem 0.75rem',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-color)',
              }}
            />
          </div>

          <div>
            <label
              htmlFor="fecha-gasto"
              style={{
                display: 'block',
                fontWeight: 600,
                fontSize: '0.88rem',
                marginBottom: '0.35rem',
              }}
            >
              Fecha *
            </label>
            <input
              id="fecha-gasto"
              type="date"
              required
              value={fechaGasto}
              onChange={(e) => setFechaGasto(e.target.value)}
              style={{
                width: '100%',
                padding: '0.55rem 0.75rem',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-color)',
              }}
            />
          </div>
        </div>

        {/* Impacto en saldo de partida */}
        <div
          data-testid="partida-balance-preview"
          style={{
            background: budgetImpact.enSobregiro ? '#fef2f2' : '#f8fafc',
            border: `1px solid ${budgetImpact.enSobregiro ? '#fecaca' : 'var(--border-color)'}`,
            borderRadius: 'var(--radius-sm)',
            padding: '0.9rem 1rem',
            display: 'grid',
            gap: '0.5rem',
          }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '0.5rem',
              fontSize: '0.86rem',
            }}
          >
            <span>
              <strong>Partida:</strong> {selectedPartida?.codigo} {selectedPartida?.nombre}
            </span>
            <span className="font-numeric">
              Equivalente: <strong>{formatUsd(montoUsd)}</strong> (
              {formatVes(montoUsd * (Number(tasaBcvStr) || 1))})
            </span>
          </div>
          <div style={{ display: 'flex', gap: '1.5rem', flexWrap: 'wrap', fontSize: '0.85rem' }}>
            <span className="font-numeric">
              Disponible antes: <strong>{formatUsd(budgetImpact.disponibleAntes)}</strong>
            </span>
            <span
              className="font-numeric"
              style={{ color: budgetImpact.enSobregiro ? '#b91c1c' : '#047857', fontWeight: 700 }}
            >
              Disponible después: {formatUsd(budgetImpact.disponibleDespues)}
            </span>
          </div>

          {budgetImpact.enSobregiro && (
            <div style={{ display: 'grid', gap: '0.5rem', marginTop: '0.35rem' }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                  color: '#b91c1c',
                  fontWeight: 600,
                  fontSize: '0.85rem',
                }}
              >
                <AlertTriangle size={16} /> Alerta de sobregiro por{' '}
                {formatUsd(budgetImpact.montoSobregiro)}
              </div>
              {canPayNow && !isLeader && (
                <>
                  <label
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.45rem',
                      fontSize: '0.84rem',
                      fontWeight: 600,
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={autorizarSobregiro}
                      onChange={(e) => setAutorizarSobregiro(e.target.checked)}
                    />
                    Autorizar sobregiro presupuestario
                  </label>
                  <input
                    type="text"
                    value={justificacionSobregiro}
                    onChange={(e) => setJustificacionSobregiro(e.target.value)}
                    placeholder="Justificación obligatoria del sobregiro..."
                    style={{
                      width: '100%',
                      padding: '0.5rem 0.7rem',
                      borderRadius: 'var(--radius-sm)',
                      border: '1px solid #fca5a5',
                    }}
                  />
                </>
              )}
            </div>
          )}
        </div>

        {/* Documento soporte obligatorio */}
        <fieldset
          style={{
            border: '1px solid var(--border-color)',
            borderRadius: 'var(--radius-sm)',
            padding: '1rem',
            display: 'grid',
            gap: '0.75rem',
          }}
        >
          <legend
            style={{
              fontWeight: 700,
              fontSize: '0.9rem',
              padding: '0 0.4rem',
              display: 'flex',
              alignItems: 'center',
              gap: '0.35rem',
            }}
          >
            <FileText size={16} /> Documento soporte obligatorio
          </legend>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
              gap: '0.75rem',
            }}
          >
            <div>
              <label htmlFor="tipo-doc" style={{ fontSize: '0.82rem', fontWeight: 600 }}>
                Tipo *
              </label>
              <select
                id="tipo-doc"
                value={tipoDoc}
                onChange={(e) => setTipoDoc(e.target.value as TipoDocumentoSoporte)}
                style={{
                  width: '100%',
                  padding: '0.5rem',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-color)',
                }}
              >
                <option value="factura">Factura</option>
                <option value="recibo">Recibo</option>
                <option value="nota_entrega">Nota de entrega</option>
              </select>
            </div>
            <div>
              <label htmlFor="num-doc" style={{ fontSize: '0.82rem', fontWeight: 600 }}>
                Número de documento *
              </label>
              <input
                id="num-doc"
                type="text"
                required
                value={numDoc}
                onChange={(e) => setNumDoc(e.target.value)}
                placeholder="FAC-000123"
                style={{
                  width: '100%',
                  padding: '0.5rem',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-color)',
                }}
              />
            </div>
            <div>
              <label htmlFor="fecha-doc" style={{ fontSize: '0.82rem', fontWeight: 600 }}>
                Fecha documento *
              </label>
              <input
                id="fecha-doc"
                type="date"
                required
                value={fechaDoc}
                onChange={(e) => setFechaDoc(e.target.value)}
                style={{
                  width: '100%',
                  padding: '0.5rem',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-color)',
                }}
              />
            </div>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr auto',
              gap: '0.75rem',
              alignItems: 'end',
            }}
          >
            <div>
              <label htmlFor="adjunto-url" style={{ fontSize: '0.82rem', fontWeight: 600 }}>
                URL o archivo adjunto *
              </label>
              <input
                id="adjunto-url"
                type="text"
                required
                value={adjuntoUrl}
                onChange={(e) => setAdjuntoUrl(e.target.value)}
                placeholder="https://... o sube una foto/PDF"
                style={{
                  width: '100%',
                  padding: '0.5rem',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-color)',
                }}
              />
            </div>
            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.4rem',
                padding: '0.55rem 0.9rem',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-color)',
                background: '#f8fafc',
                cursor: 'pointer',
                fontWeight: 600,
                fontSize: '0.82rem',
              }}
            >
              <Upload size={15} /> {nombreArchivo ? nombreArchivo : 'Subir archivo'}
              <input
                type="file"
                accept="image/*,application/pdf"
                onChange={handleFileChange}
                style={{ display: 'none' }}
              />
            </label>
          </div>
        </fieldset>

        {/* Pagar ahora (solo Admin / Tesorero) */}
        {canPayNow && !isLeader && (
          <div
            style={{
              border: '1px solid var(--border-color)',
              borderRadius: 'var(--radius-sm)',
              padding: '1rem',
              display: 'grid',
              gap: '0.75rem',
            }}
          >
            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.5rem',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              <input
                type="checkbox"
                checked={pagarAhora}
                onChange={(e) => setPagarAhora(e.target.checked)}
              />
              Pagar ahora (desembolso inmediato desde banco o caja)
            </label>

            {pagarAhora && (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                  gap: '0.75rem',
                }}
              >
                <div>
                  <label htmlFor="cuenta-pago" style={{ fontSize: '0.82rem', fontWeight: 600 }}>
                    Cuenta de pago (bancos y cajas) *
                  </label>
                  <select
                    id="cuenta-pago"
                    value={cuentaPagoId}
                    onChange={(e) => setCuentaPagoId(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '0.5rem',
                      borderRadius: 'var(--radius-sm)',
                      border: '1px solid var(--border-color)',
                    }}
                  >
                    {(overview?.cuentas_pago ?? []).map((c) => (
                      <option key={c.id} value={c.id}>
                        [{c.tipo === 'banco' ? 'Banco' : 'Caja'}] {c.nombre} ({c.moneda})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="referencia-pago" style={{ fontSize: '0.82rem', fontWeight: 600 }}>
                    {selectedCuentaPago?.tipo === 'caja'
                      ? 'Comprobante de caja *'
                      : 'Referencia bancaria *'}
                  </label>
                  <input
                    id="referencia-pago"
                    type="text"
                    required={pagarAhora}
                    value={referenciaPago}
                    onChange={(e) => setReferenciaPago(e.target.value)}
                    placeholder={
                      selectedCuentaPago?.tipo === 'caja' ? 'COMP-CAJA-001' : 'TRF-998877'
                    }
                    style={{
                      width: '100%',
                      padding: '0.5rem',
                      borderRadius: 'var(--radius-sm)',
                      border: '1px solid var(--border-color)',
                    }}
                  />
                </div>
              </div>
            )}
          </div>
        )}

        {/* Enlace colapsable discreto: Ver asiento contable */}
        <div>
          <button
            type="button"
            onClick={() => setShowAsiento((prev) => !prev)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.35rem',
              background: 'none',
              border: 'none',
              color: '#64748b',
              fontSize: '0.82rem',
              cursor: 'pointer',
              textDecoration: 'underline',
            }}
          >
            {showAsiento ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            Ver asiento contable
          </button>

          {showAsiento && (
            <div
              data-testid="asiento-contable-preview"
              style={{
                marginTop: '0.5rem',
                padding: '0.75rem',
                background: '#f8fafc',
                border: '1px solid var(--border-color)',
                borderRadius: 'var(--radius-sm)',
                fontSize: '0.82rem',
              }}
            >
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--border-color)' }}>
                    <th style={{ padding: '0.3rem 0' }}>Cuenta</th>
                    <th style={{ padding: '0.3rem 0', textAlign: 'right' }}>Debe</th>
                    <th style={{ padding: '0.3rem 0', textAlign: 'right' }}>Haber</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td style={{ padding: '0.3rem 0' }}>
                      {selectedPartida?.codigo} {selectedPartida?.nombre || 'Gasto operativo'}
                    </td>
                    <td className="font-numeric" style={{ textAlign: 'right' }}>
                      {formatUsd(montoUsd)}
                    </td>
                    <td className="font-numeric" style={{ textAlign: 'right' }}>
                      {formatUsd(0)}
                    </td>
                  </tr>
                  <tr>
                    <td style={{ padding: '0.3rem 0' }}>
                      {pagarAhora && selectedCuentaPago
                        ? selectedCuentaPago.nombre
                        : 'Cuentas por Pagar / OP Emitidas'}
                    </td>
                    <td className="font-numeric" style={{ textAlign: 'right' }}>
                      {formatUsd(0)}
                    </td>
                    <td className="font-numeric" style={{ textAlign: 'right' }}>
                      {formatUsd(montoUsd)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem' }}>
          <button
            type="button"
            onClick={() => navigate('/app/expenses')}
            style={{
              padding: '0.65rem 1.1rem',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--border-color)',
              background: '#ffffff',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={submitting}
            style={{
              padding: '0.65rem 1.35rem',
              borderRadius: 'var(--radius-sm)',
              border: 'none',
              background: 'var(--primary)',
              color: '#ffffff',
              fontWeight: 700,
              cursor: submitting ? 'not-allowed' : 'pointer',
            }}
          >
            {submitting
              ? 'Guardando...'
              : corregirGastoId
                ? 'Confirmar corrección'
                : isLeader
                  ? 'Enviar solicitud'
                  : pagarAhora
                    ? 'Registrar y pagar'
                    : 'Registrar orden de pago'}
          </button>
        </div>
      </form>
    </div>
  );
};
