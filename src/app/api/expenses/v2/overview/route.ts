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

  let partidasData = (partidasRes.data ?? []) as Array<Record<string, unknown>>;
  let tiposData = (tiposRes.data ?? []) as Array<Record<string, unknown>>;

  // Auto-seed default catalogs once if a church has not been seeded yet
  if (partidasData.length === 0 || tiposData.length === 0) {
    try {
      await supabase.rpc('seed_plan_cuentas_ekklesia', { p_ong_id: ongId });
      await supabase.rpc('seed_catalogos_ekklesia_v2', { p_ong_id: ongId });
      const [seededPartidas, seededTipos] = await Promise.all([
        supabase.from('partidas_ekklesia').select('*').eq('ong_id', ongId).order('codigo'),
        supabase.from('tipos_gasto_ekklesia').select('*').eq('ong_id', ongId).order('nombre'),
      ]);
      if (!seededPartidas.error && seededPartidas.data) {
        partidasData = seededPartidas.data as Array<Record<string, unknown>>;
      }
      if (!seededTipos.error && seededTipos.data) {
        tiposData = seededTipos.data as Array<Record<string, unknown>>;
      }
    } catch (seedErr) {
      console.warn('No se pudieron inicializar catálogos Ekklesia v2 automáticamente:', seedErr);
    }
  }

  const partidaNombreById = new Map<string, string>();
  for (const p of partidasData) {
    if (typeof p.id === 'string' && typeof p.nombre === 'string') {
      partidaNombreById.set(p.id, p.nombre);
    }
  }

  const normalizedTipos = tiposData.map((row) => {
    const resolvedPartidaId =
      (typeof row.partida_id === 'string' && row.partida_id) ||
      (typeof row.partida_default_id === 'string' && row.partida_default_id) ||
      '';
    return {
      ...row,
      partida_id: resolvedPartidaId,
      partida_nombre:
        (typeof row.partida_nombre === 'string' && row.partida_nombre) ||
        partidaNombreById.get(resolvedPartidaId) ||
        undefined,
      activa:
        typeof row.activa === 'boolean'
          ? row.activa
          : typeof row.activo === 'boolean'
            ? row.activo
            : true,
      requiere_autorizacion_especial: Boolean(row.requiere_autorizacion_especial),
    };
  });

  const normalizedTerceros = ((tercerosRes.data ?? []) as Array<Record<string, unknown>>).map(
    (row) => ({
      ...row,
      tipo: typeof row.tipo === 'string' && row.tipo ? row.tipo : 'proveedor',
      rif_o_cedula:
        (typeof row.rif_o_cedula === 'string' && row.rif_o_cedula) ||
        (typeof row.rif_cedula === 'string' && row.rif_cedula) ||
        null,
      email: typeof row.email === 'string' ? row.email : null,
      direccion: typeof row.direccion === 'string' ? row.direccion : null,
    }),
  );

  return Response.json({
    partidas: partidasData,
    tipos_gasto: normalizedTipos,
    terceros: normalizedTerceros,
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
