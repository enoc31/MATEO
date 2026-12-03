'use client';

// PROTOTYPE — throwaway. Small pieces shared by the three variants: avatars, badges,
// the form bodies (assign Cargo, add sub-unidad, move, archive) and the history list.
// Each variant decides WHERE these live (drawer, modal, bottom sheet); layout is not shared.

import { useMemo, useState } from 'react';
import { AlertTriangle, Info, Lock, UserPlus } from 'lucide-react';
import {
  CARGOS,
  CONVENCION,
  TIPOS,
  destinosValidos,
  useOrg,
  type Asignacion,
  type Condicion,
} from './orgStore';

const PALETTE = ['#1b5cb6', '#2d6a4f', '#b45309', '#7c3aed', '#be185d', '#0f766e', '#4338ca'];

export function Avatar({ nombre, size = 32 }: { nombre: string; size?: number }) {
  const initials = nombre
    .split(' ')
    .slice(0, 2)
    .map((w) => w[0])
    .join('');
  const color = PALETTE[[...nombre].reduce((n, ch) => n + ch.charCodeAt(0), 0) % PALETTE.length];
  return (
    <span
      className="orgp-avatar"
      style={{ width: size, height: size, background: color, fontSize: size * 0.38 }}
      aria-hidden="true"
    >
      {initials}
    </span>
  );
}

export function AvatarStack({
  ids,
  max = 3,
  size = 26,
}: {
  ids: string[];
  max?: number;
  size?: number;
}) {
  const org = useOrg();
  const shown = ids.slice(0, max);
  return (
    <span className="orgp-stack">
      {shown.map((id) => (
        <Avatar key={id} nombre={org.persona(id).nombre} size={size} />
      ))}
      {ids.length > max && (
        <span className="orgp-stack-more" style={{ width: size, height: size }}>
          +{ids.length - max}
        </span>
      )}
    </span>
  );
}

const CONDICION_CLASS: Record<Condicion, string> = {
  Visitante: 'orgp-cond orgp-cond--vis',
  Congregante: 'orgp-cond orgp-cond--con',
  'Miembro formal': 'orgp-cond orgp-cond--mf',
  Inactivo: 'orgp-cond orgp-cond--ina',
};

export function CondicionBadge({ condicion }: { condicion: Condicion }) {
  return <span className={CONDICION_CLASS[condicion]}>{condicion}</span>;
}

export function CargoTag({ cargoId }: { cargoId: string }) {
  const org = useOrg();
  const c = org.cargo(cargoId);
  return (
    <span className={c.liderazgo ? 'orgp-cargo orgp-cargo--lid' : 'orgp-cargo'}>{c.nombre}</span>
  );
}

export function TipoTag({ unidadId }: { unidadId: string }) {
  const org = useOrg();
  const u = org.unidad(unidadId);
  const nombre = org.tipoNombre(u);
  return <span className={`orgp-tipo orgp-tipo--${nombre.toLowerCase()}`}>{nombre}</span>;
}

export function ConvencionNote({ compact = false }: { compact?: boolean }) {
  return (
    <div className={compact ? 'orgp-conv orgp-conv--compact' : 'orgp-conv'}>
      <span className="orgp-conv-label">Rinde cuentas a</span>
      <strong>{CONVENCION.nombre}</strong>
      {!compact && (
        <span className="orgp-conv-hint">Dato de referencia · sin acceso al sistema</span>
      )}
    </div>
  );
}

export function fmt(fecha: string) {
  const [y, m, d] = fecha.split('-');
  return `${d}/${m}/${y}`;
}

export function NoAlcanceNotice() {
  return (
    <div className="orgp-notice">
      <Lock size={18} />
      <div>
        <strong>Todavía no tienes Alcance</strong>
        <p>
          Tu Usuario no tiene un Cargo de liderazgo activo en ninguna Unidad. Pide a Secretaría que
          te asigne uno para ver tu ministerio.
        </p>
      </div>
    </div>
  );
}

/* ---------- Assign Cargo ---------- */

