import { authenticatedTenant } from '../../../../../../server/authenticatedTenant';
import {
  isUuid,
  parseRejectEkklesiaExpenseCommand,
} from '../../../../../../services/ekklesiaAccountingTypes';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const approverRoles = new Set(['admin_iglesia', 'administrador', 'tesorero', 'super_admin']);

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const auth = await authenticatedTenant(request, approverRoles);
  if ('response' in auth) return auth.response;

  const { id } = await context.params;
  if (!isUuid(id)) {
    return Response.json({ error: 'Identificador de gasto inválido.' }, { status: 400 });
  }

  let cmd: ReturnType<typeof parseRejectEkklesiaExpenseCommand>;
  try {
    const body: unknown = await request.json();
    cmd = parseRejectEkklesiaExpenseCommand(body);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Motivo de rechazo inválido.';
    return Response.json({ error: msg }, { status: 400 });
  }

  const { data, error } = await auth.supabase.rpc('rechazar_gasto_ekklesia', {
    p_gasto_id: id,
    p_motivo: cmd.motivo,
  });

  if (error) {
    const status = error.code === '42501' ? 403 : 409;
    return Response.json({ error: error.message || 'No se pudo rechazar el gasto.' }, { status });
  }

  return Response.json(data);
}
