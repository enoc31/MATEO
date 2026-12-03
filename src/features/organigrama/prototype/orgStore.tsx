'use client';

// PROTOTYPE — throwaway. In-memory data for the Organigrama UI prototype.
// Nothing here talks to Supabase; reloading the page resets everything.
// Shapes follow GLOSSARY.md (Persona, Unidad, Cargo, Condición de membresía, Alcance).

import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';

export type Condicion = 'Visitante' | 'Congregante' | 'Miembro formal' | 'Inactivo';

export interface Persona {
  id: string;
  nombre: string;
  condicion: Condicion;
  telefono: string;
}

export interface TipoUnidad {
  id: string;
  nombre: string;
}

export interface Cargo {
  id: string;
  nombre: string;
  liderazgo: boolean;
}

export interface Unidad {
  id: string;
  nombre: string;
  tipoId: string | null;
  parentId: string | null;
  archivada: boolean;
}

export interface Asignacion {
  id: string;
  personaId: string;
  unidadId: string;
  cargoId: string;
  desde: string;
  hasta: string | null;
  autor: string;
}

export interface Cambio {
  id: string;
  fecha: string;
  autor: string;
  unidadId: string;
  texto: string;
}

export type ViewAs = 'admin' | 'lider';

interface OrgState {
  personas: Persona[];
  unidades: Unidad[];
  asignaciones: Asignacion[];
  cambios: Cambio[];
}

export const IGLESIA = 'Iglesia Bautista Emanuel';
export const CONVENCION = {
  nombre: 'Convención Bautista Regional del Centro',
  contacto: 'secretaria@convencion-ejemplo.org',
};

export const TIPOS: TipoUnidad[] = [
  { id: 't-min', nombre: 'Ministerio' },
  { id: 't-con', nombre: 'Consejo' },
  { id: 't-com', nombre: 'Comité' },
];

export const CARGOS: Cargo[] = [
  { id: 'c-pastor', nombre: 'Pastor', liderazgo: true },
  { id: 'c-copastor', nombre: 'Copastor', liderazgo: true },
  { id: 'c-lider', nombre: 'Líder', liderazgo: true },
  { id: 'c-colider', nombre: 'Colíder', liderazgo: true },
  { id: 'c-anciano', nombre: 'Anciano', liderazgo: false },
  { id: 'c-diacono', nombre: 'Diácono', liderazgo: false },
  { id: 'c-miembro', nombre: 'Miembro', liderazgo: false },
];

/** The Persona the "Líder de Jóvenes" view is logged in as. */
export const LIDER_PERSONA_ID = 'p14';

const MF: Condicion = 'Miembro formal';
const CG: Condicion = 'Congregante';
const VI: Condicion = 'Visitante';

const PERSONAS_SEED: [string, Condicion][] = [
  ['Samuel Ortega', MF],
  ['Raquel Méndez', MF],
  ['Héctor Vargas', MF],
  ['Elena Rojas', MF],
  ['Tomás Aguilar', MF],
  ['Beatriz Linares', MF],
  ['Julio Pérez', MF],
  ['Rosa Medina', MF],
  ['Fernando Acosta', MF],
  ['Gloria Paredes', MF],
  ['Marta Salazar', MF],
  ['Ricardo Peña', MF],
  ['Irene Campos', MF],
  ['Daniel Castillo', MF],
  ['Andrea Torres', MF],
  ['Gabriel Núñez', MF],
  ['Valeria Ríos', CG],
  ['Mateo Guzmán', MF],
  ['Paola Benítez', VI],
  ['Sofía Herrera', MF],
  ['Luis Mora', CG],
  ['Camila Rivas', CG],
  ['Diego Fuentes', VI],
  ['Lucía Navarro', CG],
  ['Sebastián Rojas', MF],
  ['Isabella Cordero', VI],
  ['Carolina Díaz', MF],
  ['Andrés Molina', MF],
  ['Natalia Suárez', MF],
  ['Jorge Castro', MF],
  ['Pablo Ramírez', CG],
  ['Daniela Ibarra', MF],
  ['Marcos Delgado', CG],
  ['Teresa Gil', MF],
  ['Mónica León', MF],
  ['Patricia Vega', MF],
  ['Clara Montes', MF],
  ['Rebeca Soto', CG],
  ['Esteban Pineda', MF],
  ['Laura Quintero', MF],
  ['Ana Lucía Prieto', MF],
  ['Carmen Blanco', MF],
  ['Josefina Arias', CG],
  ['Roberto Silva', MF],
  ['Manuel Ortiz', CG],
  ['Alberto Mejía', MF],
  ['Francisco Lara', MF],
  ['Verónica Toro', MF],
  ['Emilio Cárdenas', MF],
  ['Silvia Romero', CG],
  ['Hugo Estrada', MF],
  ['Norma Villalba', MF],
  ['Óscar Bravo', MF],
  ['Elisa Paz', CG],
  ['Rafael Duarte', 'Inactivo'],
  ['Mercedes Luna', MF],
  ['Ignacio Reyes', VI],
  ['Adriana Cabrera', CG],
  ['Felipe Herrera', CG],
  ['Lorena Espinoza', MF],
  ['Gustavo Flores', VI],
  ['Carla Ponce', CG],
  ['Kevin Salas', VI],
  ['Mariana Ochoa', MF],
  ['Iván Rosales', CG],
];

