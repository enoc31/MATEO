import type { Beneficiary } from './api';
import { SIMULATED_IGLESIA } from './simulatedTenants';

/** Where Modo Demostración keeps the directory of Personas (api.ts seeds it). */
export const PERSONAS_DEMO_KEY = 'cnbv_beneficiaries';

type PersonaDemo = Pick<
  Beneficiary,
  | 'nombre'
  | 'apellido'
  | 'sexo'
  | 'condicion'
  | 'motivo_inactividad'
  | 'bautizado'
  | 'cargo_eclesiastico'
>;

/** Personas of the demonstration Iglesia, in every Condición de membresía (#95). */
const PERSONAS: PersonaDemo[] = [
  {
    nombre: 'Pedro',
    apellido: 'Salazar',
    sexo: 'Masculino',
    condicion: 'miembro_formal',
    bautizado: true,
    cargo_eclesiastico: 'PASTOR / OBISPO O SIMILAR',
  },
  {
    nombre: 'Lucía',
    apellido: 'Fernández',
    sexo: 'Femenino',
    condicion: 'miembro_formal',
    bautizado: true,
    cargo_eclesiastico: 'DIÁCONO / ANCIANO O SIMILAR',
  },
  {
    nombre: 'Andrés',
    apellido: 'Rojas',
    sexo: 'Masculino',
    condicion: 'congregante',
    bautizado: true,
    cargo_eclesiastico: 'MINISTRO / COORDINADOR / LÍDER O SIMILAR',
  },
  {
    nombre: 'Carmen',
    apellido: 'Díaz',
    sexo: 'Femenino',
    condicion: 'congregante',
    bautizado: false,
  },
  {
    nombre: 'Javier',
    apellido: 'Torres',
    sexo: 'Masculino',
    condicion: 'visitante',
    bautizado: false,
  },
  {
    nombre: 'Sofía',
    apellido: 'Herrera',
    sexo: 'Femenino',
    condicion: 'visitante',
    bautizado: false,
  },
  {
    nombre: 'Miguel',
    apellido: 'Paredes',
    sexo: 'Masculino',
    condicion: 'inactivo',
    motivo_inactividad: 'trasladado',
    bautizado: true,
  },
  {
    nombre: 'Rosa',
    apellido: 'Villalobos',
    sexo: 'Femenino',
    condicion: 'inactivo',
    motivo_inactividad: 'fallecido',
    bautizado: true,
  },
];

/**
 * A Persona registered in Modo Demostración with the minimum the directory
 * asks (#98), with the defaults the database gives her.
 */
export function nuevaPersonaDemo(
  iglesiaId: string,
  datos: { nombre: string; apellido: string; fechaNacimiento: string },
): Beneficiary {
  return {
    id: `ben-${Date.now()}`,
    // No jornada: she was not registered at one.
    jornada_id: '',
    nombre: datos.nombre,
    apellido: datos.apellido,
    cedula: '',
    sexo: '',
    fecha_nacimiento: datos.fechaNacimiento,
    tipo_donacion: [],
    url_firma: null,
    ong_id: iglesiaId,
    created_at: new Date().toISOString(),
    bautizado: false,
    cargo_eclesiastico: 'MIEMBRO GENERAL',
    condicion: 'visitante',
    motivo_inactividad: null,
  };
}

/** Adds a Persona to the demo directory, first, and returns how to take her out again. */
export function registrarPersonaDemo(persona: Beneficiary): () => void {
  const antes = localStorage.getItem(PERSONAS_DEMO_KEY);
  try {
    const guardadas: unknown = JSON.parse(antes ?? '[]');
    localStorage.setItem(
      PERSONAS_DEMO_KEY,
      JSON.stringify([persona, ...(Array.isArray(guardadas) ? guardadas : [])]),
    );
  } catch (error) {
    throw new Error(
      'No se pudo registrar a la Persona en este navegador. Libera espacio e inténtalo de nuevo.',
      { cause: error },
    );
  }
  return () => {
    if (antes === null) localStorage.removeItem(PERSONAS_DEMO_KEY);
    else localStorage.setItem(PERSONAS_DEMO_KEY, antes);
  };
}

export function personasDemoIglesia(): Beneficiary[] {
  return PERSONAS.map((p, i) => ({
    id: `demo-persona-${i + 1}`,
    jornada_id: 'jor-ekklesia-demo',
    cedula: `V-${(18_000_000 + i * 731_219).toString()}`,
    fecha_nacimiento: `19${70 + i * 3}-0${(i % 9) + 1}-1${i % 9}`,
    url_firma: null,
    created_at: `2026-0${(i % 9) + 1}-15T12:00:00.000Z`,
    ong_id: SIMULATED_IGLESIA.id,
    tipo_donacion: ['Ekklesia'],
    cargo_eclesiastico: 'MIEMBRO GENERAL',
    motivo_inactividad: null,
    ...p,
  }));
}
