import { authenticatedTenant } from '../../../../server/authenticatedTenant';
import { parseExecutePayOpV2Command } from '../../../../services/ekklesiaV2Types';
import { mapTreasuryRpcErrorStatus, treasuryManageRoles } from '../_shared';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request): Promise<Response> {
  const auth = await authenticatedTenant(request, treasuryManageRoles);
  if ('response' in auth) return auth.response;

  let cmd: ReturnType<typeof parseExecutePayOpV2Command>;
  try {
    const body: unknown = await request.json();
    cmd = parseExecutePayOpV2Command(body);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Datos de pago inválidos.';
    return Response.json({ error: msg }, { status: 400 });
  }

  const { data, error } = await auth.supabase.rpc('ejecutar_pago_op_v2', {
    p_fecha_pago: cmd.fecha_pago,
    p_cuenta_pago_id: cmd.cuenta_pago_id,
    p_aplicaciones: cmd.aplicaciones,
    p_tasa_bcv_pago: cmd.tasa_bcv_pago,
    p_referencia_bancaria: cmd.referencia_bancaria,
    p_comprobante_caja: cmd.comprobante_caja,
    p_monto_pagado_moneda: cmd.monto_pagado_moneda,
  });

  if (error) {
    return Response.json(
      { error: error.message || 'No se pudo ejecutar el pago.' },
      { status: mapTreasuryRpcErrorStatus(error.code) },
    );
  }

  return Response.json(data, { status: 201 });
}
