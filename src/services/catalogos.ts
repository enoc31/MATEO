import { supabase } from '../supabaseClient';
import { supabaseConfig } from '../supabaseConfig';
import { ORG_EDIT_ROLES, hasAnyRole, type RoleHolder } from '../utils/rolePermissions';
import { CARGO_COLUMNAS, deFilaCargo, type Cargo, type FilaCargo } from './cargos';
import { catalogoDeCargosDemo } from './cargosDemo';
import {
  TIPO_COLUMNAS,
  mensajeDeRechazo,
  tiposDeUnidadDemo,
  type IglesiaRef,
  type TipoUnidad,
} from './organizacion';

/**
 * Catálogos del Organigrama (#100): the Tipos de unidad and the Cargos an
 * Iglesia keeps. The Administrador and the Secretario create, rename, order,
 * deactivate and delete their elements, and mark which Cargos are of
 * leadership. What is in use is not deleted, only renamed or deactivated; what
 * is deactivated is not offered for new uses, but still shows where it is used.
 *
 * Every command takes the catalog on screen and gives back the new one, in its
 * order. It hides whether it lives in Supabase or in the simulation.
 */

/** What every element of a catalog has. */
export interface ElementoDeCatalogo {
  id: string;
  nombre: string;
  orden: number;
  activo: boolean;
}

/** What a new element needs: a Tipo, its name; a Cargo, also whether it is of leadership. */
export type NuevoElemento<E extends ElementoDeCatalogo> = Omit<E, 'id' | 'orden' | 'activo'>;

/** A change of name, of state, or (a Cargo) of its mark of leadership. */
export type CambioDeElemento<E extends ElementoDeCatalogo> = Partial<Omit<E, 'id' | 'orden'>>;

/** The commands on one catalog. */
export interface Catalogo<E extends ElementoDeCatalogo> {
  /** «Tipo de unidad» or «Cargo»: how the screen names one element. */
  readonly elemento: string;
  crear(
    iglesia: IglesiaRef,
    elementos: readonly E[],
    nuevo: NuevoElemento<E>,
    actor: RoleHolder,
  ): Promise<E[]>;
  cambiar(
    iglesia: IglesiaRef,
    elementos: readonly E[],
    id: string,
    cambio: CambioDeElemento<E>,
    actor: RoleHolder,
  ): Promise<E[]>;
  /** One place up (-1) or down (+1). At either end it changes nothing. */
  mover(
    iglesia: IglesiaRef,
    elementos: readonly E[],
    id: string,
    paso: -1 | 1,
    actor: RoleHolder,
  ): Promise<E[]>;
  /** Deletes one that was never used; what is in use is renamed or deactivated instead. */
  borrar(iglesia: IglesiaRef, elementos: readonly E[], id: string, actor: RoleHolder): Promise<E[]>;
}

export const SIN_PERMISO_CATALOGOS =
  'Solo el Administrador o el Secretario cambian los catálogos del Organigrama.';

/** The longest name of a Tipo de unidad or a Cargo, as the database allows it. */
export const NOMBRE_MAXIMO_CATALOGO = 60;

/** The Administrador and the Secretario keep the catalogs. */
export function puedeEditarCatalogos(actor: RoleHolder | null | undefined): boolean {
  return hasAnyRole(actor, ORG_EDIT_ROLES);
}

/** The elements in their order: by `orden`, then by name. */
export function enOrden<E extends ElementoDeCatalogo>(elementos: readonly E[]): E[] {
  return [...elementos].sort((a, b) => a.orden - b.orden || a.nombre.localeCompare(b.nombre, 'es'));
}

/** A name as two of them are compared: without case, accents or outer spaces. */
const comparable = (nombre: string) =>
  nombre
    .trim()
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLocaleLowerCase('es');

/**
 * Why a name cannot be an element's of the catalog, or null when it can: it is
 * written, fits, and no other element has it. `excepto` is the one renamed.
 */
export function validarNombreDeCatalogo(
  elemento: string,
  elementos: readonly ElementoDeCatalogo[],
  nombre: string,
  excepto?: string,
): string | null {
  const limpio = nombre.trim();
  if (!limpio) return `Escribe el nombre del ${elemento}.`;
  if (limpio.length > NOMBRE_MAXIMO_CATALOGO) {
    return `El nombre de un ${elemento} admite hasta ${NOMBRE_MAXIMO_CATALOGO} caracteres.`;
  }
  const igual = elementos.find(
    (e) => e.id !== excepto && comparable(e.nombre) === comparable(limpio),
  );
  return igual ? `Ya hay un ${elemento} «${igual.nombre}».` : null;
}

