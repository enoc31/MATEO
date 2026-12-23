import React, { useState, useEffect } from 'react';
import { api, JornadaNoEliminada } from '../../services/api';
import { directorioApi } from '../../services/directorio';
import { fuenteDePersonas } from '../../services/fuentes';
import { iglesiaDe } from '../../services/organizacion';
import type { Jornada, Project, Beneficiary } from '../../services/api';
import {
  CalendarDays,
  Plus,
  Activity,
  Power,
  Link as LinkIcon,
  Eye,
  Download,
  X,
  Trash2,
} from 'lucide-react';
import { useNotifications } from '../../components/NotificationProvider';
import { useAuth } from '../../context/AuthContext';
import { generateBeneficiariesReport } from '../../utils/pdfReport';

export const JornadasManager: React.FC = () => {
  const { profile, activeOng } = useAuth();
  const [jornadas, setJornadas] = useState<Jornada[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const { addNotification } = useNotifications();

  // Modal and details state
  const [selectedJornadaForDetails, setSelectedJornadaForDetails] = useState<Jornada | null>(null);
  const [jornadaBeneficiaries, setJornadaBeneficiaries] = useState<Beneficiary[]>([]);
  const [loadingDetails, setLoadingDetails] = useState(false);

  // Deletion state
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleteBeneficiariesOpt, setDeleteBeneficiariesOpt] = useState(false);
  const [deletingJornada, setDeletingJornada] = useState(false);

  // Form state
  const [nombre, setNombre] = useState('');
  const [fecha, setFecha] = useState('');
  const [beneficios, setBeneficios] = useState('');
  const [proyectoId, setProyectoId] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadData = async () => {
    try {
      const [jData, pData] = await Promise.all([api.getJornadas(), api.getProjects()]);
      setJornadas(jData);
      setProjects(pData.filter((p: Project) => p.activo));
    } catch (err) {
      console.error(err);
      addNotification('Error al cargar los datos', 'warning');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nombre || !fecha || !beneficios || !proyectoId) {
      addNotification('Todos los campos son obligatorios', 'warning');
      return;
    }

    setSubmitting(true);
    try {
      await api.createJornada(
        {
          nombre,
          fecha,
          beneficios_entregados: beneficios,
          proyecto_id: proyectoId,
          activa: true,
        },
        profile?.ong_id,
      );
      addNotification('Actividad creada exitosamente', 'success');
      setShowForm(false);
      loadData();

      // Reset form
      setNombre('');
      setFecha('');
      setBeneficios('');
      setProyectoId('');
    } catch (err) {
      console.error(err);
      addNotification('Error al crear la actividad', 'warning');
    } finally {
      setSubmitting(false);
    }
  };

  const toggleStatus = async (jornada: Jornada) => {
    try {
      await api.updateJornadaStatus(jornada.id, !jornada.activa);
      setJornadas((prev) =>
        prev.map((j) => (j.id === jornada.id ? { ...j, activa: !j.activa } : j)),
      );
      addNotification(
        jornada.activa ? 'Actividad desactivada' : 'Actividad habilitada para registro',
        'success',
      );
    } catch (err) {
      console.error(err);
      addNotification('Error al cambiar el estado', 'warning');
    }
  };

  const copyLink = (jornadaId?: string) => {
    const url =
      typeof jornadaId === 'string'
        ? `${window.location.origin}/registro?jornadaId=${jornadaId}`
        : `${window.location.origin}/registro`;
    navigator.clipboard.writeText(url);
    addNotification('Enlace copiado al portapapeles', 'success');
  };

  const handleOpenDetails = async (jornada: Jornada) => {
    setSelectedJornadaForDetails(jornada);
    setLoadingDetails(true);
    try {
      const iglesia = iglesiaDe(activeOng);
      const allBens =
        iglesia && profile
          ? await directorioApi.fichas(iglesia, profile)
          : await api.getBeneficiaries();
      const filtered = allBens.filter((b) => b.jornada_id === jornada.id);
      setJornadaBeneficiaries(filtered);
    } catch (err) {
      console.error(err);
      addNotification('Error al cargar asistentes de la actividad', 'warning');
    } finally {
      setLoadingDetails(false);
    }
  };

  const handleExportPDF = async () => {
    if (!selectedJornadaForDetails) return;
    try {
      await generateBeneficiariesReport({
        records: jornadaBeneficiaries,
        jornadas: [selectedJornadaForDetails],
        title: `Reporte de Asistencia - Actividad ${selectedJornadaForDetails.nombre}`,
        logoUrl: activeOng?.logo_url,
      });
      addNotification('Reporte PDF generado correctamente', 'success');
    } catch (err) {
      console.error(err);
      addNotification('Error al generar el reporte PDF', 'warning');
    }
  };

  const handleConfirmDeleteJornada = async () => {
    if (!selectedJornadaForDetails) return;
    setDeletingJornada(true);
    try {
      await api.deleteJornada(
        selectedJornadaForDetails.id,
        deleteBeneficiariesOpt,
        fuenteDePersonas(profile, iglesiaDe(activeOng) !== null),
      );
      addNotification('Actividad eliminada correctamente', 'success');
      setShowDeleteConfirm(false);
      setSelectedJornadaForDetails(null);
      setDeleteBeneficiariesOpt(false);
      await loadData();
    } catch (err) {
      console.error(err);
      addNotification(
        err instanceof JornadaNoEliminada ? err.message : 'Error al eliminar la actividad',
        'warning',
      );
    } finally {
      setDeletingJornada(false);
    }
  };

  if (loading) {
    return <div style={{ padding: '2rem', textAlign: 'center' }}>Cargando actividades...</div>;
  }

  return (
    <div style={{ padding: '1rem', maxWidth: '1000px', margin: '0 auto' }}>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: '2rem',
        }}
      >
        <div>
          <h2 style={{ fontSize: '1.5rem', fontWeight: 700, color: 'var(--neutral-dark)' }}>
            Actividades y Eventos Ministeriales
          </h2>
          <p style={{ color: 'var(--neutral-gray)', margin: 0 }}>
            Administra las actividades y eventos ministeriales de la iglesia
          </p>
        </div>
        <button
          onClick={() => setShowForm(!showForm)}
          className="btn btn-primary"
          style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}
        >
          {showForm ? (
            'Volver a la Lista'
          ) : (
            <>
              <Plus size={18} /> Nueva Actividad
            </>
          )}
        </button>
      </div>

      {showForm ? (
        <div className="card" style={{ padding: '2rem' }}>
          <h3
            style={{
              marginTop: 0,
              marginBottom: '1.5rem',
              borderBottom: '1px solid var(--border-color)',
              paddingBottom: '1rem',
            }}
          >
            Crear Nueva Actividad Ministerial
          </h3>
          <form
            onSubmit={handleSubmit}
            style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}
          >
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))',
                gap: '1rem',
              }}
            >
              <div>
                <label className="form-label">Nombre del Evento</label>
                <input
                  type="text"
                  className="app-input"
                  placeholder="Ej. Conferencia de Varones / Retiro de Jóvenes"
                  value={nombre}
                  onChange={(e) => setNombre(e.target.value)}
                  required
                />
              </div>
              <div>
                <label className="form-label">Fecha de Ejecución</label>
                <input
                  type="date"
                  className="app-input"
                  value={fecha}
                  onChange={(e) => setFecha(e.target.value)}
                  required
                />
              </div>
            </div>

            <div>
              <label className="form-label">Proyecto Asociado</label>
              <select
                className="app-input"
                value={proyectoId}
                onChange={(e) => setProyectoId(e.target.value)}
                required
              >
                <option value="">-- Selecciona el Proyecto --</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nombre}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="form-label">Recursos / Materiales Entregados (Descripción)</label>
              <textarea
                className="app-input"
                placeholder="Describe los recursos o kits a entregar (Ej. Biblias, Guías de Estudio, Alimentos...)"
                value={beneficios}
                onChange={(e) => setBeneficios(e.target.value)}
                rows={3}
                required
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '1rem' }}>
              <button type="submit" className="btn btn-primary" disabled={submitting}>
                {submitting ? 'Creando...' : 'Guardar y Habilitar Actividad'}
              </button>
            </div>
          </form>
        </div>
      ) : (
        <>
          {jornadas.length === 0 ? (
            <div
              style={{
                textAlign: 'center',
                padding: '3rem',
                backgroundColor: '#fff',
                borderRadius: 'var(--radius-md)',
                border: '1px dashed var(--border-color)',
              }}
            >
              <CalendarDays
                size={48}
                color="var(--neutral-gray)"
                style={{ margin: '0 auto', opacity: 0.5, marginBottom: '1rem' }}
              />
              <h3 style={{ color: 'var(--neutral-dark)', marginBottom: '0.5rem' }}>
                No hay actividades creadas
              </h3>
              <p style={{ color: 'var(--neutral-gray)' }}>
                Crea tu primera actividad o evento para empezar a registrar participantes.
              </p>
            </div>
          ) : (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))',
                gap: '1rem',
              }}
            >
              {jornadas.map((j) => (
                <div
                  key={j.id}
                  className="card"
                  style={{
                    padding: '1.5rem',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '1rem',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'flex-start',
                    }}
                  >
                    <h3 style={{ margin: 0, fontSize: '1.1rem', color: 'var(--primary)' }}>
                      {j.nombre}
                    </h3>
                    <span
                      style={{
                        padding: '0.25rem 0.5rem',
                        borderRadius: '1rem',
                        fontSize: '0.75rem',
                        fontWeight: 600,
                        backgroundColor: j.activa ? '#e8f5e9' : '#ffebee',
                        color: j.activa ? '#2e7d32' : '#c62828',
                      }}
                    >
                      {j.activa ? 'ACTIVA' : 'CERRADA'}
                    </span>
                  </div>

                  <div style={{ fontSize: '0.9rem', color: 'var(--neutral-dark)' }}>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.5rem',
                        marginBottom: '0.5rem',
                      }}
                    >
                      <CalendarDays size={16} color="var(--neutral-gray)" />
                      {new Date(j.fecha).toLocaleDateString('es-VE')}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                      <Activity size={16} color="var(--neutral-gray)" />
                      {projects.find((p) => p.id === j.proyecto_id)?.nombre ||
                        'Proyecto Desconocido'}
                    </div>
                  </div>

                  <div
                    style={{
                      backgroundColor: 'var(--neutral-light)',
                      padding: '0.75rem',
                      borderRadius: 'var(--radius-sm)',
                      fontSize: '0.85rem',
                    }}
                  >
                    <strong>Beneficios:</strong> {j.beneficios_entregados}
                  </div>

                  <div
                    style={{
                      marginTop: 'auto',
                      paddingTop: '1rem',
                      borderTop: '1px solid var(--border-color)',
                      display: 'flex',
                      gap: '0.5rem',
                    }}
                  >
                    <button
                      onClick={() => copyLink(j.id)}
                      disabled={!j.activa}
                      className="btn btn-secondary"
                      style={{
                        flex: 1,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '0.5rem',
                        border: '1px solid var(--border-color)',
                        cursor: j.activa ? 'pointer' : 'not-allowed',
                        padding: '0.5rem',
                        borderRadius: 'var(--radius-sm)',
                        opacity: j.activa ? 1 : 0.5,
                        fontSize: '0.85rem',
                      }}
                    >
                      <LinkIcon size={14} />
                      Enlace
                    </button>
                    <button
                      onClick={() => handleOpenDetails(j)}
                      className="btn btn-secondary"
                      style={{
                        flex: 1,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '0.5rem',
                        border: '1px solid var(--border-color)',
                        cursor: 'pointer',
                        padding: '0.5rem',
                        borderRadius: 'var(--radius-sm)',
                        fontSize: '0.85rem',
                      }}
                    >
                      <Eye size={14} />
                      Detalles
                    </button>
                    <button
                      onClick={() => toggleStatus(j)}
                      className="btn"
                      style={{
                        flex: 1,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '0.5rem',
                        backgroundColor: j.activa ? '#ffebee' : '#e8f5e9',
                        color: j.activa ? '#c62828' : '#2e7d32',
                        border: 'none',
                        cursor: 'pointer',
                        padding: '0.5rem',
                        borderRadius: 'var(--radius-sm)',
                        fontSize: '0.85rem',
                      }}
                    >
                      <Power size={14} />
                      {j.activa ? 'Desactivar' : 'Activar'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {selectedJornadaForDetails && (
        <div
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: 'rgba(0, 0, 0, 0.5)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1000,
            padding: '1.5rem',
          }}
        >
          <div
            style={{
              backgroundColor: '#fff',
              borderRadius: 'var(--radius-lg)',
              width: '100%',
              maxWidth: '950px',
              maxHeight: '90vh',
              display: 'flex',
              flexDirection: 'column',
              boxShadow: 'var(--shadow-lg)',
              overflow: 'hidden',
            }}
          >
            {/* Cabecera del Modal */}
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                padding: '1.25rem 1.5rem',
                borderBottom: '1px solid var(--border-color)',
                backgroundColor: 'var(--neutral-light)',
              }}
            >
              <div>
                <h3
                  style={{
                    margin: 0,
                    color: 'var(--primary)',
                    fontSize: '1.25rem',
                    fontWeight: 700,
                  }}
                >
                  Detalles de Asistencia: {selectedJornadaForDetails.nombre}
                </h3>
                <span style={{ fontSize: '0.85rem', color: 'var(--neutral-gray)' }}>
                  Beneficios Habilitados: {selectedJornadaForDetails.beneficios_entregados}
                </span>
              </div>
              <button
                onClick={() => setSelectedJornadaForDetails(null)}
                style={{
                  border: 'none',
                  background: 'none',
                  cursor: 'pointer',
                  padding: '0.25rem',
                  display: 'flex',
                  alignItems: 'center',
                  color: 'var(--neutral-gray)',
                }}
              >
                <X size={24} />
              </button>
            </div>

            {/* Cuerpo del Modal */}
            <div style={{ padding: '1.5rem', overflowY: 'auto', flex: 1 }}>
              {loadingDetails ? (
                <div style={{ textAlign: 'center', padding: '3rem', opacity: 0.7 }}>
                  Cargando entregas...
                </div>
              ) : (
                <div>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      marginBottom: '1rem',
                    }}
                  >
                    <span style={{ fontWeight: 600, color: 'var(--neutral-dark)' }}>
                      Participantes Registrados ({jornadaBeneficiaries.length})
                    </span>
                    <button
                      className="btn btn-secondary"
                      onClick={handleExportPDF}
                      disabled={jornadaBeneficiaries.length === 0}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.5rem',
                        padding: '0.5rem 1rem',
                      }}
                    >
                      <Download size={16} /> Exportar PDF de la Actividad
                    </button>
                  </div>

                  {jornadaBeneficiaries.length === 0 ? (
                    <div
                      style={{
                        textAlign: 'center',
                        padding: '3rem',
                        border: '1px dashed var(--border-color)',
                        borderRadius: 'var(--radius-md)',
                        color: 'var(--neutral-gray)',
                      }}
                    >
                      No se han registrado participantes en esta actividad.
                    </div>
                  ) : (
                    <div style={{ overflowX: 'auto' }}>
                      <table
                        style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.9rem' }}
                      >
                        <thead>
                          <tr
                            style={{
                              borderBottom: '2px solid var(--border-color)',
                              textAlign: 'left',
                              backgroundColor: 'var(--neutral-light)',
                            }}
                          >
                            <th style={{ padding: '0.75rem' }}>Cédula</th>
                            <th style={{ padding: '0.75rem' }}>Nombre Completo</th>
                            <th style={{ padding: '0.75rem' }}>Sexo</th>
                            <th style={{ padding: '0.75rem' }}>F. Nacimiento</th>
                            <th style={{ padding: '0.75rem' }}>Donaciones</th>
                            <th style={{ padding: '0.75rem' }}>Fecha/Hora</th>
                            <th style={{ padding: '0.75rem' }}>IP Captura</th>
                            <th style={{ padding: '0.75rem' }}>Firma</th>
                          </tr>
                        </thead>
                        <tbody>
                          {jornadaBeneficiaries.map((b) => (
                            <tr
                              key={b.id}
                              style={{ borderBottom: '1px solid var(--border-color)' }}
                            >
                              <td style={{ padding: '0.75rem', fontWeight: 600 }}>{b.cedula}</td>
                              <td style={{ padding: '0.75rem' }}>
                                {b.nombre} {b.apellido}
                              </td>
                              <td style={{ padding: '0.75rem' }}>{b.sexo}</td>
                              <td style={{ padding: '0.75rem' }}>
                                {new Date(b.fecha_nacimiento).toLocaleDateString('es-VE')}
                              </td>
                              <td style={{ padding: '0.75rem' }}>
                                <div style={{ display: 'flex', gap: '0.2rem', flexWrap: 'wrap' }}>
                                  {b.tipo_donacion?.map((t, idx) => (
                                    <span
                                      key={idx}
                                      style={{
                                        fontSize: '0.75rem',
                                        backgroundColor: '#e3f2fd',
                                        color: '#1565c0',
                                        padding: '0.1rem 0.3rem',
                                        borderRadius: '4px',
                                        fontWeight: 600,
                                      }}
                                    >
                                      {t}
                                    </span>
                                  ))}
                                </div>
                              </td>
                              <td
                                style={{
                                  padding: '0.75rem',
                                  fontSize: '0.8rem',
                                  color: 'var(--neutral-gray)',
                                }}
                              >
                                {new Date(b.created_at || '').toLocaleString('es-VE')}
                              </td>
                              <td
                                style={{
                                  padding: '0.75rem',
                                  fontSize: '0.8rem',
                                  color: 'var(--neutral-gray)',
                                }}
                              >
                                {b.ip_captura || 'N/A'}
                              </td>
                              <td style={{ padding: '0.75rem' }}>
                                {b.url_firma ? (
                                  <div
                                    style={{
                                      width: '60px',
                                      height: '30px',
                                      border: '1px solid var(--border-color)',
                                      borderRadius: '4px',
                                      backgroundImage: `url(${b.url_firma})`,
                                      backgroundSize: 'contain',
                                      backgroundRepeat: 'no-repeat',
                                      backgroundPosition: 'center',
                                      backgroundColor: '#fff',
                                    }}
                                  />
                                ) : (
                                  <span style={{ fontSize: '0.75rem', opacity: 0.5 }}>
                                    Sin firma
                                  </span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Pie del Modal */}
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                padding: '1rem 1.5rem',
                borderTop: '1px solid var(--border-color)',
                backgroundColor: 'var(--neutral-light)',
              }}
            >
              <button
                className="btn btn-danger"
                onClick={() => setShowDeleteConfirm(true)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.5rem',
                  backgroundColor: 'var(--danger)',
                  color: '#fff',
                  border: 'none',
                }}
              >
                <Trash2 size={16} /> Eliminar Actividad
              </button>
              <button
                className="btn btn-secondary"
                onClick={() => setSelectedJornadaForDetails(null)}
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}

      {showDeleteConfirm && selectedJornadaForDetails && (
        <div
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: 'rgba(0, 0, 0, 0.6)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1100,
            padding: '1.5rem',
          }}
        >
          <div
            style={{
              backgroundColor: '#fff',
              borderRadius: 'var(--radius-lg)',
              padding: '2rem',
              maxWidth: '500px',
              width: '100%',
              boxShadow: 'var(--shadow-lg)',
            }}
          >
            <h3
              style={{
                marginTop: 0,
                color: 'var(--danger)',
                display: 'flex',
                alignItems: 'center',
                gap: '0.5rem',
              }}
            >
              <Trash2 size={24} /> ¿Confirmar Eliminación?
            </h3>
            <p style={{ margin: '1rem 0', color: 'var(--neutral-dark)' }}>
              Estás a punto de eliminar la actividad{' '}
              <strong>{selectedJornadaForDetails.nombre}</strong>. Esta acción es irreversible.
            </p>

            <div
              style={{
                backgroundColor: 'var(--neutral-light)',
                padding: '1rem',
                borderRadius: 'var(--radius-md)',
                marginBottom: '1.5rem',
                border: '1px solid var(--border-color)',
              }}
            >
              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.75rem',
                  cursor: 'pointer',
                  fontWeight: 600,
                }}
              >
                <input
                  type="checkbox"
                  checked={deleteBeneficiariesOpt}
                  onChange={(e) => setDeleteBeneficiariesOpt(e.target.checked)}
                  style={{ width: '18px', height: '18px', cursor: 'pointer' }}
                />
                <span>
                  También borrar los miembros y participantes asociados en la Base de Datos
                </span>
              </label>
              <p
                style={{
                  margin: '0.5rem 0 0 1.85rem',
                  fontSize: '0.8rem',
                  color: 'var(--neutral-gray)',
                }}
              >
                {deleteBeneficiariesOpt
                  ? 'Se eliminarán de forma permanente todos los participantes registrados en esta actividad.'
                  : 'Los miembros y participantes se conservarán en la base de datos pero se desvincularán de esta actividad.'}
              </p>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '1rem' }}>
              <button
                className="btn btn-secondary"
                disabled={deletingJornada}
                onClick={() => {
                  setShowDeleteConfirm(false);
                  setDeleteBeneficiariesOpt(false);
                }}
              >
                Cancelar
              </button>
              <button
                className="btn btn-danger"
                disabled={deletingJornada}
                onClick={handleConfirmDeleteJornada}
                style={{
                  backgroundColor: 'var(--danger)',
                  color: '#fff',
                  border: 'none',
                }}
              >
                {deletingJornada ? 'Eliminando...' : 'Sí, Eliminar'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
