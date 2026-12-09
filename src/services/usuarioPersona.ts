import { supabase } from '../supabaseClient';
import { supabaseConfig } from '../supabaseConfig';
import {
  ACCESS_MANAGE_ROLES,
  EKKLESIA_ROLE_OPTIONS,
  hasAnyRole,
  resolveUserRoles,
} from '../utils/rolePermissions';
import { requisitionsApi, type Invitation, type UserRole, type UserWithOng } from './api';
import { PERSONAS_KEY, PERSONA_NO_ENCONTRADA } from './personas';
import { loadUserRoles } from './userRoles';

/**
 * Usuario ↔ Persona (#101): the Usuario linked with a Persona of the Iglesia,
 * linking one by hand, and «Dar acceso» (an invitation that links on
 * accepting). Supabase or Modo Demostración.
 */

/** The Usuario linked with a Persona, with all its Roles de sistema. */
export interface UsuarioVinculado {
  id: string;
  nombre: string;
  email: string;
  roles: UserRole[];
}

/** A Usuario of the Iglesia without a Persona, offered by «Vincular Usuario». */
export interface SugerenciaUsuario {
  id: string;
  nombre: string;
  email: string;
  /** Its email is the Persona's email. */
  coincideEmail: boolean;
}

/** The Persona as the directory has it. */
export interface PersonaAcceso {
  id: string;
  email?: string | null;
}

/** Who acts, as the screen knows them. */
export interface ActorAcceso {
  id: string;
  ong_id: string | null;
  roles: readonly string[];
}

export interface AccesoDado {
  invitacion: Invitation;
  /** The link to accept it, to share by hand. */
  enlace: string;
  /** Why the email did not go out, or null when it did. */
  avisoCorreo: string | null;
}

export const SIN_PERMISO_ACCESO = 'Solo el Administrador da acceso y vincula Usuarios.';
const SIN_IGLESIA = 'Tu Usuario no pertenece a ninguna Iglesia.';
const PROFILES_KEY = 'cnbv_profiles';

/** The Roles de sistema an Iglesia gives with «Dar acceso». */
export const ROLES_DE_ACCESO: readonly UserRole[] = EKKLESIA_ROLE_OPTIONS.map(
  (o) => o.value as UserRole,
);

/** Only the Administrador links Usuarios and gives access. */
export function puedeGestionarAcceso(usuario: { roles: readonly string[] } | null | undefined) {
  return hasAnyRole(usuario, ACCESS_MANAGE_ROLES);
}

export function enlaceDeInvitacion(token: string): string {
  return `${window.location.origin}/aceptar-invitacion?token=${encodeURIComponent(token)}`;
}

/** A Usuario's name, or a neutral one when it has none. */
function nombreDeUsuario(nombre: string | null | undefined): string {
  return nombre?.trim() || 'Usuario de la Iglesia';
}

function normalizarEmail(email: string | null | undefined): string {
  return (email ?? '').trim().toLowerCase();
}

