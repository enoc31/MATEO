import { useEffect, useId, useRef, useState } from 'react';
import { ChevronRight, Plus } from 'lucide-react';
import './Organigrama.css';
import { useNotifications } from '../../components/NotificationProvider';
import type { CargosDeIglesia } from '../../services/cargos';
import type { Convencion } from '../../services/convencion';
import { unidadDeLaUrl, type Organizacion, type Unidad } from '../../services/organizacion';
import { accionesDeUnidad, notaDeAcciones } from './accionesDeUnidad';
import { AvataresDeLideres } from './Avatares';
import { CabeceraOrganigrama } from './CabeceraOrganigrama';
import {
  AvisoFueraDeAlcance,
  HistorialDeCargos,
  IntegrantesDeUnidad,
  LideresDeUnidad,
  type CargosEnPantalla,
} from './CargosDeUnidad';
import { personasDeUnidad, resumenCargos } from './cargosTexto';
import type { CatalogosEnPantalla } from './CatalogosDialog';
import { tipoMeta, unidadLabel } from './chartUi';
import { abrirNivel, cambiarNivelPor } from './historialDeNiveles';
import { HojaDeAcciones } from './HojaDeAcciones';
import type { EditorOrganigrama, Paso } from './PasoDeUnidad';
import { usePestanas } from './usePestanas';

const PESTANAS = ['subunidades', 'personas', 'historial'] as const;
type Pestana = (typeof PESTANAS)[number];

/** The leaders' avatars a sub-Unidad shows. */
const AVATARES_EN_FILA = 3;

interface OrganigramaPorNivelesProps {
  org: Organizacion;
  /** The Convención of the Iglesia, shown at the root; null when it has none. */
  convencion: Convencion | null;
  /** The Cargos of the Iglesia; null when they could not be read. */
  cargos: CargosEnPantalla | null;
  /** What could not be read, if anything. */
  avisos: readonly (string | null)[];
  editor: EditorOrganigrama | null;
  catalogos: CatalogosEnPantalla | null;
  /** The address's query: «?unidad=…» is the level on screen. */
  search: string;
}

/** What is open on a level; another Unidad starts anew. */
interface Nivel {
  unidadId: string;
  pestana: Pestana;
  /** The sheet: on the list of actions, or on a step. */
  hoja: { paso: Paso | null } | null;
}

/**
 * The Organigrama under 900 px, «Por niveles» (#106): one Unidad per screen,
 * the path to climb, and a «+» with the actions the Usuario has on it. The
 * level lives in the address, so the phone's Back button goes one step back.
 */
