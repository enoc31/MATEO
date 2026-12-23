import { supabase } from '../supabaseClient';
import { supabaseConfig } from '../supabaseConfig';
import { PERSONA_READ_ROLES, hasAnyRole, hasRole, type RoleHolder } from '../utils/rolePermissions';
import { cargarAlcance, type UsuarioDeIglesia } from './alcance';
import { api, type Beneficiary } from './api';
import { leerCargosDemo } from './cargosDemo';
import type { Condicion } from './condicion';
import { organizacionApi, type IglesiaRef } from './organizacion';
import { todasLasFilas } from './paginas';

/**
 * The directory of an Iglesia, by Alcance (#103). The whole file of a Persona
 * has her cédula, her address and her health data, so whoever may not see them
 * reads a different thing, a basic card, and never the file with fields hidden.
 * The database decides; Modo Demostración follows the same rules.
 */

/** What a Líder de ministerio sees of a Persona of their Alcance, besides her Cargos. */
export interface TarjetaBasica {
  id: string;
  nombre: string;
  apellido: string;
  foto_url: string | null;
  telefono: string | null;
  email: string | null;
  condicion: Condicion;
}

/** Whether they read every Persona of the Iglesia, with a Cargo or without one. */
export function leeTodasLasPersonas(usuario: RoleHolder | null | undefined): boolean {
  return hasAnyRole(usuario, PERSONA_READ_ROLES);
}

/** Whether the directory gives them whole files, rather than basic cards. */
export function leeFichas(usuario: RoleHolder | null | undefined): boolean {
  return leeTodasLasPersonas(usuario) || hasRole(usuario, 'pastor');
}

/** The Personas with an active Cargo in the Alcance of one of the reader's roles, in the demo. */
async function enAlcanceDemo(
  iglesia: IglesiaRef,
  lector: UsuarioDeIglesia,
  rol: string,
): Promise<Beneficiary[]> {
  const org = await organizacionApi.cargar(iglesia);
  const unidades = (await cargarAlcance(iglesia, org, lector)).alcanceDeRol(rol);
  const conCargo = new Set(
    leerCargosDemo(iglesia.id)
      .asignaciones.filter((a) => a.hasta === null && unidades.has(a.unidadId))
      .map((a) => a.personaId),
  );
  return (await api.getBeneficiaries(iglesia.id)).filter((p) => conCargo.has(p.id));
}

export const directorioApi = {
  /** The whole files this Usuario reads: all of them, or those of their Alcance as Pastor. */
  async fichas(iglesia: IglesiaRef, lector: UsuarioDeIglesia): Promise<Beneficiary[]> {
    if (!supabaseConfig.isSimulationMode || leeTodasLasPersonas(lector)) {
      return api.getBeneficiaries(iglesia.id);
    }
    return enAlcanceDemo(iglesia, lector, 'pastor');
  },

  /** The basic cards of the Personas in their Alcance as Líder de ministerio, by name. */
  async tarjetas(iglesia: IglesiaRef, lector: UsuarioDeIglesia): Promise<TarjetaBasica[]> {
    let tarjetas: TarjetaBasica[];
    if (supabaseConfig.isSimulationMode) {
      tarjetas = (await enAlcanceDemo(iglesia, lector, 'lider_ministerio')).map((p) => ({
        id: p.id,
        nombre: p.nombre,
        apellido: p.apellido,
        foto_url: p.foto_url ?? null,
        telefono: p.telefono ?? null,
        email: p.email ?? null,
        condicion: p.condicion ?? 'visitante',
      }));
    } else {
      const { filas, error } = await todasLasFilas<TarjetaBasica>((desde, hasta) =>
        supabase.rpc('tarjetas_de_personas').order('id').range(desde, hasta),
      );
      if (error) {
        throw new Error(
          'No se pudo cargar el directorio. Revisa tu conexión e inténtalo de nuevo.',
          {
            cause: error,
          },
        );
      }
      tarjetas = filas;
    }
    return tarjetas.sort(
      (a, b) =>
        a.nombre.localeCompare(b.nombre, 'es') || a.apellido.localeCompare(b.apellido, 'es'),
    );
  },
};
