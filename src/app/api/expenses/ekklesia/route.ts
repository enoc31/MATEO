import { authenticatedTenant } from '../../../../server/authenticatedTenant';
import { parseRegisterEkklesiaExpenseCommand } from '../../../../services/ekklesiaAccountingTypes';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const readRoles = new Set([
  'admin_iglesia',
  'administrador',
  'tesorero',
  'lider_ministerio',
  'pastor',
  'auditor_iglesia',
  'auditor',
  'super_admin',
]);

const registerRoles = new Set([
  'admin_iglesia',
  'administrador',
  'tesorero',
  'lider_ministerio',
  'super_admin',
]);

export async function GET(request: Request): Promise<Response> {
  const auth = await authenticatedTenant(request, readRoles);
  if ('response' in auth) return auth.response;

  const { data, error } = await auth.supabase
    .from('gastos_ekklesia')
    .select('*')
    .eq('ong_id', auth.ongId)
    .order('fecha_gasto', { ascending: false })
    .order('created_at', { ascending: false });

  if (error) {
    console.error('Error listando gastos Ekklesia:', error.message);
    return Response.json({ error: 'No se pudieron consultar los gastos.' }, { status: 500 });
  }

  return Response.json(data ?? []);
}

export async function POST(request: Request): Promise<Response> {
  const auth = await authenticatedTenant(request, registerRoles);
  if ('response' in auth) return auth.response;

  let cmd: ReturnType<typeof parseRegisterEkklesiaExpenseCommand>;
  try {
    const body: unknown = await request.json();
    cmd = parseRegisterEkklesiaExpenseCommand(body);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Datos de gasto inválidos.';
    return Response.json({ error: msg }, { status: 400 });
  }

  const { data, error } = await auth.supabase.rpc('registrar_gasto_ekklesia', {
    p_fecha_gasto: cmd.fecha_gasto,
    p_descripcion: cmd.descripcion,
    p_cuenta_gasto_id: cmd.cuenta_gasto_id,
    p_cuenta_contrapartida_id: cmd.cuenta_contrapartida_id,
    p_modalidad_pago: cmd.modalidad_pago,
    p_moneda_original: cmd.moneda_original,
    p_monto_original: cmd.monto_original,
    p_tasa_bcv: cmd.tasa_bcv,
    p_proveedor: cmd.proveedor,
    p_ministerio_o_fondo: cmd.ministerio_o_fondo,
    p_referencia_pago: cmd.referencia_pago,
    p_comprobante_url: cmd.comprobante_url,
    p_autorizar_sobregiro: cmd.autorizar_sobregiro,
    p_justificacion_sobregiro: cmd.justificacion_sobregiro,
  });

  if (error) {
    const status = error.code === '42501' ? 403 : 409;
    return Response.json({ error: error.message || 'No se pudo registrar el gasto.' }, { status });
  }

  return Response.json(data, { status: 201 });
}