export function OrganigramaPorNiveles({
  org,
  convencion,
  cargos,
  avisos,
  editor,
  catalogos,
  search,
}: OrganigramaPorNivelesProps) {
  const id = useId();
  const rutaRef = useRef<HTMLElement>(null);
  const tituloRef = useRef<HTMLHeadingElement>(null);
  const [mostrarArchivadas, setMostrarArchivadas] = useState(false);
  // Whoever sees only what they lead enters at the first Unidad of their Alcance.
  const [entrada] = useState(() => cargos?.datos.alcance.raicesAlcance[0]);
  const unidad = org.unidad(unidadDeLaUrl(search) ?? '') ?? org.unidad(entrada ?? '') ?? org.raiz;
  const datos = cargos?.datos ?? null;
  const subunidades = org.hijos(unidad.id, mostrarArchivadas);

  const nivelNuevo = (): Nivel => ({
    unidadId: unidad.id,
    pestana: subunidades.length > 0 ? 'subunidades' : 'personas',
    hoja: null,
  });
  const [nivel, setNivel] = useState(nivelNuevo);
  // What the last change did, said on the Unidad where the screen goes on.
  const [aviso, setAviso] = useState<{ unidadId: string; texto: string } | null>(null);
  if (nivel.unidadId !== unidad.id) {
    setNivel(nivelNuevo());
    if (aviso && aviso.unidadId !== unidad.id) setAviso(null);
  }
  const { pestana, hoja } = nivel;
  const cambiar = (cambio: Partial<Omit<Nivel, 'unidadId'>>) =>
    setNivel((antes) => (antes.unidadId === unidad.id ? { ...antes, ...cambio } : antes));

  // The title takes the focus on another level, and when a sheet closes and
  // what opened it is no longer there. Not on entry.
  const enfocada = useRef(unidad.id);
  useEffect(() => {
    const otroNivel = enfocada.current !== unidad.id;
    enfocada.current = unidad.id;
    if (otroNivel || (!hoja && aviso && document.activeElement === document.body)) {
      // The whole path shows, above the title; jsdom does not scroll.
      tituloRef.current?.focus({ preventScroll: true });
      rutaRef.current?.scrollIntoView?.({ block: 'nearest' });
    }
  }, [unidad.id, hoja, aviso]);

  const irA = (unidadId: string) => abrirNivel(unidadId, unidad.id);

  // A change may end when the Usuario is on another level, or out of the
  // Organigrama: what it did, or why it failed, is said where they are.
  const enPantalla = useRef<string | null>(null);
  useEffect(() => {
    enPantalla.current = unidad.id;
    return () => {
      enPantalla.current = null;
    };
  }, [unidad.id]);
  const { addNotification } = useNotifications();
  const decir = (texto: string, tipo: 'success' | 'warning') => {
    if (enPantalla.current) setAviso({ unidadId: enPantalla.current, texto });
    else addNotification(texto, tipo);
  };

  const alListo = (paso: Paso, texto: string) => {
    decir(texto, 'success');
    // What changed is what shows.
    if (paso.accion === 'agregar') cambiar({ hoja: null, pestana: 'subunidades' });
    else if (paso.accion === 'cargo') cambiar({ hoja: null, pestana: 'personas' });
    else cambiar({ hoja: null });
  };
  // Archived, the Unidad hides unless «Archivadas» is on: the screen goes on at
  // its Unidad superior, and Back does not return to it.
  const alArchivar = (texto: string) => {
    const sigueEn = mostrarArchivadas ? unidad.id : (unidad.parentId ?? unidad.id);
    cambiar({ hoja: null });
    if (sigueEn === unidad.id || enPantalla.current !== unidad.id) {
      decir(texto, 'success');
      return;
    }
    setAviso({ unidadId: sigueEn, texto });
    void cambiarNivelPor(sigueEn);
  };

  const acceso = { editor, cargos };
  const nota = notaDeAcciones(unidad, acceso);
  const ofreceAcciones = accionesDeUnidad(unidad, acceso).length > 0;
  const personas = datos?.personasConCargo(unidad.id) ?? null;
  const textos: Record<Pestana, string> = {
    subunidades: `Sub-unidades (${subunidades.length})`,
    personas: personas === null ? 'Personas' : `Personas (${personas})`,
    historial: 'Historial',
  };
  const pestanas = usePestanas(PESTANAS, pestana, (p) => cambiar({ pestana: p }));

  return (
    <div className="org-page org-niveles">
      <CabeceraOrganigrama org={org} cargos={datos} avisos={avisos} catalogos={catalogos} />

      <nav ref={rutaRef} className="org-niveles-ruta" aria-label="Ruta desde la raíz">
        <ol>
          {org.ruta(unidad.id).map((u) => (
            <li key={u.id}>
              {u.id === unidad.id ? (
                <span aria-current="page">{u.nombre}</span>
              ) : (
                <button type="button" className="org-modal-enlace" onClick={() => irA(u.id)}>
                  {u.nombre}
                </button>
              )}
            </li>
          ))}
        </ol>
      </nav>

      <section className="org-niveles-unidad card" aria-labelledby={`${id}-titulo`}>
        <p className="org-modal-tipo">{tipoMeta(org.tipoNombre(unidad), unidad.archivada)}</p>
        <h2 id={`${id}-titulo`} ref={tituloRef} tabIndex={-1}>
          {unidad.nombre}
        </h2>
        {unidad.parentId === null && convencion && (
          <p className="org-modal-nota">
            Convención: {convencion.nombre}
            {convencion.contacto && ` · ${convencion.contacto}`}
          </p>
        )}
        {unidad.archivada && nota && <p className="org-modal-nota">{nota}</p>}
        {/* Always here, so a screen reader says what appears in it. */}
        <p className="org-niveles-aviso" role="status">
          {aviso?.unidadId === unidad.id && aviso.texto}
        </p>
        {cargos && <LideresDeUnidad cargos={cargos} unidadId={unidad.id} idBase={id} />}
      </section>

      <div
        className="org-tabs"
        role="tablist"
        aria-label={unidad.nombre}
        onKeyDown={pestanas.onKeyDown}
      >
        {PESTANAS.map((p) => (
          <button
            key={p}
            ref={pestanas.refDe(p)}
            type="button"
            role="tab"
            id={`${id}-tab-${p}`}
            aria-selected={p === pestana}
            aria-controls={`${id}-panel`}
            tabIndex={p === pestana ? 0 : -1}
            className={p === pestana ? 'is-on' : undefined}
            onClick={() => cambiar({ pestana: p })}
          >
            {textos[p]}
          </button>
        ))}
      </div>

      <div
        className="org-niveles-panel card"
        role="tabpanel"
        id={`${id}-panel`}
        aria-labelledby={`${id}-tab-${pestana}`}
      >
        {pestana === 'subunidades' ? (
          <>
            {subunidades.length === 0 ? (
              <p className="org-modal-nota">Ninguna.</p>
            ) : (
              <ul className="org-niveles-lista">
                {subunidades.map((u) => (
                  <li key={u.id}>
                    <FilaDeUnidad org={org} cargos={datos} unidad={u} onAbrir={irA} />
                  </li>
                ))}
              </ul>
            )}
            <label className="org-check">
              <input
                type="checkbox"
                checked={mostrarArchivadas}
                onChange={(e) => setMostrarArchivadas(e.target.checked)}
              />
              Archivadas
            </label>
          </>
        ) : !cargos ? (
          <p className="org-modal-nota">
            Sin los Cargos no se puede ver quién sirve en cada Unidad.
          </p>
        ) : personas === null ? (
          <AvisoFueraDeAlcance />
        ) : pestana === 'personas' ? (
          <IntegrantesDeUnidad
            cargos={cargos}
            unidadId={unidad.id}
            idBase={id}
            onTerminar={
              cargos.editor &&
              ((asignacionId) => cambiar({ hoja: { paso: { accion: 'terminar', asignacionId } } }))
            }
          />
        ) : (
          <HistorialDeCargos cargos={cargos} unidadId={unidad.id} idBase={id} />
        )}
      </div>

      {ofreceAcciones && (
        <button
          type="button"
          className="org-mas"
          aria-label={`Acciones de ${unidad.nombre}`}
          aria-haspopup="dialog"
          onClick={() => cambiar({ hoja: { paso: null } })}
        >
          <Plus size={26} aria-hidden="true" />
        </button>
      )}
      {hoja && (
        <HojaDeAcciones
          org={org}
          unidad={unidad}
          editor={editor}
          cargos={cargos}
          pasoInicial={hoja.paso}
          onClose={() => cambiar({ hoja: null })}
          onListo={alListo}
          onArchivada={alArchivar}
          onFalloSinHoja={(mensaje) =>
            decir(`No se guardó el cambio en ${unidad.nombre}. ${mensaje}`, 'warning')
          }
          onAbrir={irA}
        />
      )}
    </div>
  );
}

