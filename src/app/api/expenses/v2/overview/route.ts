import { authenticatedTenant } from '../../../../../server/authenticatedTenant';
import { v2ReadRoles } from '../_shared';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request): Promise<Response> {
  const auth = await authenticatedTenant(request, v2ReadRoles);
  if ('response' in auth) return auth.response;

  const { supabase, ongId } = auth;

  const [
    partidasRes,
    tiposRes,
    tercerosRes,
    cuentasRes,
    politicaRes,
    presupuestosRes,
    solicitudesRes,
    opRes,
    firmasRes,
    pagosRes,
    anticiposRes,
    tasaRes,
  ] = await Promise.all([
    supabase.from('partidas_ekklesia').select('*').eq('ong_id', ongId).order('codigo'),
    supabase.from('tipos_gasto_ekklesia').select('*').eq('ong_id', ongId).order('nombre'),
    supabase.from('terceros_ekklesia').select('*').eq('ong_id', ongId).order('nombre'),
    supabase.from('cuentas_pago_ekklesia').select('*').eq('ong_id', ongId).order('nombre'),
    supabase.from('politica_firmas_ekklesia').select('*').eq('ong_id', ongId).maybeSingle(),
    supabase.from('presupuestos_ekklesia').select('*').eq('ong_id', ongId),
    supabase
      .from('solicitudes_gasto_ekklesia')
      .select('*')
      .eq('ong_id', ongId)
      .order('created_at', { ascending: false }),
    supabase
      .from('ordenes_pago_ekklesia')
      .select('*')
      .eq('ong_id', ongId)
      .order('created_at', { ascending: false }),
    supabase
      .from('firmas_gasto')
      .select('*')
      .eq('ong_id', ongId)
      .order('firmado_at', { ascending: false }),
    supabase
      .from('pagos_ekklesia')
      .select('*')
      .eq('ong_id', ongId)
      .order('created_at', { ascending: false }),
    supabase
      .from('anticipos_ekklesia')
      .select('*')
      .eq('ong_id', ongId)
      .order('created_at', { ascending: false }),
    supabase
      .from('tasas_bcv')
      .select('tasa_ves')
      .order('fecha_vigencia', { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  const firstError = [
    partidasRes.error,
    tiposRes.error,
    tercerosRes.error,
    cuentasRes.error,
    presupuestosRes.error,
    solicitudesRes.error,
    opRes.error,
  ].find(Boolean);

  if (firstError) {
    console.error('Error cargando overview v2:', firstError.message);
    return Response.json(
      { error: 'No se pudo consultar el resumen de gastos v2.' },
      { status: 500 },
    );
  }

  const rawPolitica = politicaRes.data as {
    id?: string;
    ong_id?: string;
    par_perfiles?: string;
    combinacion_firmantes?: string;
    modo?: string;
    modo_segunda_firma?: string;
    monto_minimo_usd?: number;
    activa?: boolean;
    updated_at?: string;
  } | null;

  const politicaFirmas = rawPolitica
    ? {
        id: rawPolitica.id ?? rawPolitica.ong_id ?? ongId,
        ong_id: rawPolitica.ong_id ?? ongId,
        combinacion_firmantes:
          rawPolitica.combinacion_firmantes ?? rawPolitica.par_perfiles ?? 'admin_tesorero',
        modo_segunda_firma: rawPolitica.modo_segunda_firma ?? rawPolitica.modo ?? 'advertir',
        monto_minimo_usd: Number(rawPolitica.monto_minimo_usd ?? 0),
        activa: Boolean(rawPolitica.activa),
        updated_at: rawPolitica.updated_at,
      }
    : {
        id: 'default',
        ong_id: ongId,
        combinacion_firmantes: 'admin_tesorero',
        modo_segunda_firma: 'advertir',
        monto_minimo_usd: 100,
        activa: true,
      };

  const presupuestos = ((presupuestosRes.data ?? []) as Array<Record<string, unknown>>)
    .filter((row) => row.partida_id != null)
    .map((row) => {
      const asignado = Number(row.monto_asignado ?? 0);
      const comprometido = Number(row.monto_comprometido ?? 0);
      const ejecutado = Number(row.monto_ejecutado ?? 0);
      return {
        ...row,
        monto_asignado: asignado,
        monto_comprometido: comprometido,
        monto_ejecutado: ejecutado,
        saldo_disponible:
          row.saldo_disponible != null
            ? Number(row.saldo_disponible)
            : Number((asignado - comprometido - ejecutado).toFixed(2)),
      };
    });

  return Response.json({
    partidas: partidasRes.data ?? [],
    tipos_gasto: tiposRes.data ?? [],
    terceros: tercerosRes.data ?? [],
    cuentas_pago: cuentasRes.data ?? [],
    politica_firmas: politicaFirmas,
    presupuestos,
    solicitudes: solicitudesRes.data ?? [],
    ordenes_pago: opRes.data ?? [],
    firmas: firmasRes.data ?? [],
    pagos: pagosRes.data ?? [],
    anticipos: anticiposRes.data ?? [],
    tasa_bcv_actual: Number((tasaRes.data as { tasa_ves?: number } | null)?.tasa_ves ?? 52.5),
  });
}
