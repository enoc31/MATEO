import React, { useMemo, useState } from 'react';
import { Building2, Edit3, Plus, Power, Search, X } from 'lucide-react';
import type {
  CuentaTipo,
  PlanCuentaEkklesia,
  UpsertPlanCuentaCommand,
} from '../../services/ekklesiaAccountingTypes';
import '../../components/DataTable.css';

export interface ChartOfAccountsTabProps {
  cuentas: PlanCuentaEkklesia[];
  canManage: boolean;
  onSaveAccount: (cmd: UpsertPlanCuentaCommand) => Promise<void>;
}

const TIPO_LABELS: Record<CuentaTipo, string> = {
  activo: 'Activo',
  pasivo: 'Pasivo',
  patrimonio: 'Patrimonio',
  ingreso: 'Ingresos',
  gasto: 'Gastos',
};

export const ChartOfAccountsTab: React.FC<ChartOfAccountsTabProps> = ({
  cuentas,
  canManage,
  onSaveAccount,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [tipoFilter, setTipoFilter] = useState<'todos' | CuentaTipo>('todos');

  const [showModal, setShowModal] = useState(false);
  const [editingCuenta, setEditingCuenta] = useState<PlanCuentaEkklesia | null>(null);
  const [padreId, setPadreId] = useState<string>('');
  const [codigo, setCodigo] = useState('');
  const [nombre, setNombre] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const parentOptions = useMemo(() => cuentas.filter((c) => c.activa && c.nivel < 4), [cuentas]);

  const filtered = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return cuentas
      .filter((c) => {
        if (tipoFilter !== 'todos' && c.tipo !== tipoFilter) return false;
        if (q && !`${c.codigo} ${c.nombre}`.toLowerCase().includes(q)) return false;
        return true;
      })
      .sort((a, b) => a.codigo.localeCompare(b.codigo, undefined, { numeric: true }));
  }, [cuentas, searchTerm, tipoFilter]);

  const openCreateModal = () => {
    const defaultParent = parentOptions.find((c) => c.codigo === '5.3') ?? parentOptions[0];
    setEditingCuenta(null);
    setPadreId(defaultParent?.id ?? '');
    setCodigo(defaultParent ? `${defaultParent.codigo}.09` : '');
    setNombre('');
    setErrorMsg(null);
    setShowModal(true);
  };

  const openRenameModal = (cuenta: PlanCuentaEkklesia) => {
    setEditingCuenta(cuenta);
    setPadreId(cuenta.cuenta_padre_id ?? '');
    setCodigo(cuenta.codigo);
    setNombre(cuenta.nombre);
    setErrorMsg(null);
    setShowModal(true);
  };

  const handleToggleActive = async (cuenta: PlanCuentaEkklesia) => {
    await onSaveAccount({
      id: cuenta.id,
      codigo: cuenta.codigo,
      nombre: cuenta.nombre,
      tipo: cuenta.tipo,
      naturaleza: cuenta.naturaleza,
      nivel: cuenta.nivel,
      cuenta_padre_id: cuenta.cuenta_padre_id,
      es_imputable: cuenta.es_imputable,
      es_presupuestable: cuenta.es_presupuestable,
      activa: !cuenta.activa,
      cuenta_receptora_id: cuenta.cuenta_receptora_id,
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!codigo.trim() || !nombre.trim()) return;
    setErrorMsg(null);
    setSubmitting(true);
    try {
      if (editingCuenta) {
        await onSaveAccount({
          id: editingCuenta.id,
          codigo: editingCuenta.codigo,
          nombre: nombre.trim(),
          tipo: editingCuenta.tipo,
          naturaleza: editingCuenta.naturaleza,
          nivel: editingCuenta.nivel,
          cuenta_padre_id: editingCuenta.cuenta_padre_id,
          es_imputable: editingCuenta.es_imputable,
          es_presupuestable: editingCuenta.es_presupuestable,
          activa: editingCuenta.activa,
          cuenta_receptora_id: editingCuenta.cuenta_receptora_id,
        });
      } else {
        const parent = cuentas.find((c) => c.id === padreId);
        if (!parent) throw new Error('Debe seleccionar una cuenta padre válida.');
        const nextLevel = Math.min(4, parent.nivel + 1) as 1 | 2 | 3 | 4;
        await onSaveAccount({
          codigo: codigo.trim(),
          nombre: nombre.trim(),
          tipo: parent.tipo,
          naturaleza: parent.naturaleza,
          nivel: nextLevel,
          cuenta_padre_id: parent.id,
          es_imputable: nextLevel >= 3,
          es_presupuestable: parent.tipo === 'gasto' && nextLevel >= 3,
          activa: true,
        });
      }
      setShowModal(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo guardar la cuenta.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mdt-wrapper" data-testid="chart-of-accounts-tab">
      <div className="mdt-card">
        <div className="mdt-toolbar" style={{ flexWrap: 'wrap', gap: '0.6rem' }}>
          <div className="mdt-toolbar-left" style={{ flexWrap: 'wrap', gap: '0.5rem' }}>
            <div className="mdt-search-box">
              <Search size={16} className="mdt-search-icon" />
              <input
                type="text"
                className="mdt-search-input"
                placeholder="Buscar cuenta por código o nombre..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                aria-label="Buscar en plan de cuentas"
              />
            </div>

            <select
              className="mdt-filter-select"
              aria-label="Filtrar por clase contable"
              value={tipoFilter}
              onChange={(e) => setTipoFilter(e.target.value as 'todos' | CuentaTipo)}
            >
              <option value="todos">Todas las clases (1–5)</option>
              <option value="activo">1 · Activo</option>
              <option value="pasivo">2 · Pasivo</option>
              <option value="patrimonio">3 · Patrimonio</option>
              <option value="ingreso">4 · Ingresos</option>
              <option value="gasto">5 · Gastos</option>
            </select>
          </div>

          <div className="mdt-toolbar-actions">
            {canManage && (
              <button
                type="button"
                className="btn btn-primary"
                onClick={openCreateModal}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.35rem',
                  fontSize: '0.84rem',
                }}
              >
                <Plus size={15} /> Nueva Subcuenta
              </button>
            )}
          </div>
        </div>

        <div className="mdt-table-scroll">
          <table className="mdt-table">
            <thead>
              <tr>
                <th>Código y Nombre</th>
                <th>Tipo / Naturaleza</th>
                <th>Propiedades</th>
                <th>Estado</th>
                {canManage && <th className="mdt-align-right">Acciones</th>}
              </tr>
            </thead>
            <tbody>
              {filtered.map((cta) => {
                const indentRem = (cta.nivel - 1) * 1.15;
                const isGroup = cta.nivel <= 2;

                return (
                  <tr
                    key={cta.id}
                    className="mdt-row"
                    style={{
                      backgroundColor: isGroup ? '#f8fafc' : undefined,
                      opacity: cta.activa ? 1 : 0.6,
                    }}
                  >
                    <td>
                      <div
                        style={{
                          paddingLeft: `${indentRem}rem`,
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.45rem',
                          fontWeight: isGroup ? 800 : 600,
                        }}
                      >
                        <span
                          className="font-numeric"
                          style={{ color: 'var(--primary)', minWidth: '58px' }}
                        >
                          {cta.codigo}
                        </span>
                        <span>{cta.nombre}</span>
                      </div>
                    </td>
                    <td>
                      <div className="mdt-primary-text">{TIPO_LABELS[cta.tipo]}</div>
                      <div className="mdt-secondary-text" style={{ textTransform: 'capitalize' }}>
                        {cta.naturaleza} · Nivel {cta.nivel}
                      </div>
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: '0.3rem', flexWrap: 'wrap' }}>
                        {cta.es_imputable && (
                          <span
                            style={{
                              fontSize: '0.7rem',
                              fontWeight: 700,
                              padding: '0.1rem 0.45rem',
                              borderRadius: '999px',
                              backgroundColor: '#e0f2fe',
                              color: '#0369a1',
                            }}
                          >
                            Imputable
                          </span>
                        )}
                        {cta.es_presupuestable && (
                          <span
                            style={{
                              fontSize: '0.7rem',
                              fontWeight: 700,
                              padding: '0.1rem 0.45rem',
                              borderRadius: '999px',
                              backgroundColor: '#fef3c7',
                              color: '#92400e',
                            }}
                          >
                            Presupuestable
                          </span>
                        )}
                        {cta.cuenta_receptora_id && (
                          <span
                            style={{
                              fontSize: '0.7rem',
                              fontWeight: 700,
                              padding: '0.1rem 0.45rem',
                              borderRadius: '999px',
                              backgroundColor: '#dcfce7',
                              color: '#166534',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '0.2rem',
                            }}
                          >
                            <Building2 size={11} /> Banco vinculado
                          </span>
                        )}
                      </div>
                    </td>
                    <td>
                      <span
                        className={`mdt-pill ${cta.activa ? 'mdt-pill--baptized' : 'mdt-pill--danger'}`}
                      >
                        <span className="mdt-pill-dot" />
                        {cta.activa ? 'Activa' : 'Inactiva'}
                      </span>
                    </td>
                    {canManage && (
                      <td>
                        <div
                          className="mdt-actions-cell"
                          style={{ display: 'flex', gap: '0.3rem', justifyContent: 'flex-end' }}
                        >
                          <button
                            type="button"
                            className="btn btn-outline"
                            style={{
                              padding: '0.25rem 0.55rem',
                              fontSize: '0.75rem',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '0.2rem',
                            }}
                            onClick={() => openRenameModal(cta)}
                          >
                            <Edit3 size={12} /> Renombrar
                          </button>
                          {cta.nivel >= 3 && (
                            <button
                              type="button"
                              className="btn btn-outline"
                              style={{
                                padding: '0.25rem 0.55rem',
                                fontSize: '0.75rem',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '0.2rem',
                              }}
                              onClick={() => void handleToggleActive(cta)}
                            >
                              <Power size={12} /> {cta.activa ? 'Desactivar' : 'Activar'}
                            </button>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {showModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="account-modal-title"
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.55)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '1rem',
            zIndex: 1000,
          }}
        >
          <form
            className="card"
            onSubmit={(e) => void handleSubmit(e)}
            style={{
              width: '100%',
              maxWidth: '480px',
              padding: '1.35rem',
              display: 'grid',
              gap: '0.85rem',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h2
                id="account-modal-title"
                style={{ margin: 0, fontSize: '1.1rem', fontWeight: 800, color: 'var(--primary)' }}
              >
                {editingCuenta
                  ? `Renombrar Cuenta ${editingCuenta.codigo}`
                  : 'Nueva Subcuenta Contable'}
              </h2>
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => setShowModal(false)}
                aria-label="Cerrar modal de cuenta"
                style={{ padding: '0.3rem' }}
              >
                <X size={17} />
              </button>
            </div>

            {errorMsg && (
              <div
                role="alert"
                style={{
                  padding: '0.65rem 0.85rem',
                  borderRadius: '8px',
                  backgroundColor: '#fee2e2',
                  color: '#b91c1c',
                  fontSize: '0.82rem',
                  fontWeight: 600,
                }}
              >
                {errorMsg}
              </div>
            )}

            {!editingCuenta && (
              <>
                <label
                  style={{ display: 'grid', gap: '0.3rem', fontSize: '0.82rem', fontWeight: 600 }}
                >
                  Cuenta Padre
                  <select
                    className="form-control"
                    value={padreId}
                    onChange={(e) => setPadreId(e.target.value)}
                    required
                  >
                    {parentOptions.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.codigo} — {p.nombre}
                      </option>
                    ))}
                  </select>
                </label>

                <label
                  style={{ display: 'grid', gap: '0.3rem', fontSize: '0.82rem', fontWeight: 600 }}
                >
                  Código de Subcuenta
                  <input
                    type="text"
                    className="form-control font-numeric"
                    placeholder="Ej: 5.3.05"
                    value={codigo}
                    onChange={(e) => setCodigo(e.target.value)}
                    required
                  />
                </label>
              </>
            )}

            <label style={{ display: 'grid', gap: '0.3rem', fontSize: '0.82rem', fontWeight: 600 }}>
              Nombre de la Cuenta
              <input
                type="text"
                className="form-control"
                placeholder="Ej: Ministerio de Comunicaciones y Transmisión"
                value={nombre}
                onChange={(e) => setNombre(e.target.value)}
                required
              />
            </label>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => setShowModal(false)}
                disabled={submitting}
              >
                Cancelar
              </button>
              <button type="submit" className="btn btn-primary" disabled={submitting}>
                {submitting ? 'Guardando...' : 'Guardar Cuenta'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
