export const TREASURY_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const treasuryManageRoles = new Set([
  'administrador',
  'admin_iglesia',
  'tesorero',
  'super_admin',
]);

export const treasuryAdminOnlyRoles = new Set(['administrador', 'admin_iglesia', 'super_admin']);

export function mapTreasuryRpcErrorStatus(code: string | undefined): number {
  return code === '42501' ? 403 : 409;
}
