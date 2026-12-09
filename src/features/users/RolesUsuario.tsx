import React, { useState } from 'react';
import type { UserRole } from '../../context/AuthContext';
import { useRoleLabels } from '../../context/roleLabels';
import { rolesOfrecidos, validarRoles, type UsuarioConRoles } from '../../services/rolesUsuarioApi';
import { ADMIN_ROLES } from '../../utils/rolePermissions';
import './RolesUsuario.css';

interface RolesUsuarioProps {
  usuario: UsuarioConRoles & { nombre_completo: string };
  /** The Administrador is looking at their own row: they keep their Administrador role. */
  esUnoMismo: boolean;
  /** Saves exactly these roles. Rejects with a message a person can act on. */
  onGuardar: (roles: UserRole[]) => Promise<void>;
}

const esRolDeAdministrador = (rol: UserRole) => (ADMIN_ROLES as readonly string[]).includes(rol);

/**
 * The Roles de sistema of a Usuario of an Iglesia (#88): every label, and the
 * Administrador's form to give or take away roles. A Usuario keeps at least one.
 */
export const RolesUsuario: React.FC<RolesUsuarioProps> = ({ usuario, esUnoMismo, onGuardar }) => {
  const { labelFor } = useRoleLabels();
  const [elegidos, setElegidos] = useState<UserRole[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  const nombre = usuario.nombre_completo;
  const etiqueta = (rol: UserRole) =>
    labelFor(rol, rol === 'administrador' ? 'Administrador General (Legacy)' : undefined);
  const propioDeAdministrador = (rol: UserRole) =>
    esUnoMismo && esRolDeAdministrador(rol) && usuario.roles.includes(rol);

  if (elegidos === null) {
    return (
      <div className="ru-roles">
        <ul className="ru-chips" aria-label={`Roles de ${nombre}`}>
          {usuario.roles.map((rol) => (
            <li key={rol} className="ru-chip">
              {etiqueta(rol)}
            </li>
          ))}
        </ul>
        <button
          type="button"
          className="ru-cambiar"
          aria-label={`Cambiar roles de ${nombre}`}
          onClick={() => {
            setError(null);
            setElegidos([...usuario.roles]);
          }}
        >
          Cambiar roles
        </button>
      </div>
    );
  }

  const alternar = (rol: UserRole) =>
    setElegidos((actuales) =>
      actuales?.includes(rol) ? actuales.filter((r) => r !== rol) : [...(actuales ?? []), rol],
    );

  const guardar = async (event: React.FormEvent) => {
    event.preventDefault();
    const rechazo = validarRoles(usuario, elegidos);
    if (rechazo) {
      setError(rechazo);
      return;
    }
    setGuardando(true);
    setError(null);
    try {
      await onGuardar(elegidos);
      setElegidos(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudieron guardar los roles.');
    } finally {
      setGuardando(false);
    }
  };

  const errorId = `ru-error-${usuario.id}`;
  return (
    <form className="ru-editor" aria-label={`Roles de ${nombre}`} onSubmit={guardar}>
      <fieldset
        className="ru-opciones"
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
      >
        <legend className="ru-leyenda">Roles de {nombre}</legend>
        {rolesOfrecidos(usuario).map((rol) => (
          <label key={rol} className="ru-opcion">
            <input
              type="checkbox"
              checked={elegidos.includes(rol)}
              disabled={guardando || propioDeAdministrador(rol)}
              onChange={() => alternar(rol)}
            />
            {etiqueta(rol)}
          </label>
        ))}
      </fieldset>
      {usuario.roles.some(propioDeAdministrador) && (
        <p className="ru-nota">
          Conservas tu rol de Administrador: solo otro Administrador puede quitártelo.
        </p>
      )}
      {error && (
        <p id={errorId} role="alert" className="ru-error">
          {error}
        </p>
      )}
      <div className="ru-acciones">
        <button type="submit" className="btn btn-primary ru-boton" disabled={guardando}>
          {guardando ? 'Guardando…' : 'Guardar roles'}
        </button>
        <button
          type="button"
          className="btn btn-outline ru-boton"
          disabled={guardando}
          onClick={() => setElegidos(null)}
        >
          Cancelar
        </button>
      </div>
    </form>
  );
};
