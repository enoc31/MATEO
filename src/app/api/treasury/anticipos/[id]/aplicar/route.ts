import { authenticatedTenant } from '../../../../../../server/authenticatedTenant';
import { parseApplyAdvanceV2Command } from '../../../../../../services/ekklesiaV2Types';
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
    return Response.json({ error: 'Identificador de anticipo inválido.' }, { status: 400 });
  }

  let cmd: ReturnType<typeof parseApplyAdvanceV2Command>;
  try {
    const body: unknown = await request.json();
    cmd = parseApplyAdvanceV2Command(body);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Datos de aplicación de anticipo inválidos.';
    return Response.json({ error: msg }, { status: 400 });
  }

  const { data, error } = await auth.supabase.rpc('aplicar_anticipo_v2', {
    p_anticipo_id: id,
    p_fecha: cmd.fecha,
    p_aplicaciones: cmd.aplicaciones,
  });

  if (error) {
    return Response.json(
      { error: error.message || 'No se pudo aplicar el anticipo.' },
      { status: mapTreasuryRpcErrorStatus(error.code) },
    );
  }

  return Response.json(data, { status: 200 });
}
