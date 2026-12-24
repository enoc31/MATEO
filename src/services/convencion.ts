import { api, type Ong, type UpdateOngParams } from './api';

/**
 * La Convención (#92, ADR 0006): the Convención an Iglesia answers to. It is
 * reference data of the Iglesia, its name and a contact, kept in the Perfil
 * de la Iglesia. It is not a Unidad, holds no Cargos and has no Usuarios; the
 * Organigrama only shows it above the root.
 */
export interface Convencion {
  nombre: string;
  /** How to reach it, such as an email or a phone. Null when not given. */
  contacto: string | null;
}

/** The longest name and contact, as the database allows them. */
export const CONVENCION_NOMBRE_MAXIMO = 160;
export const CONVENCION_CONTACTO_MAXIMO = 300;

type ConvencionDeOng = Pick<Ong, 'convencion_nombre' | 'convencion_contacto'>;

/** The Convención registered in an Iglesia's profile, or null when it has none. */
export function convencionDe(ong: ConvencionDeOng | null | undefined): Convencion | null {
  const nombre = ong?.convencion_nombre?.trim();
  if (!nombre) return null;
  return { nombre, contacto: ong?.convencion_contacto?.trim() || null };
}

/**
 * Why what was typed cannot be saved as the Convención, or null when it can.
 * Both fields empty is valid: the Iglesia has no Convención.
 */
export function validarConvencion(nombre: string, contacto: string): string | null {
  const n = nombre.trim();
  const c = contacto.trim();
  if (c && !n) return 'Escribe el nombre de la Convención antes de su contacto.';
  if (n.length > CONVENCION_NOMBRE_MAXIMO) {
    return `El nombre de la Convención admite hasta ${CONVENCION_NOMBRE_MAXIMO} caracteres.`;
  }
  if (c.length > CONVENCION_CONTACTO_MAXIMO) {
    return `El contacto de la Convención admite hasta ${CONVENCION_CONTACTO_MAXIMO} caracteres.`;
  }
  return null;
}

/** The profile fields to save for what was typed; empty fields remove the Convención. */
export function camposConvencion(
  nombre: string,
  contacto: string,
): Required<Pick<UpdateOngParams, 'convencion_nombre' | 'convencion_contacto'>> {
  const n = nombre.trim();
  return {
    convencion_nombre: n || null,
    convencion_contacto: (n && contacto.trim()) || null,
  };
}

/** The Convención of an Iglesia, read from its profile. */
export async function cargarConvencion(iglesiaId: string): Promise<Convencion | null> {
  return convencionDe(await api.getOngById(iglesiaId));
}
