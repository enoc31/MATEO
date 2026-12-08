import {
  LayoutDashboard,
  ClipboardList,
  Wallet,
  ArrowRightLeft,
  Scale,
  Search,
  PieChart,
  Camera,
  Users,
  UserCheck,
  CalendarDays,
  Building,
  Tag,
  Package,
  CalendarRange,
  Calculator,
  Landmark,
  Settings,
  Banknote,
} from 'lucide-react';

export type OrganizationType = 'ong' | 'ekklesia';
export type NavigationSectionGroup = 'principal' | 'operacion' | 'gestion';

export interface MenuItemConfig {
  id: string;
  label: string;
  iconName: string;
  color: string;
  roles: string[];
  /** Módulo planteado pero aún no disponible: se muestra atenuado y sin navegación. */
  disabled?: boolean;
}

export interface NavigationSubmoduleConfig {
  id: string;
  label: string;
  to: string;
  iconName?: string;
  roles: string[];
  /** Segmentos de ruta (/app/<segmento>) que activan este submódulo. */
  matchPaths: string[];
  disabled?: boolean;
}

export interface NavigationModuleConfig {
  id: string;
  label: string;
  iconName: string;
  color: string;
  section: NavigationSectionGroup;
  /** Ruta directa cuando el módulo no tiene submódulos o como respaldo. */
  to?: string;
  roles: string[];
  matchPaths?: string[];
  disabled?: boolean;
  submodules: NavigationSubmoduleConfig[];
}

export interface ResolvedNavigationModule extends NavigationModuleConfig {
  /** Ruta efectiva al hacer clic en el módulo en la barra lateral (primer submódulo habilitado). */
  defaultTo: string | null;
  /** True si el módulo está deshabilitado explícitamente o no tiene submódulos habilitados. */
  isDisabled: boolean;
}

const getOngMenuItems = (): MenuItemConfig[] => [
  {
    id: 'dashboard',
    label: 'Tablero General',
    iconName: 'LayoutDashboard',
    color: '#714B67', // Odoo purple
    roles: ['administrador', 'auditor', 'director', 'donante'],
  },
  {
    id: 'incomes',
    label: 'Donaciones e Ingresos',
    iconName: 'Wallet',
    color: '#10B981', // Emerald
    roles: ['administrador', 'director', 'auditor'],
  },
  {
    id: 'requisitions',
    label: 'Solicitudes de Gasto',
    iconName: 'ClipboardList',
    color: '#3B82F6', // Indigo/Blue
    roles: ['administrador', 'coordinador', 'director'],
  },
  {
    id: 'field-entry',
    label: 'Comprobantes y Gastos',
    iconName: 'Camera',
    color: '#8B5CF6', // Purple/Violet
    roles: ['administrador', 'coordinador', 'director'],
  },
  {
    id: 'miembros',
    label: 'Beneficiarios',
    iconName: 'UserCheck',
    color: '#EC4899', // Pink/Rose
    roles: ['administrador', 'coordinador', 'director', 'auxiliar_campo'],
  },
  {
    id: 'jornadas',
    label: 'Jornadas de Campo',
    iconName: 'CalendarDays',
    color: '#F59E0B', // Orange/Amber
    roles: ['administrador', 'director', 'coordinador'],
  },
  {
    id: 'reconciliation',
    label: 'Conciliación Bancaria',
    iconName: 'Scale',
    color: '#14B8A6', // Teal
    roles: ['administrador'],
  },
  {
    id: 'audit',
    label: 'Auditoría de Fondos',
    iconName: 'Search',
    color: '#06B6D4', // Cyan
    roles: ['administrador', 'auditor'],
  },
  {
    id: 'budgets',
    label: 'Presupuestos y Proyectos',
    iconName: 'PieChart',
    color: '#EF4444', // Red/Rose
    roles: ['administrador', 'auditor', 'director'],
  },
  {
    id: 'tasas',
    label: 'Tasas BCV',
    iconName: 'ArrowRightLeft',
    color: '#64748B', // Slate/Grey
    roles: ['administrador', 'director'],
  },
  {
    id: 'catalog',
    label: 'Catálogo de Partidas',
    iconName: 'Tag',
    color: '#059669', // Emerald green
    roles: ['administrador', 'director'],
  },
  {
    id: 'users',
    label: 'Gestión de Usuarios',
    iconName: 'Users',
    color: '#1E3A8A', // Navy/Blue
    roles: ['administrador'],
  },
  {
    id: 'organization',
    label: 'Perfil de la Organización',
    iconName: 'Building',
    color: '#2563EB', // Royal Blue
    roles: ['administrador', 'director', 'coordinador', 'auditor', 'donante', 'auxiliar_campo'],
  },
];

