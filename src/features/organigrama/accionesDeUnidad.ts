import type { Alcance } from '../../services/alcance';
import type { Unidad } from '../../services/organizacion';

/** What can be done on a Unidad: each one opens its step (`PasoDeUnidad`). */
export type Accion = 'cargo' | 'agregar' | 'renombrar' | 'tipo' | 'mover' | 'archivar';

export interface AccionDeUnidad {
  id: Accion;
  texto: string;
}

/** What the Usuario may change, as the screen has it: each editor is null when they may not. */
interface Acceso {
  /** The structure commands. */
  editor: object | null;
  /** The Cargos, with their Alcance; null when they could not be read. */
  cargos: {
    editor: object | null;
    datos: { alcance: Pick<Alcance, 'alcance' | 'puedeAsignarEn'> };
  } | null;
}

/**
 * The actions this Usuario has on a Unidad, the most usual first. Every screen
 * offers this list, the detail as buttons and the mobile «+» as a sheet
 * (#106), so an action added here shows in both. An archived Unidad has none.
 */
export function accionesDeUnidad(unidad: Unidad, { editor, cargos }: Acceso): AccionDeUnidad[] {
  if (unidad.archivada) return [];
  const acciones: AccionDeUnidad[] = [];
  if (cargos?.editor && cargos.datos.alcance.puedeAsignarEn(unidad.id)) {
    acciones.push({ id: 'cargo', texto: 'Asignar Cargo' });
  }
  if (editor) {
    acciones.push({ id: 'agregar', texto: 'Agregar sub-Unidad' });
    // The root is the Iglesia: it keeps its name, its Tipo and its place.
    if (unidad.parentId !== null) {
      acciones.push(
        { id: 'renombrar', texto: 'Renombrar' },
        { id: 'tipo', texto: 'Cambiar Tipo' },
        { id: 'mover', texto: 'Mover' },
        { id: 'archivar', texto: 'Archivar' },
      );
    }
  }
  return acciones;
}

/** Why a Unidad offers less than usual to whoever could act on it, or null. */
export function notaDeAcciones(unidad: Unidad, { editor, cargos }: Acceso): string | null {
  if (unidad.archivada) {
    if (editor) return 'Unidad archivada: se puede consultar, pero no editar.';
    return cargos?.editor && cargos.datos.alcance.alcance.has(unidad.id)
      ? 'Unidad archivada: no admite Cargos nuevos.'
      : null;
  }
  return editor && unidad.parentId === null
    ? 'La raíz lleva el nombre de la Iglesia: se cambia en el Perfil de la Iglesia.'
    : null;
}
