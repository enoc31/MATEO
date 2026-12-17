import { describe, it, expect } from 'vitest';
import {
  getMenuItems,
  getVisibleNavigationModules,
  resolveActiveModule,
  isSubmoduleActive,
} from './menuConfig';

const labels = (tipo?: 'ong' | 'ekklesia') => getMenuItems(tipo).map((item) => item.label);
const ids = (tipo?: 'ong' | 'ekklesia') => getMenuItems(tipo).map((item) => item.id);

describe('menuConfig — menú de Mateo Ekklesia', () => {
  it('incluye los módulos operativos de Mateo Ekklesia y retira el flujo ONG', () => {
    const menu = labels('ekklesia');
    expect(menu).toContain('Perfil de la Iglesia'); // Registro de la iglesia
    expect(menu).toContain('Miembros y Comunidad');
    expect(menu).toContain('Inventario');
    expect(menu).toContain('Calendario');
    expect(menu).toContain('Estructura y Ministerios');
    expect(menu).not.toContain('Presupuesto');
    expect(menu).not.toContain('Tablero General');
  });

  it('incluye los módulos separados Ingresos, Gastos y Contabilidad', () => {
    const menu = labels('ekklesia');
    expect(menu).toContain('Ingresos');
    expect(menu).toContain('Gastos');
    expect(menu).toContain('Contabilidad');
  });

  it('no muestra como módulos sueltos ni legados de ONG en Ekklesia', () => {
    const menu = ids('ekklesia');
    for (const merged of [
      'incomes',
      'requisitions',
      'field-entry',
      'reconciliation',
      'audit',
      'catalog',
      'budgets',
      'jornadas',
      'dashboard',
    ]) {
      expect(menu).not.toContain(merged);
    }
  });

  it('marca como deshabilitados los módulos planteados pero incompletos', () => {
    const items = getMenuItems('ekklesia');
    for (const id of ['inventory', 'calendar']) {
      expect(items.find((item) => item.id === id)?.disabled).toBe(true);
    }
  });

  it('deja habilitados los módulos que ya funcionan', () => {
    const items = getMenuItems('ekklesia');
    for (const id of ['organization', 'miembros', 'finance', 'expenses', 'accounting']) {
      expect(items.find((item) => item.id === id)?.disabled).toBeFalsy();
    }
  });

  it('no repite ids de módulos', () => {
    const menu = ids('ekklesia');
    expect(new Set(menu).size).toBe(menu.length);
  });

  it('todos los módulos tienen al menos un rol con acceso', () => {
    for (const item of getMenuItems('ekklesia')) {
      expect(item.roles.length).toBeGreaterThan(0);
    }
  });
});

describe('menuConfig — el menú de la ONG no cambia', () => {
  it('mantiene los módulos heredados para organizaciones tipo ong', () => {
    const menu = ids('ong');
    for (const id of [
      'incomes',
      'requisitions',
      'field-entry',
      'reconciliation',
      'audit',
      'catalog',
    ]) {
      expect(menu).toContain(id);
    }
    expect(menu).not.toContain('inventory');
    expect(menu).not.toContain('calendar');
  });

  it('usa el menú de la ONG cuando no se indica el tipo de organización', () => {
    expect(ids(undefined)).toEqual(ids('ong'));
  });
});

