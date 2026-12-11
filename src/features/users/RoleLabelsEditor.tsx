import React, { useState } from 'react';
import { Tag } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useRoleLabels } from '../../context/roleLabels';
import { roleLabelsApi, ROLE_LABEL_MAX_LENGTH } from '../../services/roleLabelsApi';
import {
  ADMIN_ROLES,
  EKKLESIA_ROLE_OPTIONS,
  hasAnyRole,
  type RoleOption,
} from '../../utils/rolePermissions';

const errorIdFor = (rol: string) => `role-label-error-${rol}`;

/**
 * Lets the Administrador of an Iglesia rename its Roles de sistema (#90). The
 * capabilities of each role do not change; other roles only see the names.
 */
export const RoleLabelsEditor: React.FC = () => {
  const { activeOng, profile } = useAuth();
  const { labels, loadError, refresh } = useRoleLabels();
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busyRol, setBusyRol] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  if (activeOng?.tipo_organizacion !== 'ekklesia' || !activeOng.id) return null;
  const ongId = activeOng.id;
  const canEdit = hasAnyRole(profile, ADMIN_ROLES) && !loadError;

  const withoutRol = (map: Record<string, string>, rol: string) => {
    const rest = { ...map };
    delete rest[rol];
    return rest;
  };

  const applyLabelChange = async (
    role: RoleOption,
    change: () => Promise<void>,
    message: string,
  ) => {
    setBusyRol(role.value);
    setSuccessMessage(null);
    setErrors((prev) => withoutRol(prev, role.value));
    try {
      await change();
      await refresh();
      setDrafts((prev) => withoutRol(prev, role.value));
      setSuccessMessage(message);
    } catch (err) {
      setErrors((prev) => ({
        ...prev,
        [role.value]: err instanceof Error ? err.message : 'No se pudo cambiar el nombre del rol.',
      }));
    } finally {
      setBusyRol(null);
    }
  };

  const handleSave = (role: RoleOption) => {
    const draft = drafts[role.value] ?? labels[role.value] ?? '';
    void applyLabelChange(
      role,
      () => roleLabelsApi.save(ongId, role.value, draft),
      `${role.label} se mostrará como «${draft.trim()}».`,
    );
  };

  const handleReset = (role: RoleOption) => {
    void applyLabelChange(
      role,
      () => roleLabelsApi.reset(ongId, role.value),
      `${role.label} vuelve a su nombre predeterminado.`,
    );
  };

  return (
    <section
      aria-labelledby="role-labels-title"
      className="card"
      style={{ padding: '1.5rem', marginBottom: '2rem' }}
    >
      <h3
        id="role-labels-title"
        style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.25rem' }}
      >
        <Tag size={18} aria-hidden="true" /> Nombres de los roles en tu Iglesia
      </h3>
      <p style={{ color: '#64748b', fontSize: '0.88rem', marginBottom: '1rem' }}>
        {canEdit
          ? 'Cambia cómo se llama cada rol en toda la app. Lo que cada rol puede hacer no cambia.'
          : 'Así se llama cada rol en tu Iglesia.'}
      </p>

      {loadError && (
        <div
          role="alert"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.75rem',
            marginBottom: '1rem',
            padding: '0.6rem 0.9rem',
            borderRadius: '8px',
            fontSize: '0.88rem',
            backgroundColor: '#fef2f2',
            color: '#b91c1c',
          }}
        >
          <span style={{ flex: 1 }}>{loadError}</span>
          <button type="button" className="btn btn-outline" onClick={() => void refresh()}>
            Reintentar
          </button>
        </div>
      )}

      {successMessage && (
        <div
          role="status"
          style={{
            marginBottom: '1rem',
            padding: '0.6rem 0.9rem',
            borderRadius: '8px',
            fontSize: '0.88rem',
            backgroundColor: '#f0fdf4',
            color: '#15803d',
          }}
        >
          {successMessage}
        </div>
      )}

      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead>
          <tr style={{ textAlign: 'left', fontSize: '0.8rem', color: '#64748b' }}>
            <th scope="col" style={{ padding: '0.5rem' }}>
              Rol
            </th>
            <th scope="col" style={{ padding: '0.5rem' }}>
              Nombre en tu Iglesia
            </th>
            {canEdit && (
              <th scope="col" style={{ padding: '0.5rem' }}>
                Acciones
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {EKKLESIA_ROLE_OPTIONS.map((role) => {
            const own = labels[role.value];
            const busy = busyRol === role.value;
            const error = errors[role.value];
            return (
              <tr key={role.value} style={{ borderTop: '1px solid #e2e8f0' }}>
                <td style={{ padding: '0.6rem 0.5rem', fontWeight: 600 }}>{role.label}</td>
                <td style={{ padding: '0.6rem 0.5rem' }}>
                  {canEdit ? (
                    <>
                      <input
                        className="form-input"
                        aria-label={`Nombre para ${role.label}`}
                        aria-invalid={error ? true : undefined}
                        aria-describedby={error ? errorIdFor(role.value) : undefined}
                        maxLength={ROLE_LABEL_MAX_LENGTH}
                        placeholder={role.label}
                        value={drafts[role.value] ?? own ?? ''}
                        onChange={(e) => {
                          const value = e.target.value;
                          setDrafts((prev) => ({ ...prev, [role.value]: value }));
                          setErrors((prev) => withoutRol(prev, role.value));
                        }}
                        disabled={busy}
                      />
                      {error && (
                        <p
                          id={errorIdFor(role.value)}
                          role="alert"
                          style={{ margin: '0.35rem 0 0', fontSize: '0.8rem', color: '#b91c1c' }}
                        >
                          {error}
                        </p>
                      )}
                    </>
                  ) : (
                    (own ?? role.label)
                  )}
                </td>
                {canEdit && (
                  <td style={{ padding: '0.6rem 0.5rem', whiteSpace: 'nowrap' }}>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => handleSave(role)}
                      disabled={busy}
                      aria-label={`Guardar nombre de ${role.label}`}
                    >
                      {busy ? 'Guardando…' : 'Guardar'}
                    </button>
                    {own && (
                      <button
                        type="button"
                        className="btn btn-outline"
                        style={{ marginLeft: '0.5rem' }}
                        onClick={() => handleReset(role)}
                        disabled={busy}
                        aria-label={`Usar el nombre predeterminado de ${role.label}`}
                      >
                        Usar predeterminado
                      </button>
                    )}
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
};
