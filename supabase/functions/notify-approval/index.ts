import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { enviarCorreo, escapeHtml } from '../_shared/correo.ts';
import { atender, COLUMNAS_PERFIL, exigirRol, type Perfil, Rechazo } from '../_shared/sesion.ts';

/**
 * Tells a Usuario that their access was approved. The body says who, by
 * `usuarioId` or `email`; the address and the name come from their profile.
 */
serve(
  atender('notify-approval', async (req) => {
    const { supabase, perfil, roles } = await exigirRol(req, [
      'administrador',
      'admin_iglesia',
      'super_admin',
    ]);
    const { usuarioId, email } = await req.json();
    const buscado = usuarioId ?? email;
    if (typeof buscado !== 'string' || !buscado) {
      throw new Rechazo(400, 'Falta el Usuario al que se avisa.');
    }

    let consulta = supabase
      .from('usuarios_perfiles')
      .select(COLUMNAS_PERFIL)
      .eq(usuarioId ? 'id' : 'email', buscado)
      .eq('aprobado', true);
    if (!roles.includes('super_admin')) consulta = consulta.eq('ong_id', perfil.ong_id);
    const { data, error } = await consulta.limit(1);
    if (error) throw error;
    const aprobado: Perfil | undefined = data?.[0];
    if (!aprobado) throw new Rechazo(404, 'No hay un Usuario aprobado con esos datos.');

    return enviarCorreo({
      para: [aprobado.email],
      asunto: '¡Tu cuenta ha sido aprobada! 🎉',
      titulo: `¡Hola, ${escapeHtml(aprobado.nombre_completo || aprobado.email)}!`,
      parrafos: [
        'Un administrador ha <strong>aprobado</strong> tu acceso a <strong>MATEO</strong>.',
        'Ya puedes iniciar sesión y comenzar a colaborar con tu organización.',
      ],
      boton: { texto: 'Ingresar al Sistema', ruta: '' },
    });
  }),
);
