import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Settings, ShieldCheck, Tag, Users, Wallet } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import type {
  CombinacionFirmantes,
  EkklesiaV2Overview,
  ModoSegundaFirma,
  TerceroTipo,
} from '../../services/ekklesiaV2Types';
import { ekklesiaV2Api, type EkklesiaV2ActorContext } from '../../services/ekklesiaV2Api';
import { formatUsd } from '../../utils/formatters';

type ConfigTab = 'tipos' | 'partidas' | 'terceros' | 'firmas';

export const EkklesiaExpensesConfigPage: React.FC = () => {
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
  return <EkklesiaExpensesConfigContent navigate={navigate} actor={actor} />;
};

export const EkklesiaExpensesConfigContent: React.FC<{
  navigate: (path: string) => void;
  actor?: EkklesiaV2ActorContext;
}> = ({ navigate, actor }) => {
  const ongId = actor?.ongId || 'sim-ekklesia-ong';
  const currentPeriod = new Date().toISOString().slice(0, 7);

  const [tab, setTab] = useState<ConfigTab>('tipos');
  const [overview, setOverview] = useState<EkklesiaV2Overview | null>(null);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  // Tipo de gasto form
  const [newTipoNombre, setNewTipoNombre] = useState('');
  const [newTipoPartidaId, setNewTipoPartidaId] = useState('');

  // Presupuesto edit
  const [budgetEdits, setBudgetEdits] = useState<Record<string, string>>({});

  // Tercero form
  const [newTerceroNombre, setNewTerceroNombre] = useState('');
  const [newTerceroRif, setNewTerceroRif] = useState('');
  const [newTerceroTipo, setNewTerceroTipo] = useState<TerceroTipo>('proveedor');

  // Política de firmas
  const [combinacion, setCombinacion] = useState<CombinacionFirmantes>('admin_tesorero');
  const [modoFirma, setModoFirma] = useState<ModoSegundaFirma>('advertir');
  const [montoMinimo, setMontoMinimo] = useState('100');
  const [politicaActiva, setPoliticaActiva] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      const data = await ekklesiaV2Api.getOverview(ongId);
      setOverview(data);
      if (data.partidas.length > 0) {
        setNewTipoPartidaId((prev) => prev || data.partidas[0].id);
      }
      const map: Record<string, string> = {};
      for (const b of data.presupuestos) {
        map[b.partida_id] = String(b.monto_asignado);
      }
      setBudgetEdits(map);
      setCombinacion(data.politica_firmas.combinacion_firmantes);
      setModoFirma(data.politica_firmas.modo_segunda_firma);
      setMontoMinimo(String(data.politica_firmas.monto_minimo_usd));
      setPoliticaActiva(data.politica_firmas.activa);
    } catch (err) {
      setFeedback({
        msg: err instanceof Error ? err.message : 'Error cargando configuración.',
        type: 'error',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    setLoading(true);
    ekklesiaV2Api
      .getOverview(ongId)
      .then((data) => {
        if (!active) return;
        setOverview(data);
        if (data.partidas.length > 0) {
          setNewTipoPartidaId((prev) => prev || data.partidas[0].id);
        }
        const map: Record<string, string> = {};
        for (const b of data.presupuestos) {
          map[b.partida_id] = String(b.monto_asignado);
        }
        setBudgetEdits(map);
        setCombinacion(data.politica_firmas.combinacion_firmantes);
        setModoFirma(data.politica_firmas.modo_segunda_firma);
        setMontoMinimo(String(data.politica_firmas.monto_minimo_usd));
        setPoliticaActiva(data.politica_firmas.activa);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setFeedback({
          msg: err instanceof Error ? err.message : 'Error cargando configuración.',
          type: 'error',
        });
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [ongId]);

  const handleAddTipo = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await ekklesiaV2Api.upsertTipoGasto(ongId, {
        nombre: newTipoNombre,
        partida_id: newTipoPartidaId,
      });
      setNewTipoNombre('');
      setFeedback({ msg: 'Tipo de gasto guardado.', type: 'success' });
      await load();
    } catch (err) {
      setFeedback({
        msg: err instanceof Error ? err.message : 'Error guardando tipo de gasto.',
        type: 'error',
      });
    }
  };

  const handleSaveBudget = async (partidaId: string) => {
    try {
      await ekklesiaV2Api.upsertPresupuestoPartida(ongId, {
        partida_id: partidaId,
        tipo_periodo: 'mensual',
        periodo: currentPeriod,
        monto_asignado: Number(budgetEdits[partidaId] || 0),
      });
      setFeedback({ msg: 'Presupuesto de partida actualizado.', type: 'success' });
      await load();
    } catch (err) {
      setFeedback({
        msg: err instanceof Error ? err.message : 'Error actualizando presupuesto.',
        type: 'error',
      });
    }
  };

  const handleAddTercero = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await ekklesiaV2Api.upsertTercero(ongId, {
        tipo: newTerceroTipo,
        nombre: newTerceroNombre,
        rif_o_cedula: newTerceroRif || null,
      });
      setNewTerceroNombre('');
      setNewTerceroRif('');
      setFeedback({ msg: 'Proveedor / beneficiario registrado.', type: 'success' });
      await load();
    } catch (err) {
      setFeedback({
        msg: err instanceof Error ? err.message : 'Error guardando tercero.',
        type: 'error',
      });
    }
  };

  const handleSavePolitica = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await ekklesiaV2Api.upsertPoliticaFirmas(ongId, {
        combinacion_firmantes: combinacion,
        modo_segunda_firma: modoFirma,
        monto_minimo_usd: Number(montoMinimo || 0),
        activa: politicaActiva,
      });
      setFeedback({ msg: 'Política de firmas actualizada.', type: 'success' });
      await load();
    } catch (err) {
      setFeedback({
        msg: err instanceof Error ? err.message : 'Error guardando política de firmas.',
        type: 'error',
      });
    }
  };

  if (loading) {
    return <div style={{ padding: '2rem' }}>Cargando configuración de gastos...</div>;
  }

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
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.8rem', flexWrap: 'wrap' }}>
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
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          <ArrowLeft size={16} /> Volver a Gastos
        </button>
        <div>
          <h1 style={{ fontSize: '1.45rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Settings size={22} color="var(--primary)" /> Configuración de gastos
          </h1>
          <p style={{ fontSize: '0.85rem', color: '#64748b' }}>
            Catálogos operativos, techos presupuestarios por partida y política de doble firma.
          </p>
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

      <div
        role="tablist"
        aria-label="Secciones de configuración"
        style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}
      >
        {[
          { id: 'tipos' as const, label: 'Tipos de gasto', icon: Tag },
          { id: 'partidas' as const, label: 'Partidas de presupuesto', icon: Wallet },
          { id: 'terceros' as const, label: 'Proveedores y beneficiarios', icon: Users },
          { id: 'firmas' as const, label: 'Política de firmas', icon: ShieldCheck },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(item.id)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.4rem',
                padding: '0.55rem 0.95rem',
                borderRadius: 'var(--radius-sm)',
                border: active ? '1px solid var(--primary)' : '1px solid var(--border-color)',
                background: active ? 'var(--primary)' : '#ffffff',
                color: active ? '#ffffff' : 'var(--neutral-dark)',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              <Icon size={16} /> {item.label}
            </button>
          );
        })}
      </div>

      <div
        style={{
          background: '#ffffff',
          border: '1px solid var(--border-color)',
          borderRadius: 'var(--radius-md)',
          padding: '1.25rem',
          boxShadow: 'var(--shadow-sm)',
        }}
      >
        {tab === 'tipos' && (
          <div style={{ display: 'grid', gap: '1rem' }}>
            <form
              onSubmit={handleAddTipo}
              style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'end' }}
            >
              <div style={{ flex: '1 1 240px' }}>
                <label htmlFor="new-tipo-nombre" style={{ fontSize: '0.82rem', fontWeight: 600 }}>
                  Nombre del tipo de gasto
                </label>
                <input
                  id="new-tipo-nombre"
                  type="text"
                  required
                  value={newTipoNombre}
                  onChange={(e) => setNewTipoNombre(e.target.value)}
                  placeholder="Ej: Compra de biblias y literatura"
                  style={{
                    width: '100%',
                    padding: '0.5rem',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-color)',
                  }}
                />
              </div>
              <div style={{ flex: '1 1 220px' }}>
                <label htmlFor="new-tipo-partida" style={{ fontSize: '0.82rem', fontWeight: 600 }}>
                  Partida asociada
                </label>
                <select
                  id="new-tipo-partida"
                  value={newTipoPartidaId}
                  onChange={(e) => setNewTipoPartidaId(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '0.5rem',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-color)',
                  }}
                >
                  {(overview?.partidas ?? []).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.codigo} — {p.nombre}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="submit"
                style={{
                  padding: '0.55rem 1rem',
                  borderRadius: 'var(--radius-sm)',
                  border: 'none',
                  background: 'var(--primary)',
                  color: '#ffffff',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Agregar tipo
              </button>
            </form>

            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.86rem' }}>
              <thead>
                <tr
                  style={{
                    textAlign: 'left',
                    borderBottom: '1px solid var(--border-color)',
                    color: '#64748b',
                  }}
                >
                  <th style={{ padding: '0.5rem' }}>Código</th>
                  <th style={{ padding: '0.5rem' }}>Tipo de gasto</th>
                  <th style={{ padding: '0.5rem' }}>Partida</th>
                </tr>
              </thead>
              <tbody>
                {(overview?.tipos_gasto ?? []).map((t) => {
                  const p = overview?.partidas.find((item) => item.id === t.partida_id);
                  return (
                    <tr key={t.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                      <td style={{ padding: '0.5rem', fontWeight: 600 }}>{t.codigo || '—'}</td>
                      <td style={{ padding: '0.5rem' }}>{t.nombre}</td>
                      <td style={{ padding: '0.5rem', color: '#475569' }}>
                        {p ? `${p.codigo} ${p.nombre}` : t.partida_nombre}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'partidas' && (
          <div style={{ display: 'grid', gap: '0.9rem' }}>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: '0.75rem',
                padding: '0.75rem 1rem',
                borderRadius: 'var(--radius-md)',
                background: '#eef2ff',
                border: '1px solid #c7d2fe',
                fontSize: '0.84rem',
                color: '#3730a3',
              }}
            >
              <span>
                Para crear partidas, vincular cuentas contables (5.x), distribuir el año en 12
                meses, configurar reglas de sobregiro y registrar traspasos, usa el módulo dedicado
                de <strong>Presupuestos</strong>.
              </span>
              <button
                type="button"
                onClick={() => navigate('/app/presupuestos')}
                style={{
                  padding: '0.4rem 0.8rem',
                  borderRadius: 'var(--radius-sm)',
                  border: 'none',
                  background: '#4f46e5',
                  color: '#ffffff',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Ir a Presupuestos →
              </button>
            </div>
            <p style={{ fontSize: '0.85rem', color: '#64748b' }}>
              Período activo: <strong className="font-numeric">{currentPeriod}</strong>
            </p>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.86rem' }}>
              <thead>
                <tr
                  style={{
                    textAlign: 'left',
                    borderBottom: '1px solid var(--border-color)',
                    color: '#64748b',
                  }}
                >
                  <th style={{ padding: '0.5rem' }}>Partida</th>
                  <th style={{ padding: '0.5rem', textAlign: 'right' }}>Ejecutado</th>
                  <th style={{ padding: '0.5rem', textAlign: 'right' }}>Disponible</th>
                  <th style={{ padding: '0.5rem' }}>Asignado (USD)</th>
                  <th style={{ padding: '0.5rem' }}>Acción</th>
                </tr>
              </thead>
              <tbody>
                {(overview?.partidas ?? []).map((p) => {
                  const bud = overview?.presupuestos.find((b) => b.partida_id === p.id);
                  return (
                    <tr key={p.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                      <td style={{ padding: '0.5rem', fontWeight: 600 }}>
                        {p.codigo} — {p.nombre}
                      </td>
                      <td
                        className="font-numeric"
                        style={{ padding: '0.5rem', textAlign: 'right' }}
                      >
                        {formatUsd(bud?.monto_ejecutado ?? 0)}
                      </td>
                      <td
                        className="font-numeric"
                        style={{ padding: '0.5rem', textAlign: 'right' }}
                      >
                        {formatUsd(bud?.saldo_disponible ?? 0)}
                      </td>
                      <td style={{ padding: '0.5rem' }}>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          aria-label={`Asignado ${p.nombre}`}
                          className="font-numeric"
                          value={budgetEdits[p.id] ?? '0'}
                          onChange={(e) =>
                            setBudgetEdits((prev) => ({ ...prev, [p.id]: e.target.value }))
                          }
                          style={{
                            width: '120px',
                            padding: '0.35rem 0.5rem',
                            borderRadius: 'var(--radius-sm)',
                            border: '1px solid var(--border-color)',
                          }}
                        />
                      </td>
                      <td style={{ padding: '0.5rem' }}>
                        <button
                          type="button"
                          onClick={() => void handleSaveBudget(p.id)}
                          style={{
                            padding: '0.35rem 0.7rem',
                            borderRadius: 'var(--radius-sm)',
                            border: '1px solid var(--primary)',
                            background: '#ffffff',
                            color: 'var(--primary)',
                            fontWeight: 600,
                            cursor: 'pointer',
                          }}
                        >
                          Guardar monto
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'terceros' && (
          <div style={{ display: 'grid', gap: '1rem' }}>
            <form
              onSubmit={handleAddTercero}
              style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'end' }}
            >
              <div style={{ flex: '1 1 220px' }}>
                <label htmlFor="tercero-nombre" style={{ fontSize: '0.82rem', fontWeight: 600 }}>
                  Nombre / Razón social
                </label>
                <input
                  id="tercero-nombre"
                  type="text"
                  required
                  value={newTerceroNombre}
                  onChange={(e) => setNewTerceroNombre(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '0.5rem',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-color)',
                  }}
                />
              </div>
              <div style={{ flex: '0 1 160px' }}>
                <label htmlFor="tercero-rif" style={{ fontSize: '0.82rem', fontWeight: 600 }}>
                  RIF / Cédula
                </label>
                <input
                  id="tercero-rif"
                  type="text"
                  value={newTerceroRif}
                  onChange={(e) => setNewTerceroRif(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '0.5rem',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-color)',
                  }}
                />
              </div>
              <div style={{ flex: '0 1 160px' }}>
                <label htmlFor="tercero-tipo" style={{ fontSize: '0.82rem', fontWeight: 600 }}>
                  Tipo
                </label>
                <select
                  id="tercero-tipo"
                  value={newTerceroTipo}
                  onChange={(e) => setNewTerceroTipo(e.target.value as TerceroTipo)}
                  style={{
                    width: '100%',
                    padding: '0.5rem',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-color)',
                  }}
                >
                  <option value="proveedor">Proveedor</option>
                  <option value="beneficiario">Beneficiario</option>
                  <option value="miembro">Miembro</option>
                  <option value="otro">Otro</option>
                </select>
              </div>
              <button
                type="submit"
                style={{
                  padding: '0.55rem 1rem',
                  borderRadius: 'var(--radius-sm)',
                  border: 'none',
                  background: 'var(--primary)',
                  color: '#ffffff',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Agregar
              </button>
            </form>

            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.86rem' }}>
              <thead>
                <tr
                  style={{
                    textAlign: 'left',
                    borderBottom: '1px solid var(--border-color)',
                    color: '#64748b',
                  }}
                >
                  <th style={{ padding: '0.5rem' }}>Nombre</th>
                  <th style={{ padding: '0.5rem' }}>Tipo</th>
                  <th style={{ padding: '0.5rem' }}>RIF / Cédula</th>
                </tr>
              </thead>
              <tbody>
                {(overview?.terceros ?? []).map((t) => (
                  <tr key={t.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                    <td style={{ padding: '0.5rem', fontWeight: 600 }}>{t.nombre}</td>
                    <td style={{ padding: '0.5rem', textTransform: 'capitalize' }}>{t.tipo}</td>
                    <td className="font-numeric" style={{ padding: '0.5rem' }}>
                      {t.rif_o_cedula || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'firmas' && (
          <form
            onSubmit={handleSavePolitica}
            style={{ display: 'grid', gap: '1rem', maxWidth: '520px' }}
          >
            <div>
              <label
                htmlFor="combinacion-firmantes"
                style={{
                  display: 'block',
                  fontSize: '0.85rem',
                  fontWeight: 600,
                  marginBottom: '0.35rem',
                }}
              >
                Combinación de firmantes autorizados
              </label>
              <select
                id="combinacion-firmantes"
                value={combinacion}
                onChange={(e) => setCombinacion(e.target.value as CombinacionFirmantes)}
                style={{
                  width: '100%',
                  padding: '0.55rem',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-color)',
                }}
              >
                <option value="admin_tesorero">Administrador + Tesorero</option>
                <option value="admin_pastor">Administrador + Pastor</option>
                <option value="tesorero_pastor">Tesorero + Pastor</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="modo-segunda-firma"
                style={{
                  display: 'block',
                  fontSize: '0.85rem',
                  fontWeight: 600,
                  marginBottom: '0.35rem',
                }}
              >
                Modo de segunda firma
              </label>
              <select
                id="modo-segunda-firma"
                value={modoFirma}
                onChange={(e) => setModoFirma(e.target.value as ModoSegundaFirma)}
                style={{
                  width: '100%',
                  padding: '0.55rem',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-color)',
                }}
              >
                <option value="exigir">Exigir (bloquea pago hasta completar 2 firmas)</option>
                <option value="advertir">
                  Advertir (permite emitir/pagar con badge de alerta)
                </option>
              </select>
            </div>

            <div>
              <label
                htmlFor="monto-minimo-firma"
                style={{
                  display: 'block',
                  fontSize: '0.85rem',
                  fontWeight: 600,
                  marginBottom: '0.35rem',
                }}
              >
                Monto mínimo para requerir segunda firma (USD)
              </label>
              <input
                id="monto-minimo-firma"
                type="number"
                step="0.01"
                min="0"
                className="font-numeric"
                value={montoMinimo}
                onChange={(e) => setMontoMinimo(e.target.value)}
                style={{
                  width: '100%',
                  padding: '0.55rem',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-color)',
                }}
              />
            </div>

            <label
              style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 600 }}
            >
              <input
                type="checkbox"
                checked={politicaActiva}
                onChange={(e) => setPoliticaActiva(e.target.checked)}
              />
              Política de doble firma activa
            </label>

            <div>
              <button
                type="submit"
                style={{
                  padding: '0.6rem 1.2rem',
                  borderRadius: 'var(--radius-sm)',
                  border: 'none',
                  background: 'var(--primary)',
                  color: '#ffffff',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Guardar política de firmas
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
