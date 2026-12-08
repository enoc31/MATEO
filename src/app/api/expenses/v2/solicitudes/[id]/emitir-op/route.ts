import { authenticatedTenant } from '../../../../../../../server/authenticatedTenant';
import { parseEmitOpFromRequestV2Command } from '../../../../../../../services/ekklesiaV2Types';
import { mapRpcErrorStatus, v2ManageRoles, V2_UUID_RE } from '../../../_shared';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const auth = await authenticatedTenant(request, v2ManageRoles);
  if ('response' in auth) return auth.response;

  const { id } = await context.params;
  if (!V2_UUID_RE.test(id)) {
    return Response.json({ error: 'Identificador de solicitud inválido.' }, { status: 400 });
  }

  let cmd: ReturnType<typeof parseEmitOpFromRequestV2Command>;
  try {
    const body: unknown = await request.json();
    cmd = parseEmitOpFromRequestV2Command(body);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Datos de emisión de OP inválidos.';
    return Response.json({ error: msg }, { status: 400 });
  }

  const { data, error } = await auth.supabase.rpc('emitir_op_solicitud_v2', {
    p_solicitud_id: id,
    p_autorizar_sobregiro: cmd.autorizar_sobregiro,
    p_justificacion_sobregiro: cmd.justificacion_sobregiro,
    p_pagar_ahora: cmd.pagar_ahora,
    p_cuenta_pago_id: cmd.cuenta_pago_id,
    p_referencia_pago: cmd.referencia_pago,
  });

  if (error) {
    return Response.json(
      { error: error.message || 'No se pudo emitir la orden de pago.' },
      { status: mapRpcErrorStatus(error.code) },
    );
  }

  return Response.json(data, { status: 200 });
}
