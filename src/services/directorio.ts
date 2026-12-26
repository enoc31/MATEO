import { supabase } from '../supabaseClient';
import { supabaseConfig } from '../supabaseConfig';
import { fuenteDePersonas } from './fuentes';
import { PERSONA_READ_ROLES, hasAnyRole, hasRole, type RoleHolder } from '../utils/rolePermissions';
import { cargarAlcance, type UsuarioDeIglesia } from './alcance';
import { api, type Beneficiary } from './api';
import { leerCargosDemo } from './cargosDemo';
import type { Condicion } from './condicion';
import { organizacionApi, type IglesiaRef } from './organizacion';
import { todasLasFilas } from './paginas';

/**
 * The directory of an Iglesia, by Alcance (#103). Tesorero and Auditor read the
 * file of every Persona without her address nor her health data, and a Líder de
 * ministerio only a basic card.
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

/** Whether the directory gives them files, whole or limited, rather than basic cards. */
export function leeFichas(usuario: RoleHolder | null | undefined): boolean {
  return leeTodasLasPersonas(usuario) || hasRole(usuario, 'pastor');
}

/** Whether the reader of this file gets her address and her health data. */
export function leeDatosSensibles(persona: Pick<Beneficiary, 'lee_datos_sensibles'>): boolean {
  return persona.lee_datos_sensibles !== false;
}

const DATO_NO_EDITABLE = 'Tu Rol de sistema no puede cambiar ese dato de la Persona.';

function limitada(persona: Beneficiary): Beneficiary {
  return {
    ...persona,
    direccion: undefined,
    enfermedad: undefined,
    lee_datos_sensibles: false,
  };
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

/** The Personas in the Alcance of the reader as Pastor, in the demo. */
export async function alcanceDePastorDemo(
  iglesia: IglesiaRef,
  lector: UsuarioDeIglesia,
): Promise<ReadonlySet<string>> {
  if (!hasRole(lector, 'pastor')) return new Set();
  return new Set((await enAlcanceDemo(iglesia, lector, 'pastor')).map((p) => p.id));
}

export const directorioApi = {
  /**
   * The files this Usuario reads: all of them, or those of their Alcance as
   * Pastor. leeDatosSensibles() says which ones come whole. With
   * `lanzarSiFalla`, a failed read is not taken for an empty directory.
   */
  async fichas(
    iglesia: IglesiaRef,
    lector: UsuarioDeIglesia,
    opciones: { lanzarSiFalla?: boolean } = {},
  ): Promise<Beneficiary[]> {
    const fuente = fuenteDePersonas(lector, true);
    if (!supabaseConfig.isSimulationMode) {
      return api.getBeneficiaries(iglesia.id, fuente, opciones);
    }
    if (!leeTodasLasPersonas(lector)) return enAlcanceDemo(iglesia, lector, 'pastor');
    const todas = await api.getBeneficiaries(iglesia.id);
    if (fuente === 'beneficiarios') return todas;
    const completas = await alcanceDePastorDemo(iglesia, lector);
    return todas.map((p) => (completas.has(p.id) ? p : limitada(p)));
  },

  /** Saves what was edited in a file, and gives it back as this Usuario reads it. */
  async editar(
    iglesia: IglesiaRef,
    lector: UsuarioDeIglesia,
    personaId: string,
    cambios: Partial<Beneficiary>,
  ): Promise<Beneficiary> {
    const fuente = fuenteDePersonas(lector, true);
    if (!supabaseConfig.isSimulationMode || fuente === 'beneficiarios') {
      return api.updateBeneficiary(personaId, cambios, iglesia.id, fuente);
    }
    const completa = (await alcanceDePastorDemo(iglesia, lector)).has(personaId);
    if (!completa && ('direccion' in cambios || 'enfermedad' in cambios)) {
      throw new Error(DATO_NO_EDITABLE);
    }
    const editada = await api.updateBeneficiary(personaId, cambios, iglesia.id);
    return completa ? editada : limitada(editada);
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