describe('menuConfig — módulos y submódulos (barra lateral + barra horizontal)', () => {
  it('expone los módulos funcionales principales en Ekklesia con su ruta inicial habilitada', () => {
    const modules = getVisibleNavigationModules('ekklesia', ['administrador']);
    const moduleLabels = modules.map((m) => m.label);

    expect(moduleLabels).toEqual([
      'Tesorería',
      'Ingresos y Gastos',
      'Presupuestos',
      'Contabilidad',
      'Comunidad',
      'Inventario',
      'Configuración',
    ]);

    expect(modules.find((m) => m.id === 'tesoreria')?.defaultTo).toBe('/app/tesoreria');
    expect(modules.find((m) => m.id === 'tesoreria')?.submodules.map((s) => s.label)).toEqual([
      'Tablero',
      'Pagos pendientes',
      'Anticipos',
      'Cuentas de pago',
      'Bancos',
      'Efectivo',
    ]);
    expect(modules.find((m) => m.id === 'ingresos-gastos')?.defaultTo).toBe('/app/ingresos-gastos');
    expect(modules.find((m) => m.id === 'presupuestos')?.defaultTo).toBe('/app/presupuestos');
    expect(modules.find((m) => m.id === 'accounting')?.defaultTo).toBe('/app/accounting');
    expect(modules.find((m) => m.id === 'accounting')?.submodules.map((s) => s.id)).toEqual([
      'accounting-hub',
    ]);
    expect(modules.find((m) => m.id === 'comunidad')?.defaultTo).toBe('/app/miembros');
    expect(modules.find((m) => m.id === 'comunidad')?.submodules.map((s) => s.id)).toEqual([
      'miembros',
      'estructura',
      'calendar',
    ]);
    expect(modules.find((m) => m.id === 'configuracion')?.defaultTo).toBe('/app/organization');
    expect(modules.find((m) => m.id === 'budgets')).toBeUndefined();
    expect(modules.find((m) => m.id === 'dashboard')).toBeUndefined();
    expect(modules.find((m) => m.id === 'inventory')?.isDisabled).toBe(true);
  });

  it('filtra submódulos según el rol y calcula el primer submódulo habilitado', () => {
    const modules = getVisibleNavigationModules('ekklesia', ['lider_ministerio']);
    const ingresosGastos = modules.find((m) => m.id === 'ingresos-gastos');

    expect(ingresosGastos).toBeDefined();
    expect(ingresosGastos?.submodules.map((s) => s.id)).toEqual(['expenses', 'registrar-gasto']);
    expect(ingresosGastos?.defaultTo).toBe('/app/expenses');
  });

  it('resuelve el módulo y submódulo activo incluso en rutas secundarias', () => {
    const modules = getVisibleNavigationModules('ekklesia', ['administrador']);

    const activeFromAporte = resolveActiveModule(modules, 'registrar-aporte');
    expect(activeFromAporte?.id).toBe('ingresos-gastos');
    const financeSub = activeFromAporte?.submodules.find((s) => s.id === 'finance');
    expect(financeSub && isSubmoduleActive(financeSub, 'registrar-aporte')).toBe(true);

    const activeFromExtracto = resolveActiveModule(modules, 'importar-extracto');
    expect(activeFromExtracto?.id).toBe('tesoreria');
  });

  it('organiza los módulos y submódulos en modo ONG', () => {
    const modules = getVisibleNavigationModules('ong', ['administrador']);
    expect(modules.map((m) => m.label)).toEqual([
      'Tablero',
      'Tesorería',
      'Ingresos y Gastos',
      'Contabilidad',
      'Presupuesto',
      'Comunidad',
      'Configuración',
    ]);

    const presupuestos = modules.find((m) => m.id === 'budgets');
    expect(presupuestos?.isDisabled).toBe(false);
    expect(presupuestos?.defaultTo).toBe('/app/budgets');
    expect(presupuestos?.submodules.map((s) => s.label)).toEqual([
      'Presupuestos y Proyectos',
      'Catálogo de Partidas',
    ]);
  });
});

describe('menuConfig — Estructura y Ministerios (Organigrama)', () => {
  const IGLESIA_SYSTEM_ROLES = [
    'administrador',
    'admin_iglesia',
    'tesorero',
    'pastor',
    'lider_ministerio',
    'auditor_iglesia',
    'secretario',
  ];

  it.each(IGLESIA_SYSTEM_ROLES)('habilita la entrada para %s en una Iglesia', (rol) => {
    const comunidad = getVisibleNavigationModules('ekklesia', [rol]).find(
      (m) => m.id === 'comunidad',
    );
    const estructura = comunidad?.submodules.find((s) => s.id === 'estructura');
    expect(estructura?.to).toBe('/app/estructura');

    const app = getMenuItems('ekklesia').find((item) => item.id === 'estructura');
    expect(app?.roles).toContain(rol);
    expect(app?.disabled).toBeFalsy();
  });

  it('no muestra la entrada en una ONG', () => {
    expect(ids('ong')).not.toContain('estructura');
    for (const mod of getVisibleNavigationModules('ong', ['administrador'])) {
      expect(mod.submodules.map((s) => s.id)).not.toContain('estructura');
    }
  });
});

describe('menuConfig — un Usuario con varios Roles de sistema', () => {
  const entries = (roles: string[]) =>
    getVisibleNavigationModules('ekklesia', roles).flatMap((m) =>
      m.submodules.length > 0 ? m.submodules.map((s) => `${m.id}/${s.id}`) : [m.id],
    );

  it('ve juntas las entradas del Secretario y del Líder de ministerio', () => {
    const secretario = entries(['secretario']);
    const lider = entries(['lider_ministerio']);
    const ambos = entries(['secretario', 'lider_ministerio']);

    expect(new Set(ambos)).toEqual(new Set([...secretario, ...lider]));
    expect(ambos.length).toBeGreaterThan(Math.max(secretario.length, lider.length));
  });

  it('sin roles no ve ningún módulo', () => {
    expect(getVisibleNavigationModules('ekklesia', [])).toEqual([]);
  });
});