/** A sub-Unidad in the list: opens its level. */
function FilaDeUnidad({
  org,
  cargos,
  unidad,
  onAbrir,
}: {
  org: Organizacion;
  cargos: CargosDeIglesia | null;
  unidad: Unidad;
  onAbrir: (unidadId: string) => void;
}) {
  const resumenId = useId();
  const tipo = org.tipoNombre(unidad);
  return (
    <button
      type="button"
      className={`org-niveles-fila ${unidad.archivada ? 'is-archived' : ''}`}
      aria-label={unidadLabel(unidad.nombre, tipo, unidad.archivada)}
      aria-describedby={cargos ? resumenId : undefined}
      onClick={() => onAbrir(unidad.id)}
    >
      <span className="org-niveles-fila-texto">
        <span className="org-row-name">{unidad.nombre}</span>
        <span className="org-row-meta">
          {tipoMeta(tipo, unidad.archivada)}
          {cargos && ` · ${personasDeUnidad(cargos, unidad.id)}`}
        </span>
      </span>
      {cargos && (
        <>
          <span id={resumenId} className="org-sr">
            {resumenCargos(cargos, unidad.id)}
          </span>
          <AvataresDeLideres cargos={cargos} unidadId={unidad.id} maximo={AVATARES_EN_FILA} />
        </>
      )}
      <ChevronRight size={18} aria-hidden="true" />
    </button>
  );
}
