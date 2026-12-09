import React, { useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';

type Pestana = 'unidades' | 'personas';

const PESTANAS: readonly { id: Pestana; texto: string }[] = [
  { id: 'unidades', texto: 'Unidades' },
  { id: 'personas', texto: 'Personas' },
];

interface OrgNavigatorProps {
  /** The tree of Unidades. */
  unidades: ReactNode;
  /** Who serves (#99). */
  personas: ReactNode;
  /** The tab shown changed: leaving Personas ends what it highlighted. */
  onCambiarPestana: (pestana: Pestana) => void;
}

/**
 * Left navigator of the Organigrama: the Unidades and the Personas tabs. Both
 * panels stay mounted, so each keeps its search while the other is shown.
 */
export const OrgNavigator: React.FC<OrgNavigatorProps> = ({
  unidades,
  personas,
  onCambiarPestana,
}) => {
  const [activa, setActiva] = useState<Pestana>('unidades');
  const id = useId();
  const tabs = useRef(new Map<Pestana, HTMLButtonElement>());

  const elegir = (pestana: Pestana) => {
    if (pestana === activa) return;
    setActiva(pestana);
    onCambiarPestana(pestana);
  };

  // Arrow keys, Home and End move between the tabs and show each one.
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const actual = PESTANAS.findIndex((p) => p.id === activa);
    const destino: Record<string, number> = {
      ArrowRight: (actual + 1) % PESTANAS.length,
      ArrowLeft: (actual - 1 + PESTANAS.length) % PESTANAS.length,
      Home: 0,
      End: PESTANAS.length - 1,
    };
    if (!(e.key in destino)) return;
    e.preventDefault();
    const siguiente = PESTANAS[destino[e.key]].id;
    elegir(siguiente);
    tabs.current.get(siguiente)?.focus();
  };

  return (
    <aside className="org-side card" aria-label="Navegador del Organigrama">
      <div className="org-tabs" role="tablist" aria-label="Navegador" onKeyDown={onKeyDown}>
        {PESTANAS.map((p) => (
          <button
            key={p.id}
            ref={(boton) => {
              if (boton) tabs.current.set(p.id, boton);
              else tabs.current.delete(p.id);
            }}
            type="button"
            role="tab"
            id={`${id}-tab-${p.id}`}
            aria-selected={p.id === activa}
            aria-controls={`${id}-pane-${p.id}`}
            tabIndex={p.id === activa ? 0 : -1}
            className={p.id === activa ? 'is-on' : undefined}
            onClick={() => elegir(p.id)}
          >
            {p.texto}
          </button>
        ))}
      </div>
      {PESTANAS.map((p) => (
        <div
          key={p.id}
          className="org-pane"
          role="tabpanel"
          id={`${id}-pane-${p.id}`}
          aria-labelledby={`${id}-tab-${p.id}`}
          hidden={p.id !== activa}
        >
          {p.id === 'unidades' ? unidades : personas}
        </div>
      ))}
    </aside>
  );
};
