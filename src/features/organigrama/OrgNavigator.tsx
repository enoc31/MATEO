import React, {
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
} from 'react';
import { Search } from 'lucide-react';

export type Pestana = 'unidades' | 'personas';

const PESTANAS: readonly { id: Pestana; texto: string }[] = [
  { id: 'unidades', texto: 'Unidades' },
  { id: 'personas', texto: 'Personas' },
];

interface OrgNavigatorProps {
  /** The panel of each tab: the tree of Unidades and who serves (#99). */
  paneles: Record<Pestana, ReactNode>;
  /** The tab shown changed: leaving Personas ends what it highlighted. */
  onCambiarPestana: (pestana: Pestana) => void;
}

/**
 * Left navigator of the Organigrama: the Unidades and the Personas tabs. Both
 * panels stay mounted, so each keeps its search while the other is shown.
 */
export const OrgNavigator: React.FC<OrgNavigatorProps> = ({ paneles, onCambiarPestana }) => {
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
          {paneles[p.id]}
        </div>
      ))}
    </aside>
  );
};

/** The search box of a tab of the navigator. */
export function BuscadorDelNavegador({
  etiqueta,
  valor,
  onCambio,
  inputRef,
}: {
  /** «Buscar Unidad»: its accessible name, and its placeholder with «…». */
  etiqueta: string;
  valor: string;
  onCambio: (valor: string) => void;
  inputRef?: Ref<HTMLInputElement>;
}) {
  return (
    <div className="org-search">
      <Search size={16} aria-hidden="true" />
      <input
        ref={inputRef}
        type="search"
        placeholder={`${etiqueta}…`}
        value={valor}
        onChange={(e) => onCambio(e.target.value)}
        aria-label={etiqueta}
      />
    </div>
  );
}
