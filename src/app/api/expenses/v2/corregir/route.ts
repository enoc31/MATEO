import { authenticatedTenant } from '../../../../../server/authenticatedTenant';
import { parseCorrectExpenseV2Command } from '../../../../../services/ekklesiaV2Types';
import { mapRpcErrorStatus, v2ManageRoles } from '../_shared';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request): Promise<Response> {
  const auth = await authenticatedTenant(request, v2ManageRoles);
  if ('response' in auth) return auth.response;

  let cmd: ReturnType<typeof parseCorrectExpenseV2Command>;
  try {
    const body: unknown = await request.json();
    cmd = parseCorrectExpenseV2Command(body);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Datos de corrección inválidos.';
    return Response.json({ error: msg }, { status: 400 });
  }

  const { data, error } = await auth.supabase.rpc('corregir_gasto_v2', {
    p_gasto_id: cmd.gasto_id,
    p_motivo_correccion: cmd.motivo_correccion,
    p_nuevo_gasto: cmd.nuevo_gasto,
  });

  if (error) {
    return Response.json(
      { error: error.message || 'No se pudo corregir el gasto.' },
      { status: mapRpcErrorStatus(error.code) },
    );
  }

  return Response.json(data, { status: 200 });
}
