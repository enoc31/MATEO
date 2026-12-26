export type DefaultCategoriaAporte =
  'diezmo' | 'ofrenda' | 'primicia' | 'misiones' | 'pro_templo' | 'otro';

export type CategoriaAporte = DefaultCategoriaAporte | (string & {});

export interface IncomeCategoryOption {
  value: CategoriaAporte;
  label: string;
}

export const CATEGORIAS_APORTE: IncomeCategoryOption[] = [
  { value: 'diezmo', label: 'Diezmo' },
  { value: 'ofrenda', label: 'Ofrenda' },
  { value: 'primicia', label: 'Primicia' },
  { value: 'misiones', label: 'Misiones' },
  { value: 'pro_templo', label: 'Pro-Templo' },
  { value: 'otro', label: 'Otro' },
];

export function slugifyCategoriaAporte(nombre: string): string {
  const normalized = nombre
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60);
  return normalized || 'categoria';
}

export const BANCOS_VENEZUELA: string[] = [
  'Banco de Venezuela',
  'Banesco',
  'Banco Mercantil',
  'BBVA Provincial',
  'BNC (Banco Nacional de Crédito)',
  'Bancamiga',
  'Banplus',
  'Banco Exterior',
  'Banco Plaza',
  'Bancaribe',
  'Banco Fondo Común (BFC)',
  '100% Banco',
  'Banco del Tesoro',
  'Banco Bicentenario',
  'Otro Banco / Zelle / Internacional',
];

export const ADMIN_ROLES = ['administrador', 'admin_iglesia'] as const;

/** Every Rol de sistema of an Iglesia (ADR 0005), including the legacy Administrador General. */
export const IGLESIA_SYSTEM_ROLES = [
  'administrador',
  'admin_iglesia',
  'tesorero',
  'pastor',
  'lider_ministerio',
  'auditor_iglesia',
  'secretario',
] as const;

export const FINANCE_MANAGE_ROLES = [
  'administrador',
  'admin_iglesia',
  'tesorero',
  'director',
] as const;

export const FINANCE_VIEW_ROLES = [
  'administrador',
  'admin_iglesia',
  'tesorero',
  'pastor',
  'auditor_iglesia',
  'director',
  'auditor',
] as const;

/**
 * Who reads the contributions of an Iglesia with the cédula written in them, as
 * lee_aportes_sin_cedula() in the database. A Pastor without one of these roles
 * reads them without it.
 */
export const APORTES_CON_CEDULA_ROLES = [
  'administrador',
  'admin_iglesia',
  'tesorero',
  'auditor_iglesia',
  'director',
  'auditor',
  'super_admin',
] as const;

export const EXPENSE_REQUEST_ROLES = [
  'administrador',
  'admin_iglesia',
  'tesorero',
  'pastor',
  'lider_ministerio',
  'coordinador',
  'director',
] as const;

export const EXPENSE_APPROVE_ROLES = [
  'administrador',
  'admin_iglesia',
  'tesorero',
  'pastor',
  'director',
] as const;

/** Who changes the Unidades of the Organigrama: sub-Unidades, names and Tipos (#93). */
export const ORG_EDIT_ROLES = ['admin_iglesia', 'administrador', 'secretario'] as const;

/**
 * The Roles globales (GLOSSARY.md): their Alcance is always the whole Iglesia.
 * They read every Cargo of the Iglesia (#96).
 */
export const GLOBAL_ROLES = [
  'admin_iglesia',
  'administrador',
  'secretario',
  'tesorero',
  'auditor_iglesia',
] as const;

/** The roles whose Alcance is what their Persona leads, and every Unidad below (#102). */
export const SCOPED_ROLES = ['pastor', 'lider_ministerio'] as const;

/** Roles that register, pay and post Ekklesia expenses directly. */
export const EKKLESIA_EXPENSE_MANAGE_ROLES = [
  'administrador',
  'admin_iglesia',
  'tesorero',
  'super_admin',
] as const;

