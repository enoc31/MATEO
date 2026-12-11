import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import type { Beneficiary, Invitation, UserRole } from '../../services/api';
import {
  ROLES_DE_ACCESO,
  enlaceDeInvitacion,
  puedeGestionarAcceso,
  usuarioPersonaApi,
  type ActorAcceso,
  type SugerenciaUsuario,
  type UsuarioVinculado,
} from '../../services/usuarioPersona';
import { useRoleLabels } from '../../context/roleLabels';
import { getRoleLabel } from '../../utils/rolePermissions';
import './Acceso.css';

interface AccesoPanelProps {
  persona: Beneficiary;
}

type Estado =
  | { tipo: 'cargando' }
  | { tipo: 'error'; mensaje: string }
  | {
      tipo: 'listo';
      usuario: UsuarioVinculado | null;
      pendiente: Invitation | null;
      sugerencias: SugerenciaUsuario[];
    };

type Accion = 'invitar' | 'vincular' | 'desvincular';

/** Why the invitation email did not reach the Persona, for the invitation just created. */
interface AvisoCorreo {
  invitacionId: string;
  texto: string;
}

/** The Iglesia's own name for a Rol de sistema (#90), or the app's when it has none. */
function useEtiquetaRol(): (rol: string) => string {
  const { labelFor } = useRoleLabels();
  return (rol) => labelFor(rol, getRoleLabel(rol, 'ekklesia'));
}

/**
 * Acceso al sistema in the Persona's file (#101), for the Administrador: the
 * linked Usuario with all its Roles de sistema, or «Dar acceso» and
 * «Vincular Usuario».
 */