const UNIDADES_SEED: Unidad[] = [
  { id: 'u-root', nombre: IGLESIA, tipoId: null, parentId: null, archivada: false },
  {
    id: 'u-anc',
    nombre: 'Consejo de Ancianos',
    tipoId: 't-con',
    parentId: 'u-root',
    archivada: false,
  },
  {
    id: 'u-dia',
    nombre: 'Consejo de Diáconos',
    tipoId: 't-con',
    parentId: 'u-root',
    archivada: false,
  },
  {
    id: 'u-fin',
    nombre: 'Comité de Finanzas',
    tipoId: 't-com',
    parentId: 'u-root',
    archivada: false,
  },
  {
    id: 'u-eve',
    nombre: 'Comité de Eventos',
    tipoId: 't-com',
    parentId: 'u-root',
    archivada: false,
  },
  {
    id: 'u-jov',
    nombre: 'Ministerio de Jóvenes',
    tipoId: 't-min',
    parentId: 'u-root',
    archivada: false,
  },
  { id: 'u-jad', nombre: 'Jóvenes Adultos', tipoId: 't-min', parentId: 'u-jov', archivada: false },
  { id: 'u-ado', nombre: 'Adolescentes', tipoId: 't-min', parentId: 'u-jov', archivada: false },
  {
    id: 'u-dis',
    nombre: 'Discipulado de Adolescentes',
    tipoId: 't-min',
    parentId: 'u-ado',
    archivada: false,
  },
  {
    id: 'u-ala',
    nombre: 'Ministerio de Alabanza',
    tipoId: 't-min',
    parentId: 'u-root',
    archivada: false,
  },
  { id: 'u-cor', nombre: 'Coro', tipoId: 't-min', parentId: 'u-ala', archivada: false },
  {
    id: 'u-son',
    nombre: 'Sonido y Multimedia',
    tipoId: 't-min',
    parentId: 'u-ala',
    archivada: false,
  },
  {
    id: 'u-nin',
    nombre: 'Ministerio de Niños',
    tipoId: 't-min',
    parentId: 'u-root',
    archivada: false,
  },
  { id: 'u-cun', nombre: 'Cuna', tipoId: 't-min', parentId: 'u-nin', archivada: false },
  {
    id: 'u-edi',
    nombre: 'Escuela Dominical Infantil',
    tipoId: 't-min',
    parentId: 'u-nin',
    archivada: false,
  },
  {
    id: 'u-dam',
    nombre: 'Ministerio de Damas',
    tipoId: 't-min',
    parentId: 'u-root',
    archivada: false,
  },
  {
    id: 'u-cab',
    nombre: 'Ministerio de Caballeros',
    tipoId: 't-min',
    parentId: 'u-root',
    archivada: false,
  },
  {
    id: 'u-eva',
    nombre: 'Ministerio de Evangelismo',
    tipoId: 't-min',
    parentId: 'u-root',
    archivada: false,
  },
  { id: 'u-mis', nombre: 'Misiones', tipoId: 't-min', parentId: 'u-eva', archivada: false },
  {
    id: 'u-int',
    nombre: 'Ministerio de Intercesión',
    tipoId: 't-min',
    parentId: 'u-root',
    archivada: false,
  },
  {
    id: 'u-uji',
    nombre: 'Servidores y Ujieres',
    tipoId: 't-min',
    parentId: 'u-root',
    archivada: false,
  },
  {
    id: 'u-mat',
    nombre: 'Ministerio de Matrimonios',
    tipoId: 't-min',
    parentId: 'u-root',
    archivada: true,
  },
];

