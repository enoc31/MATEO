import { supabase } from '../supabaseClient';
import { supabaseConfig } from '../supabaseConfig';
import { getAuthenticated, postAuthenticated } from './bffClient';
import {
  EKKLESIA_EXPENSE_MANAGE_ROLES,
  hasAnyRole,
  isMinistryLeaderOnly,
} from '../utils/rolePermissions';
import {
  buildExpenseJournalPreview,
  calculateBudgetImpact,
  computeAmountUsd,
  findMatchingBudget,
  roundCurrency,
  type ApproveEkklesiaExpenseCommand,
  type AsientoContable,
  type AsientoLinea,
  type CuentaNaturaleza,
  type CuentaTipo,
  type GastoEkklesia,
  type PayEkklesiaExpenseCommand,
  type PlanCuentaEkklesia,
  type PresupuestoEkklesia,
  type RegisterEkklesiaExpenseCommand,
  type RejectEkklesiaExpenseCommand,
  type UpsertPlanCuentaCommand,
  type UpsertPresupuestoEkklesiaCommand,
  type VoidEkklesiaExpenseCommand,
} from './ekklesiaAccountingTypes';

const STORAGE_KEYS = {
  cuentas: 'mateo_ekklesia_plan_cuentas_v1',
  presupuestos: 'mateo_ekklesia_presupuestos_v1',
  asientos: 'mateo_ekklesia_asientos_v1',
  gastos: 'mateo_ekklesia_gastos_v1',
} as const;

export interface EkklesiaActorContext {
  userId?: string | null;
  /** Every Rol de sistema of the Usuario; in simulation mode, Tesorero when empty. */
  roles?: readonly string[] | null;
  ongId?: string | null;
}

export interface RegisterExpenseResponse {
  gasto: GastoEkklesia;
  asiento: AsientoContable | null;
}

export interface PayExpenseResponse {
  gasto: GastoEkklesia;
  asiento_pago: AsientoContable;
  monto_usd_pago: number;
  diferencial_cambiario_usd: number;
}

export interface VoidExpenseResponse {
  gasto: GastoEkklesia;
  asiento_reversa_gasto_id: string | null;
  asiento_reversa_pago_id: string | null;
}

const DEFAULT_SIM_ONG = 'sim-ekklesia-ong';

interface SeedAccountDef {
  codigo: string;
  nombre: string;
  tipo: CuentaTipo;
  naturaleza: CuentaNaturaleza;
  nivel: 1 | 2 | 3 | 4;
  padreCodigo: string | null;
  es_imputable: boolean;
  es_presupuestable: boolean;
}

