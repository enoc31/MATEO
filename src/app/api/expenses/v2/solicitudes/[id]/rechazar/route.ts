import { authenticatedTenant } from '../../../../../../../server/authenticatedTenant';
import { parseRejectRequestV2Command } from '../../../../../../../services/ekklesiaV2Types';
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

  let cmd: ReturnType<typeof parseRejectRequestV2Command>;
  try {
    const body: unknown = await request.json();
    cmd = parseRejectRequestV2Command(body);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Datos de rechazo inválidos.';
    return Response.json({ error: msg }, { status: 400 });
  }

  const { data, error } = await auth.supabase.rpc('rechazar_solicitud_v2', {
    p_solicitud_id: id,
    p_motivo: cmd.motivo,
  });

  if (error) {
    return Response.json(
      { error: error.message || 'No se pudo rechazar la solicitud.' },
      { status: mapRpcErrorStatus(error.code) },
    );
  }

  return Response.json(data, { status: 200 });
}
