import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, CheckCircle2 } from 'lucide-react';
import { MemberAutocomplete } from '../../components/MemberAutocomplete';
import { useAuth } from '../../context/AuthContext';
import { useRoleLabels } from '../../context/roleLabels';
import type { Beneficiary } from '../../services/api';
import type { NuevaCondicion } from '../../services/condicion';
import { iglesiaDe } from '../../services/organizacion';
import {
  CasoCambiado,
  pendientesApi,
  type CasoPendiente,
  type LiderSinAlcance,
  type MotivoRevision,
  type Pendientes,
} from '../../services/pendientes';
import { puedeGestionarAcceso, usuarioPersonaApi } from '../../services/usuarioPersona';
import { getRoleLabel } from '../../utils/rolePermissions';
import { CondicionBadge } from './CondicionBadge';
import { CondicionPanel, type EdicionCondicion } from './CondicionPanel';
import './PendienteDeRevisar.css';

const ORGANIGRAMA = '/app/estructura';
/** A big Iglesia has hundreds of cases after the transition. */
const CASOS_POR_TANDA = 20;

const QUE_REVISAR: Record<MotivoRevision, string> = {
  confirmar_condicion: 'Confirmar la Condición',
  confirmar_motivo_inactividad: 'Confirmar el motivo de inactividad',
  asignar_cargo: 'Asignar el Cargo real',
};

const mensajeDe = (err: unknown, porDefecto: string) =>
  err instanceof Error ? err.message : porDefecto;

type Estado =
  { tipo: 'cargando' } | { tipo: 'error'; mensaje: string } | { tipo: 'listo'; datos: Pendientes };

interface PendienteDeRevisarProps {
  /** The directory, to choose the Persona of a Usuario. */
  personas: Beneficiary[];
  onVolver: () => void;
}

/**
 * «Pendiente de revisar» (#104), for the Administrador and the Secretario: the
 * Pastores and Líderes without Alcance first, then the cases of the transition.
 */