const BASE_EKKLESIA_ACCOUNTS: ReadonlyArray<SeedAccountDef> = [
  // Nivel 1
  {
    codigo: '1',
    nombre: 'Activo',
    tipo: 'activo',
    naturaleza: 'deudora',
    nivel: 1,
    padreCodigo: null,
    es_imputable: false,
    es_presupuestable: false,
  },
  {
    codigo: '2',
    nombre: 'Pasivo',
    tipo: 'pasivo',
    naturaleza: 'acreedora',
    nivel: 1,
    padreCodigo: null,
    es_imputable: false,
    es_presupuestable: false,
  },
  {
    codigo: '3',
    nombre: 'Patrimonio / Fondos',
    tipo: 'patrimonio',
    naturaleza: 'acreedora',
    nivel: 1,
    padreCodigo: null,
    es_imputable: false,
    es_presupuestable: false,
  },
  {
    codigo: '4',
    nombre: 'Ingresos',
    tipo: 'ingreso',
    naturaleza: 'acreedora',
    nivel: 1,
    padreCodigo: null,
    es_imputable: false,
    es_presupuestable: false,
  },
  {
    codigo: '5',
    nombre: 'Gastos',
    tipo: 'gasto',
    naturaleza: 'deudora',
    nivel: 1,
    padreCodigo: null,
    es_imputable: false,
    es_presupuestable: false,
  },
  // Nivel 2
  {
    codigo: '1.1',
    nombre: 'Activo Corriente / Disponible',
    tipo: 'activo',
    naturaleza: 'deudora',
    nivel: 2,
    padreCodigo: '1',
    es_imputable: false,
    es_presupuestable: false,
  },
  {
    codigo: '1.2',
    nombre: 'Activo No Corriente',
    tipo: 'activo',
    naturaleza: 'deudora',
    nivel: 2,
    padreCodigo: '1',
    es_imputable: false,
    es_presupuestable: false,
  },
  {
    codigo: '2.1',
    nombre: 'Pasivo Corriente',
    tipo: 'pasivo',
    naturaleza: 'acreedora',
    nivel: 2,
    padreCodigo: '2',
    es_imputable: false,
    es_presupuestable: false,
  },
  {
    codigo: '3.1',
    nombre: 'Fondos Patrimoniales',
    tipo: 'patrimonio',
    naturaleza: 'acreedora',
    nivel: 2,
    padreCodigo: '3',
    es_imputable: false,
    es_presupuestable: false,
  },
  {
    codigo: '3.2',
    nombre: 'Resultados del Ejercicio',
    tipo: 'patrimonio',
    naturaleza: 'acreedora',
    nivel: 2,
    padreCodigo: '3',
    es_imputable: false,
    es_presupuestable: false,
  },
  {
    codigo: '4.1',
    nombre: 'Ingresos Eclesiásticos',
    tipo: 'ingreso',
    naturaleza: 'acreedora',
    nivel: 2,
    padreCodigo: '4',
    es_imputable: false,
    es_presupuestable: false,
  },
  {
    codigo: '5.1',
    nombre: 'Personal y Liderazgo Pastoral',
    tipo: 'gasto',
    naturaleza: 'deudora',
    nivel: 2,
    padreCodigo: '5',
    es_imputable: false,
    es_presupuestable: false,
  },
  {
    codigo: '5.2',
    nombre: 'Operación y Mantenimiento del Templo',
    tipo: 'gasto',
    naturaleza: 'deudora',
    nivel: 2,
    padreCodigo: '5',
    es_imputable: false,
    es_presupuestable: false,
  },
  {
    codigo: '5.3',
    nombre: 'Ministerios y Actividades Eclesiásticas',
    tipo: 'gasto',
    naturaleza: 'deudora',
    nivel: 2,
    padreCodigo: '5',
    es_imputable: false,
    es_presupuestable: false,
  },
  {
    codigo: '5.4',
    nombre: 'Misiones y Obra Social',
    tipo: 'gasto',
    naturaleza: 'deudora',
    nivel: 2,
    padreCodigo: '5',
    es_imputable: false,
    es_presupuestable: false,
  },
  {
    codigo: '5.5',
    nombre: 'Gastos Administrativos y Financieros',
    tipo: 'gasto',
    naturaleza: 'deudora',
    nivel: 2,
    padreCodigo: '5',
    es_imputable: false,
    es_presupuestable: false,
  },
  // Nivel 3
  {
    codigo: '1.1.01',
    nombre: 'Caja General USD',
    tipo: 'activo',
    naturaleza: 'deudora',
    nivel: 3,
    padreCodigo: '1.1',
    es_imputable: true,
    es_presupuestable: false,
  },
  {
    codigo: '1.1.02',
    nombre: 'Caja General VES',
    tipo: 'activo',
    naturaleza: 'deudora',
    nivel: 3,
    padreCodigo: '1.1',
    es_imputable: true,
    es_presupuestable: false,
  },
  {
    codigo: '1.1.03',
    nombre: 'Caja Chica',
    tipo: 'activo',
    naturaleza: 'deudora',
    nivel: 3,
    padreCodigo: '1.1',
    es_imputable: true,
    es_presupuestable: false,
  },
  {
    codigo: '1.1.04',
    nombre: 'Bancos Nacionales (VES)',
    tipo: 'activo',
    naturaleza: 'deudora',
    nivel: 3,
    padreCodigo: '1.1',
    es_imputable: true,
    es_presupuestable: false,
  },
  {
    codigo: '1.1.05',
    nombre: 'Bancos / Billeteras Digitales (USD)',
    tipo: 'activo',
    naturaleza: 'deudora',
    nivel: 3,
    padreCodigo: '1.1',
    es_imputable: true,
    es_presupuestable: false,
  },
  {
    codigo: '1.1.06',
    nombre: 'Anticipos a Proveedores / Ministerios',
    tipo: 'activo',
    naturaleza: 'deudora',
    nivel: 3,
    padreCodigo: '1.1',
    es_imputable: true,
    es_presupuestable: false,
  },
  {
    codigo: '1.1.04.01',
    nombre: 'Banesco (General)',
    tipo: 'activo',
    naturaleza: 'deudora',
    nivel: 4,
    padreCodigo: '1.1.04',
    es_imputable: true,
    es_presupuestable: false,
  },
  {
    codigo: '1.1.05.01',
    nombre: 'Zelle BofA (General)',
    tipo: 'activo',
    naturaleza: 'deudora',
    nivel: 4,
    padreCodigo: '1.1.05',
    es_imputable: true,
    es_presupuestable: false,
  },
  {
    codigo: '1.2.01',
    nombre: 'Mobiliario y Equipos de Sonido / Media',
    tipo: 'activo',
    naturaleza: 'deudora',
    nivel: 3,
    padreCodigo: '1.2',
    es_imputable: true,
    es_presupuestable: false,
  },
  {
    codigo: '1.2.02',
    nombre: 'Inmuebles y Mejoras al Templo',
    tipo: 'activo',
    naturaleza: 'deudora',
    nivel: 3,
    padreCodigo: '1.2',
    es_imputable: true,
    es_presupuestable: false,
  },
  {
    codigo: '2.1.01',
    nombre: 'Cuentas por Pagar — Proveedores',
    tipo: 'pasivo',
    naturaleza: 'acreedora',
    nivel: 3,
    padreCodigo: '2.1',
    es_imputable: true,
    es_presupuestable: false,
  },
  {
    codigo: '2.1.02',
    nombre: 'Servicios Públicos por Pagar',
    tipo: 'pasivo',
    naturaleza: 'acreedora',
    nivel: 3,
    padreCodigo: '2.1',
    es_imputable: true,
    es_presupuestable: false,
  },
  {
    codigo: '2.1.03',
    nombre: 'Asignaciones Pastorales / Personal por Pagar',
    tipo: 'pasivo',
    naturaleza: 'acreedora',
    nivel: 3,
    padreCodigo: '2.1',
    es_imputable: true,
    es_presupuestable: false,
  },
  {
    codigo: '2.1.04',
    nombre: 'Fondos de Terceros por Remitir',
    tipo: 'pasivo',
    naturaleza: 'acreedora',
    nivel: 3,
    padreCodigo: '2.1',
    es_imputable: true,
    es_presupuestable: false,
  },
  {
    codigo: '3.1.01',
    nombre: 'Fondo General Acumulado',
    tipo: 'patrimonio',
    naturaleza: 'acreedora',
    nivel: 3,
    padreCodigo: '3.1',
    es_imputable: true,
    es_presupuestable: false,
  },
  {
    codigo: '3.1.02',
    nombre: 'Fondo Restringido — Pro-Templo',
    tipo: 'patrimonio',
    naturaleza: 'acreedora',
    nivel: 3,
    padreCodigo: '3.1',
    es_imputable: true,
    es_presupuestable: false,
  },
  {
    codigo: '3.1.03',
    nombre: 'Fondo Restringido — Misiones',
    tipo: 'patrimonio',
    naturaleza: 'acreedora',
    nivel: 3,
    padreCodigo: '3.1',
    es_imputable: true,
    es_presupuestable: false,
  },
  {
    codigo: '3.2.01',
    nombre: 'Excedente / Déficit del Ejercicio',
    tipo: 'patrimonio',
    naturaleza: 'acreedora',
    nivel: 3,
    padreCodigo: '3.2',
    es_imputable: true,
    es_presupuestable: false,
  },
  {
    codigo: '4.1.01',
    nombre: 'Diezmos',
    tipo: 'ingreso',
    naturaleza: 'acreedora',
    nivel: 3,
    padreCodigo: '4.1',
    es_imputable: true,
    es_presupuestable: false,
  },
  {
    codigo: '4.1.02',
    nombre: 'Ofrendas Generales',
    tipo: 'ingreso',
    naturaleza: 'acreedora',
    nivel: 3,
    padreCodigo: '4.1',
    es_imputable: true,
    es_presupuestable: false,
  },
  {
    codigo: '4.1.03',
    nombre: 'Primicias',
    tipo: 'ingreso',
    naturaleza: 'acreedora',
    nivel: 3,
    padreCodigo: '4.1',
    es_imputable: true,
    es_presupuestable: false,
  },
  {
    codigo: '4.1.04',
    nombre: 'Ofrendas para Misiones',
    tipo: 'ingreso',
    naturaleza: 'acreedora',
    nivel: 3,
    padreCodigo: '4.1',
    es_imputable: true,
    es_presupuestable: false,
  },
  {
    codigo: '4.1.05',
    nombre: 'Ofrendas Pro-Templo',
    tipo: 'ingreso',
    naturaleza: 'acreedora',
    nivel: 3,
    padreCodigo: '4.1',
    es_imputable: true,
    es_presupuestable: false,
  },
  {
    codigo: '4.1.06',
    nombre: 'Otros Ingresos y Donaciones',
    tipo: 'ingreso',
    naturaleza: 'acreedora',
    nivel: 3,
    padreCodigo: '4.1',
    es_imputable: true,
    es_presupuestable: false,
  },
  {
    codigo: '4.1.07',
    nombre: 'Ganancia por Diferencial Cambiario',
    tipo: 'ingreso',
    naturaleza: 'acreedora',
    nivel: 3,
    padreCodigo: '4.1',
    es_imputable: true,
    es_presupuestable: false,
  },
  {
    codigo: '5.1.01',
    nombre: 'Sostenimiento / Asignación Pastoral',
    tipo: 'gasto',
    naturaleza: 'deudora',
    nivel: 3,
    padreCodigo: '5.1',
    es_imputable: true,
    es_presupuestable: true,
  },
  {
    codigo: '5.1.02',
    nombre: 'Personal Administrativo y de Apoyo',
    tipo: 'gasto',
    naturaleza: 'deudora',
    nivel: 3,
    padreCodigo: '5.1',
    es_imputable: true,
    es_presupuestable: true,
  },
  {
    codigo: '5.1.03',
    nombre: 'Honorarios de Predicadores / Invitados',
    tipo: 'gasto',
    naturaleza: 'deudora',
    nivel: 3,
    padreCodigo: '5.1',
    es_imputable: true,
    es_presupuestable: true,
  },
  {
    codigo: '5.2.01',
    nombre: 'Alquiler de Local / Templo',
    tipo: 'gasto',
    naturaleza: 'deudora',
    nivel: 3,
    padreCodigo: '5.2',
    es_imputable: true,
    es_presupuestable: true,
  },
  {
    codigo: '5.2.02',
    nombre: 'Servicios Públicos',
    tipo: 'gasto',
    naturaleza: 'deudora',
    nivel: 3,
    padreCodigo: '5.2',
    es_imputable: true,
    es_presupuestable: true,
  },
  {
    codigo: '5.2.03',
    nombre: 'Mantenimiento, Reparaciones y Limpieza',
    tipo: 'gasto',
    naturaleza: 'deudora',
    nivel: 3,
    padreCodigo: '5.2',
    es_imputable: true,
    es_presupuestable: true,
  },
  {
    codigo: '5.2.04',
    nombre: 'Seguridad y Seguros',
    tipo: 'gasto',
    naturaleza: 'deudora',
    nivel: 3,
    padreCodigo: '5.2',
    es_imputable: true,
    es_presupuestable: true,
  },
  {
    codigo: '5.3.01',
    nombre: 'Ministerio de Alabanza, Sonido y Multimedia',
    tipo: 'gasto',
    naturaleza: 'deudora',
    nivel: 3,
    padreCodigo: '5.3',
    es_imputable: true,
    es_presupuestable: true,
  },
  {
    codigo: '5.3.02',
    nombre: 'Escuela Dominical / Niños y Jóvenes',
    tipo: 'gasto',
    naturaleza: 'deudora',
    nivel: 3,
    padreCodigo: '5.3',
    es_imputable: true,
    es_presupuestable: true,
  },
  {
    codigo: '5.3.03',
    nombre: 'Eventos, Retiros y Congresos',
    tipo: 'gasto',
    naturaleza: 'deudora',
    nivel: 3,
    padreCodigo: '5.3',
    es_imputable: true,
    es_presupuestable: true,
  },
  {
    codigo: '5.3.04',
    nombre: 'Materiales de Enseñanza y Evangelismo',
    tipo: 'gasto',
    naturaleza: 'deudora',
    nivel: 3,
    padreCodigo: '5.3',
    es_imputable: true,
    es_presupuestable: true,
  },
  {
    codigo: '5.4.01',
    nombre: 'Apoyo a Misioneros y Plantación de Iglesias',
    tipo: 'gasto',
    naturaleza: 'deudora',
    nivel: 3,
    padreCodigo: '5.4',
    es_imputable: true,
    es_presupuestable: true,
  },
  {
    codigo: '5.4.02',
    nombre: 'Ayuda Social / Benevolencia',
    tipo: 'gasto',
    naturaleza: 'deudora',
    nivel: 3,
    padreCodigo: '5.4',
    es_imputable: true,
    es_presupuestable: true,
  },
  {
    codigo: '5.5.01',
    nombre: 'Papelería, Insumos de Oficina y Software',
    tipo: 'gasto',
    naturaleza: 'deudora',
    nivel: 3,
    padreCodigo: '5.5',
    es_imputable: true,
    es_presupuestable: true,
  },
  {
    codigo: '5.5.02',
    nombre: 'Comisiones Bancarias e Impuestos (IGTF)',
    tipo: 'gasto',
    naturaleza: 'deudora',
    nivel: 3,
    padreCodigo: '5.5',
    es_imputable: true,
    es_presupuestable: true,
  },
  {
    codigo: '5.5.03',
    nombre: 'Servicios Profesionales',
    tipo: 'gasto',
    naturaleza: 'deudora',
    nivel: 3,
    padreCodigo: '5.5',
    es_imputable: true,
    es_presupuestable: true,
  },
  {
    codigo: '5.5.04',
    nombre: 'Gastos Imprevistos / Varios',
    tipo: 'gasto',
    naturaleza: 'deudora',
    nivel: 3,
    padreCodigo: '5.5',
    es_imputable: true,
    es_presupuestable: true,
  },
  {
    codigo: '5.5.05',
    nombre: 'Pérdida por Diferencial Cambiario',
    tipo: 'gasto',
    naturaleza: 'deudora',
    nivel: 3,
    padreCodigo: '5.5',
    es_imputable: true,
    es_presupuestable: true,
  },
];

