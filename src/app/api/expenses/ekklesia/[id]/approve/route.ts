import { authenticatedTenant } from '../../../../../../server/authenticatedTenant';
import {
  isUuid,
  parseApproveEkklesiaExpenseCommand,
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

  let cmd: ReturnType<typeof parseApproveEkklesiaExpenseCommand>;
  try {
    const text = await request.text();
    const body: unknown = text.trim() ? JSON.parse(text) : undefined;
    cmd = parseApproveEkklesiaExpenseCommand(body);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Datos de aprobación inválidos.';
    return Response.json({ error: msg }, { status: 400 });
  }

  const { data, error } = await auth.supabase.rpc('aprobar_gasto_ekklesia', {
    p_gasto_id: id,
    p_autorizar_sobregiro: cmd.autorizar_sobregiro,
    p_justificacion_sobregiro: cmd.justificacion_sobregiro,
  });

  if (error) {
    const status = error.code === '42501' ? 403 : 409;
    return Response.json({ error: error.message || 'No se pudo aprobar el gasto.' }, { status });
  }

  return Response.json(data);
}
