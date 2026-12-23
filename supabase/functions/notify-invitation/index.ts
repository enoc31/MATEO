import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const RESEND_API_KEY = Deno.env.get('RESEND_API_KEY');
const SENDER_EMAIL = Deno.env.get('SENDER_EMAIL') || 'onboarding@resend.dev';
const DEFAULT_SITE_URL = 'https://mateo-wine.vercel.app';
const ADMIN_ROLES = ['administrador', 'admin_iglesia', 'super_admin'];

/** Default role names, as in src/utils/rolePermissions.ts (Deno cannot import it). */
const DEFAULT_ROLE_LABELS: Record<string, string> = {
  admin_iglesia: 'Administrador de Iglesia',
  tesorero: 'Tesorero',
  pastor: 'Pastor / Consejo Directivo',
  lider_ministerio: 'Líder de Ministerio',
  auditor_iglesia: 'Auditor / Contador de Iglesia',
  secretario: 'Secretario / Servidor',
  coordinador: 'Coordinador',
  director: 'Director / Ejecutivo',
  auditor: 'Auditor',
  auxiliar_campo: 'Auxiliar de Campo',
  donante: 'Donante',
  administrador: 'Administrador General',
};

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type, traceparent, tracestate, baggage, x-supabase-api-version',
};

function reply(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** The link goes to the configured site, or to a local dev server when sent from one. */
function siteUrl(origin: string | null): string {
  const configured = (Deno.env.get('SITE_URL') || DEFAULT_SITE_URL).replace(/\/+$/, '');
  if (origin && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return origin;
  return configured;
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!supabaseUrl || !supabaseServiceKey) {
      throw new Error('Server configuration error: missing Supabase credentials');
    }
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    // Only a signed-in Administrador sends the invitations of their own organization.
    const authHeader = req.headers.get('Authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return reply(401, { error: 'Inicia sesión para enviar invitaciones.' });
    }
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser(authHeader.slice('Bearer '.length));
    if (userError || !user) {
      return reply(401, { error: 'Inicia sesión para enviar invitaciones.' });
    }
    const { data: caller, error: callerError } = await supabase
      .from('usuarios_perfiles')
      .select('ong_id, nombre_completo, aprobado')
      .eq('id', user.id)
      .maybeSingle();
    if (callerError) throw callerError;
    const { data: roleRows, error: rolesError } = await supabase
      .from('usuario_roles')
      .select('rol, ong_id')
      .eq('usuario_id', user.id);
    if (rolesError) throw rolesError;
    // Only the roles of their current tenant count.
    const callerRoles: string[] = (roleRows ?? [])
      .filter((row) => caller && row.ong_id === caller.ong_id)
      .map((row) => row.rol);
    if (!caller?.aprobado || !callerRoles.some((rol) => ADMIN_ROLES.includes(rol))) {
      return reply(403, { error: 'Solo un Administrador envía invitaciones.' });
    }

    const { invitationId } = await req.json();
    if (typeof invitationId !== 'string' || !invitationId) {
      return reply(400, { error: 'Falta la invitación que se quiere enviar.' });
    }

    // Everything in the email comes from the invitation itself.
    const { data: inv, error: invError } = await supabase
      .from('invitaciones')
      .select('email, rol, token, estado, ong_id, ongs(nombre)')
      .eq('id', invitationId)
      .maybeSingle();
    if (invError) throw invError;
    if (
      !inv ||
      inv.estado !== 'pendiente' ||
      (!callerRoles.includes('super_admin') && inv.ong_id !== caller.ong_id)
    ) {
      return reply(404, { error: 'La invitación no existe o ya fue utilizada.' });
    }

    const ong = Array.isArray(inv.ongs) ? inv.ongs[0] : inv.ongs;

    // The Iglesia's own name for the role, where it has one (etiquetas_rol_iglesia).
    let rolEtiqueta: string = DEFAULT_ROLE_LABELS[inv.rol] ?? String(inv.rol || 'miembro');
    const { data: etiqueta, error: etiquetaError } = await supabase
      .from('etiquetas_rol_iglesia')
      .select('etiqueta')
      .eq('ong_id', inv.ong_id)
      .eq('rol', inv.rol)
      .maybeSingle();
    if (etiquetaError) {
      console.warn('[notify-invitation] Role label not read; using the default:', etiquetaError);
    } else if (etiqueta?.etiqueta) {
      rolEtiqueta = etiqueta.etiqueta;
    }
    const email: string = inv.email;
    const inviteUrl = `${siteUrl(req.headers.get('origin'))}/aceptar-invitacion?token=${encodeURIComponent(inv.token)}`;
    const html = {
      ongNombre: escapeHtml(ong?.nombre || 'MATEO'),
      invitadoPorNombre: escapeHtml(caller.nombre_completo || 'Un administrador'),
      rol: escapeHtml(rolEtiqueta.toUpperCase()),
      email: escapeHtml(email),
      inviteUrl: escapeHtml(inviteUrl),
    };

    if (!RESEND_API_KEY) {
      return reply(500, {
        error: 'La clave RESEND_API_KEY no está configurada en los Secretos de Supabase',
      });
    }

    let toList = [email.trim()];
    let sandboxWarning = '';

    // Control Sandbox de Resend:
    // Si estamos usando onboarding@resend.dev (cuenta no verificada / testing),
    // Resend solo permite enviar correos al dueño de la cuenta (gerardoh31@gmail.com).
    // Filtramos la lista para evitar que Resend rebote la petición.
    if (SENDER_EMAIL === 'onboarding@resend.dev') {
      const originalTo = toList.join(', ');
      if (email.toLowerCase() !== 'gerardoh31@gmail.com') {
        toList = ['gerardoh31@gmail.com'];
        sandboxWarning = `<p style="color: #ef4444; font-size: 12px; background: #fee2e2; padding: 8px; border-radius: 6px; margin-bottom: 16px;">
          <strong>[Modo Prueba Sandbox de Resend]</strong> Este correo de invitación originalmente iba dirigido a: <code>${escapeHtml(originalTo)}</code>, pero fue redirigido al correo del administrador principal (${toList[0]}) debido a las restricciones de la cuenta gratuita en modo Sandbox de Resend.<br/>
          <em>Para enviar correos a cualquier dominio en producción, verifica tu dominio propio en el panel de Resend.</em>
        </p>`;
      }
    }

    // Petición a la API de Resend para enviar la invitación por correo
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${RESEND_API_KEY}`,
      },
      body: JSON.stringify({
        from: `MATEO Audit <${SENDER_EMAIL}>`,
        to: toList,
        subject: `📩 Has sido invitado a unirte a ${ong?.nombre || 'MATEO'}`,
        html: `
          <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; padding: 30px; border: 1px solid #f1f5f9; border-radius: 12px; background-color: #ffffff; box-shadow: 0 4px 6px -1px rgb(0 0 0 / 0.1);">
            <div style="text-align: center; margin-bottom: 25px;">
              <img src="https://mateo-wine.vercel.app/mateo_logo.png" alt="MATEO Logo" style="height: 64px; object-fit: contain; border-radius: 12px;" />
            </div>
            ${sandboxWarning}
            <h2 style="color: #0f172a; margin-bottom: 16px; font-size: 20px; font-weight: 700;">¡Has sido invitado a formar parte del equipo!</h2>
            <p style="font-size: 16px; line-height: 1.6; color: #334155; margin-bottom: 16px;">
              <strong>${html.invitadoPorNombre}</strong> te ha invitado a unirte a la organización <strong>${html.ongNombre}</strong> en el sistema de auditoría y donaciones MATEO.
            </p>
            <div style="background-color: #f8fafc; padding: 18px; border-radius: 8px; margin-bottom: 24px; border: 1px solid #e2e8f0; line-height: 1.8;">
              <p style="margin: 0; font-size: 14px; color: #64748b;"><strong>Organización:</strong> <span style="color: #0f172a;">${html.ongNombre}</span></p>
              <p style="margin: 0; font-size: 14px; color: #64748b;"><strong>Rol Asignado:</strong> <span style="color: #0f172a;">${html.rol}</span></p>
              <p style="margin: 0; font-size: 14px; color: #64748b;"><strong>Correo Invitado:</strong> <span style="color: #0f172a;">${html.email}</span></p>
            </div>
            <p style="font-size: 15px; line-height: 1.6; color: #334155; margin-bottom: 24px;">
              Haz clic en el siguiente botón para establecer tu contraseña y activar tu cuenta:
            </p>
            <div style="text-align: center; margin: 30px 0;">
              <a href="${html.inviteUrl}" style="background-color: #800020; color: #ffffff; padding: 14px 32px; text-decoration: none; border-radius: 8px; font-weight: 600; font-size: 16px; display: inline-block;">
                Aceptar Invitación y Activar Cuenta
              </a>
            </div>
            <p style="font-size: 12px; color: #94a3b8; text-align: center;">
              Si el botón no funciona, copia y pega el siguiente enlace en tu navegador:<br/>
              <a href="${html.inviteUrl}" style="color: #800020; word-break: break-all;">${html.inviteUrl}</a>
            </p>
            <hr style="border: 0; border-top: 1px solid #e2e8f0; margin: 30px 0;" />
            <p style="font-size: 11px; color: #94a3b8; text-align: center; line-height: 1.4;">
              Este mensaje fue enviado por el sistema de invitaciones de MATEO.
            </p>
          </div>
        `,
      }),
    });

    const result = await response.json();

    return new Response(
      JSON.stringify({
        ...result,
        sandboxRedirected:
          SENDER_EMAIL === 'onboarding@resend.dev' &&
          email.toLowerCase() !== 'gerardoh31@gmail.com',
        deliveredTo: toList,
      }),
      {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        status: response.status,
      },
    );
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : String(error);
    console.error('[notify-invitation] Error:', msg);
    return reply(500, { error: 'No se pudo enviar el correo de invitación.' });
  }
});
