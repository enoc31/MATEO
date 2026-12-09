import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import type { Beneficiary } from '../../services/api';
import {
  SIN_PERMISO_CONDICION,
  condicionApi,
  condicionDe,
  condicionTexto,
  puedeGestionarCondicion,
  validarCondicion,
  type CambioCondicion,
  type NuevaCondicion,
} from '../../services/condicion';
import { CondicionBadge } from './CondicionBadge';
import { CondicionFields } from './CondicionFields';
import './Condicion.css';

interface CondicionPanelProps {
  persona: Beneficiary;
  /** Called after the Condición changed, with the new one. */
  onCambiada: (nueva: NuevaCondicion) => void;
}

type Historial =
  | { estado: 'cargando' }
  | { estado: 'error'; mensaje: string }
  | { estado: 'listo'; cambios: CambioCondicion[] };

const formatearFecha = (iso: string) =>
  new Date(iso).toLocaleDateString('es-VE', { day: '2-digit', month: 'short', year: 'numeric' });

/**
 * The Condición de membresía in the Persona's file. Everybody sees it; the
 * Administrador and the Secretario also change it and see its history.
 */
export function CondicionPanel({ persona, onCambiada }: CondicionPanelProps) {
  const { profile } = useAuth();
  const puedeGestionar = puedeGestionarCondicion(profile);
  const actual: NuevaCondicion = {
    condicion: condicionDe(persona),
    motivo: persona.motivo_inactividad ?? null,
  };

  const [borrador, setBorrador] = useState<NuevaCondicion>(actual);
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [historial, setHistorial] = useState<Historial>({ estado: 'cargando' });

  const { id, condicion, motivo_inactividad, created_at } = persona;
  const cargarHistorial = useCallback(async () => {
    setHistorial({ estado: 'cargando' });
    try {
      const cambios = await condicionApi.historial({
        id,
        condicion,
        motivo_inactividad,
        created_at,
      });
      setHistorial({ estado: 'listo', cambios });
    } catch (err) {
      setHistorial({
        estado: 'error',
        mensaje: err instanceof Error ? err.message : 'No se pudo cargar el historial.',
      });
    }
  }, [id, condicion, motivo_inactividad, created_at]);

  useEffect(() => {
    if (puedeGestionar) void cargarHistorial();
  }, [puedeGestionar, cargarHistorial]);

  const sinCambios = borrador.condicion === actual.condicion && borrador.motivo === actual.motivo;

  const guardar = async (e: React.FormEvent) => {
    e.preventDefault();
    setAviso(null);
    const rechazo = validarCondicion(borrador);
    if (rechazo) {
      setError(rechazo);
      return;
    }
    if (!profile) return;
    setError(null);
    setGuardando(true);
    try {
      await condicionApi.cambiar(persona.id, borrador, {
        nombre: profile.nombre_completo,
        roles: profile.roles,
      });
      setAviso(`Condición actualizada: ${condicionTexto(borrador.condicion, borrador.motivo)}.`);
      onCambiada(borrador);
      await cargarHistorial();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cambiar la Condición.');
    } finally {
      setGuardando(false);
    }
  };

  return (
    <section className="condicion-panel" aria-labelledby="condicion-panel-title">
      <div className="condicion-panel-head">
        <h3 id="condicion-panel-title">Condición de membresía</h3>
        <CondicionBadge condicion={actual.condicion} motivo={actual.motivo} />
      </div>

      {!puedeGestionar ? (
        <p className="condicion-note">{SIN_PERMISO_CONDICION}</p>
      ) : (
        <>
          <form className="condicion-form" onSubmit={(e) => void guardar(e)} noValidate>
            <CondicionFields
              idPrefix={`condicion-${persona.id}`}
              label="Nueva Condición"
              value={borrador}
              onChange={(value) => {
                setBorrador(value);
                setError(null);
              }}
              error={error}
              disabled={guardando}
            />
            <button type="submit" className="btn btn-primary" disabled={guardando || sinCambios}>
              {guardando ? 'Guardando…' : 'Guardar Condición'}
            </button>
            {aviso && (
              <p className="condicion-ok" role="status">
                {aviso}
              </p>
            )}
          </form>

          <div className="condicion-historial">
            <h4>Historial</h4>
            {historial.estado === 'cargando' && (
              <p className="condicion-note" role="status">
                Cargando el historial…
              </p>
            )}
            {historial.estado === 'error' && (
              <div className="condicion-error" role="alert">
                <p>{historial.mensaje}</p>
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => void cargarHistorial()}
                >
                  Reintentar
                </button>
              </div>
            )}
            {historial.estado === 'listo' && (
              <ol aria-label="Historial de la Condición">
                {historial.cambios.map((c) => (
                  <li key={c.id}>
                    <CondicionBadge condicion={c.condicion} motivo={c.motivo} />
                    <span>
                      desde el {formatearFecha(c.desde)} ·{' '}
                      {c.autorNombre ? `por ${c.autorNombre}` : 'registro inicial'}
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </>
      )}
    </section>
  );
}