export function AssignCargoForm({
  unidadId,
  onDone,
  onCancel,
  presetPersonaId,
}: {
  unidadId: string;
  onDone: () => void;
  onCancel: () => void;
  presetPersonaId?: string;
}) {
  const org = useOrg();
  const [query, setQuery] = useState('');
  const [personaId, setPersonaId] = useState<string | null>(presetPersonaId ?? null);
  const [nueva, setNueva] = useState(false);
  const [nuevoNombre, setNuevoNombre] = useState('');
  const [nuevoTel, setNuevoTel] = useState('');
  const permitidos = CARGOS.filter((c) => org.puedeAsignarCargo(c));
  const [cargoId, setCargoId] = useState(permitidos[permitidos.length - 1].id);
  const [desde, setDesde] = useState(new Date().toISOString().slice(0, 10));

  const elegibles = useMemo(() => {
    const q = query.trim().toLowerCase();
    return org
      .personasElegibles()
      .filter((p) => !q || p.nombre.toLowerCase().includes(q))
      .slice(0, 7);
  }, [org, query]);

  const persona = personaId ? org.persona(personaId) : null;
  const cargo = org.cargo(cargoId);
  const previa = personaId
    ? org.activas(unidadId).find((a) => a.personaId === personaId)
    : undefined;
  const condicion: Condicion | null = nueva ? 'Visitante' : (persona?.condicion ?? null);
  const avisoLiderazgo = cargo.liderazgo && condicion !== null && condicion !== 'Miembro formal';
  const listo = nueva ? nuevoNombre.trim().length > 2 : personaId !== null;

  return (
    <form
      className="orgp-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (!listo) return;
        org.asignarCargo({
          personaId: nueva ? null : personaId,
          nuevaPersona: nueva ? { nombre: nuevoNombre.trim(), telefono: nuevoTel } : undefined,
          unidadId,
          cargoId,
          desde,
        });
        onDone();
      }}
    >
      <p className="orgp-form-context">
        en <strong>{org.unidad(unidadId).nombre}</strong>
      </p>

      <fieldset className="orgp-fieldset">
        <legend>Persona</legend>
        {!nueva ? (
          <>
            <input
              className="form-input"
              placeholder="Buscar por nombre…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              autoFocus
            />
            <ul className="orgp-pick" role="listbox" aria-label="Personas">
              {elegibles.map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={p.id === personaId}
                    className={p.id === personaId ? 'orgp-pick-item is-selected' : 'orgp-pick-item'}
                    onClick={() => setPersonaId(p.id)}
                  >
                    <Avatar nombre={p.nombre} size={24} />
                    <span className="orgp-pick-name">{p.nombre}</span>
                    <CondicionBadge condicion={p.condicion} />
                  </button>
                </li>
              ))}
              {elegibles.length === 0 && <li className="orgp-muted">Nadie coincide.</li>}
            </ul>
            {org.viewAs === 'lider' && (
              <p className="orgp-hint">
                Buscas en toda la Iglesia para no duplicar a nadie. De quien está fuera de tu
                Alcance solo ves nombre y Condición. Si no existe, regístrala como Visitante nuevo.
              </p>
            )}
            <button type="button" className="btn-text orgp-linkbtn" onClick={() => setNueva(true)}>
              <UserPlus size={16} /> Registrar Visitante nuevo
            </button>
          </>
        ) : (
          <>
            <label className="orgp-label">
              Nombre completo
              <input
                className="form-input"
                value={nuevoNombre}
                onChange={(e) => setNuevoNombre(e.target.value)}
                autoFocus
              />
            </label>
            <label className="orgp-label">
              Teléfono
              <input
                className="form-input"
                value={nuevoTel}
                onChange={(e) => setNuevoTel(e.target.value)}
              />
            </label>
            <p className="orgp-hint">Se crea como Persona con Condición Visitante.</p>
            <button type="button" className="btn-text orgp-linkbtn" onClick={() => setNueva(false)}>
              Elegir una Persona existente
            </button>
          </>
        )}
      </fieldset>

      <fieldset className="orgp-fieldset">
        <legend>Cargo</legend>
        <div className="orgp-chips" role="radiogroup" aria-label="Cargo">
          {CARGOS.map((c) => {
            const allowed = org.puedeAsignarCargo(c);
            return (
              <button
                key={c.id}
                type="button"
                role="radio"
                aria-checked={c.id === cargoId}
                disabled={!allowed}
                title={allowed ? undefined : 'Solo Administración asigna Cargos de liderazgo'}
                className={`orgp-chip ${c.id === cargoId ? 'is-on' : ''} ${c.liderazgo ? 'orgp-chip--lid' : ''}`}
                onClick={() => setCargoId(c.id)}
              >
                {!allowed && <Lock size={12} />} {c.nombre}
              </button>
            );
          })}
        </div>
        <p className="orgp-hint">Los Cargos con borde azul son de liderazgo y dan Alcance.</p>
      </fieldset>

      <label className="orgp-label">
        Desde
        <input
          type="date"
          className="form-input"
          value={desde}
          onChange={(e) => setDesde(e.target.value)}
        />
      </label>

      {avisoLiderazgo && (
        <div className="orgp-warn" role="status">
          <AlertTriangle size={16} />
          <span>
            {nueva ? 'La Persona nueva' : persona?.nombre} es <strong>{condicion}</strong>, no
            Miembro formal. Puedes asignarle un Cargo de liderazgo igualmente.
          </span>
        </div>
      )}
      {previa && (
        <div className="orgp-info" role="status">
          <Info size={16} />
          <span>
            Ya es <strong>{org.cargo(previa.cargoId).nombre}</strong> aquí desde {fmt(previa.desde)}
            . Al guardar, ese Cargo termina y empieza el nuevo.
          </span>
        </div>
      )}

      <div className="orgp-form-actions">
        <button type="button" className="btn btn-outline" onClick={onCancel}>
          Cancelar
        </button>
        <button type="submit" className="btn btn-primary" disabled={!listo}>
          Asignar Cargo
        </button>
      </div>
    </form>
  );
}