// [persona number (1-based), unidad, cargo, desde, hasta?]
const ASIGNACIONES_SEED: [number, string, string, string, string?][] = [
  [1, 'u-root', 'c-pastor', '2014-03-01'],
  [2, 'u-root', 'c-copastor', '2019-09-15'],
  [3, 'u-anc', 'c-lider', '2018-01-10'],
  [4, 'u-anc', 'c-colider', '2021-02-01'],
  [5, 'u-anc', 'c-anciano', '2016-05-20'],
  [6, 'u-anc', 'c-anciano', '2020-11-08'],
  [7, 'u-dia', 'c-lider', '2017-06-04'],
  [8, 'u-dia', 'c-diacono', '2019-03-03'],
  [9, 'u-dia', 'c-diacono', '2022-01-16'],
  [10, 'u-dia', 'c-diacono', '2023-07-02'],
  [11, 'u-fin', 'c-lider', '2020-01-12'],
  [12, 'u-fin', 'c-miembro', '2020-01-12'],
  [13, 'u-fin', 'c-miembro', '2024-02-04'],
  [15, 'u-eve', 'c-lider', '2023-04-09'],
  [42, 'u-eve', 'c-miembro', '2023-04-09'],
  [14, 'u-jov', 'c-lider', '2021-08-01'],
  [15, 'u-jov', 'c-colider', '2022-08-07'],
  [62, 'u-jov', 'c-miembro', '2024-05-12'],
  [63, 'u-jov', 'c-miembro', '2026-10-04'],
  [64, 'u-jov', 'c-miembro', '2022-03-20'],
  [16, 'u-jad', 'c-lider', '2023-01-15'],
  [17, 'u-jad', 'c-miembro', '2024-06-02'],
  [18, 'u-jad', 'c-miembro', '2023-01-15'],
  [19, 'u-jad', 'c-miembro', '2026-09-13'],
  [65, 'u-jad', 'c-miembro', '2025-02-09'],
  [20, 'u-ado', 'c-lider', '2022-02-06'],
  [21, 'u-ado', 'c-colider', '2025-01-19'],
  [22, 'u-ado', 'c-miembro', '2024-09-01'],
  [23, 'u-ado', 'c-miembro', '2026-11-08'],
  [24, 'u-ado', 'c-miembro', '2025-03-30'],
  [25, 'u-dis', 'c-lider', '2025-05-04'],
  [26, 'u-dis', 'c-miembro', '2026-10-25'],
  [27, 'u-ala', 'c-lider', '2018-09-09'],
  [28, 'u-ala', 'c-colider', '2021-01-31'],
  [29, 'u-ala', 'c-miembro', '2019-04-14'],
  [29, 'u-cor', 'c-lider', '2022-06-05'],
  [32, 'u-cor', 'c-miembro', '2021-10-10'],
  [33, 'u-cor', 'c-miembro', '2025-08-17'],
  [30, 'u-son', 'c-lider', '2020-02-23'],
  [31, 'u-son', 'c-miembro', '2024-11-03'],
  [34, 'u-nin', 'c-lider', '2017-01-08'],
  [35, 'u-nin', 'c-colider', '2019-01-06'],
  [36, 'u-nin', 'c-colider', '2023-09-03'],
  [37, 'u-cun', 'c-lider', '2021-03-07'],
  [38, 'u-cun', 'c-miembro', '2025-06-15'],
  [39, 'u-edi', 'c-lider', '2018-08-26'],
  [40, 'u-edi', 'c-miembro', '2020-09-13'],
  [41, 'u-dam', 'c-lider', '2016-02-14'],
  [42, 'u-dam', 'c-miembro', '2017-05-07'],
  [43, 'u-dam', 'c-miembro', '2025-10-12'],
  [44, 'u-cab', 'c-lider', '2019-07-21'],
  [45, 'u-cab', 'c-miembro', '2026-01-18'],
  [46, 'u-cab', 'c-miembro', '2020-04-05'],
  [47, 'u-eva', 'c-lider', '2015-10-04'],
  [48, 'u-eva', 'c-colider', '2022-10-02'],
  [49, 'u-mis', 'c-lider', '2019-11-17'],
  [50, 'u-mis', 'c-miembro', '2025-12-07'],
  [51, 'u-int', 'c-lider', '2018-04-29'],
  [52, 'u-int', 'c-miembro', '2018-04-29'],
  [53, 'u-uji', 'c-lider', '2020-08-02'],
  [54, 'u-uji', 'c-miembro', '2024-04-21'],
  [56, 'u-mat', 'c-lider', '2016-06-12', '2025-08-31'],
  [55, 'u-mat', 'c-miembro', '2017-02-19', '2025-08-31'],
];