export function AccesoPanel({ persona }: AccesoPanelProps) {
  const { profile } = useAuth();
  const etiquetaRol = useEtiquetaRol();
  const ongId = profile?.ong_id ?? null;
  const puedeGestionar = puedeGestionarAcceso(profile) && ongId !== null;

  const [estado, setEstado] = useState<Estado>({ tipo: 'cargando' });
  const [rol, setRol] = useState<UserRole>('lider_ministerio');
  const [usuarioElegido, setUsuarioElegido] = useState('');
  const [ocupado, setOcupado] = useState<Accion | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [avisoCorreo, setAvisoCorreo] = useState<AvisoCorreo | null>(null);
  const [confirmarDesvincular, setConfirmarDesvincular] = useState(false);
  const desvincularRef = useRef<HTMLButtonElement>(null);
  const cancelarRef = useRef<HTMLButtonElement>(null);
  const focoTrasConfirmar = useRef(false);

  const { id: personaId, email: personaEmail } = persona;
  const cargar = useCallback(async () => {
    if (!ongId) return;
    setEstado({ tipo: 'cargando' });
    try {
      const usuario = await usuarioPersonaApi.usuarioDe(personaId);
      const [pendiente, sugerencias] = usuario
        ? [null, []]
        : await Promise.all([
            usuarioPersonaApi.invitacionPendiente(personaId, ongId),
            usuarioPersonaApi.sugerencias({ id: personaId, email: personaEmail }, ongId),
          ]);
      setEstado({ tipo: 'listo', usuario, pendiente, sugerencias });
      // Only the Usuario with the Persona's email is chosen for the Administrador.
      setUsuarioElegido(sugerencias.find((s) => s.coincideEmail)?.id ?? '');
    } catch (err) {
      setEstado({
        tipo: 'error',
        mensaje: err instanceof Error ? err.message : 'No se pudo cargar el acceso.',
      });
    }
  }, [personaId, personaEmail, ongId]);

  useEffect(() => {
    if (puedeGestionar) void cargar();
  }, [puedeGestionar, cargar]);

  // Keyboard focus follows the confirmation: onto «Cancelar», then back to «Desvincular».
  useEffect(() => {
    if (!focoTrasConfirmar.current) return;
    focoTrasConfirmar.current = false;
    (confirmarDesvincular ? cancelarRef : desvincularRef).current?.focus();
  }, [confirmarDesvincular]);

  if (!puedeGestionar || !profile) return null;
  const actor: ActorAcceso = { id: profile.id, ong_id: ongId, roles: profile.roles };

  const ejecutar = async (accion: Accion, hacer: () => Promise<string>) => {
    setError(null);
    setAviso(null);
    setOcupado(accion);
    try {
      setAviso(await hacer());
      await cargar();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo completar la acción.');
    } finally {
      setOcupado(null);
    }
  };

  const darAcceso = (e: React.FormEvent) => {
    e.preventDefault();
    void ejecutar('invitar', async () => {
      const dado = await usuarioPersonaApi.darAcceso(persona, rol, actor);
      setAvisoCorreo(
        dado.avisoCorreo ? { invitacionId: dado.invitacion.id, texto: dado.avisoCorreo } : null,
      );
      return `Invitación creada para ${dado.invitacion.email} como ${etiquetaRol(rol)}.`;
    });
  };

  const vincular = (e: React.FormEvent) => {
    e.preventDefault();
    if (!usuarioElegido) {
      setError('Elige el Usuario que quieres vincular.');
      return;
    }
    void ejecutar('vincular', async () => {
      await usuarioPersonaApi.vincular(usuarioElegido, persona.id, actor);
      return 'Usuario vinculado.';
    });
  };

  const abrirConfirmacion = (abrir: boolean) => {
    focoTrasConfirmar.current = true;
    setConfirmarDesvincular(abrir);
  };

  const desvincular = () => {
    setConfirmarDesvincular(false);
    void ejecutar('desvincular', async () => {
      await usuarioPersonaApi.desvincular(persona.id, actor);
      return 'Usuario desvinculado.';
    });
  };

  const copiar = (texto: string) => {
    navigator.clipboard.writeText(texto).then(
      () => setAviso('Enlace copiado.'),
      (err: unknown) => {
        console.warn('Could not copy the invitation link:', err);
        setError('No se pudo copiar el enlace. Selecciónalo y cópialo a mano.');
      },
    );
  };

  const motivoSinInvitacion = (sugerencias: SugerenciaUsuario[]): string | null => {
    if (!persona.email) return 'Agrega el email de la Persona para darle acceso.';
    if (sugerencias.some((s) => s.coincideEmail)) {
      return 'Ya hay un Usuario con el email de esta Persona: vincúlalo abajo.';
    }
    return null;
  };

  return (
    <section className="acceso-panel" aria-labelledby="acceso-panel-title">
      <h3 id="acceso-panel-title">Acceso al sistema</h3>

      {estado.tipo === 'cargando' && (
        <p className="acceso-note" role="status">
          Cargando el acceso…
        </p>
      )}

      {estado.tipo === 'error' && (
        <div className="acceso-error" role="alert">
          <p>{estado.mensaje}</p>
          <button type="button" className="btn btn-outline" onClick={() => void cargar()}>
            Reintentar
          </button>
        </div>
      )}

      {estado.tipo === 'listo' && estado.usuario && (
        <div className="acceso-usuario">
          <p>
            Usuario vinculado: <strong>{estado.usuario.nombre}</strong>
            {estado.usuario.email && <span className="acceso-note"> · {estado.usuario.email}</span>}
          </p>
          <ul className="acceso-roles" aria-label="Roles de sistema">
            {estado.usuario.roles.map((r) => (
              <li key={r}>{etiquetaRol(r)}</li>
            ))}
          </ul>
          {confirmarDesvincular ? (
            <div className="acceso-confirmar" role="group" aria-label="Confirmar desvincular">
              <p>
                ¿Desvincular a {estado.usuario.nombre} de esta Persona? Su Usuario sigue activo.
              </p>
              <button type="button" className="btn acceso-btn-peligro" onClick={desvincular}>
                Sí, desvincular
              </button>
              <button
                ref={cancelarRef}
                type="button"
                className="btn btn-outline"
                onClick={() => abrirConfirmacion(false)}
              >
                Cancelar
              </button>
            </div>
          ) : (
            <button
              ref={desvincularRef}
              type="button"
              className="btn btn-outline"
              disabled={ocupado !== null}
              onClick={() => abrirConfirmacion(true)}
            >
              {ocupado === 'desvincular' ? 'Desvinculando…' : 'Desvincular'}
            </button>
          )}
        </div>
      )}

      {estado.tipo === 'listo' && !estado.usuario && (
        <>
          {estado.pendiente ? (
            <InvitacionPendiente
              invitacion={estado.pendiente}
              avisoCorreo={
                avisoCorreo?.invitacionId === estado.pendiente.id ? avisoCorreo.texto : null
              }
              onCopiar={copiar}
            />
          ) : (
            <form className="acceso-form" aria-label="Dar acceso" onSubmit={darAcceso}>
              <h4>Dar acceso</h4>
              <p className="acceso-note">
                {motivoSinInvitacion(estado.sugerencias) ??
                  `Se envía una invitación a ${persona.email}. Al aceptarla, su Usuario queda vinculado con esta Persona.`}
              </p>
              <label className="form-label" htmlFor={`acceso-rol-${persona.id}`}>
                Rol de sistema
              </label>
              <select
                id={`acceso-rol-${persona.id}`}
                className="app-input"
                value={rol}
                disabled={ocupado !== null}
                onChange={(e) => setRol(e.target.value as UserRole)}
              >
                {ROLES_DE_ACCESO.map((r) => (
                  <option key={r} value={r}>
                    {etiquetaRol(r)}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={ocupado !== null || motivoSinInvitacion(estado.sugerencias) !== null}
              >
                {ocupado === 'invitar' ? 'Enviando…' : 'Enviar invitación'}
              </button>
            </form>
          )}

          <form className="acceso-form" aria-label="Vincular Usuario" onSubmit={vincular}>
            <h4>Vincular Usuario</h4>
            {estado.sugerencias.length === 0 ? (
              <p className="acceso-note">
                No hay Usuarios de la Iglesia sin Persona. Usa «Dar acceso» para invitar a esta
                Persona.
              </p>
            ) : (
              <>
                <label className="form-label" htmlFor={`acceso-usuario-${persona.id}`}>
                  Usuario existente
                </label>
                <select
                  id={`acceso-usuario-${persona.id}`}
                  className="app-input"
                  value={usuarioElegido}
                  disabled={ocupado !== null}
                  onChange={(e) => setUsuarioElegido(e.target.value)}
                >
                  <option value="">Elige un Usuario…</option>
                  {estado.sugerencias.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.nombre} · {s.email}
                      {s.coincideEmail ? ' (mismo email)' : ''}
                    </option>
                  ))}
                </select>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={ocupado !== null || !usuarioElegido}
                >
                  {ocupado === 'vincular' ? 'Vinculando…' : 'Vincular'}
                </button>
              </>
            )}
          </form>
        </>
      )}

      {error && (
        <p className="acceso-error" role="alert">
          {error}
        </p>
      )}
      {aviso && (
        <p className="acceso-ok" role="status">
          {aviso}
        </p>
      )}
    </section>
  );
}

/** The «Dar acceso» invitation waiting for the Persona, with its link to share. */
function InvitacionPendiente({
  invitacion,
  avisoCorreo,
  onCopiar,
}: {
  invitacion: Invitation;
  avisoCorreo: string | null;
  onCopiar: (enlace: string) => void;
}) {
  const etiquetaRol = useEtiquetaRol();
  const enlace = enlaceDeInvitacion(invitacion.token);
  const campoId = `acceso-enlace-${invitacion.id}`;
  return (
    <div className="acceso-pendiente">
      <h4>Invitación pendiente</h4>
      <p>
        Para <strong>{invitacion.email}</strong> como {etiquetaRol(invitacion.rol)}. Al aceptarla,
        su Usuario queda vinculado con esta Persona.
      </p>
      {avisoCorreo && <p className="acceso-note">{avisoCorreo}</p>}
      <label className="form-label" htmlFor={campoId}>
        Enlace de la invitación
      </label>
      <input id={campoId} className="app-input" readOnly value={enlace} />
      <button type="button" className="btn btn-outline" onClick={() => onCopiar(enlace)}>
        Copiar enlace
      </button>
    </div>
  );
}
