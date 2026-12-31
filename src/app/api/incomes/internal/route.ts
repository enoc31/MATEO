import { parseInternalIncome } from '../../../../services/internalIncomeCommand';
import { authenticatedTenant } from '../../../../server/authenticatedTenant';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const allowedRoles = new Set(['administrador', 'admin_iglesia', 'tesorero', 'director']);

/** What registrar_aporte_interno() answers, by the code of its error. */
function respuestaDeError(code: string | undefined): Response {
  switch (code) {
    // The base does not have the function yet. Nothing else keeps the whole detail.
    case 'PGRST202':
      return Response.json(
        {
          error:
            'No se guardó nada: el registro de ingresos internos se está actualizando. Conserva los datos e inténtalo más tarde.',
        },
        { status: 503 },
      );
    case '42501':
      return Response.json({ error: 'Acceso denegado' }, { status: 403 });
    case '22023': // a Persona or an account of another organization, or an amount
    case '22P02': // an id that is not one
    case '22003': // an amount out of range
    case '23514':
      return Response.json({ error: 'Datos de ingreso inválidos' }, { status: 400 });
    default:
      return Response.json({ error: 'No se pudo registrar el ingreso' }, { status: 500 });
  }
}

export async function POST(request: Request): Promise<Response> {
  const auth = await authenticatedTenant(request, allowedRoles);
  if ('response' in auth) return auth.response;
  const { supabase, ongId } = auth;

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

  // A pending report ("Por Verificar"). The base takes the organization from the
  // session, checks the Persona and the account, and works out the USD.
  const { data, error } = await supabase.rpc('registrar_aporte_interno', {
    p_nombre_aportante: row.donante,
    p_descripcion: row.descripcion,
    p_categoria_aporte: row.categoria_aporte,
    p_moneda: row.moneda,
    p_monto_original: row.monto_original,
    p_tasa: row.tasa_bcv,
    p_medio_pago: row.medio_pago,
    p_fecha_pago: row.fecha,
    p_miembro_id: row.miembro_id,
    p_cuenta_receptora_id: row.cuenta_receptora_id,
    p_referencia: row.referencia,
    p_banco_emisor: row.banco_emisor,
    p_telefono_emisor: row.telefono_emisor,
    p_actividad_o_responsable: row.actividad_o_responsable,
    p_comprobante_url: row.comprobante_url,
  });
  if (error) {
    console.error('Error registrando ingreso interno:', error.message);
    return respuestaDeError(error.code);
  }
  return Response.json(data, { status: 201 });
}