function buildSeed(): OrgState {
  const personas: Persona[] = PERSONAS_SEED.map(([nombre, condicion], i) => ({
    id: `p${i + 1}`,
    nombre,
    condicion,
    telefono: `0414-555-${String(1000 + i * 37).slice(-4)}`,
  }));
  const asignaciones: Asignacion[] = ASIGNACIONES_SEED.map(
    ([n, unidadId, cargoId, desde, hasta], i) => ({
      id: `a${i + 1}`,
      personaId: `p${n}`,
      unidadId,
      cargoId,
      desde,
      hasta: hasta ?? null,
      autor: 'Migración (Secretaría)',
    }),
  );
  return {
    personas,
    unidades: UNIDADES_SEED.map((u) => ({ ...u })),
    asignaciones,
    cambios: [],
  };
}

const today = () => new Date().toISOString().slice(0, 10);
let seq = 1000;
const nextId = (prefix: string) => `${prefix}${++seq}`;

export interface OrgApi {
  state: OrgState;
  viewAs: ViewAs;
  setViewAs: (v: ViewAs) => void;
  autor: string;
  // lookups
  persona: (id: string) => Persona;
  unidad: (id: string) => Unidad;
  cargo: (id: string) => Cargo;
  tipoNombre: (u: Unidad) => string;
  hijos: (unidadId: string, incluirArchivadas: boolean) => Unidad[];
  ruta: (unidadId: string) => Unidad[];
  descendientes: (unidadId: string) => string[];
  activas: (unidadId: string) => Asignacion[];
  lideres: (unidadId: string) => Asignacion[];
  historial: (unidadId: string) => Asignacion[];
  cambiosDe: (unidadId: string) => Cambio[];
  personasEnRama: (unidadId: string) => number;
  // access
  alcance: Set<string>;
  raicesAlcance: string[];
  puedeEditarEstructura: boolean;
  puedeAsignarEn: (unidadId: string) => boolean;
  puedeAsignarCargo: (cargo: Cargo) => boolean;
  /** Directory / Personas tab: a Líder only sees Personas with a Cargo in their Alcance. */
  personasVisibles: () => Persona[];
  /** Assign-Cargo picker: everyone can search the whole Iglesia (name + Condición only). */
  personasElegibles: () => Persona[];
  // mutations
  asignarCargo: (input: {
    personaId: string | null;
    nuevaPersona?: { nombre: string; telefono: string };
    unidadId: string;
    cargoId: string;
    desde: string;
  }) => void;
  terminarCargo: (asignacionId: string) => void;
  agregarSubunidad: (parentId: string, nombre: string, tipoId: string) => string;
  moverUnidad: (unidadId: string, nuevoPadreId: string) => void;
  archivarUnidad: (unidadId: string) => void;
  reiniciar: () => void;
}

const OrgContext = createContext<OrgApi | null>(null);