/* ---------- Structure forms (Administrador / Secretario only) ---------- */

export function AddSubunitForm({
  parentId,
  onDone,
  onCancel,
}: {
  parentId: string;
  onDone: (nuevaId: string) => void;
  onCancel: () => void;
}) {
  const org = useOrg();
  const [nombre, setNombre] = useState('');
  const [tipoId, setTipoId] = useState(TIPOS[0].id);
  return (
    <form
      className="orgp-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (nombre.trim().length < 3) return;
        onDone(org.agregarSubunidad(parentId, nombre.trim(), tipoId));
      }}
    >
      <p className="orgp-form-context">
        dentro de <strong>{org.unidad(parentId).nombre}</strong>
      </p>
      <label className="orgp-label">
        Nombre
        <input
          className="form-input"
          value={nombre}
          onChange={(e) => setNombre(e.target.value)}
          autoFocus
        />
      </label>
      <label className="orgp-label">
        Tipo de unidad
        <select className="form-select" value={tipoId} onChange={(e) => setTipoId(e.target.value)}>
          {TIPOS.map((t) => (
            <option key={t.id} value={t.id}>
              {t.nombre}
            </option>
          ))}
        </select>
      </label>
      <div className="orgp-form-actions">
        <button type="button" className="btn btn-outline" onClick={onCancel}>
          Cancelar
        </button>
        <button type="submit" className="btn btn-primary" disabled={nombre.trim().length < 3}>
          Crear sub-unidad
        </button>
      </div>
    </form>
  );
}

export function MoveUnitForm({
  unidadId,
  onDone,
  onCancel,
}: {
  unidadId: string;
  onDone: () => void;
  onCancel: () => void;
}) {
  const org = useOrg();
  const destinos = destinosValidos(org, unidadId);
  const [destino, setDestino] = useState(destinos[0]?.id ?? '');
  const rama = org.descendientes(unidadId).length - 1;
  return (
    <form
      className="orgp-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (!destino) return;
        org.moverUnidad(unidadId, destino);
        onDone();
      }}
    >
      <p className="orgp-form-context">
        <strong>{org.unidad(unidadId).nombre}</strong>
        {rama > 0 ? ` y sus ${rama} sub-unidades` : ''} pasarán a depender de:
      </p>
      <select className="form-select" value={destino} onChange={(e) => setDestino(e.target.value)}>
        {destinos.map((u) => (
          <option key={u.id} value={u.id}>
            {org
              .ruta(u.id)
              .map((r) => r.nombre)
              .join(' › ')}
          </option>
        ))}
      </select>
      <div className="orgp-form-actions">
        <button type="button" className="btn btn-outline" onClick={onCancel}>
          Cancelar
        </button>
        <button type="submit" className="btn btn-primary" disabled={!destino}>
          Mover
        </button>
      </div>
    </form>
  );
}

