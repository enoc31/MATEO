export const V2_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const v2ReadRoles = new Set([
  'administrador',
  'admin_iglesia',
  'tesorero',
  'lider_ministerio',
  'pastor',
  'auditor_iglesia',
  'auditor',
  'super_admin',
]);

export const v2ManageRoles = new Set(['administrador', 'admin_iglesia', 'tesorero', 'super_admin']);

export const v2RequestRoles = new Set([
  'administrador',
  'admin_iglesia',
  'tesorero',
  'lider_ministerio',
  'super_admin',
]);

export const v2SignRoles = new Set([
  'administrador',
  'admin_iglesia',
  'tesorero',
  'pastor',
  'super_admin',
]);

export function mapRpcErrorStatus(code: string | undefined): number {
  return code === '42501' ? 403 : 409;
}
