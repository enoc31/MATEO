import { authenticatedTenant } from '../../../../../server/authenticatedTenant';
import { mapRpcErrorStatus, v2ManageRoles, V2_UUID_RE } from '../../../expenses/v2/_shared';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface AjustePayload {
  tipo: 'ampliacion' | 'reduccion' | 'traspaso';
  presupuesto_origen_id: string | null;
  presupuesto_destino_id: string | null;
  monto_usd: number;
  motivo: string;
}

function parsePayload(raw: unknown): AjustePayload {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Datos de ajuste presupuestario inválidos.');
  }
  const obj = raw as Record<string, unknown>;
  const tipo = obj.tipo;
  if (tipo !== 'ampliacion' && tipo !== 'reduccion' && tipo !== 'traspaso') {
    throw new Error('El tipo de ajuste debe ser ampliacion, reduccion o traspaso.');
  }
  const origenId =
    typeof obj.presupuesto_origen_id === 'string' && obj.presupuesto_origen_id.trim()
      ? obj.presupuesto_origen_id.trim()
      : null;
  const destinoId =
    typeof obj.presupuesto_destino_id === 'string' && obj.presupuesto_destino_id.trim()
      ? obj.presupuesto_destino_id.trim()
      : null;

  if ((tipo === 'reduccion' || tipo === 'traspaso') && (!origenId || !V2_UUID_RE.test(origenId))) {
    throw new Error('Debe seleccionar un presupuesto de origen válido.');
  }
  if (
    (tipo === 'ampliacion' || tipo === 'traspaso') &&
    (!destinoId || !V2_UUID_RE.test(destinoId))
  ) {
    throw new Error('Debe seleccionar un presupuesto de destino válido.');
  }
  if (tipo === 'traspaso' && origenId === destinoId) {
    throw new Error('El presupuesto de origen y destino deben ser distintos.');
  }

  const montoUsd = Number(obj.monto_usd);
  if (!Number.isFinite(montoUsd) || montoUsd <= 0) {
    throw new Error('El monto del ajuste debe ser mayor a cero.');
  }

  const motivo = typeof obj.motivo === 'string' ? obj.motivo.trim() : '';
  if (motivo.length < 3) {
    throw new Error('Debe ingresar un motivo descriptivo (mínimo 3 caracteres).');
  }

  return {
    tipo,
    presupuesto_origen_id: origenId,
    presupuesto_destino_id: destinoId,
    monto_usd: Math.round((montoUsd + Number.EPSILON) * 100) / 100,
    motivo,
  };
}

export async function POST(request: Request): Promise<Response> {
  const auth = await authenticatedTenant(request, v2ManageRoles);
  if ('response' in auth) return auth.response;

  let payload: AjustePayload;
  try {
    payload = parsePayload(await request.json());
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Datos de ajuste inválidos.';
    return Response.json({ error: msg }, { status: 400 });
  }

  const { data, error } = await auth.supabase.rpc('registrar_ajuste_presupuesto_v2', {
    p_tipo: payload.tipo,
    p_origen_id: payload.presupuesto_origen_id,
    p_destino_id: payload.presupuesto_destino_id,
    p_monto_usd: payload.monto_usd,
    p_motivo: payload.motivo,
  });

  if (error) {
    return Response.json(
      { error: error.message || 'No se pudo registrar el ajuste presupuestario.' },
      { status: mapRpcErrorStatus(error.code) },
    );
  }

  return Response.json(data, { status: 201 });
}