function makeId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
}

function readStorage<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined' || !window.localStorage) return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch (err) {
    console.warn(`No se pudo leer ${key} de localStorage:`, err);
    return fallback;
  }
}

function writeStorage<T>(key: string, value: T): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch (err) {
    console.warn(`No se pudo guardar ${key} en localStorage:`, err);
  }
}

function currentMonthKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

function ensureSimSeeded(ongId = DEFAULT_SIM_ONG): PlanCuentaEkklesia[] {
  const existing = readStorage<PlanCuentaEkklesia[]>(STORAGE_KEYS.cuentas, []);
  if (existing.length > 0) return existing;

  const byCode = new Map<string, PlanCuentaEkklesia>();
  const seeded: PlanCuentaEkklesia[] = [];

  for (const def of BASE_EKKLESIA_ACCOUNTS) {
    const parent = def.padreCodigo ? byCode.get(def.padreCodigo) : undefined;
    const item: PlanCuentaEkklesia = {
      id: makeId('cta'),
      ong_id: ongId,
      codigo: def.codigo,
      nombre: def.nombre,
      tipo: def.tipo,
      naturaleza: def.naturaleza,
      nivel: def.nivel,
      cuenta_padre_id: parent?.id ?? null,
      es_imputable: def.es_imputable,
      es_presupuestable: def.es_presupuestable,
      activa: true,
      cuenta_receptora_id: null,
      created_at: new Date().toISOString(),
    };
    byCode.set(def.codigo, item);
    seeded.push(item);
  }

  writeStorage(STORAGE_KEYS.cuentas, seeded);

  const existingBudgets = readStorage<PresupuestoEkklesia[]>(STORAGE_KEYS.presupuestos, []);
  if (existingBudgets.length === 0) {
    const periodo = currentMonthKey();
    const defaults: Array<[string, number]> = [
      ['5.1.01', 1500],
      ['5.2.02', 500],
      ['5.2.03', 800],
      ['5.3.01', 600],
      ['5.4.02', 400],
      ['5.5.01', 250],
    ];
    const seededBudgets: PresupuestoEkklesia[] = [];
    for (const [code, monto] of defaults) {
      const acct = byCode.get(code);
      if (acct) {
        seededBudgets.push({
          id: makeId('pres'),
          ong_id: ongId,
          cuenta_gasto_id: acct.id,
          tipo_periodo: 'mensual',
          periodo,
          ministerio_o_fondo: '',
          monto_asignado: monto,
          monto_ejecutado: 0,
          created_at: new Date().toISOString(),
        });
      }
    }
    writeStorage(STORAGE_KEYS.presupuestos, seededBudgets);
  }

  return seeded;
}

