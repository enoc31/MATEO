import type { Beneficiary, UserWithOng } from './api';
import { PERSONAS_KEY } from './personas';
import { SIMULATED_IGLESIA } from './simulatedTenants';

/** Where Modo Demostración keeps the directory of Personas (api.ts seeds it). */
export const PERSONAS_DEMO_KEY = PERSONAS_KEY;

type PersonaDemo = Pick<
  Beneficiary,
  | 'nombre'
  | 'apellido'
  | 'sexo'
  | 'condicion'
  | 'motivo_inactividad'
  | 'bautizado'
  | 'cargo_eclesiastico'
  | 'email'
>;

/** Personas of the demonstration Iglesia, in every Condición de membresía (#95). */
const PERSONAS: PersonaDemo[] = [
  {
    nombre: 'Pedro',
    apellido: 'Salazar',
    email: 'pedro.salazar@iglesia-demo.org',
    sexo: 'Masculino',
    condicion: 'miembro_formal',
    bautizado: true,
    cargo_eclesiastico: 'PASTOR / OBISPO O SIMILAR',
  },
  {
    nombre: 'Lucía',
    apellido: 'Fernández',
    email: 'lucia.fernandez@iglesia-demo.org',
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

/** The Persona of the Iglesia the Usuario is linked with in the demo (#101), or null. */
export function personaVinculadaDemo(iglesiaId: string, usuarioId: string): string | null {
  try {
    const perfiles = JSON.parse(localStorage.getItem('cnbv_profiles') ?? '{}') as Record<
      string,
      Partial<UserWithOng> | undefined
    > | null;
    const perfil = perfiles?.[usuarioId];
    return perfil?.ong_id === iglesiaId ? (perfil.persona_id ?? null) : null;
  } catch (error) {
    console.warn('The demo Usuarios are unreadable; nobody is linked with a Persona.', error);
    return null;
  }
}

/**
 * Usuarios of the demonstration Iglesia (#101): the Pastor and the Líder de
 * Jóvenes are linked with their Personas, who lead a Unidad (#102); the Tesorera shares her email with hers, so «Vincular Usuario»
 * suggests her; the Secretaría has no Persona.
 */
export function usuariosDemoIglesia(): UserWithOng[] {
  const base = {
    aprobado: true,
    ong_id: SIMULATED_IGLESIA.id,
    created_at: '2026-01-10T12:00:00.000Z',
  };
  return [
    {
      ...base,
      id: 'user-demo-pastor',
      email: 'pedro.salazar@iglesia-demo.org',
      nombre_completo: 'Pedro Salazar',
      rol: 'pastor',
      roles: ['pastor'],
      persona_id: 'demo-persona-1',
    },
    {
      ...base,
      id: 'user-demo-lider',
      email: 'andres.rojas@iglesia-demo.org',
      nombre_completo: 'Andrés Rojas',
      rol: 'lider_ministerio',
      roles: ['lider_ministerio'],
      persona_id: 'demo-persona-3',
    },
    {
      ...base,
      id: 'user-demo-tesorera',
      email: 'lucia.fernandez@iglesia-demo.org',
      nombre_completo: 'Lucía Fernández',
      rol: 'tesorero',
      roles: ['tesorero'],
      persona_id: null,
    },
    {
      ...base,
      id: 'user-demo-secretaria',
      email: 'secretaria@iglesia-demo.org',
      nombre_completo: 'Secretaría de la Iglesia',
      rol: 'secretario',
      roles: ['secretario'],
      persona_id: null,
    },
  ];
}