/**
 * Menú de Mateo Ekklesia. Organiza los módulos según lo acordado:
 * - Ingresos: diezmos, ofrendas, arqueo de efectivo y reportes externos.
 * - Gastos: solicitudes de gasto, aprobaciones y comprobantes.
 * - Contabilidad: conciliación bancaria + estados financieros.
 * - Presupuesto: por ministerio, con el catálogo dentro.
 */
const getEkklesiaMenuItems = (): MenuItemConfig[] => [
  {
    id: 'dashboard',
    label: 'Tablero General',
    iconName: 'LayoutDashboard',
    color: '#714B67',
    roles: [
      'administrador',
      'admin_iglesia',
      'tesorero',
      'pastor',
      'auditor_iglesia',
      'auditor',
      'director',
      'donante',
    ],
  },
  {
    id: 'organization',
    label: 'Perfil de la Iglesia',
    iconName: 'Building',
    color: '#2563EB',
    roles: [
      'administrador',
      'admin_iglesia',
      'tesorero',
      'pastor',
      'lider_ministerio',
      'auditor_iglesia',
      'secretario',
      'director',
      'coordinador',
      'auditor',
      'donante',
      'auxiliar_campo',
    ],
  },
  {
    id: 'miembros',
    label: 'Miembros y Comunidad',
    iconName: 'UserCheck',
    color: '#EC4899',
    roles: [
      'administrador',
      'admin_iglesia',
      'tesorero',
      'pastor',
      'secretario',
      'coordinador',
      'director',
      'auxiliar_campo',
    ],
  },
  {
    id: 'jornadas',
    label: 'Estructura y Ministerios',
    iconName: 'CalendarDays',
    color: '#F59E0B',
    roles: ['administrador', 'admin_iglesia', 'pastor', 'director', 'coordinador'],
    disabled: true,
  },
  {
    id: 'finance',
    label: 'Ingresos',
    iconName: 'Wallet',
    color: '#10B981',
    roles: [
      'administrador',
      'admin_iglesia',
      'tesorero',
      'pastor',
      'auditor_iglesia',
      'director',
      'auditor',
    ],
  },
  {
    id: 'expenses',
    label: 'Gastos',
    iconName: 'ClipboardList',
    color: '#F97316',
    roles: [
      'administrador',
      'admin_iglesia',
      'tesorero',
      'pastor',
      'auditor_iglesia',
      'lider_ministerio',
      'coordinador',
      'director',
      'auditor',
    ],
  },
  {
    id: 'budgets',
    label: 'Presupuesto',
    iconName: 'PieChart',
    color: '#EF4444',
    roles: [
      'administrador',
      'admin_iglesia',
      'tesorero',
      'pastor',
      'auditor_iglesia',
      'auditor',
      'director',
    ],
    disabled: true,
  },
  {
    id: 'accounting',
    label: 'Contabilidad',
    iconName: 'Calculator',
    color: '#06B6D4',
    roles: ['administrador', 'admin_iglesia', 'tesorero', 'auditor_iglesia', 'auditor'],
  },
  {
    id: 'inventory',
    label: 'Inventario',
    iconName: 'Package',
    color: '#8B5CF6',
    roles: [
      'administrador',
      'admin_iglesia',
      'pastor',
      'lider_ministerio',
      'director',
      'coordinador',
    ],
    disabled: true,
  },
  {
    id: 'calendar',
    label: 'Calendario',
    iconName: 'CalendarRange',
    color: '#0EA5E9',
    roles: [
      'administrador',
      'admin_iglesia',
      'pastor',
      'lider_ministerio',
      'secretario',
      'director',
      'coordinador',
      'auxiliar_campo',
    ],
    disabled: true,
  },
  {
    id: 'tasas',
    label: 'Monedas y Tasas',
    iconName: 'ArrowRightLeft',
    color: '#64748B',
    roles: ['administrador', 'admin_iglesia', 'tesorero', 'director'],
  },
  {
    id: 'users',
    label: 'Gestión de Usuarios',
    iconName: 'Users',
    color: '#1E3A8A',
    roles: ['administrador', 'admin_iglesia'],
  },
];

