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
      .select('tasa')
      .order('fecha', { ascending: false })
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

  const terceroNombreById = new Map<string, string>();
  for (const t of normalizedTerceros) {
    const rec = t as Record<string, unknown>;
    if (typeof rec.id === 'string' && typeof rec.nombre === 'string') {
      terceroNombreById.set(rec.id, rec.nombre);
    }
  }

  const tipoNombreById = new Map<string, string>();
  for (const t of normalizedTipos) {
    const rec = t as Record<string, unknown>;
    if (typeof rec.id === 'string' && typeof rec.nombre === 'string') {
      tipoNombreById.set(rec.id, rec.nombre);
    }
  }

  const cuentaPagoNombreById = new Map<string, string>();
  for (const c of (cuentasRes.data ?? []) as Array<Record<string, unknown>>) {
    if (typeof c.id === 'string' && typeof c.nombre === 'string') {
      cuentaPagoNombreById.set(c.id, c.nombre);
    }
  }

  const firmasList = (firmasRes.data ?? []) as Array<Record<string, unknown>>;

  const normalizedOrdenesPago = ((opRes.data ?? []) as Array<Record<string, unknown>>).map(
    (row) => {
      const montoUsd = Number(row.monto_usd ?? 0);
      const montoPagadoUsd = Number(row.monto_pagado_usd ?? 0);
      const estado = typeof row.estado === 'string' ? row.estado : 'emitida';
      const saldoPendiente =
        row.saldo_pendiente_usd != null
          ? Number(row.saldo_pendiente_usd)
          : estado === 'anulada'
            ? 0
            : Number(Math.max(0, montoUsd - montoPagadoUsd).toFixed(2));

      const terceroId = typeof row.tercero_id === 'string' ? row.tercero_id : null;
      const partidaId = typeof row.partida_id === 'string' ? row.partida_id : null;
      const tipoGastoId = typeof row.tipo_gasto_id === 'string' ? row.tipo_gasto_id : null;
      const opId = typeof row.id === 'string' ? row.id : '';

      const firmasCount = firmasList.filter(
        (f) => f.orden_pago_id === opId || f.entidad_id === opId,
      ).length;

      return {
        ...row,
        monto_usd: montoUsd,
        monto_pagado_usd: montoPagadoUsd,
        saldo_pendiente_usd: saldoPendiente,
        tercero_nombre:
          (typeof row.tercero_nombre === 'string' && row.tercero_nombre) ||
          (terceroId ? (terceroNombreById.get(terceroId) ?? null) : null),
        partida_nombre:
          (typeof row.partida_nombre === 'string' && row.partida_nombre) ||
          (partidaId ? (partidaNombreById.get(partidaId) ?? undefined) : undefined),
        tipo_gasto_nombre:
          (typeof row.tipo_gasto_nombre === 'string' && row.tipo_gasto_nombre) ||
          (tipoGastoId ? (tipoNombreById.get(tipoGastoId) ?? undefined) : undefined),
        firmas_completadas:
          row.firmas_completadas != null ? Number(row.firmas_completadas) : firmasCount,
        firmas_requeridas:
          row.firmas_requeridas != null
            ? Number(row.firmas_requeridas)
            : politicaFirmas.activa && montoUsd >= politicaFirmas.monto_minimo_usd
              ? 2
              : 1,
      };
    },
  );

  const normalizedSolicitudes = ((solicitudesRes.data ?? []) as Array<Record<string, unknown>>).map(
    (row) => {
      const terceroId = typeof row.tercero_id === 'string' ? row.tercero_id : null;
      const partidaId = typeof row.partida_id === 'string' ? row.partida_id : null;
      const tipoGastoId = typeof row.tipo_gasto_id === 'string' ? row.tipo_gasto_id : null;
      return {
        ...row,
        monto_usd: Number(row.monto_usd ?? 0),
        tercero_nombre:
          (typeof row.tercero_nombre === 'string' && row.tercero_nombre) ||
          (terceroId ? (terceroNombreById.get(terceroId) ?? null) : null),
        partida_nombre:
          (typeof row.partida_nombre === 'string' && row.partida_nombre) ||
          (partidaId ? (partidaNombreById.get(partidaId) ?? undefined) : undefined),
        tipo_gasto_nombre:
          (typeof row.tipo_gasto_nombre === 'string' && row.tipo_gasto_nombre) ||
          (tipoGastoId ? (tipoNombreById.get(tipoGastoId) ?? undefined) : undefined),
      };
    },
  );

  const normalizedPagos = ((pagosRes.data ?? []) as Array<Record<string, unknown>>).map((row) => {
    const terceroId = typeof row.tercero_id === 'string' ? row.tercero_id : null;
    const cuentaPagoId = typeof row.cuenta_pago_id === 'string' ? row.cuenta_pago_id : null;
    return {
      ...row,
      monto_usd: Number(row.monto_usd ?? row.monto_pagado_usd ?? 0),
      tercero_nombre:
        (typeof row.tercero_nombre === 'string' && row.tercero_nombre) ||
        (terceroId ? (terceroNombreById.get(terceroId) ?? null) : null),
      cuenta_pago_nombre:
        (typeof row.cuenta_pago_nombre === 'string' && row.cuenta_pago_nombre) ||
        (cuentaPagoId ? (cuentaPagoNombreById.get(cuentaPagoId) ?? null) : null),
      referencia_pago:
        (typeof row.referencia_pago === 'string' && row.referencia_pago) ||
        (typeof row.referencia_bancaria === 'string' && row.referencia_bancaria) ||
        (typeof row.comprobante_caja === 'string' && row.comprobante_caja) ||
        '',
    };
  });

  const normalizedAnticipos = ((anticiposRes.data ?? []) as Array<Record<string, unknown>>).map(
    (row) => {
      const montoUsd = Number(row.monto_usd ?? 0);
      const aplicadoUsd = Number(row.monto_aplicado_usd ?? row.monto_rendido_usd ?? 0);
      const devueltoUsd = Number(row.monto_devuelto_usd ?? 0);
      const terceroId = typeof row.tercero_id === 'string' ? row.tercero_id : null;
      const partidaId = typeof row.partida_id === 'string' ? row.partida_id : null;
      const cuentaPagoId = typeof row.cuenta_pago_id === 'string' ? row.cuenta_pago_id : null;
      return {
        ...row,
        monto_usd: montoUsd,
        monto_rendido_usd: aplicadoUsd,
        saldo_por_rendir_usd:
          row.saldo_por_rendir_usd != null
            ? Number(row.saldo_por_rendir_usd)
            : Number(Math.max(0, montoUsd - aplicadoUsd - devueltoUsd).toFixed(2)),
        tercero_nombre:
          (typeof row.tercero_nombre === 'string' && row.tercero_nombre) ||
          (terceroId ? (terceroNombreById.get(terceroId) ?? null) : null),
        partida_nombre:
          (typeof row.partida_nombre === 'string' && row.partida_nombre) ||
          (partidaId ? (partidaNombreById.get(partidaId) ?? null) : null),
        cuenta_pago_nombre:
          (typeof row.cuenta_pago_nombre === 'string' && row.cuenta_pago_nombre) ||
          (cuentaPagoId ? (cuentaPagoNombreById.get(cuentaPagoId) ?? null) : null),
      };
    },
  );

  return Response.json({
    partidas: partidasData,
    tipos_gasto: normalizedTipos,
    terceros: normalizedTerceros,
    cuentas_pago: cuentasRes.data ?? [],
    politica_firmas: politicaFirmas,
    presupuestos,
    solicitudes: normalizedSolicitudes,
    ordenes_pago: normalizedOrdenesPago,
    firmas: firmasList,
    pagos: normalizedPagos,
    anticipos: normalizedAnticipos,
    tasa_bcv_actual: Number((tasaRes.data as { tasa?: number } | null)?.tasa ?? 52.5),
  });
}
