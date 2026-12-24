import { authenticatedTenant } from '../../../../../server/authenticatedTenant';
import { parseSignExpenseV2Command } from '../../../../../services/ekklesiaV2Types';
import { mapRpcErrorStatus, v2SignRoles } from '../_shared';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request): Promise<Response> {
  const auth = await authenticatedTenant(request, v2SignRoles);
  if ('response' in auth) return auth.response;

  let cmd: ReturnType<typeof parseSignExpenseV2Command>;
  try {
    const body: unknown = await request.json();
    cmd = parseSignExpenseV2Command(body);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Datos de firma inválidos.';
    return Response.json({ error: msg }, { status: 400 });
  }

  const { data, error } = await auth.supabase.rpc('firmar_gasto_v2', {
    p_entidad_tipo: cmd.orden_pago_id ? 'orden_pago' : 'gasto_directo',
    p_entidad_id: cmd.orden_pago_id ?? cmd.gasto_id,
  });

  if (error) {
    return Response.json(
      { error: error.message || 'No se pudo registrar la firma.' },
      { status: mapRpcErrorStatus(error.code) },
    );
  }

  return Response.json(data, { status: 200 });
}
