'use client';

// PROTOTYPE — Variant C · "Por niveles".
// Mobile-first drill-down: one Unidad per screen, breadcrumbs to climb back up,
// tabs for Sub-unidades / Personas / Historial, and a floating "+" that opens a bottom sheet.

import { useState } from 'react';
import { ChevronRight, Lock, Plus, X } from 'lucide-react';
import { CARGOS, useOrg } from './orgStore';
import {
  AddSubunitForm,
  ArchiveUnitForm,
  AssignCargoForm,
  Avatar,
  AvatarStack,
  CondicionBadge,
  ConvencionNote,
  HistoryList,
  MoveUnitForm,
  NoAlcanceNotice,
  TipoTag,
  fmt,
} from './shared';

export const name = 'Por niveles';

type Tab = 'subs' | 'personas' | 'hist';
type Sheet = null | 'menu' | 'assign' | 'add' | 'move' | 'archive';

export function VariantC() {
  const org = useOrg();
  const roots = org.raicesAlcance;
  const [currentId, setCurrentId] = useState<string>(roots[0] ?? 'u-root');
  const [tab, setTab] = useState<Tab>('subs');
  const [sheet, setSheet] = useState<Sheet>(null);
  const [showArchived, setShowArchived] = useState(false);

  if (roots.length === 0) {
    return (
      <div className="orgC">
        <NoAlcanceNotice />
      </div>
    );
  }

  const current = org.alcance.has(currentId) ? currentId : roots[0];
  const u = org.unidad(current);
  const ruta = org.ruta(current);
  const lideres = org.lideres(current);
  const activas = org.activas(current);
  const subs = org.hijos(current, showArchived);
  const editable = org.puedeAsignarEn(current);
  const canStructure = org.puedeEditarEstructura && !u.archivada;
  const go = (id: string) => {
    setCurrentId(id);
    setTab(org.hijos(id, false).length > 0 ? 'subs' : 'personas');
    setSheet(null);
  };

  const grupos = CARGOS.map((c) => ({
    cargo: c,
    items: activas.filter((a) => a.cargoId === c.id),
  })).filter((g) => g.items.length > 0);

  return (
    <div className="orgC">
      <nav className="orgC-crumbs" aria-label="Ruta">
        {ruta.map((r, i) => {
          const reachable = org.alcance.has(r.id);
          const last = i === ruta.length - 1;
          return (
            <span key={r.id} className="orgC-crumb">
              {i > 0 && <ChevronRight size={14} aria-hidden="true" />}
              {last ? (
                <span aria-current="page">{r.nombre}</span>
              ) : reachable ? (
                <button type="button" onClick={() => go(r.id)}>
                  {r.nombre}
                </button>
              ) : (
                <span className="orgC-crumb-locked" title="Fuera de tu Alcance">
                  <Lock size={12} /> {r.nombre}
                </span>
              )}
            </span>
          );
        })}
      </nav>

      {current === 'u-root' && <ConvencionNote />}

      <section className="orgC-hero">
        <TipoTag unidadId={current} />
        {u.archivada && <span className="badge badge-warning">Archivada</span>}
        <h1>{u.nombre}</h1>
        <p className="orgC-led">Dirigida por</p>
        {lideres.length === 0 ? (
          <p className="orgp-muted">Nadie todavía.</p>
        ) : (
          <ul className="orgC-leaders">
            {lideres.map((a) => {
              const p = org.persona(a.personaId);
              return (
                <li key={a.id}>
                  <Avatar nombre={p.nombre} size={52} />
                  <strong>{p.nombre}</strong>
                  <span>{org.cargo(a.cargoId).nombre}</span>
                </li>
              );
            })}
          </ul>
        )}
        <div className="orgC-stats">
          <span>
            <strong>{activas.length}</strong> con Cargo aquí
          </span>
          <span>
            <strong>{org.personasEnRama(current)}</strong> en toda la rama
          </span>
          <span>
            <strong>{org.hijos(current, false).length}</strong> sub-unidades
          </span>
        </div>
      </section>

      <div className="orgC-tabs" role="tablist">
        {(
          [
            ['subs', `Sub-unidades (${org.hijos(current, false).length})`],
            ['personas', `Personas (${activas.length})`],
            ['hist', 'Historial'],
          ] as [Tab, string][]
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            className={tab === key ? 'is-on' : ''}
            onClick={() => setTab(key)}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'subs' && (
        <div className="orgC-panel">
          {subs.length === 0 && <p className="orgp-muted">Esta Unidad no tiene sub-unidades.</p>}
          <ul className="orgC-list">
            {subs.map((s) => {
              const ls = org.lideres(s.id);
              return (
                <li key={s.id}>
                  <button
                    type="button"
                    className={`orgC-row ${s.archivada ? 'is-archived' : ''}`}
                    onClick={() => go(s.id)}
                  >
                    <span className="orgC-row-main">
                      <span className="orgC-row-title">
                        {s.nombre}
                        {s.archivada && <span className="badge badge-warning">Archivada</span>}
                      </span>
                      <span className="orgC-row-sub">
                        {org.tipoNombre(s)} ·{' '}
                        {ls.length > 0
                          ? ls.map((a) => org.persona(a.personaId).nombre).join(', ')
                          : 'sin líder'}
                      </span>
                    </span>
                    {ls.length > 0 && (
                      <AvatarStack ids={ls.map((a) => a.personaId)} max={3} size={28} />
                    )}
                    <span className="orgC-row-count">
                      {org.personasEnRama(s.id)}
                      <small>personas</small>
                    </span>
                    <ChevronRight size={18} className="orgC-row-chev" />
                  </button>
                </li>
              );
            })}
          </ul>
          <label className="orgC-archived">
            <input
              type="checkbox"
              checked={showArchived}
              onChange={(e) => setShowArchived(e.target.checked)}
            />
            Ver también las archivadas
          </label>
        </div>
      )}

      {tab === 'personas' && (
        <div className="orgC-panel">
          {grupos.length === 0 && <p className="orgp-muted">Nadie tiene Cargo en esta Unidad.</p>}
          {grupos.map((g) => (
            <section key={g.cargo.id} className="orgC-group">
              <h3>
                {g.cargo.nombre}
                {g.items.length > 1 ? (/[aeiou]$/.test(g.cargo.nombre) ? 's' : 'es') : ''}{' '}
                {g.cargo.liderazgo && <span className="orgp-cargo orgp-cargo--lid">liderazgo</span>}
              </h3>
              <ul className="orgC-list">
                {g.items.map((a) => {
                  const p = org.persona(a.personaId);
                  const canEnd = g.cargo.liderazgo ? org.puedeEditarEstructura : editable;
                  return (
                    <li key={a.id} className="orgC-person">
                      <Avatar nombre={p.nombre} size={36} />
                      <span className="orgC-row-main">
                        <span className="orgC-row-title">{p.nombre}</span>
                        <span className="orgC-row-sub">
                          <CondicionBadge condicion={p.condicion} /> desde {fmt(a.desde)}
                        </span>
                      </span>
                      {canEnd && (
                        <button
                          type="button"
                          className="btn-text"
                          onClick={() => org.terminarCargo(a.id)}
                        >
                          Terminar
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}

      {tab === 'hist' && (
        <div className="orgC-panel">
          <HistoryList unidadId={current} />
        </div>
      )}

      {(editable || canStructure) && (
        <button
          type="button"
          className="orgC-fab"
          aria-label="Acciones de la Unidad"
          onClick={() => setSheet('menu')}
        >
          <Plus size={26} />
        </button>
      )}

      {sheet && (
        <div className="orgC-sheet-overlay" onClick={() => setSheet(null)}>
          <div
            className="orgC-sheet"
            role="dialog"
            aria-modal="true"
            aria-label="Acciones"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="orgC-sheet-grip" aria-hidden="true" />
            <div className="orgC-sheet-head">
              <h2>
                {sheet === 'menu' && u.nombre}
                {sheet === 'assign' && 'Asignar Cargo'}
                {sheet === 'add' && 'Nueva sub-unidad'}
                {sheet === 'move' && 'Mover Unidad'}
                {sheet === 'archive' && 'Archivar Unidad'}
              </h2>
              <button
                type="button"
                className="btn-text"
                aria-label="Cerrar"
                onClick={() => setSheet(null)}
              >
                <X size={20} />
              </button>
            </div>
            {sheet === 'menu' && (
              <ul className="orgC-menu">
                {editable && (
                  <li>
                    <button type="button" onClick={() => setSheet('assign')}>
                      <strong>Asignar Cargo</strong>
                      <span>Agregar a alguien a esta Unidad o registrar un Visitante</span>
                    </button>
                  </li>
                )}
                {canStructure && (
                  <li>
                    <button type="button" onClick={() => setSheet('add')}>
                      <strong>Nueva sub-unidad</strong>
                      <span>Crear un ministerio, consejo o comité dentro de esta Unidad</span>
                    </button>
                  </li>
                )}
                {canStructure && u.parentId && (
                  <>
                    <li>
                      <button type="button" onClick={() => setSheet('move')}>
                        <strong>Mover</strong>
                        <span>Cambiar de qué Unidad depende, con toda su rama</span>
                      </button>
                    </li>
                    <li>
                      <button
                        type="button"
                        className="is-danger"
                        onClick={() => setSheet('archive')}
                      >
                        <strong>Archivar</strong>
                        <span>Cerrarla conservando su historial</span>
                      </button>
                    </li>
                  </>
                )}
              </ul>
            )}
            {sheet === 'assign' && (
              <AssignCargoForm
                unidadId={current}
                onDone={() => {
                  setSheet(null);
                  setTab('personas');
                }}
                onCancel={() => setSheet('menu')}
              />
            )}
            {sheet === 'add' && (
              <AddSubunitForm
                parentId={current}
                onDone={() => {
                  setSheet(null);
                  setTab('subs');
                }}
                onCancel={() => setSheet('menu')}
              />
            )}
            {sheet === 'move' && (
              <MoveUnitForm
                unidadId={current}
                onDone={() => setSheet(null)}
                onCancel={() => setSheet('menu')}
              />
            )}
            {sheet === 'archive' && (
              <ArchiveUnitForm
                unidadId={current}
                onDone={() => setSheet(null)}
                onCancel={() => setSheet('menu')}
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