export const getMenuItems = (tipoOrganizacion?: OrganizationType): MenuItemConfig[] =>
  tipoOrganizacion === 'ekklesia' ? getEkklesiaMenuItems() : getOngMenuItems();
export const menuItems: MenuItemConfig[] = getMenuItems('ong');

const ALL_EKKLESIA_ROLES = [
  'administrador',
  'admin_iglesia',
  'tesorero',
  'pastor',
  'lider_ministerio',
  'auditor_iglesia',
  'secretario',
  'director',
  'coordinador',
  'auditor',
  'donante',
  'auxiliar_campo',
];

const ALL_ONG_ROLES = [
  'administrador',
  'director',
  'coordinador',
  'auditor',
  'donante',
  'auxiliar_campo',
];

const getEkklesiaNavigationModules = (): NavigationModuleConfig[] => [
  {
    id: 'dashboard',
    label: 'Tablero',
    iconName: 'LayoutDashboard',
    color: '#714B67',
    section: 'principal',
    to: '/app/dashboard',
    matchPaths: ['dashboard'],
    roles: [
      'administrador',
      'admin_iglesia',
      'tesorero',
      'pastor',
      'auditor_iglesia',
      'auditor',
      'director',
      'donante',
    ],
    submodules: [],
  },
  {
    id: 'tesoreria',
    label: 'Tesorería',
    iconName: 'Landmark',
    color: '#0D9488',
    section: 'operacion',
    roles: [
      'administrador',
      'admin_iglesia',
      'tesorero',
      'pastor',
      'auditor_iglesia',
      'auditor',
      'director',
    ],
    submodules: [
      {
        id: 'tesoreria-tablero',
        label: 'Tablero',
        to: '/app/tesoreria',
        iconName: 'LayoutDashboard',
        roles: [
          'administrador',
          'admin_iglesia',
          'tesorero',
          'pastor',
          'auditor_iglesia',
          'auditor',
          'director',
        ],
        matchPaths: ['tesoreria'],
      },
      {
        id: 'pagos-pendientes',
        label: 'Pagos pendientes',
        to: '/app/pagos-pendientes',
        iconName: 'ClipboardList',
        roles: ['administrador', 'admin_iglesia', 'tesorero', 'auditor_iglesia'],
        matchPaths: ['pagos-pendientes'],
      },
      {
        id: 'anticipos',
        label: 'Anticipos',
        to: '/app/anticipos',
        iconName: 'Wallet',
        roles: ['administrador', 'admin_iglesia', 'tesorero', 'auditor_iglesia'],
        matchPaths: ['anticipos'],
      },
      {
        id: 'cuentas-pago',
        label: 'Cuentas de pago',
        to: '/app/cuentas-pago',
        iconName: 'Landmark',
        roles: ['administrador', 'admin_iglesia', 'tesorero', 'auditor_iglesia'],
        matchPaths: ['cuentas-pago'],
      },
      {
        id: 'bancos',
        label: 'Bancos',
        to: '/app/reconciliation',
        iconName: 'Scale',
        roles: ['administrador', 'admin_iglesia', 'tesorero', 'auditor_iglesia'],
        matchPaths: ['reconciliation', 'importar-extracto'],
      },
      {
        id: 'efectivo',
        label: 'Efectivo',
        to: '/app/arqueo-efectivo',
        iconName: 'Banknote',
        roles: ['administrador', 'admin_iglesia', 'tesorero', 'director'],
        matchPaths: ['arqueo-efectivo'],
      },
    ],
  },
  {
    id: 'ingresos-gastos',
    label: 'Ingresos y Gastos',
    iconName: 'Wallet',
    color: '#10B981',
    section: 'operacion',
    roles: [
      'administrador',
      'admin_iglesia',
      'tesorero',
      'pastor',
      'auditor_iglesia',
      'lider_ministerio',
      'coordinador',
      'director',
      'auditor',
    ],
    submodules: [
      {
        id: 'ingresos-gastos-tablero',
        label: 'Tablero',
        to: '/app/ingresos-gastos',
        iconName: 'LayoutDashboard',
        roles: [
          'administrador',
          'admin_iglesia',
          'tesorero',
          'pastor',
          'auditor_iglesia',
          'director',
          'auditor',
        ],
        matchPaths: ['ingresos-gastos'],
      },
      {
        id: 'finance',
        label: 'Ingresos',
        to: '/app/finance',
        iconName: 'Wallet',
        roles: [
          'administrador',
          'admin_iglesia',
          'tesorero',
          'pastor',
          'auditor_iglesia',
          'director',
          'auditor',
        ],
        matchPaths: ['finance', 'registrar-aporte', 'nuevo-ingreso', 'incomes'],
      },
      {
        id: 'expenses',
        label: 'Gastos',
        to: '/app/expenses',
        iconName: 'ClipboardList',
        roles: [
          'administrador',
          'admin_iglesia',
          'tesorero',
          'pastor',
          'auditor_iglesia',
          'lider_ministerio',
          'coordinador',
          'director',
          'auditor',
        ],
        matchPaths: ['expenses'],
      },
      {
        id: 'registrar-gasto',
        label: 'Registrar gasto',
        to: '/app/registrar-gasto',
        iconName: 'ClipboardList',
        roles: ['administrador', 'admin_iglesia', 'tesorero', 'lider_ministerio'],
        matchPaths: ['registrar-gasto'],
      },
      {
        id: 'configuracion-gastos',
        label: 'Configuración de gastos',
        to: '/app/configuracion-gastos',
        iconName: 'Settings',
        roles: ['administrador', 'admin_iglesia', 'tesorero'],
        matchPaths: ['configuracion-gastos'],
      },
    ],
  },
  {
    id: 'accounting',
    label: 'Contabilidad',
    iconName: 'Calculator',
    color: '#06B6D4',
    section: 'operacion',
    roles: ['administrador', 'admin_iglesia', 'tesorero', 'auditor_iglesia', 'auditor'],
    submodules: [
      {
        id: 'audit',
        label: 'Estados Financieros (EEFF)',
        to: '/app/audit',
        iconName: 'Search',
        roles: ['administrador', 'admin_iglesia', 'tesorero', 'auditor_iglesia', 'auditor'],
        matchPaths: ['audit', 'audit-detail'],
      },
      {
        id: 'accounting-hub',
        label: 'Panel Contable',
        to: '/app/accounting',
        iconName: 'Calculator',
        roles: ['administrador', 'admin_iglesia', 'tesorero', 'auditor_iglesia', 'auditor'],
        matchPaths: ['accounting'],
      },
    ],
  },
  {
    id: 'budgets',
    label: 'Presupuesto',
    iconName: 'PieChart',
    color: '#EF4444',
    section: 'operacion',
    to: '/app/budgets',
    matchPaths: ['budgets', 'catalog', 'create-project', 'budget-wizard', 'project-partidas'],
    roles: [
      'administrador',
      'admin_iglesia',
      'tesorero',
      'pastor',
      'auditor_iglesia',
      'auditor',
      'director',
    ],
    disabled: true,
    submodules: [],
  },
  {
    id: 'comunidad',
    label: 'Comunidad',
    iconName: 'UserCheck',
    color: '#EC4899',
    section: 'gestion',
    roles: [
      'administrador',
      'admin_iglesia',
      'tesorero',
      'pastor',
      'lider_ministerio',
      'secretario',
      'coordinador',
      'director',
      'auxiliar_campo',
    ],
    submodules: [
      {
        id: 'miembros',
        label: 'Miembros y Comunidad',
        to: '/app/miembros',
        iconName: 'UserCheck',
        roles: [
          'administrador',
          'admin_iglesia',
          'tesorero',
          'pastor',
          'secretario',
          'coordinador',
          'director',
          'auxiliar_campo',
        ],
        matchPaths: ['miembros'],
      },
      {
        id: 'jornadas',
        label: 'Estructura y Ministerios',
        to: '/app/jornadas',
        iconName: 'CalendarDays',
        roles: ['administrador', 'admin_iglesia', 'pastor', 'director', 'coordinador'],
        matchPaths: ['jornadas'],
        disabled: true,
      },
      {
        id: 'calendar',
        label: 'Calendario',
        to: '/app/calendar',
        iconName: 'CalendarRange',
        roles: [
          'administrador',
          'admin_iglesia',
          'pastor',
          'lider_ministerio',
          'secretario',
          'director',
          'coordinador',
          'auxiliar_campo',
        ],
        matchPaths: ['calendar'],
        disabled: true,
      },
    ],
  },
  {
    id: 'inventory',
    label: 'Inventario',
    iconName: 'Package',
    color: '#8B5CF6',
    section: 'gestion',
    to: '/app/inventory',
    matchPaths: ['inventory'],
    roles: [
      'administrador',
      'admin_iglesia',
      'pastor',
      'lider_ministerio',
      'director',
      'coordinador',
    ],
    disabled: true,
    submodules: [],
  },
  {
    id: 'configuracion',
    label: 'Configuración',
    iconName: 'Settings',
    color: '#2563EB',
    section: 'gestion',
    roles: ALL_EKKLESIA_ROLES,
    submodules: [
      {
        id: 'organization',
        label: 'Perfil de la Iglesia',
        to: '/app/organization',
        iconName: 'Building',
        roles: ALL_EKKLESIA_ROLES,
        matchPaths: ['organization'],
      },
      {
        id: 'tasas',
        label: 'Monedas y Tasas',
        to: '/app/tasas',
        iconName: 'ArrowRightLeft',
        roles: ['administrador', 'admin_iglesia', 'tesorero', 'director'],
        matchPaths: ['tasas'],
      },
      {
        id: 'users',
        label: 'Gestión de Usuarios',
        to: '/app/users',
        iconName: 'Users',
        roles: ['administrador', 'admin_iglesia'],
        matchPaths: ['users'],
      },
    ],
  },
];