/**
 * Who reads the whole file of every Persona of an Iglesia (#103), as
 * lee_todas_las_personas() in the database. The roles of an ONG are here because
 * a Usuario may keep one when the organization becomes an Iglesia.
 */
export const FICHA_COMPLETA_ROLES = [
  'admin_iglesia',
  'administrador',
  'secretario',
  'director',
  'coordinador',
  'auxiliar_campo',
  'super_admin',
] as const;

/**
 * Who reads every Persona of an Iglesia without her address nor her health
 * data, as lee_fichas_limitadas() in the database.
 */
export const FICHA_LIMITADA_ROLES = ['tesorero', 'auditor_iglesia', 'auditor'] as const;

/** Who reads every Persona of an Iglesia, in a whole file or a limited one. */
export const PERSONA_READ_ROLES = [...FICHA_COMPLETA_ROLES, ...FICHA_LIMITADA_ROLES] as const;

export const MEMBER_MANAGE_ROLES = [
  'administrador',
  'admin_iglesia',
  'tesorero',
  'pastor',
  'secretario',
  'director',
  'coordinador',
  'auxiliar_campo',
] as const;

/** Roles that see the Ekklesia finance screens beyond a Líder de ministerio's own expenses. */
export const EKKLESIA_FINANCE_VIEW_ROLES = [...FINANCE_VIEW_ROLES, 'super_admin'] as const;

/** Roles that see every requisition; requesting roles only see their own. */
export const REQUISITION_FULL_VIEW_ROLES = EXPENSE_APPROVE_ROLES;

/** Roles that return the unspent balance of an advance: only the Administrador. */
export const ADVANCE_RETURN_ROLES = [...ADMIN_ROLES, 'super_admin'] as const;

/** Roles that sign Ekklesia expenses, in the order a signer's role is recorded. */
export const EKKLESIA_SIGNER_ROLES = [
  'administrador',
  'admin_iglesia',
  'tesorero',
  'pastor',
  'super_admin',
] as const;

/** Who gives or changes a Persona's Condición de membresía (#95). */
export const CONDICION_MANAGE_ROLES = ['admin_iglesia', 'administrador', 'secretario'] as const;

/** Link Usuarios with Personas and give access from the directory (#101). */
export const ACCESS_MANAGE_ROLES = ['admin_iglesia', 'administrador'] as const;

export const MEMBER_FINANCE_VIEW_ROLES = [
  'administrador',
  'admin_iglesia',
  'tesorero',
  'pastor',
  'auditor_iglesia',
  'director',
  'auditor',
] as const;

/** Anything that carries the Roles de sistema of a Usuario (profile, BFF tenant). */
export interface RoleHolder {
  roles: readonly string[];
}

/**
 * The roles of a profile as Modo Demostración stores it. A browser may still
 * keep profiles saved with a single `rol`, before several roles existed.
 */
export function rolesDelPerfil<R extends string>(perfil: {
  roles?: readonly R[] | null;
  rol?: R;
}): R[] {
  if (perfil.roles?.length) return [...perfil.roles];
  return perfil.rol ? [perfil.rol] : [];
}

/** True when the Usuario holds this Rol de sistema, among all of their roles. */
export function hasRole(holder: RoleHolder | null | undefined, role: string): boolean {
  return holder?.roles.includes(role) ?? false;
}

/** True when the Usuario holds at least one of the allowed Roles de sistema. */
export function hasAnyRole(
  holder: RoleHolder | null | undefined,
  allowed: Iterable<string>,
): boolean {
  if (!holder) return false;
  const held = new Set(holder.roles);
  for (const role of allowed) {
    if (held.has(role)) return true;
  }
  return false;
}

/**
 * The given Roles de sistema, or the fallback role when none are known. Ekklesia
 * screens and the simulation treat an actor without roles as a Tesorero.
 */
export function rolesOrDefault(
  roles: readonly string[] | null | undefined,
  fallback: string,
): RoleHolder {
  return { roles: roles?.length ? roles : [fallback] };
}

