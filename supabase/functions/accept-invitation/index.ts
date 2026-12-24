import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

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

    // Admin client — can create users without email confirmation
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    const { token, nombreCompleto, password } = await req.json();

    if (
      typeof token !== 'string' ||
      typeof nombreCompleto !== 'string' ||
      typeof password !== 'string' ||
      !token.trim() ||
      !nombreCompleto.trim() ||
      !password
    ) {
      return reply(400, { error: 'Faltan datos requeridos: token, nombreCompleto, password' });
    }

    // 1. Validate the invitation token
    const { data: inv, error: invError } = await supabase
      .from('invitaciones')
      .select('id, ong_id, email, rol, expires_at, persona_id')
      .eq('token', token.trim())
      .eq('estado', 'pendiente')
      .maybeSingle();

    if (invError) throw invError;
    if (!inv) {
      return reply(404, { error: 'La invitación no existe, ya fue utilizada o ha expirado.' });
    }
    if (inv.expires_at && new Date(inv.expires_at) < new Date()) {
      return reply(410, { error: 'Esta invitación ha expirado. Solicita una nueva.' });
    }
    if (inv.rol === 'super_admin') {
      return reply(403, { error: 'Esta invitación no es válida. Solicita una nueva.' });
    }

    // 2. Claim it: only one request can move it out of «pendiente».
    const { data: claimed, error: claimError } = await supabase
      .from('invitaciones')
      .update({ estado: 'aceptada' })
      .eq('id', inv.id)
      .eq('estado', 'pendiente')
      .select('id');
    if (claimError) throw claimError;
    if (!claimed || claimed.length === 0) {
      return reply(409, { error: 'Esta invitación ya fue utilizada.' });
    }

    const release = async () => {
      const { error } = await supabase
        .from('invitaciones')
        .update({ estado: 'pendiente' })
        .eq('id', inv.id);
      if (error) console.error('[accept-invitation] No se pudo liberar la invitación:', error);
    };

    // 3. Create the Auth user with email already confirmed: the invitation is the confirmation.
    const { data: authData, error: createError } = await supabase.auth.admin.createUser({
      email: inv.email,
      password,
      email_confirm: true,
      user_metadata: {
        nombre_completo: nombreCompleto.trim(),
      },
    });

    if (createError) {
      await release();
      if (createError.message.includes('already') || createError.code === 'email_exists') {
        // An invitation never changes an existing Usuario.
        return reply(409, {
          error:
            'Ya existe una cuenta con este correo. Inicia sesión con ella, o pide al Administrador una invitación para otro correo.',
        });
      }
      throw createError;
    }

    // 4. Wait briefly for the DB trigger, then write the profile with the invitation's data.
    await new Promise((resolve) => setTimeout(resolve, 600));

    const { error: profileError } = await supabase.from('usuarios_perfiles').upsert(
      {
        id: authData.user.id,
        email: inv.email,
        nombre_completo: nombreCompleto.trim(),
        aprobado: false,
        ong_id: inv.ong_id,
      },
      { onConflict: 'id' },
    );
    if (profileError) throw profileError;

    // 5. The role of the invitation replaces the initial one.
    const { error: roleError } = await supabase.rpc('fijar_acceso_usuario', {
      p_usuario_id: authData.user.id,
      p_roles: [inv.rol],
      p_ong_id: inv.ong_id,
    });
    if (roleError?.code === 'PGRST202') {
      // The base does not have the command yet (#89). There the single role still gives it.
      const { error: legacyError } = await supabase
        .from('usuarios_perfiles')
        .update({ rol: inv.rol })
        .eq('id', authData.user.id);
      if (legacyError) throw legacyError;
    } else if (roleError) {
      throw roleError;
    }

    // 6. The invitation is the approval. It goes last, so an account left without
    // the role of the invitation has no access.
    const { error: approvalError } = await supabase
      .from('usuarios_perfiles')
      .update({ aprobado: true })
      .eq('id', authData.user.id);
    if (approvalError) throw approvalError;

    // 7. «Dar acceso» (#101): the new Usuario is linked with the Persona it was invited for.
    if (inv.persona_id) {
      const { data: linked, error: linkError } = await supabase.rpc(
        'vincular_persona_de_invitacion',
        { p_invitacion_id: inv.id, p_usuario_id: authData.user.id },
      );
      if (linkError || linked !== true) {
        // The Usuario works; the Administrador can still link it by hand.
        console.error('[accept-invitation] Persona not linked:', linkError ?? 'already taken');
      }
    }

    return reply(200, { success: true, email: inv.email });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Error interno del servidor';
    console.error('[accept-invitation] Error:', message);
    return reply(500, { error: 'No se pudo activar la cuenta. Inténtalo de nuevo.' });
  }
});