export function OrgProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<OrgState>(buildSeed);
  const [viewAs, setViewAs] = useState<ViewAs>('admin');

  const api = useMemo<OrgApi>(() => {
    const byPersona = new Map(state.personas.map((p) => [p.id, p]));
    const byUnidad = new Map(state.unidades.map((u) => [u.id, u]));
    const byCargo = new Map(CARGOS.map((c) => [c.id, c]));
    const persona = (id: string) => byPersona.get(id) as Persona;
    const unidad = (id: string) => byUnidad.get(id) as Unidad;
    const cargo = (id: string) => byCargo.get(id) as Cargo;

    const hijos = (unidadId: string, incluirArchivadas: boolean) =>
      state.unidades.filter((u) => u.parentId === unidadId && (incluirArchivadas || !u.archivada));
    const descendientes = (unidadId: string): string[] => {
      const out: string[] = [unidadId];
      for (const h of hijos(unidadId, true)) out.push(...descendientes(h.id));
      return out;
    };
    const ruta = (unidadId: string): Unidad[] => {
      const out: Unidad[] = [];
      let cur: Unidad | undefined = byUnidad.get(unidadId);
      while (cur) {
        out.unshift(cur);
        cur = cur.parentId ? byUnidad.get(cur.parentId) : undefined;
      }
      return out;
    };
    const activas = (unidadId: string) =>
      state.asignaciones.filter((a) => a.unidadId === unidadId && a.hasta === null);
    const ordenCargo = (a: Asignacion) => CARGOS.findIndex((c) => c.id === a.cargoId);
    const lideres = (unidadId: string) =>
      activas(unidadId)
        .filter((a) => cargo(a.cargoId).liderazgo)
        .sort((a, b) => ordenCargo(a) - ordenCargo(b));
    const historial = (unidadId: string) =>
      state.asignaciones
        .filter((a) => a.unidadId === unidadId)
        .sort((a, b) => (b.hasta ?? b.desde).localeCompare(a.hasta ?? a.desde));
    const cambiosDe = (unidadId: string) => state.cambios.filter((c) => c.unidadId === unidadId);
    const personasEnRama = (unidadId: string) => {
      const ids = new Set(descendientes(unidadId));
      return new Set(
        state.asignaciones
          .filter((a) => a.hasta === null && ids.has(a.unidadId))
          .map((a) => a.personaId),
      ).size;
    };

    // Alcance: for the Líder view, every Unidad where their Persona holds an active
    // leadership Cargo, plus everything beneath it (ADR 0005).
    const raicesLider = state.asignaciones
      .filter(
        (a) => a.personaId === LIDER_PERSONA_ID && a.hasta === null && cargo(a.cargoId).liderazgo,
      )
      .map((a) => a.unidadId);
    const raicesAlcance = viewAs === 'admin' ? ['u-root'] : raicesLider;
    const alcance = new Set(raicesAlcance.flatMap((id) => descendientes(id)));

    const puedeEditarEstructura = viewAs === 'admin';
    const puedeAsignarEn = (unidadId: string) =>
      alcance.has(unidadId) && !unidad(unidadId).archivada;
    const puedeAsignarCargo = (c: Cargo) => viewAs === 'admin' || !c.liderazgo;
    const personasVisibles = () => {
      const vivas = state.personas.filter((p) => p.condicion !== 'Inactivo');
      if (viewAs === 'admin') return vivas;
      const enAlcance = new Set(
        state.asignaciones
          .filter((a) => a.hasta === null && alcance.has(a.unidadId))
          .map((a) => a.personaId),
      );
      return vivas.filter((p) => enAlcance.has(p.id));
    };
    const personasElegibles = () => state.personas.filter((p) => p.condicion !== 'Inactivo');

    const autor =
      viewAs === 'admin' ? 'Administrador (tú)' : `${persona(LIDER_PERSONA_ID).nombre} (Líder)`;
    const log = (s: OrgState, unidadId: string, texto: string): Cambio[] => [
      { id: nextId('ch'), fecha: today(), autor, unidadId, texto },
      ...s.cambios,
    ];

    return {
      state,
      viewAs,
      setViewAs,
      autor,
      persona,
      unidad,
      cargo,
      tipoNombre: (u) =>
        u.tipoId ? (TIPOS.find((t) => t.id === u.tipoId)?.nombre ?? '') : 'Iglesia',
      hijos,
      ruta,
      descendientes,
      activas,
      lideres,
      historial,
      cambiosDe,
      personasEnRama,
      alcance,
      raicesAlcance,
      puedeEditarEstructura,
      puedeAsignarEn,
      puedeAsignarCargo,
      personasVisibles,
      personasElegibles,
      asignarCargo: ({ personaId, nuevaPersona, unidadId, cargoId, desde }) =>
        setState((s) => {
          let personas = s.personas;
          let pid = personaId;
          let nota = '';
          if (!pid && nuevaPersona) {
            pid = nextId('p');
            personas = [
              ...personas,
              {
                id: pid,
                nombre: nuevaPersona.nombre,
                telefono: nuevaPersona.telefono,
                condicion: 'Visitante',
              },
            ];
            nota = ' (Persona nueva, Visitante)';
          }
          if (!pid) return s;
          const nombre = personas.find((p) => p.id === pid)?.nombre ?? '';
          const previa = s.asignaciones.find(
            (a) => a.personaId === pid && a.unidadId === unidadId && a.hasta === null,
          );
          const asignaciones = s.asignaciones.map((a) =>
            a === previa ? { ...a, hasta: desde, autor } : a,
          );
          asignaciones.push({
            id: nextId('a'),
            personaId: pid,
            unidadId,
            cargoId,
            desde,
            hasta: null,
            autor,
          });
          const texto = previa
            ? `${nombre}: ${byCargo.get(previa.cargoId)?.nombre} → ${byCargo.get(cargoId)?.nombre}`
            : `${nombre} ahora es ${byCargo.get(cargoId)?.nombre}${nota}`;
          return { ...s, personas, asignaciones, cambios: log(s, unidadId, texto) };
        }),
      terminarCargo: (asignacionId) =>
        setState((s) => {
          const a = s.asignaciones.find((x) => x.id === asignacionId);
          if (!a) return s;
          const texto = `Terminó el Cargo ${byCargo.get(a.cargoId)?.nombre} de ${byPersona.get(a.personaId)?.nombre}`;
          return {
            ...s,
            asignaciones: s.asignaciones.map((x) =>
              x.id === asignacionId ? { ...x, hasta: today(), autor } : x,
            ),
            cambios: log(s, a.unidadId, texto),
          };
        }),
      agregarSubunidad: (parentId, nombre, tipoId) => {
        const id = nextId('u-');
        setState((s) => ({
          ...s,
          unidades: [...s.unidades, { id, nombre, tipoId, parentId, archivada: false }],
          cambios: log(s, parentId, `Nueva sub-unidad: ${nombre}`),
        }));
        return id;
      },
      moverUnidad: (unidadId, nuevoPadreId) =>
        setState((s) => ({
          ...s,
          unidades: s.unidades.map((u) =>
            u.id === unidadId ? { ...u, parentId: nuevoPadreId } : u,
          ),
          cambios: log(
            s,
            unidadId,
            `Movida bajo ${byUnidad.get(nuevoPadreId)?.nombre} (con toda su rama)`,
          ),
        })),
      archivarUnidad: (unidadId) =>
        setState((s) => ({
          ...s,
          unidades: s.unidades.map((u) => (u.id === unidadId ? { ...u, archivada: true } : u)),
          asignaciones: s.asignaciones.map((a) =>
            a.unidadId === unidadId && a.hasta === null ? { ...a, hasta: today(), autor } : a,
          ),
          cambios: log(s, unidadId, 'Unidad archivada; se cerraron sus Cargos activos'),
        })),
      reiniciar: () => setState(buildSeed()),
    };
  }, [state, viewAs]);

  return <OrgContext.Provider value={api}>{children}</OrgContext.Provider>;
}

export function useOrg(): OrgApi {
  const ctx = useContext(OrgContext);
  if (!ctx) throw new Error('useOrg must be used inside <OrgProvider>');
  return ctx;
}

/** Unidades a Unidad may be moved under: not archived, not itself or its own subtree. */
export function destinosValidos(org: OrgApi, unidadId: string): Unidad[] {
  const prohibidas = new Set(org.descendientes(unidadId));
  const actual = org.unidad(unidadId).parentId;
  return org.state.unidades.filter((u) => !u.archivada && !prohibidas.has(u.id) && u.id !== actual);
}