const getOngNavigationModules = (): NavigationModuleConfig[] => [
  {
    id: 'dashboard',
    label: 'Tablero',
    iconName: 'LayoutDashboard',
    color: '#714B67',
    section: 'principal',
    to: '/app/dashboard',
    matchPaths: ['dashboard'],
    roles: ['administrador', 'auditor', 'director', 'donante'],
    submodules: [],
  },
  {
    id: 'tesoreria',
    label: 'Tesorería',
    iconName: 'Landmark',
    color: '#14B8A6',
    section: 'operacion',
    roles: ['administrador', 'director'],
    submodules: [
      {
        id: 'reconciliation',
        label: 'Conciliación Bancaria',
        to: '/app/reconciliation',
        iconName: 'Scale',
        roles: ['administrador'],
        matchPaths: ['reconciliation', 'importar-extracto'],
      },
      {
        id: 'arqueo-efectivo',
        label: 'Arqueo de Efectivo',
        to: '/app/arqueo-efectivo',
        iconName: 'Banknote',
        roles: ['administrador', 'director'],
        matchPaths: ['arqueo-efectivo'],
      },
    ],
  },
  {
    id: 'ingresos-gastos',
    label: 'Ingresos y Gastos',
    iconName: 'Wallet',
    color: '#10B981',
    section: 'operacion',
    roles: ['administrador', 'director', 'coordinador', 'auditor'],
    submodules: [
      {
        id: 'incomes',
        label: 'Donaciones e Ingresos',
        to: '/app/incomes',
        iconName: 'Wallet',
        roles: ['administrador', 'director', 'auditor'],
        matchPaths: ['incomes', 'nuevo-ingreso', 'registrar-aporte', 'finance'],
      },
      {
        id: 'requisitions',
        label: 'Solicitudes de Gasto',
        to: '/app/requisitions',
        iconName: 'ClipboardList',
        roles: ['administrador', 'coordinador', 'director'],
        matchPaths: ['requisitions', 'expenses'],
      },
      {
        id: 'field-entry',
        label: 'Comprobantes y Gastos',
        to: '/app/field-entry',
        iconName: 'Camera',
        roles: ['administrador', 'coordinador', 'director'],
        matchPaths: ['field-entry'],
      },
    ],
  },
  {
    id: 'accounting',
    label: 'Contabilidad',
    iconName: 'Calculator',
    color: '#06B6D4',
    section: 'operacion',
    roles: ['administrador', 'auditor'],
    submodules: [
      {
        id: 'audit',
        label: 'Auditoría de Fondos',
        to: '/app/audit',
        iconName: 'Search',
        roles: ['administrador', 'auditor'],
        matchPaths: ['audit', 'audit-detail', 'accounting'],
      },
    ],
  },
  {
    id: 'budgets',
    label: 'Presupuesto',
    iconName: 'PieChart',
    color: '#EF4444',
    section: 'operacion',
    roles: ['administrador', 'auditor', 'director'],
    submodules: [
      {
        id: 'budgets-main',
        label: 'Presupuestos y Proyectos',
        to: '/app/budgets',
        iconName: 'PieChart',
        roles: ['administrador', 'auditor', 'director'],
        matchPaths: ['budgets', 'create-project', 'budget-wizard', 'project-partidas'],
      },
      {
        id: 'catalog',
        label: 'Catálogo de Partidas',
        to: '/app/catalog',
        iconName: 'Tag',
        roles: ['administrador', 'director'],
        matchPaths: ['catalog'],
      },
    ],
  },
  {
    id: 'comunidad',
    label: 'Comunidad',
    iconName: 'UserCheck',
    color: '#EC4899',
    section: 'gestion',
    roles: ['administrador', 'coordinador', 'director', 'auxiliar_campo'],
    submodules: [
      {
        id: 'miembros',
        label: 'Beneficiarios',
        to: '/app/miembros',
        iconName: 'UserCheck',
        roles: ['administrador', 'coordinador', 'director', 'auxiliar_campo'],
        matchPaths: ['miembros'],
      },
      {
        id: 'jornadas',
        label: 'Jornadas de Campo',
        to: '/app/jornadas',
        iconName: 'CalendarDays',
        roles: ['administrador', 'director', 'coordinador'],
        matchPaths: ['jornadas'],
      },
    ],
  },
  {
    id: 'configuracion',
    label: 'Configuración',
    iconName: 'Settings',
    color: '#2563EB',
    section: 'gestion',
    roles: ALL_ONG_ROLES,
    submodules: [
      {
        id: 'organization',
        label: 'Perfil de la Organización',
        to: '/app/organization',
        iconName: 'Building',
        roles: ALL_ONG_ROLES,
        matchPaths: ['organization'],
      },
      {
        id: 'tasas',
        label: 'Tasas BCV',
        to: '/app/tasas',
        iconName: 'ArrowRightLeft',
        roles: ['administrador', 'director'],
        matchPaths: ['tasas'],
      },
      {
        id: 'users',
        label: 'Gestión de Usuarios',
        to: '/app/users',
        iconName: 'Users',
        roles: ['administrador'],
        matchPaths: ['users'],
      },
    ],
  },
];

