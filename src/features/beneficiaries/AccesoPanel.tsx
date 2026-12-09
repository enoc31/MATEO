import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import type { Beneficiary, Invitation, UserRole } from '../../services/api';
import {
  ROLES_DE_ACCESO,
  enlaceDeInvitacion,
  puedeGestionarAcceso,
  usuarioPersonaApi,
  type AccesoDado,
  type ActorAcceso,
  type SugerenciaUsuario,
  type UsuarioVinculado,
} from '../../services/usuarioPersona';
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

const etiquetaRol = (rol: string) => getRoleLabel(rol, 'ekklesia');

/**
 * Acceso al sistema in the Persona's file (#101), for the Administrador: the
 * linked Usuario with all its Roles de sistema, or «Dar acceso» and
 * «Vincular Usuario».
 */
export function AccesoPanel({ persona }: AccesoPanelProps) {
  const { profile } = useAuth();
  const puedeGestionar = puedeGestionarAcceso(profile);
  const ongId = profile?.ong_id ?? null;

  const [estado, setEstado] = useState<Estado>({ tipo: 'cargando' });
  const [rol, setRol] = useState<UserRole>('lider_ministerio');
  const [usuarioElegido, setUsuarioElegido] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [acceso, setAcceso] = useState<AccesoDado | null>(null);
  const [confirmarDesvincular, setConfirmarDesvincular] = useState(false);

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
      setUsuarioElegido(sugerencias[0]?.id ?? '');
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

  if (!puedeGestionar || !profile) return null;
  const actor: ActorAcceso = { id: profile.id, ong_id: ongId, roles: profile.roles };

  const ejecutar = async (accion: () => Promise<string | null>) => {
    setError(null);
    setAviso(null);
    setOcupado(true);
    try {
      setAviso(await accion());
      await cargar();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo completar la acción.');
    } finally {
      setOcupado(false);
    }
  };

  const darAcceso = (e: React.FormEvent) => {
    e.preventDefault();
    void ejecutar(async () => {
      const dado = await usuarioPersonaApi.darAcceso(persona, rol, actor);
      setAcceso(dado);
      return `Invitación creada para ${dado.invitacion.email} como ${etiquetaRol(rol)}.`;
    });
  };

  const vincular = (e: React.FormEvent) => {
    e.preventDefault();
    if (!usuarioElegido) {
      setError('Elige el Usuario que quieres vincular.');
      return;
    }
    void ejecutar(async () => {
      await usuarioPersonaApi.vincular(usuarioElegido, persona.id, actor);
      return 'Usuario vinculado.';
    });
  };

  const desvincular = () => {
    setConfirmarDesvincular(false);
    void ejecutar(async () => {
      await usuarioPersonaApi.desvincular(persona.id, actor);
      setAcceso(null);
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
              <p>¿Desvincular a {estado.usuario.nombre} de esta Persona? Su cuenta sigue activa.</p>
              <button type="button" className="btn acceso-btn-peligro" onClick={desvincular}>
                Sí, desvincular
              </button>
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => setConfirmarDesvincular(false)}
              >
                Cancelar
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="btn btn-outline"
              disabled={ocupado}
              onClick={() => setConfirmarDesvincular(true)}
            >
              Desvincular
            </button>
          )}
        </div>
      )}

      {estado.tipo === 'listo' && !estado.usuario && (
        <>
          {estado.pendiente && !acceso && (
            <div className="acceso-pendiente">
              <p>
                Invitación pendiente para <strong>{estado.pendiente.email}</strong> como{' '}
                {etiquetaRol(estado.pendiente.rol)}.
              </p>
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => copiar(enlaceDeInvitacion(estado.pendiente?.token ?? ''))}
              >
                Copiar enlace
              </button>
            </div>
          )}

          <form className="acceso-form" aria-label="Dar acceso" onSubmit={darAcceso}>
            <h4>Dar acceso</h4>
            <p className="acceso-note">
              {persona.email
                ? `Se envía una invitación a ${persona.email}. Al aceptarla, su Usuario queda vinculado con esta Persona.`
                : 'Agrega el email de la Persona para darle acceso.'}
            </p>
            <label className="form-label" htmlFor={`acceso-rol-${persona.id}`}>
              Rol de sistema
            </label>
            <select
              id={`acceso-rol-${persona.id}`}
              className="app-input"
              value={rol}
              disabled={ocupado}
              onChange={(e) => setRol(e.target.value as UserRole)}
            >
              {ROLES_DE_ACCESO.map((r) => (
                <option key={r} value={r}>
                  {etiquetaRol(r)}
                </option>
              ))}
            </select>
            <button type="submit" className="btn btn-primary" disabled={ocupado || !persona.email}>
              Enviar invitación
            </button>
            {acceso && (
              <div className="acceso-enlace">
                {acceso.avisoCorreo && <p className="acceso-note">{acceso.avisoCorreo}</p>}
                <label className="form-label" htmlFor={`acceso-enlace-${persona.id}`}>
                  Enlace de la invitación
                </label>
                <input
                  id={`acceso-enlace-${persona.id}`}
                  className="app-input"
                  readOnly
                  value={acceso.enlace}
                />
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => copiar(acceso.enlace)}
                >
                  Copiar enlace
                </button>
              </div>
            )}
          </form>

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
                  disabled={ocupado}
                  onChange={(e) => setUsuarioElegido(e.target.value)}
                >
                  {estado.sugerencias.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.nombre} · {s.email}
                      {s.coincideEmail ? ' (mismo email)' : ''}
                    </option>
                  ))}
                </select>
                <button type="submit" className="btn btn-primary" disabled={ocupado}>
                  Vincular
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
