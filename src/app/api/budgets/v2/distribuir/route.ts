import { authenticatedTenant } from '../../../../../server/authenticatedTenant';
import { mapRpcErrorStatus, v2ManageRoles, V2_UUID_RE } from '../../../expenses/v2/_shared';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface DistribuirPayload {
  partida_id: string;
  anio: number;
  ministerio_o_fondo: string;
  monto_anual: number;
  montos_mensuales?: number[] | null;
}

function parsePayload(raw: unknown): DistribuirPayload {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Datos de distribución presupuestaria inválidos.');
  }
  const obj = raw as Record<string, unknown>;
  const partidaId = typeof obj.partida_id === 'string' ? obj.partida_id.trim() : '';
  if (!V2_UUID_RE.test(partidaId)) {
    throw new Error('Debe seleccionar una partida presupuestaria válida.');
  }
  const anio = Number(obj.anio);
  if (!Number.isInteger(anio) || anio < 2020 || anio > 2100) {
    throw new Error('El año presupuestario debe estar entre 2020 y 2100.');
  }
  const montoAnual = Number(obj.monto_anual);
  if (!Number.isFinite(montoAnual) || montoAnual < 0) {
    throw new Error('El monto anual debe ser un número mayor o igual a cero.');
  }
  const ministerio =
    typeof obj.ministerio_o_fondo === 'string' ? obj.ministerio_o_fondo.trim() : '';

  let montosMensuales: number[] | null = null;
  if (Array.isArray(obj.montos_mensuales)) {
    if (obj.montos_mensuales.length !== 12) {
      throw new Error('La distribución mensual debe contener exactamente 12 meses.');
    }
    montosMensuales = obj.montos_mensuales.map((v) => {
      const n = Number(v);
      if (!Number.isFinite(n) || n < 0) {
        throw new Error('Todos los montos mensuales deben ser números mayores o iguales a cero.');
      }
      return Math.round((n + Number.EPSILON) * 100) / 100;
    });
  }

  return {
    partida_id: partidaId,
    anio,
    ministerio_o_fondo: ministerio,
    monto_anual: Math.round((montoAnual + Number.EPSILON) * 100) / 100,
    montos_mensuales: montosMensuales,
  };
}

export async function POST(request: Request): Promise<Response> {
  const auth = await authenticatedTenant(request, v2ManageRoles);
  if ('response' in auth) return auth.response;

  let payload: DistribuirPayload;
  try {
    payload = parsePayload(await request.json());
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Datos inválidos.';
    return Response.json({ error: msg }, { status: 400 });
  }

  const { data, error } = await auth.supabase.rpc('distribuir_presupuesto_anual_v2', {
    p_partida_id: payload.partida_id,
    p_anio: payload.anio,
    p_ministerio: payload.ministerio_o_fondo,
    p_monto_anual: payload.monto_anual,
    p_montos_mensuales: payload.montos_mensuales ?? null,
  });

  if (error) {
    return Response.json(
      { error: error.message || 'No se pudo distribuir el presupuesto anual.' },
      { status: mapRpcErrorStatus(error.code) },
    );
  }

  return Response.json(data, { status: 200 });
}
