import { createContext, useContext } from 'react';
import type { CargosDeIglesia } from '../../services/cargos';
import type { Organizacion, Unidad } from '../../services/organizacion';

/** What the boxes of the chart need from the screen: the data and the shared view state. */
export interface ChartUi {
  org: Organizacion;
  /** The Cargos of the Iglesia (#96); null when they could not be read. */
  cargos: CargosDeIglesia | null;
  focusUnit: string | null;
  expanded: ReadonlySet<string>;
  showArchived: boolean;
  /** The Unidades of the Persona chosen in the navigator (#99), with her Cargo in each. */
  resaltadas: ReadonlyMap<string, string>;
  /** Her name, for whoever hears the boxes; null when nobody is chosen. */
  personaResaltada: string | null;
  toggle: (unidadId: string) => void;
  /** Focuses the box and opens the detail of its Unidad. */
  abrir: (unidadId: string) => void;
}

export const ChartUiContext = createContext<ChartUi | null>(null);

export function useChartUi(): ChartUi {
  const ui = useContext(ChartUiContext);
  if (!ui) throw new Error('ChartUiContext is missing: render the chart inside its provider.');
  return ui;
}

/** Accessible name of a Unidad: «Coro, Ministerio» or «Comité Pro-Templo, Comité, archivada». */
export function unidadLabel(nombre: string, tipoNombre: string, archivada: boolean): string {
  return [nombre, tipoNombre, archivada ? 'archivada' : null].filter(Boolean).join(', ');
}

/** What a box or a row shows under or over the name: «Comité» or «Comité · archivada». */
export function tipoMeta(tipoNombre: string, archivada: boolean): string {
  return archivada ? `${tipoNombre} · archivada` : tipoNombre;
}

const TONOS = 4;

/**
 * CSS modifier for the colour of a box. Each Iglesia names its Tipos de unidad,
 * so the colour follows the Tipo's place in the catalogue, not its name.
 */
export function tonoClase(org: Organizacion, unidad: Unidad): string {
  if (unidad.tipoId === null) return 'org-box--raiz';
  const posicion = org.tipos.findIndex((t) => t.id === unidad.tipoId);
  return `org-box--tono-${posicion < 0 ? TONOS : (posicion % TONOS) + 1}`;
}