export function ArchiveUnitForm({
  unidadId,
  onDone,
  onCancel,
}: {
  unidadId: string;
  onDone: () => void;
  onCancel: () => void;
}) {
  const org = useOrg();
  const activosHijos = org.hijos(unidadId, false);
  const cargos = org.activas(unidadId).length;
  const bloqueado = activosHijos.length > 0;
  return (
    <div className="orgp-form">
      {bloqueado ? (
        <div className="orgp-warn">
          <AlertTriangle size={16} />
          <span>
            No se puede archivar: tiene {activosHijos.length} sub-unidad
            {activosHijos.length === 1 ? '' : 'es'} activa{activosHijos.length === 1 ? '' : 's'} (
            {activosHijos.map((h) => h.nombre).join(', ')}). Archívalas o muévelas primero.
          </span>
        </div>
      ) : (
        <p>
          <strong>{org.unidad(unidadId).nombre}</strong> dejará de admitir Cargos nuevos y
          conservará su historial.
          {cargos > 0 && ` Se cerrarán sus ${cargos} Cargos activos con fecha de hoy.`}
        </p>
      )}
      <div className="orgp-form-actions">
        <button type="button" className="btn btn-outline" onClick={onCancel}>
          {bloqueado ? 'Entendido' : 'Cancelar'}
        </button>
        {!bloqueado && (
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              org.archivarUnidad(unidadId);
              onDone();
            }}
          >
            Archivar
          </button>
        )}
      </div>
    </div>
  );
}

/* ---------- History ---------- */

export function HistoryList({ unidadId, limit }: { unidadId: string; limit?: number }) {
  const org = useOrg();
  const items = org.historial(unidadId);
  const shown = limit ? items.slice(0, limit) : items;
  if (items.length === 0) return <p className="orgp-muted">Sin movimientos todavía.</p>;
  return (
    <ol className="orgp-history">
      {shown.map((a: Asignacion) => (
        <li key={a.id} className={a.hasta ? 'is-ended' : ''}>
          <span className="orgp-history-dot" aria-hidden="true" />
          <div>
            <strong>{org.persona(a.personaId).nombre}</strong> · {org.cargo(a.cargoId).nombre}
            <div className="orgp-history-meta">
              {fmt(a.desde)} → {a.hasta ? fmt(a.hasta) : 'actual'} · registró {a.autor}
            </div>
          </div>
        </li>
      ))}
      {limit && items.length > limit && (
        <li className="orgp-muted">…y {items.length - limit} movimientos más</li>
      )}
    </ol>
  );
}

/* ---------- Prototype chrome (not part of the design being judged) ---------- */

export function PrototypeChrome() {
  const org = useOrg();
  const [open, setOpen] = useState(false);
  return (
    <div className="orgp-chrome" data-prototype-chrome>
      <label>
        <span className="orgp-chrome-label">Ver como</span>{' '}
        <select
          value={org.viewAs}
          onChange={(e) => org.setViewAs(e.target.value as 'admin' | 'lider')}
        >
          <option value="admin">Administrador</option>
          <option value="lider">Líder de Jóvenes (Daniel Castillo)</option>
        </select>
      </label>
      <button type="button" onClick={() => setOpen((o) => !o)}>
        Cambios ({org.state.cambios.length}) {open ? '▾' : '▴'}
      </button>
      {open && (
        <div className="orgp-chrome-log">
          {org.state.cambios.length === 0 ? (
            <p>Aún no hay cambios. Todo vive en memoria; recargar la página lo reinicia.</p>
          ) : (
            <ol>
              {org.state.cambios.map((c) => (
                <li key={c.id}>
                  <strong>{org.unidad(c.unidadId).nombre}</strong>: {c.texto}
                  <span> · {c.autor}</span>
                </li>
              ))}
            </ol>
          )}
          <button type="button" onClick={org.reiniciar}>
            Reiniciar datos
          </button>
        </div>
      )}
    </div>
  );
}