/** The message when something in use would be deleted, as the database says it. */
export function enUsoNoSeBorra(elemento: string, nombre: string): string {
  return `El ${elemento} «${nombre}» está en uso: no se puede borrar. Puedes renombrarlo o desactivarlo.`;
}

/** The values given, without those left undefined: what a change leaves as it is. */
function sinIndefinidos<T extends object>(valores: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(valores).filter(([, valor]) => valor !== undefined),
  ) as Partial<T>;
}

/** What the screen hears when the row it changes is gone or no longer its to change. */
const yaNoEsta = (nombre: string) =>
  `No se guardó: «${nombre}» ya no está en el catálogo o ya no puedes cambiarlo. Recarga la página.`;

/** How one catalog is kept: in Supabase and in the simulation. */
interface Almacen<E extends ElementoDeCatalogo, F> {
  elemento: string;
  tabla: 'tipos_unidad' | 'cargos';
  columnas: string;
  deFila: (fila: F) => E;
  /** The columns a change or a new element writes. */
  aFila: (cambio: CambioDeElemento<E>) => Record<string, unknown>;
  prefijoDemo: string;
  guardarDemo: (iglesia: IglesiaRef, elementos: readonly E[]) => void;
  enUsoDemo: (iglesia: IglesiaRef, id: string) => boolean;
}

function nuevoIdDemo(prefijo: string): string {
  const aleatorio =
    typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  return `${prefijo}-${aleatorio}`;
}

function crearCatalogo<E extends ElementoDeCatalogo, F>(almacen: Almacen<E, F>): Catalogo<E> {
  const { elemento } = almacen;

  const asegurarPermiso = (actor: RoleHolder) => {
    if (!puedeEditarCatalogos(actor)) throw new Error(SIN_PERMISO_CATALOGOS);
  };

  const buscar = (elementos: readonly E[], id: string): E => {
    const encontrado = elementos.find((e) => e.id === id);
    if (!encontrado)
      throw new Error(`No encontramos ese ${elemento} en el catálogo de tu Iglesia.`);
    return encontrado;
  };

  const rechazo = (
    error: { code?: string; message?: string; hint?: string | null },
    nombre: string,
  ): Error => {
    let mensaje: string;
    if (error.code === '23505') mensaje = `Ya hay un ${elemento} «${nombre}».`;
    // Someone used it just before it was deleted.
    else if (error.code === '23503') mensaje = enUsoNoSeBorra(elemento, nombre);
    else {
      mensaje = mensajeDeRechazo(error, {
        sinPermiso: SIN_PERMISO_CATALOGOS,
        generico: 'No se pudo guardar el cambio en el catálogo. Inténtalo de nuevo.',
      });
    }
    return new Error(mensaje, { cause: error });
  };

  const guardadoDemo = (iglesia: IglesiaRef, elementos: E[]): E[] => {
    almacen.guardarDemo(iglesia, elementos);
    return enOrden(elementos);
  };

  return {
    elemento,

    async crear(iglesia, elementos, nuevo, actor) {
      asegurarPermiso(actor);
      const nombre = nuevo.nombre.trim();
      const invalido = validarNombreDeCatalogo(elemento, elementos, nombre);
      if (invalido) throw new Error(invalido);
      // New ones go last.
      const orden = Math.max(0, ...elementos.map((e) => e.orden)) + 1;

      if (supabaseConfig.isSimulationMode) {
        const creado = {
          ...nuevo,
          id: nuevoIdDemo(almacen.prefijoDemo),
          nombre,
          orden,
          activo: true,
        } as E;
        return guardadoDemo(iglesia, [...elementos, creado]);
      }

      const { data, error } = await supabase
        .from(almacen.tabla)
        .insert({
          ...almacen.aFila({ ...nuevo, nombre } as CambioDeElemento<E>),
          ong_id: iglesia.id,
          orden,
        })
        .select(almacen.columnas)
        .single<F>();
      if (error) throw rechazo(error, nombre);
      return enOrden([...elementos, almacen.deFila(data)]);
    },

    async cambiar(iglesia, elementos, id, cambio, actor) {
      asegurarPermiso(actor);
      const actual = buscar(elementos, id);
      // Only what changes: an undefined value leaves it as it is, here and in the database.
      const limpio = sinIndefinidos<CambioDeElemento<E>>(
        cambio.nombre === undefined ? cambio : { ...cambio, nombre: cambio.nombre.trim() },
      );
      if (limpio.nombre !== undefined) {
        const invalido = validarNombreDeCatalogo(elemento, elementos, limpio.nombre, id);
        if (invalido) throw new Error(invalido);
      }

      const conCambio = (cambiado: E) => elementos.map((e) => (e.id === id ? cambiado : e));
      if (supabaseConfig.isSimulationMode) {
        return guardadoDemo(iglesia, conCambio({ ...actual, ...limpio }));
      }

      const { data, error } = await supabase
        .from(almacen.tabla)
        .update(almacen.aFila(limpio))
        .eq('id', id)
        .eq('ong_id', iglesia.id)
        .select(almacen.columnas)
        .maybeSingle<F>();
      if (error) throw rechazo(error, limpio.nombre ?? actual.nombre);
      // Gone, or RLS hides it from whoever may not change it: nothing was saved.
      if (!data) throw new Error(yaNoEsta(actual.nombre));
      return enOrden(conCambio(almacen.deFila(data)));
    },

    async mover(iglesia, elementos, id, paso, actor) {
      asegurarPermiso(actor);
      const movido = buscar(elementos, id);
      const ordenados = enOrden(elementos);
      const desde = ordenados.findIndex((e) => e.id === id);
      const hasta = desde + paso;
      if (hasta < 0 || hasta >= ordenados.length) return ordenados;
      [ordenados[desde], ordenados[hasta]] = [ordenados[hasta], ordenados[desde]];
      const reordenados = ordenados.map((e, i) => ({ ...e, orden: i + 1 }));
      const visto = new Map(elementos.map((e) => [e.id, e.orden]));

      if (supabaseConfig.isSimulationMode) return guardadoDemo(iglesia, reordenados);

      const { error } = await supabase.rpc('ordenar_catalogo', {
        p_catalogo: almacen.tabla,
        p_ids: reordenados.map((e) => e.id),
        // The order this screen saw: if someone saved another one meanwhile, it is not undone.
        p_orden_visto: reordenados.map((e) => visto.get(e.id)),
      });
      if (error) throw rechazo(error, movido.nombre);
      return reordenados;
    },

    async borrar(iglesia, elementos, id, actor) {
      asegurarPermiso(actor);
      const actual = buscar(elementos, id);
      const quedan = elementos.filter((e) => e.id !== id);

      if (supabaseConfig.isSimulationMode) {
        if (almacen.enUsoDemo(iglesia, id))
          throw new Error(enUsoNoSeBorra(elemento, actual.nombre));
        return guardadoDemo(iglesia, quedan);
      }

      const { data, error } = await supabase
        .from(almacen.tabla)
        .delete()
        .eq('id', id)
        .eq('ong_id', iglesia.id)
        .select('id');
      if (error) throw rechazo(error, actual.nombre);
      // Gone, or RLS hides it from whoever may not delete it: nothing was deleted.
      if (!data || data.length === 0) throw new Error(yaNoEsta(actual.nombre));
      return enOrden(quedan);
    },
  };
}

