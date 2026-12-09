import React, { useState } from 'react';
import { Tag } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useRoleLabels } from '../../context/roleLabels';
import {
  roleLabelsApi,
  ROLE_LABEL_MAX_LENGTH,
  validateRoleLabel,
} from '../../services/roleLabelsApi';
import { ADMIN_ROLES, EKKLESIA_ROLE_OPTIONS, hasAnyRole } from '../../utils/rolePermissions';

type Feedback = { type: 'success' | 'error'; text: string } | null;

/**
 * Lets the Administrador of an Iglesia rename its Roles de sistema (#90). The
 * capabilities of each role do not change; other roles only see the names.
 */
export const RoleLabelsEditor: React.FC = () => {
  const { activeOng, profile } = useAuth();
  const { labels, refresh } = useRoleLabels();
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busyRol, setBusyRol] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<Feedback>(null);

  if (activeOng?.tipo_organizacion !== 'ekklesia' || !activeOng.id) return null;
  const ongId = activeOng.id;
  const canEdit = hasAnyRole(profile, ADMIN_ROLES);

  const run = async (rol: string, action: () => Promise<void>, done: string) => {
    setBusyRol(rol);
    setFeedback(null);
    try {
      await action();
      await refresh();
      setDrafts((prev) => {
        const rest = { ...prev };
        delete rest[rol];
        return rest;
      });
      setFeedback({ type: 'success', text: done });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'No se pudo actualizar la etiqueta.',
      });
    } finally {
      setBusyRol(null);
    }
  };

  const handleSave = (rol: string, defaultLabel: string) => {
    const draft = drafts[rol] ?? labels[rol] ?? '';
    try {
      validateRoleLabel(draft);
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : String(err) });
      return;
    }
    void run(
      rol,
      () => roleLabelsApi.save(ongId, rol, draft),
      `${defaultLabel} se mostrará como «${draft.trim()}».`,
    );
  };

  const handleReset = (rol: string, defaultLabel: string) => {
    void run(
      rol,
      () => roleLabelsApi.reset(ongId, rol),
      `${defaultLabel} vuelve a su nombre predeterminado.`,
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

      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          style={{
            marginBottom: '1rem',
            padding: '0.6rem 0.9rem',
            borderRadius: '8px',
            fontSize: '0.88rem',
            backgroundColor: feedback.type === 'error' ? '#fef2f2' : '#f0fdf4',
            color: feedback.type === 'error' ? '#b91c1c' : '#15803d',
          }}
        >
          {feedback.text}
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
          {EKKLESIA_ROLE_OPTIONS.map((opt) => {
            const own = labels[opt.value];
            const busy = busyRol === opt.value;
            return (
              <tr key={opt.value} style={{ borderTop: '1px solid #e2e8f0' }}>
                <td style={{ padding: '0.6rem 0.5rem', fontWeight: 600 }}>{opt.label}</td>
                <td style={{ padding: '0.6rem 0.5rem' }}>
                  {canEdit ? (
                    <input
                      className="form-input"
                      aria-label={`Nombre para ${opt.label}`}
                      maxLength={ROLE_LABEL_MAX_LENGTH}
                      placeholder={opt.label}
                      value={drafts[opt.value] ?? own ?? ''}
                      onChange={(e) =>
                        setDrafts((prev) => ({ ...prev, [opt.value]: e.target.value }))
                      }
                      disabled={busy}
                    />
                  ) : (
                    (own ?? opt.label)
                  )}
                </td>
                {canEdit && (
                  <td style={{ padding: '0.6rem 0.5rem', whiteSpace: 'nowrap' }}>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => handleSave(opt.value, opt.label)}
                      disabled={busy}
                      aria-label={`Guardar nombre de ${opt.label}`}
                    >
                      {busy ? 'Guardando…' : 'Guardar'}
                    </button>
                    {own && (
                      <button
                        type="button"
                        className="btn btn-outline"
                        style={{ marginLeft: '0.5rem' }}
                        onClick={() => handleReset(opt.value, opt.label)}
                        disabled={busy}
                        aria-label={`Usar el nombre predeterminado de ${opt.label}`}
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