export function PendienteDeRevisar({ personas, onVolver }: PendienteDeRevisarProps) {
  const { profile, activeOng } = useAuth();
  const iglesia = iglesiaDe(activeOng);
  const iglesiaId = iglesia?.id ?? null;
  const iglesiaNombre = iglesia?.nombre ?? '';
  const [estado, setEstado] = useState<Estado>({ tipo: 'cargando' });
  const [aviso, setAviso] = useState<string | null>(null);
  const [visibles, setVisibles] = useState(CASOS_POR_TANDA);
  // One at a time: the panel of the Condición reads the history of its Persona.
  const [abierto, setAbierto] = useState<string | null>(null);
  const [edicion, setEdicion] = useState<EdicionCondicion>('sin_cambios');
  const tituloRef = useRef<HTMLHeadingElement>(null);
  // Each new one reads the list again.
  const [lectura, setLectura] = useState(0);
  const leyendo = useRef(false);
  // A primitive, so a new profile object with the same roles reads nothing again.
  const roles = profile?.roles.join(',') ?? '';

  useEffect(() => {
    if (!iglesiaId) return undefined;
    let vigente = true;
    leyendo.current = true;
    pendientesApi
      .cargar({ id: iglesiaId, nombre: iglesiaNombre }, { roles: roles.split(',') })
      .then(
        (datos) => {
          if (!vigente) return;
          leyendo.current = false;
          setEstado({ tipo: 'listo', datos });
        },
        (err: unknown) => {
          if (!vigente) return;
          leyendo.current = false;
          setEstado({ tipo: 'error', mensaje: mensajeDe(err, 'No se pudo cargar la lista.') });
        },
      );
    return () => {
      vigente = false;
    };
  }, [iglesiaId, iglesiaNombre, roles, lectura]);

  if (!iglesia || !profile) return null;

  /** The row that had the focus is gone, so it goes to the title. */
  const resuelto = (texto: string) => {
    setAviso(texto);
    tituloRef.current?.focus();
  };

  const cambiarCasos = (cambio: (casos: CasoPendiente[]) => CasoPendiente[]) => {
    // A reading that started before this change would undo it, so it starts again.
    if (leyendo.current) setLectura((n) => n + 1);
    setEstado((antes) =>
      antes.tipo === 'listo'
        ? { tipo: 'listo', datos: { ...antes.datos, casos: cambio(antes.datos.casos) } }
        : antes,
    );
  };

  const vincular = async (lider: LiderSinAlcance, persona: Beneficiary) => {
    await usuarioPersonaApi.vincular(lider.usuarioId, persona.id, {
      id: profile.id,
      ong_id: profile.ong_id,
      roles: profile.roles,
    });
    setLectura((n) => n + 1);
    resuelto(`${lider.nombre} quedó vinculado con ${persona.nombre} ${persona.apellido}.`);
  };

  const marcar = async (caso: CasoPendiente) => {
    try {
      await pendientesApi.marcarRevisado(iglesia, caso, profile);
    } catch (err) {
      // The row stays, with the reason, and gets its new data.
      if (err instanceof CasoCambiado) setLectura((n) => n + 1);
      throw err;
    }
    cambiarCasos((casos) => casos.filter((c) => c.persona.id !== caso.persona.id));
    resuelto(`El caso de ${caso.persona.nombre} quedó revisado.`);
  };

  const condicionCambiada = (caso: CasoPendiente, nueva: NuevaCondicion) =>
    cambiarCasos((casos) =>
      casos.map((c) =>
        c.persona.id === caso.persona.id
          ? {
              ...c,
              persona: {
                ...c.persona,
                condicion: nueva.condicion,
                motivo_inactividad: nueva.motivo,
              },
            }
          : c,
      ),
    );

  return (
    <div className="revision">
      <button type="button" className="revision-volver" onClick={onVolver}>
        <ArrowLeft size={18} aria-hidden="true" /> Volver a Miembros y Fieles
      </button>
      <h2 ref={tituloRef} tabIndex={-1}>
        Pendiente de revisar
      </h2>
      <p className="revision-nota">
        Lo que el paso a la nueva Condición no pudo decidir solo, y los Usuarios que todavía no ven
        su ministerio.
      </p>
      <p className="revision-ok" role="status">
        {aviso}
      </p>

      {estado.tipo === 'cargando' && <p className="revision-nota">Cargando la lista…</p>}

      {estado.tipo === 'error' && (
        <div className="revision-error" role="alert">
          <p>{estado.mensaje}</p>
          <button
            type="button"
            className="btn btn-outline"
            onClick={() => {
              setEstado({ tipo: 'cargando' });
              setLectura((n) => n + 1);
            }}
          >
            Reintentar
          </button>
        </div>
      )}

      {estado.tipo === 'listo' && (
        <>
          {estado.datos.sinAlcance.length > 0 && (
            <section aria-labelledby="revision-lideres">
              <h3 id="revision-lideres">Sin Alcance ({estado.datos.sinAlcance.length})</h3>
              <p className="revision-nota">
                Necesitan una Persona vinculada y un Cargo de liderazgo activo.
              </p>
              <ul className="revision-lista">
                {estado.datos.sinAlcance.map((l) => (
                  <Lider
                    key={l.usuarioId}
                    lider={l}
                    personas={personas}
                    puedeVincular={puedeGestionarAcceso(profile)}
                    onVincular={(persona) => vincular(l, persona)}
                  />
                ))}
              </ul>
            </section>
          )}

          <section aria-labelledby="revision-casos">
            <h3 id="revision-casos">Personas por revisar ({estado.datos.casos.length})</h3>
            {estado.datos.casos.length === 0 ? (
              <p className="revision-nota">No queda ninguna Persona por revisar.</p>
            ) : (
              <ul className="revision-lista">
                {estado.datos.casos.slice(0, visibles).map((c) => (
                  <Caso
                    key={c.persona.id}
                    caso={c}
                    abierto={abierto === c.persona.id}
                    onAbrir={(abrir) => setAbierto(abrir ? c.persona.id : null)}
                    edicion={edicion}
                    onEdicion={setEdicion}
                    onCondicion={(nueva) => condicionCambiada(c, nueva)}
                    onRevisado={() => marcar(c)}
                  />
                ))}
              </ul>
            )}
            {estado.datos.casos.length > visibles && (
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => setVisibles((v) => v + CASOS_POR_TANDA)}
              >
                Mostrar más
              </button>
            )}
          </section>
        </>
      )}
    </div>
  );
}

/** Runs an action of a row, and keeps what it is doing and why it failed. */
function useAccion(porDefecto: string) {
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ejecutar = async (hacer: () => Promise<void>) => {
    setError(null);
    setOcupado(true);
    try {
      await hacer();
    } catch (err) {
      setError(mensajeDe(err, porDefecto));
    } finally {
      setOcupado(false);
    }
  };
  return { ocupado, error, ejecutar };
}