export const catalogosApi: {
  readonly tipos: Catalogo<TipoUnidad>;
  readonly cargos: Catalogo<Cargo>;
} = {
  tipos: crearCatalogo<TipoUnidad, TipoUnidad>({
    elemento: 'Tipo de unidad',
    tabla: 'tipos_unidad',
    columnas: TIPO_COLUMNAS,
    deFila: (fila) => ({
      id: fila.id,
      nombre: fila.nombre,
      orden: fila.orden,
      activo: fila.activo,
    }),
    aFila: ({ nombre, activo }) => sinIndefinidos({ nombre, activo }),
    prefijoDemo: 'demo-tipo',
    guardarDemo: (iglesia, tipos) => tiposDeUnidadDemo.guardar(iglesia, tipos),
    enUsoDemo: (iglesia, id) => tiposDeUnidadDemo.enUso(iglesia, id),
  }),
  cargos: crearCatalogo<Cargo, FilaCargo>({
    elemento: 'Cargo',
    tabla: 'cargos',
    columnas: CARGO_COLUMNAS,
    deFila: deFilaCargo,
    aFila: ({ nombre, activo, liderazgo }) =>
      sinIndefinidos({ nombre, activo, es_liderazgo: liderazgo }),
    prefijoDemo: 'demo-cargo',
    guardarDemo: (iglesia, catalogo) => catalogoDeCargosDemo.guardar(iglesia.id, catalogo),
    enUsoDemo: (iglesia, id) => catalogoDeCargosDemo.enUso(iglesia.id, id),
  }),
};
