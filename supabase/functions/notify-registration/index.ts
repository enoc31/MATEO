import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { enviarCorreo } from '../_shared/correo.ts';
import { atender, leerSesion, perfilesConRol, Rechazo } from '../_shared/sesion.ts';

const UNA_HORA = 60 * 60 * 1000;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/**
 * Whoever has just signed up tells the platform and the Administradores of
 * their organization. They are still waiting for approval, so the profile does
 * not have to be approved: the notice is only about the caller's own account,
 * and it is sent once.
 */
serve(
  atender('notify-registration', async (req) => {
    const { supabase, usuario, perfil } = await leerSesion(req);
    if (
      usuario.app_metadata?.aviso_registro ||
      Date.now() - Date.parse(perfil.created_at) > UNA_HORA
    ) {
      throw new Rechazo(409, 'El aviso de registro solo se envía al crear la cuenta.');
    }

    // The organization they registered; without one, that of their profile.
    const { ongId } = await req.json();
    const solicitada = typeof ongId === 'string' && UUID.test(ongId) ? ongId : perfil.ong_id;
    const { data: ong, error } = solicitada
      ? await supabase.from('ongs').select('nombre').eq('id', solicitada).maybeSingle()
      : { data: null, error: null };
    if (error) throw error;

    const destinatarios = [
      ...(await perfilesConRol(supabase, ['super_admin'])),
      ...(perfil.ong_id
        ? await perfilesConRol(supabase, ['administrador', 'admin_iglesia'], perfil.ong_id)
        : []),
    ].filter((p) => p.id !== perfil.id);

    const { error: marcaError } = await supabase.auth.admin.updateUserById(perfil.id, {
      app_metadata: { aviso_registro: new Date().toISOString() },
    });
    if (marcaError) throw marcaError;

    return enviarCorreo({
      para: destinatarios.map((p) => p.email),
      asunto: '👥 Nuevo registro en MATEO',
      titulo: '¡Nuevo usuario registrado!',
      parrafos: ['Un nuevo usuario ha solicitado acceso a <strong>MATEO</strong>:'],
      datos: [
        ['Nombre completo', perfil.nombre_completo || 'Sin nombre'],
        ['Correo electrónico', perfil.email],
        ['Organización', ong?.nombre ?? 'Sin organización'],
        ['Estado', perfil.aprobado ? 'Aprobado' : 'Pendiente de aprobación'],
      ],
      boton: { texto: 'Ir a Panel de Administración', ruta: '' },
    });
  }),
);
