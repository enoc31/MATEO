'use client';

// PROTOTYPE — Variant A · "Árbol + panel".
// Explorer-style collapsible tree on the left; the selected Unidad's detail on the right;
// every edit opens in a drawer that slides over the detail panel.

import { useState } from 'react';
import {
  Archive,
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  FolderInput,
  Plus,
  Search,
  UserPlus,
  X,
} from 'lucide-react';
import { useOrg, type Unidad } from './orgStore';
import {
  AddSubunitForm,
  ArchiveUnitForm,
  AssignCargoForm,
  Avatar,
  AvatarStack,
  CargoTag,
  CondicionBadge,
  ConvencionNote,
  HistoryList,
  MoveUnitForm,
  NoAlcanceNotice,
  TipoTag,
  fmt,
} from './shared';

export const name = 'Árbol + panel';

type Drawer = null | 'assign' | 'add' | 'move' | 'archive';

export function VariantA() {
  const org = useOrg();
  const roots = org.raicesAlcance;
  const [selected, setSelected] = useState<string>(roots[0] ?? 'u-root');
  const [expanded, setExpanded] = useState<Set<string>>(new Set(['u-root', 'u-jov']));
  const [query, setQuery] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [drawer, setDrawer] = useState<Drawer>(null);
  const [mobilePane, setMobilePane] = useState<'tree' | 'detail'>('tree');

  if (roots.length === 0) {
    return (
      <div className="orgA">
        <NoAlcanceNotice />
      </div>
    );
  }
  const current = org.alcance.has(selected) ? selected : roots[0];

  const q = query.trim().toLowerCase();
  const matches = (u: Unidad): boolean =>
    !q ||
    u.nombre.toLowerCase().includes(q) ||
    org.hijos(u.id, showArchived).some((h) => matches(h));

  const toggle = (id: string) =>
    setExpanded((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const select = (id: string) => {
    setSelected(id);
    setDrawer(null);
    setMobilePane('detail');
  };

  const renderNode = (u: Unidad, depth: number) => {
    if (!matches(u)) return null;
    const kids = org.hijos(u.id, showArchived);
    const open = expanded.has(u.id) || q.length > 0;
    const lideres = org.lideres(u.id).map((a) => a.personaId);
    return (
      <li key={u.id}>
        <div
          className={`orgA-row ${u.id === current ? 'is-selected' : ''} ${u.archivada ? 'is-archived' : ''}`}
          style={{ paddingLeft: 8 + depth * 18 }}
        >
          {kids.length > 0 ? (
            <button
              type="button"
              className="orgA-chev"
              aria-label={open ? 'Contraer' : 'Expandir'}
              aria-expanded={open}
              onClick={() => toggle(u.id)}
            >
              {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
            </button>
          ) : (
            <span className="orgA-chev-spacer" />
          )}
          <button type="button" className="orgA-row-main" onClick={() => select(u.id)}>
            <span className="orgA-row-name">{u.nombre}</span>
            <span className="orgA-row-meta">
              {org.tipoNombre(u)}
              {u.archivada && ' · archivada'}
            </span>
          </button>
          {lideres.length > 0 && <AvatarStack ids={lideres} max={2} size={22} />}
        </div>
        {open && kids.length > 0 && <ul>{kids.map((k) => renderNode(k, depth + 1))}</ul>}
      </li>
    );
  };

  const u = org.unidad(current);
  const ruta = org.ruta(current);
  const lideres = org.lideres(current);
  const otros = org.activas(current).filter((a) => !org.cargo(a.cargoId).liderazgo);
  const subs = org.hijos(current, showArchived);
  const editable = org.puedeAsignarEn(current);

  return (
    <div className={`orgA orgA--${mobilePane}`}>
      <header className="orgA-head">
        <div>
          <h1>Estructura y Ministerios</h1>
          <p>Organigrama de {org.unidad('u-root').nombre}</p>
        </div>
      </header>

      <div className="orgA-body">
        <aside className="orgA-tree card" aria-label="Organigrama">
          <div className="orgA-search">
            <Search size={16} />
            <input
              placeholder="Buscar Unidad…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Buscar Unidad"
            />
          </div>
          <label className="orgA-toggle">
            <input
              type="checkbox"
              checked={showArchived}
              onChange={(e) => setShowArchived(e.target.checked)}
            />
            Mostrar archivadas
          </label>
          {org.viewAs === 'admin' ? (
            <ConvencionNote compact />
          ) : (
            <p className="orgA-scope">
              Tu Alcance:{' '}
              {roots
                .map((r) =>
                  org
                    .ruta(r)
                    .map((x) => x.nombre)
                    .join(' › '),
                )
                .join(', ')}
            </p>
          )}
          <ul className="orgA-treelist">{roots.map((r) => renderNode(org.unidad(r), 0))}</ul>
        </aside>

        <section className="orgA-detail card" aria-label="Detalle de la Unidad">
          <button
            type="button"
            className="orgA-back btn-text"
            onClick={() => setMobilePane('tree')}
          >
            <ArrowLeft size={16} /> Organigrama
          </button>
          <nav className="orgA-crumbs" aria-label="Ruta">
            {ruta.map((r, i) => (
              <span key={r.id}>
                {i > 0 && ' › '}
                {org.alcance.has(r.id) && r.id !== current ? (
                  <button type="button" className="btn-text" onClick={() => select(r.id)}>
                    {r.nombre}
                  </button>
                ) : (
                  <span>{r.nombre}</span>
                )}
              </span>
            ))}
          </nav>
          <div className="orgA-title">
            <div>
              <TipoTag unidadId={current} />
              {u.archivada && <span className="badge badge-warning">Archivada</span>}
              <h2>{u.nombre}</h2>
              <p className="orgp-muted">
                {org.activas(current).length} personas con Cargo · {org.personasEnRama(current)} en
                toda la rama
              </p>
            </div>
            <div className="orgA-actions">
              {editable && (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => setDrawer('assign')}
                >
                  <UserPlus size={16} /> Asignar Cargo
                </button>
              )}
              {org.puedeEditarEstructura && !u.archivada && (
                <>
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => setDrawer('add')}
                  >
                    <Plus size={16} /> Sub-unidad
                  </button>
                  {u.parentId && (
                    <>
                      <button
                        type="button"
                        className="btn btn-outline"
                        onClick={() => setDrawer('move')}
                      >
                        <FolderInput size={16} /> Mover
                      </button>
                      <button
                        type="button"
                        className="btn btn-outline"
                        onClick={() => setDrawer('archive')}
                      >
                        <Archive size={16} /> Archivar
                      </button>
                    </>
                  )}
                </>
              )}
            </div>
          </div>

          <h3 className="orgA-h3">Liderazgo</h3>
          {lideres.length === 0 ? (
            <p className="orgp-muted">Sin líderes asignados.</p>
          ) : (
            <div className="orgA-leaders">
              {lideres.map((a) => {
                const p = org.persona(a.personaId);
                return (
                  <div key={a.id} className="orgA-leader">
                    <Avatar nombre={p.nombre} size={44} />
                    <div>
                      <strong>{p.nombre}</strong>
                      <div>
                        <CargoTag cargoId={a.cargoId} /> <CondicionBadge condicion={p.condicion} />
                      </div>
                      <span className="orgp-muted">desde {fmt(a.desde)}</span>
                    </div>
                    {org.puedeEditarEstructura && (
                      <button
                        type="button"
                        className="orgA-end"
                        title="Terminar Cargo"
                        aria-label={`Terminar Cargo de ${p.nombre}`}
                        onClick={() => org.terminarCargo(a.id)}
                      >
                        <X size={14} />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <h3 className="orgA-h3">Integrantes ({otros.length})</h3>
          {otros.length === 0 ? (
            <p className="orgp-muted">Nadie más con Cargo en esta Unidad.</p>
          ) : (
            <div className="table-container">
              <table className="table orgA-table">
                <thead>
                  <tr>
                    <th>Persona</th>
                    <th>Condición</th>
                    <th>Cargo</th>
                    <th>Desde</th>
                    <th aria-label="Acciones" />
                  </tr>
                </thead>
                <tbody>
                  {otros.map((a) => {
                    const p = org.persona(a.personaId);
                    return (
                      <tr key={a.id}>
                        <td>
                          <span className="orgA-person">
                            <Avatar nombre={p.nombre} size={26} /> {p.nombre}
                          </span>
                        </td>
                        <td>
                          <CondicionBadge condicion={p.condicion} />
                        </td>
                        <td>
                          <CargoTag cargoId={a.cargoId} />
                        </td>
                        <td>{fmt(a.desde)}</td>
                        <td>
                          {editable && (
                            <button
                              type="button"
                              className="btn-text"
                              onClick={() => org.terminarCargo(a.id)}
                            >
                              Terminar
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {subs.length > 0 && (
            <>
              <h3 className="orgA-h3">Sub-unidades ({subs.length})</h3>
              <div className="orgA-subs">
                {subs.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    className={`orgA-sub ${s.archivada ? 'is-archived' : ''}`}
                    onClick={() => {
                      setExpanded((e) => new Set(e).add(current));
                      select(s.id);
                    }}
                  >
                    <strong>{s.nombre}</strong>
                    <span className="orgp-muted">
                      {org.tipoNombre(s)} · {org.activas(s.id).length} personas
                    </span>
                  </button>
                ))}
              </div>
            </>
          )}

          <details className="orgA-hist">
            <summary>Historial de Cargos</summary>
            <HistoryList unidadId={current} />
          </details>

          {drawer && (
            <div className="orgA-drawer" role="dialog" aria-label="Editar">
              <div className="orgA-drawer-head">
                <h3>
                  {drawer === 'assign' && 'Asignar Cargo'}
                  {drawer === 'add' && 'Nueva sub-unidad'}
                  {drawer === 'move' && 'Mover Unidad'}
                  {drawer === 'archive' && 'Archivar Unidad'}
                </h3>
                <button
                  type="button"
                  className="btn-text"
                  aria-label="Cerrar"
                  onClick={() => setDrawer(null)}
                >
                  <X size={18} />
                </button>
              </div>
              {drawer === 'assign' && (
                <AssignCargoForm
                  unidadId={current}
                  onDone={() => setDrawer(null)}
                  onCancel={() => setDrawer(null)}
                />
              )}
              {drawer === 'add' && (
                <AddSubunitForm
                  parentId={current}
                  onDone={(id) => {
                    setExpanded((e) => new Set(e).add(current));
                    setSelected(id);
                    setDrawer(null);
                  }}
                  onCancel={() => setDrawer(null)}
                />
              )}
              {drawer === 'move' && (
                <MoveUnitForm
                  unidadId={current}
                  onDone={() => setDrawer(null)}
                  onCancel={() => setDrawer(null)}
                />
              )}
              {drawer === 'archive' && (
                <ArchiveUnitForm
                  unidadId={current}
                  onDone={() => setDrawer(null)}
                  onCancel={() => setDrawer(null)}
                />
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
