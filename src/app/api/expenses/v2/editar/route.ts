import { authenticatedTenant } from '../../../../../server/authenticatedTenant';
import { parseEditNonAccountingV2Command } from '../../../../../services/ekklesiaV2Types';
import { mapRpcErrorStatus, v2ManageRoles } from '../_shared';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request): Promise<Response> {
  const auth = await authenticatedTenant(request, v2ManageRoles);
  if ('response' in auth) return auth.response;

  let cmd: ReturnType<typeof parseEditNonAccountingV2Command>;
  try {
    const body: unknown = await request.json();
    cmd = parseEditNonAccountingV2Command(body);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Datos de edición inválidos.';
    return Response.json({ error: msg }, { status: 400 });
  }

  const { data, error } = await auth.supabase.rpc('editar_datos_no_contables_gasto_v2', {
    p_orden_pago_id: cmd.gasto_id,
    p_descripcion: cmd.descripcion,
    p_doc_archivo_url: cmd.documento.adjunto_url,
  });

  if (error) {
    return Response.json(
      { error: error.message || 'No se pudieron editar los datos del gasto.' },
      { status: mapRpcErrorStatus(error.code) },
    );
  }

  return Response.json(data, { status: 200 });
}
