import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { loadUserRoles } from '../services/userRoles';
import { hasAnyRole, hasRole } from '../utils/rolePermissions';

/** Roles that keep access while their Usuario is still pending approval. */
const PENDING_ACCESS_ROLES = ['administrador', 'admin_iglesia', 'super_admin'] as const;

type TenantAuth =
  | { response: Response }
  | {
      supabase: SupabaseClient;
      userId: string;
      ongId: string;
      roles: string[];
      tipoOrganizacion?: string;
    };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Authenticate with the user's token so PostgreSQL continues to enforce RLS. */
export async function authenticatedTenant(
  request: Request,
  allowedRoles: ReadonlySet<string>,
): Promise<TenantAuth> {
  const match = /^Bearer\s+(\S+)$/i.exec(request.headers.get('authorization') || '');
  if (!match)
    return { response: Response.json({ error: 'Autenticación requerida' }, { status: 401 }) };
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY;
  if (!url || !key)
    return { response: Response.json({ error: 'Servicio no configurado' }, { status: 503 }) };

  try {
    const token = match[1];
    const supabase = createClient(url, key, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: auth, error: authError } = await supabase.auth.getUser(token);
    if (authError || !auth.user)
      return { response: Response.json({ error: 'Sesión inválida' }, { status: 401 }) };
    const { data: profile, error: profileError } = await supabase
      .from('usuarios_perfiles')
      .select('ong_id, rol, aprobado, ongs(tipo_organizacion)')
      .eq('id', auth.user.id)
      .single();
    if (profileError || !profile) {
      return { response: Response.json({ error: 'Acceso denegado' }, { status: 403 }) };
    }
    const roles = await loadUserRoles<string>(supabase, auth.user.id, profile.rol);
    const holder = { roles };
    const requestedOngId = request.headers.get('x-ong-id')?.trim() || '';
    const resolvedOngId = hasRole(holder, 'super_admin')
      ? profile.ong_id || (UUID_RE.test(requestedOngId) ? requestedOngId : null)
      : (profile.ong_id ?? null);
    if (
      !resolvedOngId ||
      !hasAnyRole(holder, allowedRoles) ||
      (profile.aprobado === false && !hasAnyRole(holder, PENDING_ACCESS_ROLES))
    ) {
      return { response: Response.json({ error: 'Acceso denegado' }, { status: 403 }) };
    }
    const rawOngs = (
      profile as {
        ongs?: { tipo_organizacion?: string } | Array<{ tipo_organizacion?: string }> | null;
      }
    ).ongs;
    const tipoOrganizacion = Array.isArray(rawOngs)
      ? rawOngs[0]?.tipo_organizacion
      : rawOngs && typeof rawOngs === 'object'
        ? rawOngs.tipo_organizacion
        : undefined;
    return { supabase, userId: auth.user.id, ongId: resolvedOngId, roles, tipoOrganizacion };
  } catch {
    return {
      response: Response.json(
        { error: 'Servicio de autenticación no disponible' },
        { status: 503 },
      ),
    };
  }
}
