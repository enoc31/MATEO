import { parseInternalIncome } from '../../../../services/internalIncomeCommand';
import { fuenteDePersonas } from '../../../../services/fuentes';
import { authenticatedTenant } from '../../../../server/authenticatedTenant';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const allowedRoles = new Set(['administrador', 'admin_iglesia', 'tesorero', 'director']);

export async function POST(request: Request): Promise<Response> {
  const auth = await authenticatedTenant(request, allowedRoles);
  if ('response' in auth) return auth.response;
  const { supabase, ongId, roles, tipoOrganizacion } = auth;

  let input: unknown;
  let row: ReturnType<typeof parseInternalIncome>;
  try {
    input = await request.json();
    row = parseInternalIncome(input);
  } catch {
    return Response.json({ error: 'Datos de ingreso inválidos' }, { status: 400 });
  }
  const requestedOng = (input as Record<string, unknown>).ong_id;
  if (requestedOng && requestedOng !== ongId) {
    return Response.json({ error: 'Acceso denegado' }, { status: 403 });
  }

  let cedulaAportante: string | null = null;
  for (const [table, id] of [
    [fuenteDePersonas({ roles }, tipoOrganizacion === 'ekklesia'), row.miembro_id],
    ['cuentas_receptoras_iglesia', row.cuenta_receptora_id],
  ] as const) {
    if (!id) continue;
    const { data, error } = await supabase
      .from(table)
      .select(table === 'cuentas_receptoras_iglesia' ? 'id' : 'id, cedula')
      .eq('id', id)
      .eq('ong_id', ongId)
      .maybeSingle();
    if (error || !data) return Response.json({ error: 'Referencia inválida' }, { status: 400 });
    if (table !== 'cuentas_receptoras_iglesia') {
      cedulaAportante = (data as { cedula?: string | null }).cedula ?? null;
    }
  }

  // Internal contributions are queued as pending reports ("Por Verificar"); the donation
  // is only created when a verifier approves the report (aprobar_reporte_aporte).
  const isVes = row.moneda === 'VES';
  const { data, error } = await supabase.rpc('registrar_reporte_aporte', {
    p_ong_id: ongId,
    p_cuenta_receptora_id: row.cuenta_receptora_id,
    p_es_anonimo: false,
    p_nombre_aportante: row.donante,
    p_telefono_aportante: null,
    p_cedula_aportante: cedulaAportante,
    p_categoria_aporte: row.categoria_aporte,
    p_moneda: isVes ? 'VES' : 'USD',
    p_monto_original: isVes ? row.monto_original : row.monto_usd,
    p_tasa_bcv: row.tasa_bcv,
    p_monto_usd: row.monto_usd,
    p_monto_ves: row.monto_ves,
    p_medio_pago: row.medio_pago,
    p_banco_emisor: row.banco_emisor,
    p_telefono_emisor: row.telefono_emisor,
    p_referencia: row.referencia,
    p_sin_referencia_mismo_banco: false,
    p_fecha_pago: row.fecha,
    p_actividad_o_responsable: row.actividad_o_responsable,
    p_comprobante_url: row.comprobante_url,
  });
  if (error) {
    console.error('Error registrando ingreso interno:', error.message);
    return Response.json({ error: 'No se pudo registrar el ingreso' }, { status: 500 });
  }
  return Response.json(data, { status: 201 });
}