function Lider({
  lider,
  personas,
  puedeVincular,
  onVincular,
}: {
  lider: LiderSinAlcance;
  personas: Beneficiary[];
  puedeVincular: boolean;
  onVincular: (persona: Beneficiary) => Promise<void>;
}) {
  const { labelFor } = useRoleLabels();
  const { ocupado, error, ejecutar } = useAccion('No se pudo vincular el Usuario.');
  // Undefined until someone chooses: meanwhile, the Persona with the Usuario's email.
  const [elegida, setElegida] = useState<Beneficiary | null | undefined>(undefined);
  const email = lider.email.trim().toLowerCase();
  const sugerida = email
    ? personas.find((p) => (p.email ?? '').trim().toLowerCase() === email)
    : undefined;
  const persona = elegida === undefined ? (sugerida ?? null) : elegida;

  return (
    <li className="revision-fila" aria-label={lider.nombre}>
      <p>
        <strong>{lider.nombre}</strong> ·{' '}
        {lider.roles.map((r) => labelFor(r, getRoleLabel(r, 'ekklesia'))).join(', ')}
        {lider.email && <span className="revision-nota"> · {lider.email}</span>}
      </p>
      {lider.persona ? (
        <>
          <p>Vinculado con {lider.persona.nombre}, que no tiene un Cargo de liderazgo activo.</p>
          <a className="btn btn-outline" href={ORGANIGRAMA}>
            Asignar Cargo en el Organigrama
          </a>
        </>
      ) : !puedeVincular ? (
        <p>No tiene Persona vinculada. Pide al Administrador que la vincule.</p>
      ) : (
        <form
          className="revision-vincular"
          aria-label={`Vincular a ${lider.nombre}`}
          onSubmit={(e) => {
            e.preventDefault();
            if (persona) void ejecutar(() => onVincular(persona));
          }}
        >
          <MemberAutocomplete
            id={`revision-persona-${lider.usuarioId}`}
            label="No tiene Persona vinculada. Elige quién es"
            members={personas}
            selectedMemberId={persona?.id ?? ''}
            onSelect={setElegida}
            placeholder="Buscar por nombre o cédula"
          />
          <button type="submit" className="btn btn-primary" disabled={!persona || ocupado}>
            {ocupado ? 'Vinculando…' : 'Vincular'}
          </button>
        </form>
      )}
      {error && (
        <p className="revision-error" role="alert">
          {error}
        </p>
      )}
    </li>
  );
}

function Caso({
  caso,
  abierto,
  onAbrir,
  edicion,
  onEdicion,
  onCondicion,
  onRevisado,
}: {
  caso: CasoPendiente;
  abierto: boolean;
  onAbrir: (abrir: boolean) => void;
  /** Of the only open panel, which may be another case's. */
  edicion: EdicionCondicion;
  onEdicion: (edicion: EdicionCondicion) => void;
  onCondicion: (nueva: NuevaCondicion) => void;
  onRevisado: () => Promise<void>;
}) {
  const { ocupado, error, ejecutar } = useAccion('No se pudo marcar el caso como revisado.');
  const { persona } = caso;
  const notaId = `revision-nota-${persona.id}`;
  const sinGuardar = abierto && edicion !== 'sin_cambios';
  const cierraDos = caso.motivos.length > 1 && caso.motivos.includes('asignar_cargo');
  const [cargo, ...previos] = caso.cargosAnteriores;

  return (
    <li className="revision-fila" aria-label={persona.nombre}>
      <p className="revision-persona">
        <strong>{persona.nombre}</strong>
        <CondicionBadge condicion={persona.condicion} motivo={persona.motivo_inactividad} />
      </p>
      <dl className="revision-datos">
        <div>
          <dt>Estado anterior</dt>
          <dd>{caso.estadoAnterior ?? 'Sin dato'}</dd>
        </div>
        <div>
          <dt>Cargo eclesiástico anterior</dt>
          <dd>
            {cargo ?? 'Ninguno'}
            {previos.length > 0 && ` (antes: ${previos.join(', ')})`}
          </dd>
        </div>
        <div>
          <dt>Qué revisar</dt>
          <dd>{caso.motivos.map((m) => QUE_REVISAR[m]).join(' · ')}</dd>
        </div>
      </dl>
      <div className="revision-acciones">
        <button
          type="button"
          className="btn btn-outline"
          aria-expanded={abierto}
          // Closing a panel while it saves would hide a change that still arrives.
          disabled={edicion === 'guardando'}
          onClick={() => onAbrir(!abierto)}
        >
          Cambiar Condición
        </button>
        <a className="btn btn-outline" href={ORGANIGRAMA}>
          Asignar Cargo en el Organigrama
        </a>
        <button
          type="button"
          className="btn btn-primary"
          disabled={ocupado || sinGuardar}
          aria-describedby={cierraDos || sinGuardar ? notaId : undefined}
          onClick={() => void ejecutar(onRevisado)}
        >
          <CheckCircle2 size={16} aria-hidden="true" />{' '}
          {ocupado ? 'Guardando…' : 'Marcar como revisado'}
        </button>
      </div>
      {(cierraDos || sinGuardar) && (
        <p id={notaId} className="revision-nota">
          {sinGuardar
            ? 'Guarda la nueva Condición, o deja la que tenía, para marcar el caso.'
            : 'Al marcarlo se cierran las dos cosas: la Condición y el Cargo, aunque no lo hayas asignado.'}
        </p>
      )}
      {error && (
        <p className="revision-error" role="alert">
          {error}
        </p>
      )}
      {abierto && (
        <CondicionPanel persona={persona} onCambiada={onCondicion} onEdicion={onEdicion} />
      )}
    </li>
  );
}