export const getNavigationModules = (
  tipoOrganizacion?: OrganizationType,
): NavigationModuleConfig[] =>
  tipoOrganizacion === 'ekklesia' ? getEkklesiaNavigationModules() : getOngNavigationModules();

/**
 * Filtra los módulos y submódulos visibles para el rol actual y calcula la ruta
 * por defecto (primer submódulo habilitado) para abrir al pulsar el módulo en el sidebar.
 */
export const getVisibleNavigationModules = (
  tipoOrganizacion: OrganizationType | undefined,
  userRole: string,
): ResolvedNavigationModule[] => {
  const result: ResolvedNavigationModule[] = [];

  for (const mod of getNavigationModules(tipoOrganizacion)) {
    if (!mod.roles.includes(userRole)) continue;

    if (mod.submodules.length === 0) {
      const isDisabled = Boolean(mod.disabled);
      result.push({
        ...mod,
        defaultTo: isDisabled ? null : (mod.to ?? `/app/${mod.id}`),
        isDisabled,
      });
      continue;
    }

    const visibleSubmodules = mod.submodules.filter((sub) => sub.roles.includes(userRole));
    if (visibleSubmodules.length === 0) continue;

    const firstEnabled = visibleSubmodules.find((sub) => !sub.disabled);
    const isDisabled = Boolean(mod.disabled) || !firstEnabled;

    result.push({
      ...mod,
      submodules: visibleSubmodules,
      defaultTo: isDisabled ? null : (firstEnabled?.to ?? null),
      isDisabled,
    });
  }

  return result;
};

