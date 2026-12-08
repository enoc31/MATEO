import { authenticatedTenant } from '../../../../../../server/authenticatedTenant';
import { parseReversePayV2Command } from '../../../../../../services/ekklesiaV2Types';
import { mapTreasuryRpcErrorStatus, treasuryManageRoles, TREASURY_UUID_RE } from '../../../_shared';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const auth = await authenticatedTenant(request, treasuryManageRoles);
  if ('response' in auth) return auth.response;

  const { id } = await context.params;
  if (!TREASURY_UUID_RE.test(id)) {
    return Response.json({ error: 'Identificador de pago inválido.' }, { status: 400 });
  }

  let cmd: ReturnType<typeof parseReversePayV2Command>;
  try {
    const body: unknown = await request.json();
    cmd = parseReversePayV2Command(body);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Datos de reverso inválidos.';
    return Response.json({ error: msg }, { status: 400 });
  }

  const { data, error } = await auth.supabase.rpc('reversar_pago_v2', {
    p_pago_id: id,
    p_motivo: cmd.motivo,
  });

  if (error) {
    return Response.json(
      { error: error.message || 'No se pudo reversar el pago.' },
      { status: mapTreasuryRpcErrorStatus(error.code) },
    );
  }

  return Response.json(data, { status: 200 });
}