/**
 * A Líder de ministerio with none of the broader roles: they get the Líder's
 * narrowed view or path (ADR 0005: capabilities add up). By default the broader
 * roles are those that manage expenses, so a Líder who is also Tesorero registers
 * and posts expenses as Tesorero. Screens pass the roles that see more there.
 */
export function isMinistryLeaderOnly(
  holder: RoleHolder | null | undefined,
  broaderRoles: Iterable<string> = EKKLESIA_EXPENSE_MANAGE_ROLES,
): boolean {
  return hasRole(holder, 'lider_ministerio') && !hasAnyRole(holder, broaderRoles);
}

export interface RoleOption {
  value: string;
  label: string;
  description: string;
}

export const EKKLESIA_ROLE_OPTIONS: RoleOption[] = [
  {
    value: 'admin_iglesia',
    label: 'Administrador de Iglesia',
    description: 'Control total de la iglesia, usuarios, finanzas y configuración',
  },
  {
    value: 'tesorero',
    label: 'Tesorero',
    description: 'Configura cuentas, registra aportes, verifica pagos y aprueba gastos',
  },
  {
    value: 'pastor',
    label: 'Pastor / Consejo Directivo',
    description: 'Consulta finanzas, historial de miembros y aprueba gastos',
  },
  {
    value: 'lider_ministerio',
    label: 'Líder de Ministerio',
    description: 'Solicita presupuestos y rinde comprobantes de su ministerio',
  },
  {
    value: 'auditor_iglesia',
    label: 'Auditor / Contador de Iglesia',
    description: 'Revisión financiera, conciliación y auditoría en solo lectura',
  },
  {
    value: 'secretario',
    label: 'Secretario / Servidor',
    description: 'Registro de miembros y apoyo operativo sin acceso financiero',
  },
];

export const ONG_ROLE_OPTIONS: RoleOption[] = [
  {
    value: 'coordinador',
    label: 'Coordinador',
    description: 'Gestión de proyectos, solicitudes de gasto y campo',
  },
  {
    value: 'director',
    label: 'Director / Ejecutivo',
    description: 'Aprobación de gastos, presupuestos y tablero financiero',
  },
  {
    value: 'auditor',
    label: 'Auditor',
    description: 'Revisión de ingresos, egresos y auditoría de fondos',
  },
  {
    value: 'auxiliar_campo',
    label: 'Auxiliar de Campo',
    description: 'Registro de beneficiarios y jornadas de campo',
  },
  {
    value: 'donante',
    label: 'Donante',
    description: 'Vista de tablero e impacto de donaciones',
  },
  {
    value: 'administrador',
    label: 'Administrador General',
    description: 'Control total de la organización y usuarios',
  },
];

/** The default label of a role: the organization's own list first, then the other one. */
export function getRoleLabel(rol: string, tipoOrganizacion?: 'ong' | 'ekklesia'): string {
  const [list, other] =
    tipoOrganizacion === 'ekklesia'
      ? [EKKLESIA_ROLE_OPTIONS, ONG_ROLE_OPTIONS]
      : [ONG_ROLE_OPTIONS, EKKLESIA_ROLE_OPTIONS];
  const match = list.find((item) => item.value === rol) ?? other.find((item) => item.value === rol);
  if (match) return match.label;
  if (rol === 'super_admin') return 'Super Administrador';
  return rol.replace(/_/g, ' ');
}

export function generateConfirmationCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  for (let i = 0; i < 6; i += 1) {
    suffix += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return `APO-${suffix}`;
}

export function formatCategoriaAporte(
  categoria?: string | null,
  customCategories?: IncomeCategoryOption[],
): string {
  if (!categoria) return 'Ofrenda';
  const customFound = customCategories?.find((c) => c.value === categoria);
  if (customFound) return customFound.label;
  const found = CATEGORIAS_APORTE.find((c) => c.value === categoria);
  if (found) return found.label;
  if (categoria.includes('_')) {
    return categoria
      .split('_')
      .filter(Boolean)
      .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
      .join(' ');
  }
  return categoria;
}
