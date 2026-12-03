'use client';

// PROTOTYPE — Variant B · "Organigrama visual".
// Classic top-down box-and-line chart. Pan by scrolling, zoom with the toolbar.
// Clicking a box opens the Unidad in a centred modal; edits happen as steps inside the modal.

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Archive, FolderInput, Lock, Maximize2, Minus, Plus, UserPlus, X } from 'lucide-react';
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
} from './shared';

export const name = 'Organigrama visual';

export type Step = 'detail' | 'assign' | 'add' | 'move' | 'archive';

export function VariantB() {
  const org = useOrg();
  const roots = org.raicesAlcance;
  const [zoom, setZoom] = useState(0.85);
  const [collapsed, setCollapsed] = useState<Set<string>>(
    new Set(['u-jad', 'u-ado', 'u-ala', 'u-nin', 'u-eva']),
  );
  const [showArchived, setShowArchived] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [step, setStep] = useState<Step>('detail');
  const canvasRef = useRef<HTMLDivElement>(null);
  // Start centred on the root: the chart is usually much wider than the screen.
  useEffect(() => {
    const el = canvasRef.current;
    if (el) el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2;
  }, [org.viewAs]);

  if (roots.length === 0) {
    return (
      <div className="orgB">
        <NoAlcanceNotice />
      </div>
    );
  }

  const toggle = (id: string) =>
    setCollapsed((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const open = (id: string) => {
    setOpenId(id);
    setStep('detail');
  };

  const renderBox = (u: Unidad): ReactNode => {
    const kids = org.hijos(u.id, showArchived);
    const isCollapsed = collapsed.has(u.id);
    const lideres = org.lideres(u.id).map((a) => a.personaId);
    const tipo = org.tipoNombre(u).toLowerCase();
    return (
      <li key={u.id}>
        <div className={`orgB-box orgB-box--${tipo} ${u.archivada ? 'is-archived' : ''}`}>
          <button type="button" className="orgB-box-main" onClick={() => open(u.id)}>
            <span className="orgB-box-type">
              {org.tipoNombre(u)}
              {u.archivada && ' · archivada'}
            </span>
            <span className="orgB-box-name">{u.nombre}</span>
            {lideres.length > 0 ? (
              <span className="orgB-box-leaders">
                <AvatarStack ids={lideres} max={3} size={24} />
                <span className="orgB-box-leader-names">
                  {lideres
                    .slice(0, 2)
                    .map((id) => org.persona(id).nombre.split(' ')[0])
                    .join(' · ')}
                  {lideres.length > 2 && ` +${lideres.length - 2}`}
                </span>
              </span>
            ) : (
              <span className="orgB-box-leaders orgp-muted">Sin líder</span>
            )}
            <span className="orgB-box-count">{org.activas(u.id).length} personas</span>
          </button>
          {kids.length > 0 && (
            <button
              type="button"
              className="orgB-box-toggle"
              aria-expanded={!isCollapsed}
              aria-label={
                isCollapsed ? `Mostrar ${kids.length} sub-unidades` : 'Ocultar sub-unidades'
              }
              onClick={() => toggle(u.id)}
            >
              {isCollapsed ? `+${kids.length}` : '−'}
            </button>
          )}
        </div>
        {kids.length > 0 && !isCollapsed && <ul>{kids.map((k) => renderBox(k))}</ul>}
      </li>
    );
  };

  const allIds = org.state.unidades.map((u) => u.id);

  return (
    <div className="orgB">
      <header className="orgB-head">
        <div>
          <h1>Estructura y Ministerios</h1>
          <p>
            {org.viewAs === 'admin'
              ? 'Haz clic en una Unidad para ver su gente y editarla.'
              : `Tu Alcance: ${roots
                  .map((r) =>
                    org
                      .ruta(r)
                      .map((x) => x.nombre)
                      .join(' › '),
                  )
                  .join(', ')}`}
          </p>
        </div>
        <div className="orgB-tools" role="toolbar" aria-label="Vista">
          <button type="button" className="btn btn-outline" onClick={() => setCollapsed(new Set())}>
            Expandir todo
          </button>
          <button
            type="button"
            className="btn btn-outline"
            onClick={() => setCollapsed(new Set(allIds.filter((id) => !roots.includes(id))))}
          >
            Contraer
          </button>
          <label className="orgB-check">
            <input
              type="checkbox"
              checked={showArchived}
              onChange={(e) => setShowArchived(e.target.checked)}
            />
            Archivadas
          </label>
          <span className="orgB-zoom">
            <button
              type="button"
              aria-label="Alejar"
              onClick={() => setZoom((z) => Math.max(0.4, z - 0.15))}
            >
              <Minus size={16} />
            </button>
            <span>{Math.round(zoom * 100)}%</span>
            <button
              type="button"
              aria-label="Acercar"
              onClick={() => setZoom((z) => Math.min(1.4, z + 0.15))}
            >
              <Plus size={16} />
            </button>
            <button type="button" aria-label="Restablecer zoom" onClick={() => setZoom(0.85)}>
              <Maximize2 size={14} />
            </button>
          </span>
        </div>
      </header>

      <div className="orgB-canvas" ref={canvasRef}>
        <div className="orgB-zoomer" style={{ zoom }}>
          {org.viewAs === 'admin' && (
            <div className="orgB-conv">
              <ConvencionNote />
              <span className="orgB-conv-line" aria-hidden="true" />
            </div>
          )}
          <div className="orgB-tree">
            <ul>{roots.map((r) => renderBox(org.unidad(r)))}</ul>
          </div>
        </div>
      </div>

      {openId && (
        <UnidadModal
          unidadId={openId}
          step={step}
          setStep={setStep}
          onClose={() => setOpenId(null)}
          onOpen={open}
        />
      )}
    </div>
  );
}

export function UnidadModal({
  unidadId,
  step,
  setStep,
  onClose,
  onOpen,
}: {
  unidadId: string;
  step: Step;
  setStep: (s: Step) => void;
  onClose: () => void;
  onOpen: (id: string) => void;
}) {
  const org = useOrg();
  const u = org.unidad(unidadId);
  const activas = org.activas(unidadId);
  const lideres = org.lideres(unidadId);
  const otros = activas.filter((a) => !org.cargo(a.cargoId).liderazgo);
  const editable = org.puedeAsignarEn(unidadId);
  // Decision (round 2): a Líder sees the whole structure and its leaders, but the people of
  // a Unidad outside their Alcance stay hidden.
  const visible = org.alcance.has(unidadId);
  const back = () => setStep('detail');

  return (
    <div className="orgB-overlay" onClick={onClose}>
      <div
        className="orgB-modal"
        role="dialog"
        aria-modal="true"
        aria-label={u.nombre}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="orgB-modal-head">
          <div>
            <TipoTag unidadId={unidadId} />
            {u.archivada && <span className="badge badge-warning">Archivada</span>}
            <h2>
              {step === 'detail' && u.nombre}
              {step === 'assign' && 'Asignar Cargo'}
              {step === 'add' && 'Nueva sub-unidad'}
              {step === 'move' && 'Mover Unidad'}
              {step === 'archive' && 'Archivar Unidad'}
            </h2>
            <p className="orgp-muted">
              {org
                .ruta(unidadId)
                .slice(0, -1)
                .map((r) => r.nombre)
                .join(' › ') || 'Raíz del Organigrama'}
            </p>
          </div>
          <button type="button" className="btn-text" aria-label="Cerrar" onClick={onClose}>
            <X size={20} />
          </button>
        </header>

        {step === 'detail' && (
          <div className="orgB-modal-body">
            <div className="orgB-modal-actions">
              {editable && (
                <button type="button" className="btn btn-primary" onClick={() => setStep('assign')}>
                  <UserPlus size={16} /> Asignar Cargo
                </button>
              )}
              {org.puedeEditarEstructura && !u.archivada && (
                <>
                  <button type="button" className="btn btn-outline" onClick={() => setStep('add')}>
                    <Plus size={16} /> Sub-unidad
                  </button>
                  {u.parentId && (
                    <>
                      <button
                        type="button"
                        className="btn btn-outline"
                        onClick={() => setStep('move')}
                      >
                        <FolderInput size={16} /> Mover
                      </button>
                      <button
                        type="button"
                        className="btn btn-outline"
                        onClick={() => setStep('archive')}
                      >
                        <Archive size={16} /> Archivar
                      </button>
                    </>
                  )}
                </>
              )}
            </div>

            <div className="orgB-modal-cols">
              <section>
                <h3>Liderazgo</h3>
                {lideres.length === 0 && <p className="orgp-muted">Sin líderes asignados.</p>}
                <ul className="orgB-people">
                  {lideres.map((a) => {
                    const p = org.persona(a.personaId);
                    return (
                      <li key={a.id}>
                        <Avatar nombre={p.nombre} size={36} />
                        <span className="orgB-people-name">
                          <strong>{p.nombre}</strong>
                          <span>
                            <CargoTag cargoId={a.cargoId} />{' '}
                            {visible && <CondicionBadge condicion={p.condicion} />}
                          </span>
                        </span>
                        {org.puedeEditarEstructura && (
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
                {!visible && (
                  <p className="orgp-notice orgB-outside">
                    <Lock size={16} /> Esta Unidad está fuera de tu Alcance: ves su estructura y sus
                    líderes, pero no a sus integrantes.
                  </p>
                )}
                {visible && <h3>Integrantes ({otros.length})</h3>}
                {visible && (
                  <ul className="orgB-people orgB-people--compact">
                    {otros.map((a) => {
                      const p = org.persona(a.personaId);
                      return (
                        <li key={a.id}>
                          <Avatar nombre={p.nombre} size={26} />
                          <span className="orgB-people-name">
                            <span>{p.nombre}</span>
                            <span>
                              <CargoTag cargoId={a.cargoId} />{' '}
                              <CondicionBadge condicion={p.condicion} />
                            </span>
                          </span>
                          {editable && (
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
                )}
              </section>
              <section>
                <h3>Sub-unidades</h3>
                {org.hijos(unidadId, true).length === 0 && <p className="orgp-muted">Ninguna.</p>}
                <ul className="orgB-sublist">
                  {org.hijos(unidadId, true).map((h) => (
                    <li key={h.id}>
                      <button type="button" className="btn-text" onClick={() => onOpen(h.id)}>
                        {h.nombre}
                        {h.archivada && ' (archivada)'}
                      </button>
                    </li>
                  ))}
                </ul>
                {visible && (
                  <>
                    <h3>Historial</h3>
                    <HistoryList unidadId={unidadId} limit={6} />
                  </>
                )}
              </section>
            </div>
          </div>
        )}

        {step !== 'detail' && (
          <div className="orgB-modal-body">
            <button type="button" className="btn-text orgB-backstep" onClick={back}>
              ← Volver a {u.nombre}
            </button>
            {step === 'assign' && (
              <AssignCargoForm unidadId={unidadId} onDone={back} onCancel={back} />
            )}
            {step === 'add' && <AddSubunitForm parentId={unidadId} onDone={back} onCancel={back} />}
            {step === 'move' && <MoveUnitForm unidadId={unidadId} onDone={back} onCancel={back} />}
            {step === 'archive' && (
              <ArchiveUnitForm unidadId={unidadId} onDone={back} onCancel={back} />
            )}
          </div>
        )}
      </div>
    </div>
  );
}
