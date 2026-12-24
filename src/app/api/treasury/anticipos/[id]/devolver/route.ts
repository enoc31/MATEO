import { authenticatedTenant } from '../../../../../../server/authenticatedTenant';
import { parseReturnAdvanceV2Command } from '../../../../../../services/ekklesiaV2Types';
import {
  mapTreasuryRpcErrorStatus,
  treasuryAdminOnlyRoles,
  TREASURY_UUID_RE,
} from '../../../_shared';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const auth = await authenticatedTenant(request, treasuryAdminOnlyRoles);
  if ('response' in auth) return auth.response;

  const { id } = await context.params;
  if (!TREASURY_UUID_RE.test(id)) {
    return Response.json({ error: 'Identificador de anticipo inválido.' }, { status: 400 });
  }

  let cmd: ReturnType<typeof parseReturnAdvanceV2Command>;
  try {
    const body: unknown = await request.json();
    cmd = parseReturnAdvanceV2Command(body);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Datos de devolución de anticipo inválidos.';
    return Response.json({ error: msg }, { status: 400 });
  }

  const { data, error } = await auth.supabase.rpc('devolver_anticipo_v2', {
    p_anticipo_id: id,
    p_fecha: cmd.fecha,
    p_cuenta_pago_id: cmd.cuenta_pago_id,
    p_referencia_bancaria: cmd.referencia_bancaria,
    p_comprobante_caja: cmd.comprobante_caja,
  });

  if (error) {
    return Response.json(
      { error: error.message || 'No se pudo devolver el saldo del anticipo.' },
      { status: mapTreasuryRpcErrorStatus(error.code) },
    );
  }

  return Response.json(data, { status: 200 });
}