function createSimAsiento(
  ongId: string,
  params: {
    fecha: string;
    descripcion: string;
    tipo: AsientoContable['tipo'];
    origen_id: string;
    asiento_reversa_id?: string | null;
    creado_por?: string | null;
    lineas: Array<{ cuenta: PlanCuentaEkklesia; descripcion: string; debe: number; haber: number }>;
  },
): AsientoContable {
  const asientos = readStorage<AsientoContable[]>(STORAGE_KEYS.asientos, []);
  const nextNum = asientos.reduce((max, a) => Math.max(max, a.numero_asiento), 0) + 1;
  const asientoId = makeId('asi');
  const now = new Date().toISOString();

  const lineas: AsientoLinea[] = params.lineas.map((l) => ({
    id: makeId('lin'),
    asiento_id: asientoId,
    ong_id: ongId,
    cuenta_id: l.cuenta.id,
    descripcion: l.descripcion,
    debe: roundCurrency(l.debe),
    haber: roundCurrency(l.haber),
    created_at: now,
    cuenta_codigo: l.cuenta.codigo,
    cuenta_nombre: l.cuenta.nombre,
  }));

  const asiento: AsientoContable = {
    id: asientoId,
    ong_id: ongId,
    numero_asiento: nextNum,
    fecha: params.fecha,
    descripcion: params.descripcion,
    tipo: params.tipo,
    origen_tipo: 'gasto_ekklesia',
    origen_id: params.origen_id,
    asiento_reversa_id: params.asiento_reversa_id ?? null,
    estado: 'contabilizado',
    creado_por: params.creado_por ?? null,
    created_at: now,
    lineas,
  };

  writeStorage(STORAGE_KEYS.asientos, [asiento, ...asientos]);
  return asiento;
}

function nextSimGastoCodigo(gastos: GastoEkklesia[], fechaGasto: string): string {
  const year = fechaGasto.slice(0, 4);
  const seq = gastos.length + 1;
  return `GAS-${year}-${String(seq).padStart(4, '0')}`;
}

