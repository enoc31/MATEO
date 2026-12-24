import { authenticatedTenant } from '../../../../../server/authenticatedTenant';
import { parseLeaderRequestV2Command } from '../../../../../services/ekklesiaV2Types';
import { mapRpcErrorStatus, v2RequestRoles } from '../_shared';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request): Promise<Response> {
  const auth = await authenticatedTenant(request, v2RequestRoles);
  if ('response' in auth) return auth.response;

  let cmd: ReturnType<typeof parseLeaderRequestV2Command>;
  try {
    const body: unknown = await request.json();
    cmd = parseLeaderRequestV2Command(body);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Datos de solicitud inválidos.';
    return Response.json({ error: msg }, { status: 400 });
  }

  const { data, error } = await auth.supabase.rpc('solicitar_gasto_lider_v2', {
    p_fecha_gasto: cmd.fecha_gasto,
    p_descripcion: cmd.descripcion,
    p_tipo_gasto_id: cmd.tipo_gasto_id,
    p_tercero_id: cmd.tercero_id,
    p_moneda_original: cmd.moneda_original,
    p_monto_original: cmd.monto_original,
    p_doc_tipo: cmd.documento.tipo_documento,
    p_doc_numero: cmd.documento.numero_documento,
    p_doc_fecha: cmd.documento.fecha_documento,
    p_doc_archivo_url: cmd.documento.adjunto_url,
    p_partida_id: cmd.partida_id,
    p_tasa_bcv: cmd.tasa_bcv,
    p_ministerio_o_fondo: cmd.ministerio_o_fondo,
  });

  if (error) {
    return Response.json(
      { error: error.message || 'No se pudo registrar la solicitud.' },
      { status: mapRpcErrorStatus(error.code) },
    );
  }

  return Response.json(data, { status: 201 });
}
