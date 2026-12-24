import { authenticatedTenant } from '../../../../server/authenticatedTenant';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const allowedRoles = new Set(['administrador', 'admin_iglesia', 'tesorero', 'auditor_iglesia']);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_BATCH_SIZE = 100;

interface BatchPair {
  kind: 'expense' | 'donation';
  recordId: string;
  transactionId: string;
}

const isValidPair = (value: unknown): value is BatchPair => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const item = value as Record<string, unknown>;
  return (
    (item.kind === 'expense' || item.kind === 'donation') &&
    typeof item.recordId === 'string' &&
    uuid.test(item.recordId) &&
    typeof item.transactionId === 'string' &&
    uuid.test(item.transactionId)
  );
};

export async function POST(request: Request): Promise<Response> {
  const auth = await authenticatedTenant(request, allowedRoles);
  if ('response' in auth) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: 'Datos inválidos' }, { status: 400 });
  }

  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return Response.json({ error: 'Datos inválidos' }, { status: 400 });
  }

  const pairsRaw = (body as Record<string, unknown>).pairs;
  if (!Array.isArray(pairsRaw) || pairsRaw.length === 0 || pairsRaw.length > MAX_BATCH_SIZE) {
    return Response.json(
      { error: `Debe enviar entre 1 y ${MAX_BATCH_SIZE} pares válidos para conciliar.` },
      { status: 400 },
    );
  }

  const seenTxIds = new Set<string>();
  const seenRecordIds = new Set<string>();
  const pairs: BatchPair[] = [];

  for (const raw of pairsRaw) {
    if (!isValidPair(raw)) {
      return Response.json({ error: 'Uno o más pares tienen formato inválido.' }, { status: 400 });
    }
    if (seenTxIds.has(raw.transactionId) || seenRecordIds.has(raw.recordId)) {
      return Response.json(
        { error: 'El lote contiene transacciones o registros duplicados.' },
        { status: 400 },
      );
    }
    seenTxIds.add(raw.transactionId);
    seenRecordIds.add(raw.recordId);
    pairs.push(raw);
  }

  const reconciled: Array<{
    kind: 'expense' | 'donation';
    recordId: string;
    transactionId: string;
  }> = [];
  const failed: Array<{
    kind: 'expense' | 'donation';
    recordId: string;
    transactionId: string;
    error: string;
  }> = [];

  for (const pair of pairs) {
    const { error } = await auth.supabase.rpc('reconcile_financial_record', {
      p_kind: pair.kind,
      p_record_id: pair.recordId,
      p_transaction_id: pair.transactionId,
    });

    if (error) {
      failed.push({
        ...pair,
        error: 'No se pudo conciliar; comprueba que ambos registros sigan disponibles.',
      });
    } else {
      reconciled.push(pair);
    }
  }

  const status = reconciled.length === 0 && failed.length > 0 ? 409 : 200;
  return Response.json({ reconciled, failed }, { status });
}