export const isSubmoduleActive = (
  submodule: NavigationSubmoduleConfig,
  currentPath: string,
): boolean => submodule.matchPaths.includes(currentPath);

export const resolveActiveModule = (
  modules: ResolvedNavigationModule[],
  currentPath: string,
): ResolvedNavigationModule | undefined =>
  modules.find(
    (mod) =>
      mod.matchPaths?.includes(currentPath) ||
      mod.submodules.some((sub) => sub.matchPaths.includes(currentPath)),
  );

export const getMenuIcon = (name: string, size = 20) => {
  const props = { size, strokeWidth: 1.5 };
  switch (name) {
    case 'LayoutDashboard':
      return <LayoutDashboard {...props} />;
    case 'ClipboardList':
      return <ClipboardList {...props} />;
    case 'Wallet':
      return <Wallet {...props} />;
    case 'ArrowRightLeft':
      return <ArrowRightLeft {...props} />;
    case 'Scale':
      return <Scale {...props} />;
    case 'Search':
      return <Search {...props} />;
    case 'PieChart':
      return <PieChart {...props} />;
    case 'Camera':
      return <Camera {...props} />;
    case 'Users':
      return <Users {...props} />;
    case 'UserCheck':
      return <UserCheck {...props} />;
    case 'CalendarDays':
      return <CalendarDays {...props} />;
    case 'Building':
      return <Building {...props} />;
    case 'Tag':
      return <Tag {...props} />;
    case 'Package':
      return <Package {...props} />;
    case 'CalendarRange':
      return <CalendarRange {...props} />;
    case 'Calculator':
      return <Calculator {...props} />;
    case 'Landmark':
      return <Landmark {...props} />;
    case 'Settings':
      return <Settings {...props} />;
    case 'Banknote':
      return <Banknote {...props} />;
    default:
      return null;
  }
};
