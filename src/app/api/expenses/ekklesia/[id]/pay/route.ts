import { authenticatedTenant } from '../../../../../../server/authenticatedTenant';
import {
  isUuid,
  parsePayEkklesiaExpenseCommand,
} from '../../../../../../services/ekklesiaAccountingTypes';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const financeRoles = new Set(['admin_iglesia', 'administrador', 'tesorero', 'super_admin']);

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const auth = await authenticatedTenant(request, financeRoles);
  if ('response' in auth) return auth.response;

  const { id } = await context.params;
  if (!isUuid(id)) {
    return Response.json({ error: 'Identificador de gasto inválido.' }, { status: 400 });
  }

  let cmd: ReturnType<typeof parsePayEkklesiaExpenseCommand>;
  try {
    const body: unknown = await request.json();
    cmd = parsePayEkklesiaExpenseCommand(body);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Datos de pago inválidos.';
    return Response.json({ error: msg }, { status: 400 });
  }

  const { data, error } = await auth.supabase.rpc('pagar_gasto_ekklesia', {
    p_gasto_id: id,
    p_cuenta_banco_id: cmd.cuenta_banco_id,
    p_fecha_pago: cmd.fecha_pago,
    p_tasa_bcv_pago: cmd.tasa_bcv_pago,
    p_referencia_pago: cmd.referencia_pago,
  });

  if (error) {
    const status = error.code === '42501' ? 403 : 409;
    return Response.json(
      { error: error.message || 'No se pudo registrar el pago del gasto.' },
      { status },
    );
  }

  return Response.json(data);
}