function emailValido(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function readProfiles(): Record<string, UserWithOng> {
  const parsed: unknown = JSON.parse(localStorage.getItem(PROFILES_KEY) || '{}');
  return parsed && typeof parsed === 'object' ? (parsed as Record<string, UserWithOng>) : {};
}

function mensajeDeError(error: { code?: string; message?: string }, porDefecto: string): string {
  switch (error.code) {
    case '42501':
      return SIN_PERMISO_ACCESO;
    case 'P0002':
    case '23505':
      // The database explains these in the Iglesia's words.
      return error.message || porDefecto;
    default:
      return porDefecto;
  }
}

function asegurarPermiso(actor: { roles: readonly string[] }): void {
  if (!puedeGestionarAcceso(actor)) throw new Error(SIN_PERMISO_ACCESO);
}

/** Sends the invitation email; says why it did not reach the Persona, or null when it did. */
async function enviarCorreo(invitacion: Invitation): Promise<string | null> {
  const sinCorreo = 'La invitación quedó creada, pero el correo no salió. Comparte el enlace.';
  try {
    const { data, error } = await supabase.functions.invoke<NotifyInvitationReply>(
      'notify-invitation',
      { body: { invitationId: invitacion.id } },
    );
    const fallo = error ?? data?.error;
    if (fallo) {
      console.error('The invitation email did not go out:', fallo);
      return sinCorreo;
    }
    if (data?.sandboxRedirected) {
      return `El servicio de correo está en modo de prueba y no se lo envió a ${invitacion.email}. Comparte el enlace.`;
    }
    return null;
  } catch (error) {
    console.error('The email service did not answer:', error);
    return sinCorreo;
  }
}

/** What notify-invitation answers. */
interface NotifyInvitationReply {
  error?: string;
  /** Resend's test mode sent it to the account owner instead. */
  sandboxRedirected?: boolean;
}

interface PerfilRow {
  id: string;
  nombre_completo: string | null;
  email: string | null;
  rol: UserRole;
}

export const usuarioPersonaApi = {
  /** The Usuario linked with the Persona, or null. */
  async usuarioDe(personaId: string): Promise<UsuarioVinculado | null> {
    if (supabaseConfig.isSimulationMode) {
      const perfil = Object.values(readProfiles()).find((p) => p.persona_id === personaId);
      if (!perfil) return null;
      return {
        id: perfil.id,
        nombre: nombreDeUsuario(perfil.nombre_completo),
        email: perfil.email,
        roles: resolveUserRoles(perfil.rol, null),
      };
    }

    const { data, error } = await supabase
      .from('usuarios_perfiles')
      .select('id, nombre_completo, email, rol')
      .eq('persona_id', personaId)
      .maybeSingle<PerfilRow>();
    if (error) throw new Error('No se pudo consultar el acceso de la Persona.', { cause: error });
    if (!data) return null;
    return {
      id: data.id,
      nombre: nombreDeUsuario(data.nombre_completo),
      email: data.email ?? '',
      roles: await loadUserRoles(supabase, data.id, data.rol),
    };
  },

  /**
   * The Usuarios of the Iglesia without a Persona, those whose email is the
   * Persona's first. (A Usuario has no cédula to compare.)
   */
  async sugerencias(persona: PersonaAcceso, ongId: string): Promise<SugerenciaUsuario[]> {
    let candidatos: { id: string; nombre: string; email: string }[];
    if (supabaseConfig.isSimulationMode) {
      candidatos = Object.values(readProfiles())
        .filter((p) => p.ong_id === ongId && p.aprobado && !p.persona_id)
        .map((p) => ({ id: p.id, nombre: nombreDeUsuario(p.nombre_completo), email: p.email }));
    } else {
      const { data, error } = await supabase
        .from('usuarios_perfiles')
        .select('id, nombre_completo, email, rol')
        .eq('ong_id', ongId)
        .eq('aprobado', true)
        .is('persona_id', null)
        .order('nombre_completo');
      if (error) throw new Error('No se pudieron cargar los Usuarios.', { cause: error });
      candidatos = ((data ?? []) as PerfilRow[]).map((p) => ({
        id: p.id,
        nombre: nombreDeUsuario(p.nombre_completo),
        email: p.email ?? '',
      }));
    }

    const emailPersona = normalizarEmail(persona.email);
    return candidatos
      .map((c) => ({
        ...c,
        coincideEmail: emailPersona !== '' && normalizarEmail(c.email) === emailPersona,
      }))
      .sort(
        (a, b) =>
          Number(b.coincideEmail) - Number(a.coincideEmail) || a.nombre.localeCompare(b.nombre),
      );
  },

  async vincular(usuarioId: string, personaId: string, actor: ActorAcceso): Promise<void> {
    asegurarPermiso(actor);
    if (supabaseConfig.isSimulationMode) {
      const personas: unknown = JSON.parse(localStorage.getItem(PERSONAS_KEY) || '[]');
      const enLaIglesia =
        Array.isArray(personas) &&
        personas.some(
          (p: { id?: unknown; ong_id?: unknown }) =>
            p.id === personaId && p.ong_id === actor.ong_id,
        );
      if (!enLaIglesia) throw new Error(PERSONA_NO_ENCONTRADA);
      const perfiles = readProfiles();
      const usuario = perfiles[usuarioId];
      if (!usuario || usuario.ong_id !== actor.ong_id) {
        throw new Error('No encontramos a ese Usuario en tu Iglesia.');
      }
      const otro = Object.values(perfiles).find(
        (p) => p.persona_id === personaId && p.id !== usuarioId,
      );
      if (otro) throw new Error('Esa Persona ya está vinculada con otro Usuario.');
      if (usuario.persona_id && usuario.persona_id !== personaId) {
        throw new Error('Ese Usuario ya está vinculado con otra Persona. Desvincúlalo primero.');
      }
      usuario.persona_id = personaId;
      localStorage.setItem(PROFILES_KEY, JSON.stringify(perfiles));
      return;
    }

    const { error } = await supabase.rpc('vincular_usuario_persona', {
      p_usuario_id: usuarioId,
      p_persona_id: personaId,
    });
    if (error) {
      throw new Error(
        mensajeDeError(error, 'No se pudo vincular el Usuario. Inténtalo de nuevo.'),
        {
          cause: error,
        },
      );
    }
  },

  async desvincular(personaId: string, actor: ActorAcceso): Promise<void> {
    asegurarPermiso(actor);
    if (supabaseConfig.isSimulationMode) {
      const perfiles = readProfiles();
      for (const p of Object.values(perfiles)) {
        if (p.persona_id === personaId && p.ong_id === actor.ong_id) p.persona_id = null;
      }
      localStorage.setItem(PROFILES_KEY, JSON.stringify(perfiles));
      return;
    }

    const { error } = await supabase.rpc('desvincular_usuario_persona', {
      p_persona_id: personaId,
    });
    if (error) {
      throw new Error(
        mensajeDeError(error, 'No se pudo desvincular el Usuario. Inténtalo de nuevo.'),
        { cause: error },
      );
    }
  },

  /** The «Dar acceso» invitation of the Persona that can still be accepted, if there is one. */
  async invitacionPendiente(personaId: string, ongId: string): Promise<Invitation | null> {
    const invitaciones = await requisitionsApi.getInvitationsByOng(ongId);
    const ahora = Date.now();
    return (
      invitaciones.find(
        (i) =>
          i.persona_id === personaId &&
          i.estado === 'pendiente' &&
          new Date(i.expires_at).getTime() > ahora,
      ) ?? null
    );
  },

  /**
   * «Dar acceso»: invites the Persona's email with one Rol de sistema. On
   * accepting, the new Usuario is linked with the Persona.
   */
  async darAcceso(persona: PersonaAcceso, rol: UserRole, actor: ActorAcceso): Promise<AccesoDado> {
    asegurarPermiso(actor);
    if (!actor.ong_id) throw new Error(SIN_IGLESIA);
    const email = normalizarEmail(persona.email);
    if (!email) throw new Error('Agrega el email de la Persona para darle acceso.');
    if (!emailValido(email)) throw new Error('El email de la Persona no es válido.');
    if (!ROLES_DE_ACCESO.includes(rol)) throw new Error('Elige un Rol de sistema de la Iglesia.');

    let invitacion: Invitation;
    try {
      invitacion = await requisitionsApi.createInvitation({
        email,
        rol,
        ong_id: actor.ong_id,
        invitado_por: actor.id,
        persona_id: persona.id,
      });
    } catch (error) {
      throw new Error('No se pudo crear la invitación. Inténtalo de nuevo.', { cause: error });
    }
    const enlace = enlaceDeInvitacion(invitacion.token);

    if (supabaseConfig.isSimulationMode) {
      return {
        invitacion,
        enlace,
        avisoCorreo: 'En Modo Demostración no se envían correos. Comparte el enlace.',
      };
    }

    return { invitacion, enlace, avisoCorreo: await enviarCorreo(invitacion) };
  },
};
