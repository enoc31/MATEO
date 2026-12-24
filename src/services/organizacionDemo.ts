import type { TipoUnidad, Unidad } from './organizacion';

/**
 * The demonstration Iglesia of the simulation (#91): Consejos, a Comité de
 * finanzas, Ministerios with sub-ministerios and one archived Unidad.
 */
const TIPOS: TipoUnidad[] = [
  { id: 'demo-tipo-ministerio', nombre: 'Ministerio', orden: 1, activo: true },
  { id: 'demo-tipo-consejo', nombre: 'Consejo', orden: 2, activo: true },
  { id: 'demo-tipo-comite', nombre: 'Comité', orden: 3, activo: true },
];

const MINISTERIO = 'demo-tipo-ministerio';
const CONSEJO = 'demo-tipo-consejo';
const COMITE = 'demo-tipo-comite';
const ROOT = 'demo-u-raiz';

type DemoUnidad = [id: string, nombre: string, tipoId: string, parentId: string];

const SUBUNIDADES: DemoUnidad[] = [
  ['demo-u-ancianos', 'Consejo de Ancianos', CONSEJO, ROOT],
  ['demo-u-diaconos', 'Consejo de Diáconos', CONSEJO, ROOT],
  ['demo-u-finanzas', 'Comité de Finanzas', COMITE, ROOT],
  ['demo-u-eventos', 'Comité de Eventos', COMITE, ROOT],
  ['demo-u-jovenes', 'Ministerio de Jóvenes', MINISTERIO, ROOT],
  ['demo-u-jovenes-adultos', 'Jóvenes Adultos', MINISTERIO, 'demo-u-jovenes'],
  ['demo-u-adolescentes', 'Adolescentes', MINISTERIO, 'demo-u-jovenes'],
  ['demo-u-discipulado', 'Discipulado de Adolescentes', MINISTERIO, 'demo-u-adolescentes'],
  ['demo-u-alabanza', 'Ministerio de Alabanza', MINISTERIO, ROOT],
  ['demo-u-coro', 'Coro', MINISTERIO, 'demo-u-alabanza'],
  ['demo-u-sonido', 'Sonido y Multimedia', MINISTERIO, 'demo-u-alabanza'],
  ['demo-u-ninos', 'Ministerio de Niños', MINISTERIO, ROOT],
  ['demo-u-cuna', 'Cuna', MINISTERIO, 'demo-u-ninos'],
  ['demo-u-escuela', 'Escuela Dominical Infantil', MINISTERIO, 'demo-u-ninos'],
  ['demo-u-damas', 'Ministerio de Damas', MINISTERIO, ROOT],
  ['demo-u-caballeros', 'Ministerio de Caballeros', MINISTERIO, ROOT],
  ['demo-u-evangelismo', 'Ministerio de Evangelismo', MINISTERIO, ROOT],
  ['demo-u-misiones', 'Misiones', MINISTERIO, 'demo-u-evangelismo'],
  ['demo-u-intercesion', 'Ministerio de Intercesión', MINISTERIO, ROOT],
];

/** Archived: shown only with «Archivadas». */
const ARCHIVADAS: DemoUnidad[] = [['demo-u-pro-templo', 'Comité Pro-Templo', COMITE, ROOT]];

function demoUnidad([id, nombre, tipoId, parentId]: DemoUnidad, archivada: boolean): Unidad {
  return { id, nombre, tipoId, parentId, archivada };
}

export function demoOrganizacion(nombreIglesia: string): {
  unidades: Unidad[];
  tipos: TipoUnidad[];
} {
  const unidades: Unidad[] = [
    { id: ROOT, nombre: nombreIglesia, tipoId: null, parentId: null, archivada: false },
    ...SUBUNIDADES.map((fila) => demoUnidad(fila, false)),
    ...ARCHIVADAS.map((fila) => demoUnidad(fila, true)),
  ];
  return { unidades, tipos: TIPOS.map((t) => ({ ...t })) };
}
