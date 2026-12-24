import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { enviarCorreo, escapeHtml } from '../_shared/correo.ts';
import { atender, exigirRol, perfilesConRol, Rechazo } from '../_shared/sesion.ts';

/** The roles that sign under each pair, as _ekklesia_perfil_in_par() in the base. */
const ADMIN = ['administrador', 'admin_iglesia'];
const FIRMANTES: Record<string, string[]> = {
  admin_tesorero: [...ADMIN, 'tesorero'],
  admin_pastor: [...ADMIN, 'pastor'],
  tesorero_pastor: ['tesorero', 'pastor'],
};

/**
 * Tells the other signers of the Iglesia that an Orden de Pago was issued
 * without its second signature. The body only says which one.
 */
serve(
  atender('notify-expense-signature', async (req) => {
    const { supabase, perfil } = await exigirRol(req, [...ADMIN, 'tesorero', 'super_admin']);
    if (!perfil.ong_id) throw new Rechazo(403, 'Tu cuenta no pertenece a una organización.');
    const { numeroOp } = await req.json();
    if (typeof numeroOp !== 'string' || !numeroOp) {
      throw new Rechazo(400, 'Falta la Orden de Pago.');
    }

    const { data: op, error } = await supabase
      .from('ordenes_pago_ekklesia')
      .select('id, numero_op, descripcion, monto_usd')
      .eq('ong_id', perfil.ong_id)
      .eq('numero_op', numeroOp)
      .eq('sin_segunda_firma', true)
      .maybeSingle();
    if (error) throw error;
    if (!op) {
      throw new Rechazo(404, 'No hay una Orden de Pago pendiente de segunda firma con ese número.');
    }

    const { data: politica, error: politicaError } = await supabase
      .from('politica_firmas_ekklesia')
      .select('par_perfiles')
      .eq('ong_id', perfil.ong_id)
      .maybeSingle();
    if (politicaError) throw politicaError;
    const { data: firmas, error: firmasError } = await supabase
      .from('firmas_gasto')
      .select('firmante_id')
      .eq('orden_pago_id', op.id);
    if (firmasError) throw firmasError;

    const yaAvisados = [perfil.id, ...(firmas ?? []).map((f) => f.firmante_id)];
    const firmantes = await perfilesConRol(
      supabase,
      FIRMANTES[politica?.par_perfiles] ?? [],
      perfil.ong_id,
    );
    return enviarCorreo({
      para: firmantes.filter((p) => !yaAvisados.includes(p.id)).map((p) => p.email),
      asunto: `OP emitida sin segunda firma — ${op.numero_op}`,
      titulo: 'OP emitida sin segunda firma',
      parrafos: [
        `La Orden de Pago <strong>${escapeHtml(op.numero_op)}</strong> fue emitida sin segunda firma. Puedes revisarla y registrar tu firma en el módulo de Gastos.`,
      ],
      datos: [
        ['Descripción', op.descripcion],
        ['Monto', `$${Number(op.monto_usd).toFixed(2)} USD`],
      ],
      boton: { texto: 'Revisar en MATEO', ruta: '/app/expenses' },
    });
  }),
);