export const ekklesiaExpensesApi = {
  async seedPlanCuentas(ongId?: string): Promise<number> {
    if (supabaseConfig.isSimulationMode) {
      return ensureSimSeeded(ongId || DEFAULT_SIM_ONG).length;
    }
    if (!ongId) throw new Error('Organización no identificada.');
    const { data, error } = await supabase.rpc('seed_plan_cuentas_ekklesia', {
      p_ong_id: ongId,
    });
    if (error) throw new Error(error.message || 'No se pudo inicializar el plan de cuentas.');
    return typeof data === 'number' ? data : Number(data ?? 0);
  },

  async getPlanCuentas(ongId?: string): Promise<PlanCuentaEkklesia[]> {
    if (supabaseConfig.isSimulationMode) {
      return ensureSimSeeded(ongId || DEFAULT_SIM_ONG).sort((a, b) =>
        a.codigo.localeCompare(b.codigo),
      );
    }
    const { data, error } = await supabase
      .from('plan_cuentas_ekklesia')
      .select('*')
      .order('codigo', { ascending: true });
    if (error) throw new Error(error.message || 'Error al cargar el plan de cuentas.');
    const rows = (data ?? []) as PlanCuentaEkklesia[];
    if (rows.length === 0 && ongId) {
      await this.seedPlanCuentas(ongId);
      const retry = await supabase
        .from('plan_cuentas_ekklesia')
        .select('*')
        .order('codigo', { ascending: true });
      if (retry.error) throw new Error(retry.error.message);
      return (retry.data ?? []) as PlanCuentaEkklesia[];
    }
    return rows;
  },

  async upsertPlanCuenta(ongId: string, cmd: UpsertPlanCuentaCommand): Promise<PlanCuentaEkklesia> {
    if (supabaseConfig.isSimulationMode) {
      const cuentas = ensureSimSeeded(ongId);
      const duplicate = cuentas.find((c) => c.codigo === cmd.codigo.trim() && c.id !== cmd.id);
      if (duplicate) throw new Error(`Ya existe una cuenta con el código ${cmd.codigo}.`);
      const now = new Date().toISOString();
      if (cmd.id) {
        const updated = cuentas.map((c) =>
          c.id === cmd.id
            ? {
                ...c,
                codigo: cmd.codigo.trim(),
                nombre: cmd.nombre.trim(),
                tipo: cmd.tipo,
                naturaleza: cmd.naturaleza,
                nivel: cmd.nivel,
                cuenta_padre_id: cmd.cuenta_padre_id,
                es_imputable: cmd.es_imputable,
                es_presupuestable: cmd.es_presupuestable,
                activa: cmd.activa,
                cuenta_receptora_id: cmd.cuenta_receptora_id ?? c.cuenta_receptora_id,
                updated_at: now,
              }
            : c,
        );
        writeStorage(STORAGE_KEYS.cuentas, updated);
        const found = updated.find((c) => c.id === cmd.id);
        if (!found) throw new Error('Cuenta no encontrada.');
        return found;
      }
      const created: PlanCuentaEkklesia = {
        id: makeId('cta'),
        ong_id: ongId,
        codigo: cmd.codigo.trim(),
        nombre: cmd.nombre.trim(),
        tipo: cmd.tipo,
        naturaleza: cmd.naturaleza,
        nivel: cmd.nivel,
        cuenta_padre_id: cmd.cuenta_padre_id,
        es_imputable: cmd.es_imputable,
        es_presupuestable: cmd.es_presupuestable,
        activa: cmd.activa,
        cuenta_receptora_id: cmd.cuenta_receptora_id ?? null,
        created_at: now,
        updated_at: now,
      };
      writeStorage(STORAGE_KEYS.cuentas, [...cuentas, created]);
      return created;
    }

    const payload = {
      ong_id: ongId,
      codigo: cmd.codigo.trim(),
      nombre: cmd.nombre.trim(),
      tipo: cmd.tipo,
      naturaleza: cmd.naturaleza,
      nivel: cmd.nivel,
      cuenta_padre_id: cmd.cuenta_padre_id,
      es_imputable: cmd.es_imputable,
      es_presupuestable: cmd.es_presupuestable,
      activa: cmd.activa,
      cuenta_receptora_id: cmd.cuenta_receptora_id ?? null,
    };

    if (cmd.id) {
      const { data, error } = await supabase
        .from('plan_cuentas_ekklesia')
        .update(payload)
        .eq('id', cmd.id)
        .select()
        .single();
      if (error) throw new Error(error.message || 'No se pudo actualizar la cuenta.');
      return data as PlanCuentaEkklesia;
    }

    const { data, error } = await supabase
      .from('plan_cuentas_ekklesia')
      .insert(payload)
      .select()
      .single();
    if (error) throw new Error(error.message || 'No se pudo crear la cuenta.');
    return data as PlanCuentaEkklesia;
  },

  async getPresupuestos(ongId?: string): Promise<PresupuestoEkklesia[]> {
    if (supabaseConfig.isSimulationMode) {
      ensureSimSeeded(ongId || DEFAULT_SIM_ONG);
      return readStorage<PresupuestoEkklesia[]>(STORAGE_KEYS.presupuestos, []);
    }
    const { data, error } = await supabase
      .from('presupuestos_ekklesia')
      .select('*')
      .order('periodo', { ascending: false });
    if (error) throw new Error(error.message || 'Error al cargar presupuestos.');
    return (data ?? []).map((row) => ({
      ...(row as PresupuestoEkklesia),
      monto_asignado: Number((row as PresupuestoEkklesia).monto_asignado),
      monto_ejecutado: Number((row as PresupuestoEkklesia).monto_ejecutado),
    }));
  },

  async upsertPresupuesto(
    ongId: string,
    cmd: UpsertPresupuestoEkklesiaCommand,
  ): Promise<PresupuestoEkklesia> {
    if (supabaseConfig.isSimulationMode) {
      const list = readStorage<PresupuestoEkklesia[]>(STORAGE_KEYS.presupuestos, []);
      const now = new Date().toISOString();
      const minNorm = cmd.ministerio_o_fondo.trim();
      const existing = list.find(
        (p) =>
          (cmd.id && p.id === cmd.id) ||
          (p.cuenta_gasto_id === cmd.cuenta_gasto_id &&
            p.periodo === cmd.periodo &&
            p.ministerio_o_fondo === minNorm),
      );
      if (existing) {
        const updated = list.map((p) =>
          p.id === existing.id
            ? {
                ...p,
                tipo_periodo: cmd.tipo_periodo,
                periodo: cmd.periodo,
                ministerio_o_fondo: minNorm,
                monto_asignado: roundCurrency(cmd.monto_asignado),
                updated_at: now,
              }
            : p,
        );
        writeStorage(STORAGE_KEYS.presupuestos, updated);
        return updated.find((p) => p.id === existing.id) as PresupuestoEkklesia;
      }
      const created: PresupuestoEkklesia = {
        id: makeId('pres'),
        ong_id: ongId,
        cuenta_gasto_id: cmd.cuenta_gasto_id,
        tipo_periodo: cmd.tipo_periodo,
        periodo: cmd.periodo,
        ministerio_o_fondo: minNorm,
        monto_asignado: roundCurrency(cmd.monto_asignado),
        monto_ejecutado: 0,
        created_at: now,
        updated_at: now,
      };
      writeStorage(STORAGE_KEYS.presupuestos, [created, ...list]);
      return created;
    }

    const payload = {
      ong_id: ongId,
      cuenta_gasto_id: cmd.cuenta_gasto_id,
      tipo_periodo: cmd.tipo_periodo,
      periodo: cmd.periodo,
      ministerio_o_fondo: cmd.ministerio_o_fondo.trim(),
      monto_asignado: roundCurrency(cmd.monto_asignado),
    };

    if (cmd.id) {
      const { data, error } = await supabase
        .from('presupuestos_ekklesia')
        .update(payload)
        .eq('id', cmd.id)
        .select()
        .single();
      if (error) throw new Error(error.message || 'No se pudo actualizar el presupuesto.');
      return data as PresupuestoEkklesia;
    }

    const { data, error } = await supabase
      .from('presupuestos_ekklesia')
      .upsert(payload, {
        onConflict: 'ong_id,cuenta_gasto_id,periodo,ministerio_o_fondo',
      })
      .select()
      .single();
    if (error) throw new Error(error.message || 'No se pudo guardar el presupuesto.');
    return data as PresupuestoEkklesia;
  },

  async getAsientos(ongId?: string): Promise<AsientoContable[]> {
    if (supabaseConfig.isSimulationMode) {
      ensureSimSeeded(ongId || DEFAULT_SIM_ONG);
      return readStorage<AsientoContable[]>(STORAGE_KEYS.asientos, []);
    }
    const { data: asientosData, error: asientosError } = await supabase
      .from('asientos_contables')
      .select('*')
      .order('numero_asiento', { ascending: false });
    if (asientosError) throw new Error(asientosError.message || 'Error al cargar libro diario.');

    const asientos = (asientosData ?? []) as AsientoContable[];
    if (asientos.length === 0) return [];

    const [lineasRes, cuentas] = await Promise.all([
      supabase
        .from('asientos_lineas')
        .select('*')
        .in(
          'asiento_id',
          asientos.map((a) => a.id),
        ),
      this.getPlanCuentas(ongId),
    ]);
    if (lineasRes.error) throw new Error(lineasRes.error.message);

    const cuentaMap = new Map(cuentas.map((c) => [c.id, c]));
    const lineasByAsiento = new Map<string, AsientoLinea[]>();
    for (const raw of (lineasRes.data ?? []) as AsientoLinea[]) {
      const cta = cuentaMap.get(raw.cuenta_id);
      const enriched: AsientoLinea = {
        ...raw,
        debe: Number(raw.debe),
        haber: Number(raw.haber),
        cuenta_codigo: cta?.codigo,
        cuenta_nombre: cta?.nombre,
      };
      const list = lineasByAsiento.get(raw.asiento_id) ?? [];
      list.push(enriched);
      lineasByAsiento.set(raw.asiento_id, list);
    }

    return asientos.map((a) => ({
      ...a,
      lineas: lineasByAsiento.get(a.id) ?? [],
    }));
  },

  async getGastos(ongId?: string): Promise<GastoEkklesia[]> {
    if (supabaseConfig.isSimulationMode) {
      ensureSimSeeded(ongId || DEFAULT_SIM_ONG);
      return readStorage<GastoEkklesia[]>(STORAGE_KEYS.gastos, []);
    }
    const data = await getAuthenticated<GastoEkklesia[]>(
      '/api/expenses/ekklesia',
      'No se pudieron cargar los gastos.',
      ongId,
    );
    return data.map((g) => ({
      ...g,
      monto_original: Number(g.monto_original),
      monto_usd: Number(g.monto_usd),
      tasa_bcv: g.tasa_bcv !== null ? Number(g.tasa_bcv) : null,
    }));
  },

  async getLatestBcvRate(): Promise<number | null> {
    if (supabaseConfig.isSimulationMode) {
      return 52.5;
    }
    try {
      const { data, error } = await supabase
        .from('tasas_bcv')
        .select('tasa')
        .order('fecha', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error || !data) {
        if (error) console.warn('No se pudo consultar la tasa BCV:', error.message);
        return null;
      }
      const num = Number((data as { tasa?: number | string }).tasa);
      return Number.isFinite(num) && num > 0 ? num : null;
    } catch (err) {
      console.warn('No se pudo consultar la tasa BCV:', err);
      return null;
    }
  },

  async registerExpense(
    cmd: RegisterEkklesiaExpenseCommand,
    actor?: EkklesiaActorContext,
  ): Promise<RegisterExpenseResponse> {
    if (!supabaseConfig.isSimulationMode) {
      return postAuthenticated<RegisterExpenseResponse>(
        '/api/expenses/ekklesia',
        cmd,
        'No se pudo registrar el gasto.',
        actor?.ongId,
      );
    }

    const ongId = actor?.ongId || DEFAULT_SIM_ONG;
    const holder = { roles: actor?.roles?.length ? actor.roles : ['tesorero'] };
    const userId = actor?.userId || 'sim-user';
    const cuentas = ensureSimSeeded(ongId);
    const cuentaGasto = cuentas.find((c) => c.id === cmd.cuenta_gasto_id && c.activa);
    const cuentaContra = cuentas.find((c) => c.id === cmd.cuenta_contrapartida_id && c.activa);

    if (!cuentaGasto || cuentaGasto.tipo !== 'gasto' || !cuentaGasto.es_imputable) {
      throw new Error('La cuenta de gasto seleccionada no es válida.');
    }
    if (!cuentaContra || !cuentaContra.es_imputable) {
      throw new Error('La cuenta contrapartida seleccionada no es válida.');
    }
    if (cmd.modalidad_pago === 'contado' && !cuentaContra.codigo.startsWith('1.1.')) {
      throw new Error('Para gastos de contado, la contrapartida debe ser Caja/Banco (1.1.x).');
    }
    if (cmd.modalidad_pago === 'por_pagar' && !cuentaContra.codigo.startsWith('2.1.')) {
      throw new Error('Para gastos por pagar, la contrapartida debe ser Pasivo Corriente (2.1.x).');
    }

    const montoUsd = computeAmountUsd(cmd.moneda_original, cmd.monto_original, cmd.tasa_bcv);
    if (montoUsd <= 0) {
      throw new Error('El monto equivalente en USD debe ser mayor a cero.');
    }

    const gastos = readStorage<GastoEkklesia[]>(STORAGE_KEYS.gastos, []);
    const gastoId = makeId('gas');
    const codigo = nextSimGastoCodigo(gastos, cmd.fecha_gasto);
    const now = new Date().toISOString();

    if (isMinistryLeaderOnly(holder)) {
      const gasto: GastoEkklesia = {
        id: gastoId,
        ong_id: ongId,
        codigo,
        fecha_gasto: cmd.fecha_gasto,
        descripcion: cmd.descripcion.trim(),
        proveedor: cmd.proveedor,
        ministerio_o_fondo: cmd.ministerio_o_fondo.trim(),
        cuenta_gasto_id: cmd.cuenta_gasto_id,
        cuenta_contrapartida_id: cmd.cuenta_contrapartida_id,
        modalidad_pago: cmd.modalidad_pago,
        moneda_original: cmd.moneda_original,
        monto_original: cmd.monto_original,
        tasa_bcv: cmd.tasa_bcv,
        monto_usd: montoUsd,
        referencia_pago: cmd.referencia_pago,
        comprobante_url: cmd.comprobante_url,
        estado: 'pendiente_aprobacion',
        en_sobregiro: false,
        justificacion_sobregiro: null,
        presupuesto_id: null,
        asiento_gasto_id: null,
        asiento_pago_id: null,
        registrado_por: userId,
        aprobado_por: null,
        aprobado_at: null,
        motivo_rechazo: null,
        anulado_por: null,
        anulado_at: null,
        motivo_anulacion: null,
        created_at: now,
        updated_at: now,
      };
      writeStorage(STORAGE_KEYS.gastos, [gasto, ...gastos]);
      return { gasto, asiento: null };
    }

    if (!hasAnyRole(holder, EKKLESIA_EXPENSE_MANAGE_ROLES)) {
      throw new Error('No autorizado para registrar gastos.');
    }

    const presupuestos = readStorage<PresupuestoEkklesia[]>(STORAGE_KEYS.presupuestos, []);
    const matchedBudget = findMatchingBudget(
      presupuestos,
      cmd.cuenta_gasto_id,
      cmd.fecha_gasto,
      cmd.ministerio_o_fondo,
    );
    const impact = calculateBudgetImpact(matchedBudget, montoUsd);

    if (impact.enSobregiro && (!cmd.autorizar_sobregiro || !cmd.justificacion_sobregiro?.trim())) {
      throw new Error(
        'Sobregiro presupuestario detectado. Requiere autorización explícita y justificación obligatoria.',
      );
    }

    if (matchedBudget) {
      const updatedBudgets = presupuestos.map((p) =>
        p.id === matchedBudget.id
          ? { ...p, monto_ejecutado: roundCurrency(p.monto_ejecutado + montoUsd), updated_at: now }
          : p,
      );
      writeStorage(STORAGE_KEYS.presupuestos, updatedBudgets);
    }

    const asiento = createSimAsiento(ongId, {
      fecha: cmd.fecha_gasto,
      descripcion: `${codigo} — ${cmd.descripcion.trim()}`,
      tipo: 'gasto',
      origen_id: gastoId,
      creado_por: userId,
      lineas: [
        { cuenta: cuentaGasto, descripcion: cmd.descripcion.trim(), debe: montoUsd, haber: 0 },
        { cuenta: cuentaContra, descripcion: cmd.descripcion.trim(), debe: 0, haber: montoUsd },
      ],
    });

    const gasto: GastoEkklesia = {
      id: gastoId,
      ong_id: ongId,
      codigo,
      fecha_gasto: cmd.fecha_gasto,
      descripcion: cmd.descripcion.trim(),
      proveedor: cmd.proveedor,
      ministerio_o_fondo: cmd.ministerio_o_fondo.trim(),
      cuenta_gasto_id: cmd.cuenta_gasto_id,
      cuenta_contrapartida_id: cmd.cuenta_contrapartida_id,
      modalidad_pago: cmd.modalidad_pago,
      moneda_original: cmd.moneda_original,
      monto_original: cmd.monto_original,
      tasa_bcv: cmd.tasa_bcv,
      monto_usd: montoUsd,
      referencia_pago: cmd.referencia_pago,
      comprobante_url: cmd.comprobante_url,
      estado: cmd.modalidad_pago === 'contado' ? 'contabilizado' : 'pendiente_pago',
      en_sobregiro: impact.enSobregiro,
      justificacion_sobregiro: impact.enSobregiro ? cmd.justificacion_sobregiro : null,
      presupuesto_id: matchedBudget?.id ?? null,
      asiento_gasto_id: asiento.id,
      asiento_pago_id: null,
      registrado_por: userId,
      aprobado_por: userId,
      aprobado_at: now,
      motivo_rechazo: null,
      anulado_por: null,
      anulado_at: null,
      motivo_anulacion: null,
      created_at: now,
      updated_at: now,
    };

    writeStorage(STORAGE_KEYS.gastos, [gasto, ...gastos]);
    return { gasto, asiento };
  },

  async approveExpense(
    gastoId: string,
    cmd: ApproveEkklesiaExpenseCommand,
    actor?: EkklesiaActorContext,
  ): Promise<RegisterExpenseResponse> {
    if (!supabaseConfig.isSimulationMode) {
      return postAuthenticated<RegisterExpenseResponse>(
        `/api/expenses/ekklesia/${gastoId}/approve`,
        cmd,
        'No se pudo aprobar el gasto.',
        actor?.ongId,
      );
    }

    const ongId = actor?.ongId || DEFAULT_SIM_ONG;
    const userId = actor?.userId || 'sim-user';
    const cuentas = ensureSimSeeded(ongId);
    const gastos = readStorage<GastoEkklesia[]>(STORAGE_KEYS.gastos, []);
    const target = gastos.find((g) => g.id === gastoId);
    if (!target || target.estado !== 'pendiente_aprobacion') {
      throw new Error('Solo se pueden aprobar gastos en estado pendiente_aprobacion.');
    }

    const cuentaGasto = cuentas.find((c) => c.id === target.cuenta_gasto_id);
    const cuentaContra = cuentas.find((c) => c.id === target.cuenta_contrapartida_id);
    if (!cuentaGasto || !cuentaContra) throw new Error('Cuentas contables no encontradas.');

    const presupuestos = readStorage<PresupuestoEkklesia[]>(STORAGE_KEYS.presupuestos, []);
    const matchedBudget = findMatchingBudget(
      presupuestos,
      target.cuenta_gasto_id,
      target.fecha_gasto,
      target.ministerio_o_fondo,
    );
    const impact = calculateBudgetImpact(matchedBudget, target.monto_usd);

    if (impact.enSobregiro && (!cmd.autorizar_sobregiro || !cmd.justificacion_sobregiro?.trim())) {
      throw new Error(
        'Sobregiro presupuestario detectado. Requiere autorización explícita y justificación obligatoria.',
      );
    }

    const now = new Date().toISOString();
    if (matchedBudget) {
      writeStorage(
        STORAGE_KEYS.presupuestos,
        presupuestos.map((p) =>
          p.id === matchedBudget.id
            ? {
                ...p,
                monto_ejecutado: roundCurrency(p.monto_ejecutado + target.monto_usd),
                updated_at: now,
              }
            : p,
        ),
      );
    }

    const asiento = createSimAsiento(ongId, {
      fecha: target.fecha_gasto,
      descripcion: `${target.codigo ?? 'GAS'} — ${target.descripcion}`,
      tipo: 'gasto',
      origen_id: target.id,
      creado_por: userId,
      lineas: [
        { cuenta: cuentaGasto, descripcion: target.descripcion, debe: target.monto_usd, haber: 0 },
        { cuenta: cuentaContra, descripcion: target.descripcion, debe: 0, haber: target.monto_usd },
      ],
    });

    const updatedGasto: GastoEkklesia = {
      ...target,
      estado: target.modalidad_pago === 'contado' ? 'contabilizado' : 'pendiente_pago',
      en_sobregiro: impact.enSobregiro,
      justificacion_sobregiro: impact.enSobregiro ? cmd.justificacion_sobregiro : null,
      presupuesto_id: matchedBudget?.id ?? null,
      asiento_gasto_id: asiento.id,
      aprobado_por: userId,
      aprobado_at: now,
      updated_at: now,
    };

    writeStorage(
      STORAGE_KEYS.gastos,
      gastos.map((g) => (g.id === gastoId ? updatedGasto : g)),
    );
    return { gasto: updatedGasto, asiento };
  },

  async rejectExpense(
    gastoId: string,
    cmd: RejectEkklesiaExpenseCommand,
    actor?: EkklesiaActorContext,
  ): Promise<{ gasto: GastoEkklesia }> {
    if (!supabaseConfig.isSimulationMode) {
      return postAuthenticated<{ gasto: GastoEkklesia }>(
        `/api/expenses/ekklesia/${gastoId}/reject`,
        cmd,
        'No se pudo rechazar el gasto.',
        actor?.ongId,
      );
    }

    if (!cmd.motivo.trim()) throw new Error('Debe indicar un motivo de rechazo.');
    const gastos = readStorage<GastoEkklesia[]>(STORAGE_KEYS.gastos, []);
    const target = gastos.find((g) => g.id === gastoId);
    if (!target || target.estado !== 'pendiente_aprobacion') {
      throw new Error('Solo se pueden rechazar gastos en estado pendiente_aprobacion.');
    }

    const now = new Date().toISOString();
    const updatedGasto: GastoEkklesia = {
      ...target,
      estado: 'rechazado',
      motivo_rechazo: cmd.motivo.trim(),
      aprobado_por: actor?.userId || 'sim-user',
      aprobado_at: now,
      updated_at: now,
    };
    writeStorage(
      STORAGE_KEYS.gastos,
      gastos.map((g) => (g.id === gastoId ? updatedGasto : g)),
    );
    return { gasto: updatedGasto };
  },

  async payExpense(
    gastoId: string,
    cmd: PayEkklesiaExpenseCommand,
    actor?: EkklesiaActorContext,
  ): Promise<PayExpenseResponse> {
    if (!supabaseConfig.isSimulationMode) {
      return postAuthenticated<PayExpenseResponse>(
        `/api/expenses/ekklesia/${gastoId}/pay`,
        cmd,
        'No se pudo registrar el pago del gasto.',
        actor?.ongId,
      );
    }

    const ongId = actor?.ongId || DEFAULT_SIM_ONG;
    const cuentas = ensureSimSeeded(ongId);
    const gastos = readStorage<GastoEkklesia[]>(STORAGE_KEYS.gastos, []);
    const target = gastos.find((g) => g.id === gastoId);
    if (!target || target.modalidad_pago !== 'por_pagar' || target.estado !== 'pendiente_pago') {
      throw new Error('El gasto debe ser por pagar y encontrarse en estado pendiente_pago.');
    }

    const cuentaPasivo = cuentas.find((c) => c.id === target.cuenta_contrapartida_id);
    const cuentaBanco = cuentas.find(
      (c) => c.id === cmd.cuenta_banco_id && c.codigo.startsWith('1.1.'),
    );
    const cuentaGain = cuentas.find((c) => c.codigo === '4.1.07');
    const cuentaLoss = cuentas.find((c) => c.codigo === '5.5.05');

    if (!cuentaPasivo || !cuentaBanco) {
      throw new Error('Cuentas de pasivo o banco inválidas para liquidar el pago.');
    }

    const montoUsdPago =
      target.moneda_original === 'VES'
        ? computeAmountUsd('VES', target.monto_original, cmd.tasa_bcv_pago ?? target.tasa_bcv)
        : target.monto_usd;

    const preview = buildExpenseJournalPreview({
      kind: 'pago_cxp',
      descripcion: target.descripcion,
      montoUsdOriginal: target.monto_usd,
      montoUsdPago,
      cuentaPasivo,
      cuentaBanco,
      cuentaGananciaFx: cuentaGain,
      cuentaPerdidaFx: cuentaLoss,
    });

    if (!preview.estaCuadrado) {
      throw new Error('El asiento de pago no cuadra.');
    }

    const byCode = new Map(cuentas.map((c) => [c.codigo, c]));
    const asientoPago = createSimAsiento(ongId, {
      fecha: cmd.fecha_pago,
      descripcion: `Pago CxP ${target.codigo ?? ''} — ${target.descripcion}`,
      tipo: 'pago_cxp',
      origen_id: target.id,
      creado_por: actor?.userId || 'sim-user',
      lineas: preview.lineas.map((l) => {
        const cuenta = byCode.get(l.cuenta_codigo);
        if (!cuenta) throw new Error(`Cuenta ${l.cuenta_codigo} no encontrada.`);
        return { cuenta, descripcion: l.descripcion, debe: l.debe, haber: l.haber };
      }),
    });

    const now = new Date().toISOString();
    const updatedGasto: GastoEkklesia = {
      ...target,
      estado: 'pagado',
      asiento_pago_id: asientoPago.id,
      referencia_pago: cmd.referencia_pago ?? target.referencia_pago,
      updated_at: now,
    };

    writeStorage(
      STORAGE_KEYS.gastos,
      gastos.map((g) => (g.id === gastoId ? updatedGasto : g)),
    );

    return {
      gasto: updatedGasto,
      asiento_pago: asientoPago,
      monto_usd_pago: montoUsdPago,
      diferencial_cambiario_usd: preview.diferencialCambiarioUsd ?? 0,
    };
  },

  async voidExpense(
    gastoId: string,
    cmd: VoidEkklesiaExpenseCommand,
    actor?: EkklesiaActorContext,
  ): Promise<VoidExpenseResponse> {
    if (!supabaseConfig.isSimulationMode) {
      return postAuthenticated<VoidExpenseResponse>(
        `/api/expenses/ekklesia/${gastoId}/void`,
        cmd,
        'No se pudo anular el gasto.',
        actor?.ongId,
      );
    }

    if (!cmd.motivo.trim()) throw new Error('Debe indicar un motivo de anulación.');

    const ongId = actor?.ongId || DEFAULT_SIM_ONG;
    const cuentas = ensureSimSeeded(ongId);
    const cuentaById = new Map(cuentas.map((c) => [c.id, c]));
    const gastos = readStorage<GastoEkklesia[]>(STORAGE_KEYS.gastos, []);
    const target = gastos.find((g) => g.id === gastoId);

    if (!target || !['contabilizado', 'pendiente_pago', 'pagado'].includes(target.estado)) {
      throw new Error('Solo se pueden anular gastos contabilizados, pendientes de pago o pagados.');
    }

    const reverseAsientoById = (asientoId: string | null): string | null => {
      if (!asientoId) return null;
      const asientos = readStorage<AsientoContable[]>(STORAGE_KEYS.asientos, []);
      const orig = asientos.find((a) => a.id === asientoId);
      if (!orig || orig.estado !== 'contabilizado') return null;

      const rev = createSimAsiento(ongId, {
        fecha: new Date().toISOString().slice(0, 10),
        descripcion: `Reversa de asiento #${orig.numero_asiento}: ${cmd.motivo.trim()}`,
        tipo: 'reversa',
        origen_id: target.id,
        asiento_reversa_id: orig.id,
        creado_por: actor?.userId || 'sim-user',
        lineas: (orig.lineas ?? []).map((l) => {
          const cuenta = cuentaById.get(l.cuenta_id);
          if (!cuenta) throw new Error('Cuenta de asiento original no encontrada.');
          return {
            cuenta,
            descripcion: `Reversa: ${l.descripcion ?? orig.descripcion}`,
            debe: l.haber,
            haber: l.debe,
          };
        }),
      });

      const refreshed = readStorage<AsientoContable[]>(STORAGE_KEYS.asientos, []);
      writeStorage(
        STORAGE_KEYS.asientos,
        refreshed.map((a) => (a.id === orig.id ? { ...a, estado: 'anulado' as const } : a)),
      );
      return rev.id;
    };

    const revPagoId = reverseAsientoById(target.asiento_pago_id);
    const revGastoId = reverseAsientoById(target.asiento_gasto_id);

    const now = new Date().toISOString();
    if (target.presupuesto_id) {
      const presupuestos = readStorage<PresupuestoEkklesia[]>(STORAGE_KEYS.presupuestos, []);
      writeStorage(
        STORAGE_KEYS.presupuestos,
        presupuestos.map((p) =>
          p.id === target.presupuesto_id
            ? {
                ...p,
                monto_ejecutado: Math.max(0, roundCurrency(p.monto_ejecutado - target.monto_usd)),
                updated_at: now,
              }
            : p,
        ),
      );
    }

    const updatedGasto: GastoEkklesia = {
      ...target,
      estado: 'anulado',
      motivo_anulacion: cmd.motivo.trim(),
      anulado_por: actor?.userId || 'sim-user',
      anulado_at: now,
      updated_at: now,
    };

    writeStorage(
      STORAGE_KEYS.gastos,
      gastos.map((g) => (g.id === gastoId ? updatedGasto : g)),
    );

    return {
      gasto: updatedGasto,
      asiento_reversa_gasto_id: revGastoId,
      asiento_reversa_pago_id: revPagoId,
    };
  },
};
