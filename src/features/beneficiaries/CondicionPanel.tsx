import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import {
  SIN_PERMISO_CONDICION,
  condicionApi,
  condicionDe,
  condicionTexto,
  puedeGestionarCondicion,
  validarCondicion,
  type CambioCondicion,
  type NuevaCondicion,
  type PersonaCondicion,
} from '../../services/condicion';
import { iglesiaDe } from '../../services/organizacion';
import { CondicionBadge } from './CondicionBadge';
import { CondicionFields } from './CondicionFields';
import {
  cargosTerminados,
  useCargosQueTerminan,
  type CargosQueTerminan,
} from './useCargosQueTerminan';
import './Condicion.css';

/** What happens with the Condición chosen in the panel. */
export type EdicionCondicion = 'sin_cambios' | 'sin_guardar' | 'guardando';

interface CondicionPanelProps {
  persona: PersonaCondicion;
  /** Called after the Condición changed, with the new one. */
  onCambiada: (nueva: NuevaCondicion) => void;
  /** Told each time it changes; without changes again when the panel closes. */
  onEdicion?: (edicion: EdicionCondicion) => void;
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
export function CondicionPanel({ persona, onCambiada, onEdicion }: CondicionPanelProps) {
  const { profile, activeOng } = useAuth();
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
  const edicion = guardando ? 'guardando' : sinCambios ? 'sin_cambios' : 'sin_guardar';
  useEffect(() => {
    onEdicion?.(edicion);
    return () => onEdicion?.('sin_cambios');
  }, [edicion, onEdicion]);

  // Saving Inactivo ends the Persona's Cargos today (#96), so the form says which first.
  const pasaAInactivo =
    puedeGestionar && borrador.condicion === 'inactivo' && actual.condicion !== 'inactivo';
  const lectura = useCargosQueTerminan(iglesiaDe(activeOng), persona.id, pasaAInactivo);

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
      setAviso(
        `Condición actualizada: ${condicionTexto(borrador.condicion, borrador.motivo)}.` +
          cargosTerminados(lectura),
      );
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
            {/* Always there, so a screen reader hears the Cargos when they are read. */}
            <div className="condicion-aviso-vivo" aria-live="polite">
              {lectura && <AvisoDeCargos lectura={lectura} />}
            </div>
            <button
              type="submit"
              className="btn btn-primary"
              // The Cargos that end are said before saving, so it waits for them.
              disabled={guardando || sinCambios || lectura?.estado === 'cargando'}
            >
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

/** Before a Persona becomes Inactiva: the Cargos that end today when it is saved. */
function AvisoDeCargos({ lectura }: { lectura: CargosQueTerminan }) {
  switch (lectura.estado) {
    case 'cargando':
      return <p className="condicion-note">Revisando sus Cargos activos…</p>;
    case 'error':
      return (
        <p className="condicion-aviso">
          No pudimos revisar sus Cargos. Si tiene alguno activo, terminará hoy al guardar.
        </p>
      );
    case 'listo':
      return lectura.cargos.length === 0 ? null : (
        <div className="condicion-aviso">
          <p>Al guardar, terminan hoy sus Cargos:</p>
          <ul>
            {lectura.cargos.map((c) => (
              <li key={c.id}>
                {c.cargo} en {c.unidad}
              </li>
            ))}
          </ul>
        </div>
      );
  }
}
