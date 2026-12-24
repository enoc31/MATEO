import {
  createClient,
  type SupabaseClient,
  type User,
} from 'https://esm.sh/@supabase/supabase-js@2';

export const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type, traceparent, tracestate, baggage, x-supabase-api-version',
};

export function responder(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

/** A refusal whose message the user may read. */
export class Rechazo extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export interface Perfil {
  id: string;
  email: string;
  nombre_completo: string | null;
  ong_id: string | null;
  aprobado: boolean;
  created_at: string;
}

export const COLUMNAS_PERFIL = 'id, email, nombre_completo, ong_id, aprobado, created_at';

export interface Sesion {
  supabase: SupabaseClient;
  usuario: User;
  perfil: Perfil;
}

/** The codes for a table that this base does not have yet. */
const faltaLaTabla = (error: { code?: string } | null) =>
  error?.code === 'PGRST205' || error?.code === '42P01';

/** The keys of the project of one kind: Supabase gives them as JSON, by name. */
const clavesDelProyecto = (variable: string): string[] =>
  Object.values(JSON.parse(Deno.env.get(variable) || '{}'));

export function leerToken(req: Request): string {
  const token = /^Bearer (.+)$/.exec(req.headers.get('Authorization') ?? '')?.[1];
  if (!token) throw new Rechazo(401, 'Inicia sesión para continuar.');
  return token;
}

/** If the token is the public key of the project, which the app sends without a session. */
export function esClavePublica(token: string): boolean {
  return [
    Deno.env.get('SUPABASE_ANON_KEY'),
    ...clavesDelProyecto('SUPABASE_PUBLISHABLE_KEYS'),
  ].includes(token);
}

/** The session of the caller and their profile, approved or not. */
export async function leerSesion(req: Request): Promise<Sesion> {
  const url = Deno.env.get('SUPABASE_URL');
  // The service_role key only where the project has no secret keys.
  const serviceKey =
    clavesDelProyecto('SUPABASE_SECRET_KEYS')[0] ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !serviceKey) throw new Error('Missing Supabase credentials');
  const supabase = createClient(url, serviceKey);

  const token = leerToken(req);
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data.user) throw new Rechazo(401, 'Inicia sesión para continuar.');

  const { data: perfil, error: perfilError } = await supabase
    .from('usuarios_perfiles')
    .select(COLUMNAS_PERFIL)
    .eq('id', data.user.id)
    .maybeSingle();
  if (perfilError) throw perfilError;
  if (!perfil) throw new Rechazo(403, 'Tu cuenta no tiene un perfil.');
  return { supabase, usuario: data.user, perfil };
}

/** As leerSesion, for an approved profile that holds one of the roles in its organization. */
export async function exigirRol(
  req: Request,
  permitidos: readonly string[],
): Promise<Sesion & { roles: string[] }> {
  const sesion = await leerSesion(req);
  const { supabase, perfil } = sesion;
  if (!perfil.aprobado) throw new Rechazo(403, 'Tu cuenta está pendiente de aprobación.');

  const { data, error } = await supabase
    .from('usuario_roles')
    .select('rol, ong_id')
    .eq('usuario_id', perfil.id);
  let roles: string[];
  if (faltaLaTabla(error)) {
    const { data: fila, error: rolError } = await supabase
      .from('usuarios_perfiles')
      .select('rol')
      .eq('id', perfil.id)
      .single();
    if (rolError) throw rolError;
    roles = [fila.rol];
  } else {
    if (error) throw error;
    // Only the roles of their current organization count.
    roles = (data ?? []).filter((r) => r.ong_id === perfil.ong_id).map((r) => r.rol);
  }
  if (!roles.some((rol) => permitidos.includes(rol))) {
    throw new Rechazo(403, 'Tu rol no permite esta acción.');
  }
  return { ...sesion, roles };
}

/** The approved profiles with one of the roles: of an organization, or of any without ongId. */
export async function perfilesConRol(
  supabase: SupabaseClient,
  roles: readonly string[],
  ongId?: string,
): Promise<Perfil[]> {
  let deLaTabla = supabase.from('usuario_roles').select('usuario_id').in('rol', roles);
  if (ongId) deLaTabla = deLaTabla.eq('ong_id', ongId);
  const { data, error } = await deLaTabla;
  if (error && !faltaLaTabla(error)) throw error;

  let consulta = supabase.from('usuarios_perfiles').select(COLUMNAS_PERFIL).eq('aprobado', true);
  if (ongId) consulta = consulta.eq('ong_id', ongId);
  const { data: perfiles, error: perfilesError } = await (error
    ? consulta.in('rol', roles)
    : consulta.in(
        'id',
        (data ?? []).map((r) => r.usuario_id),
      ));
  if (perfilesError) throw perfilesError;
  return perfiles ?? [];
}

/** Answers OPTIONS and turns what the handler throws into a response. */
export function atender(nombre: string, handler: (req: Request) => Promise<Response>) {
  return async (req: Request): Promise<Response> => {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
    try {
      return await handler(req);
    } catch (error: unknown) {
      if (error instanceof Rechazo) return responder(error.status, { error: error.message });
      console.error(`[${nombre}]`, error);
      return responder(500, { error: 'No se pudo completar la operación. Inténtalo de nuevo.' });
    }
  };
}
