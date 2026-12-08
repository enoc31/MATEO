import { authenticatedTenant } from '../../../../server/authenticatedTenant';
import { parseCreateAdvanceV2Command } from '../../../../services/ekklesiaV2Types';
import { mapTreasuryRpcErrorStatus, treasuryManageRoles } from '../_shared';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request): Promise<Response> {
  const auth = await authenticatedTenant(request, treasuryManageRoles);
  if ('response' in auth) return auth.response;

  let cmd: ReturnType<typeof parseCreateAdvanceV2Command>;
  try {
    const body: unknown = await request.json();
    cmd = parseCreateAdvanceV2Command(body);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Datos de anticipo inválidos.';
    return Response.json({ error: msg }, { status: 400 });
  }

  const { data, error } = await auth.supabase.rpc('crear_anticipo_v2', {
    p_fecha: cmd.fecha,
    p_descripcion: cmd.descripcion,
    p_tercero_id: cmd.tercero_id,
    p_partida_id: cmd.partida_id,
    p_cuenta_pago_id: cmd.cuenta_pago_id,
    p_moneda_original: cmd.moneda_original,
    p_monto_original: cmd.monto_original,
    p_tasa_bcv: cmd.tasa_bcv,
    p_ministerio_o_fondo: cmd.ministerio_o_fondo,
    p_referencia_bancaria: cmd.referencia_bancaria,
    p_comprobante_caja: cmd.comprobante_caja,
    p_autorizar_sobregiro: cmd.autorizar_sobregiro,
    p_justificacion_sobregiro: cmd.justificacion_sobregiro,
  });

  if (error) {
    return Response.json(
      { error: error.message || 'No se pudo crear el anticipo.' },
      { status: mapTreasuryRpcErrorStatus(error.code) },
    );
  }

  return Response.json(data, { status: 201 });
}
