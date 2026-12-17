import { authenticatedTenant } from '../../../../../server/authenticatedTenant';
import { mapRpcErrorStatus, v2SignRoles, V2_UUID_RE } from '../../../expenses/v2/_shared';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request): Promise<Response> {
  const auth = await authenticatedTenant(request, v2SignRoles);
  if ('response' in auth) return auth.response;

  let ids: string[];
  try {
    const raw = (await request.json()) as Record<string, unknown>;
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.presupuesto_ids)) {
      throw new Error('Debe enviar una lista de identificadores de presupuesto.');
    }
    ids = raw.presupuesto_ids.filter(
      (id): id is string => typeof id === 'string' && V2_UUID_RE.test(id),
    );
    if (ids.length === 0) {
      throw new Error('Debe seleccionar al menos un presupuesto válido para aprobar.');
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Datos de aprobación inválidos.';
    return Response.json({ error: msg }, { status: 400 });
  }

  const { data, error } = await auth.supabase.rpc('aprobar_presupuesto_ekklesia', {
    p_presupuesto_ids: ids,
  });

  if (error) {
    return Response.json(
      { error: error.message || 'No se pudieron aprobar los presupuestos.' },
      { status: mapRpcErrorStatus(error.code) },
    );
  }

  return Response.json(data, { status: 200 });
}
