/**
 * Agregaciones puras para los gráficos de tendencia del módulo de Ingresos (MATEO Ekklesia).
 *
 * Regla de arquitectura (ARCHITECTURE.md, "Utility Purity"): los archivos de `src/utils/`
 * no pueden importar servicios, contextos, componentes ni features. Por eso este módulo no
 * tiene imports y su entrada es estructural: cualquier objeto con estos campos sirve, sin
 * acoplarse al tipo `Donation` de `src/services/api.ts`.
 */

export interface TrendDonationInput {
  fecha: string | null | undefined;
  monto_usd?: number | null;
  monto?: number | null;
  categoria_aporte?: string | null;
  cuenta_receptora_id?: string | null;
}

export interface MonthlyTrendPoint {
  /** Clave ordenable con formato `YYYY-MM`. */
  key: string;
  /** Etiqueta legible, por ejemplo `nov 2026`. */
  label: string;
  totalUsd: number;
  count: number;
}

export interface IncomeExpenseMonthlyPoint {
  /** Clave ordenable con formato `YYYY-MM` o `YYYY-MM-DD`. */
  key: string;
  /** Etiqueta legible, por ejemplo `nov 2026` o `23 dic`. */
  label: string;
  ingresosUsd: number;
  gastosUsd: number;
}

export interface DailyTrendOptions {
  /** Cantidad de días a devolver, terminando en la fecha de referencia. Por defecto 30. */
  days?: number;
  /** Fecha de referencia para cerrar la serie. Por defecto, hoy. */
  referenceDate?: Date;
}

export interface BreakdownPoint {
  key: string;
  label: string;
  totalUsd: number;
  count: number;
  /** Porcentaje sobre el total agregado, redondeado a un decimal. */
  percentage: number;
}

export interface MonthlyTrendOptions {
  /** Cantidad de meses a devolver, contando el mes de referencia. Por defecto 6. */
  months?: number;
  /** Fecha de referencia para cerrar la serie. Por defecto, hoy. */
  referenceDate?: Date;
  /**
   * Si el mes en curso todavía no tiene aportes, se omite para no dibujar una caída a cero
   * que en realidad solo significa "el mes acaba de empezar". Por defecto `false`.
   */
  includeEmptyCurrentMonth?: boolean;
}

/** Clave usada para agrupar aportes sin categoría o con categoría vacía. */
export const SIN_CATEGORIA_KEY = 'sin_categoria';
/** Clave usada para agrupar aportes sin cuenta receptora asignada. */
export const SIN_CUENTA_KEY = 'sin_cuenta';

const MONTHS_ES = [
  'ene',
  'feb',
  'mar',
  'abr',
  'may',
  'jun',
  'jul',
  'ago',
  'sep',
  'oct',
  'nov',
  'dic',
] as const;

const CATEGORY_LABELS: Record<string, string> = {
  diezmo: 'Diezmo',
  ofrenda: 'Ofrenda',
  primicia: 'Primicia',
  misiones: 'Misiones',
  pro_templo: 'Pro-Templo',
  otro: 'Otro',
};

const DEFAULT_MONTHS = 6;
const MAX_MONTHS = 24;
const DEFAULT_DAYS = 30;
const MAX_DAYS = 90;

/**
 * Monto en USD de un aporte. Misma precedencia que usa el resto del módulo:
 * `monto_usd` primero, luego `monto` como respaldo.
 */
export function donationAmountUsd(donation: TrendDonationInput): number {
  const raw = donation.monto_usd ?? donation.monto ?? 0;
  const value = typeof raw === 'number' ? raw : Number(raw);
  return Number.isFinite(value) ? value : 0;
}

/**
 * Extrae la clave `YYYY-MM` de una fecha sin construir un `Date`.
 * Se parsea el texto a propósito: `new Date('2026-11-01')` se interpreta en UTC y en
 * zonas horarias negativas (Venezuela es UTC-4) puede retroceder al mes anterior.
 */
export function monthKeyOf(fecha: string | null | undefined): string | null {
  if (typeof fecha !== 'string') return null;
  const match = /^(\d{4})-(\d{1,2})/.exec(fecha.trim());
  if (!match) return null;
  const month = Number(match[2]);
  if (!Number.isInteger(month) || month < 1 || month > 12) return null;
  return `${match[1]}-${String(month).padStart(2, '0')}`;
}

/** Convierte `2026-11` en `nov 2026`. Devuelve la clave original si no es válida. */
export function monthLabelOf(key: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(key);
  if (!match) return key;
  const monthIndex = Number(match[2]) - 1;
  const name = MONTHS_ES[monthIndex];
  return name ? `${name} ${match[1]}` : key;
}

/**
 * Extrae la clave `YYYY-MM-DD` de una fecha sin construir un `Date` sobre el texto,
 * evitando desplazamientos de día por zona horaria.
 */
export function dayKeyOf(fecha: string | null | undefined): string | null {
  if (typeof fecha !== 'string') return null;
  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(fecha.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!Number.isInteger(month) || month < 1 || month > 12) return null;
  if (!Number.isInteger(day) || day < 1 || day > 31) return null;
  const check = new Date(year, month - 1, day);
  if (check.getFullYear() !== year || check.getMonth() !== month - 1 || check.getDate() !== day) {
    return null;
  }
  return `${match[1]}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** Convierte `2026-12-23` en `23 dic`. Devuelve la clave original si no es válida. */
export function dayLabelOf(key: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!match) return key;
  const monthIndex = Number(match[2]) - 1;
  const day = Number(match[3]);
  const name = MONTHS_ES[monthIndex];
  return name ? `${day} ${name}` : key;
}

function dayKeyFromDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function monthKeyFromIndex(year: number, monthIndex: number): string {
  return `${year}-${String(monthIndex + 1).padStart(2, '0')}`;
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function monthKeyFromAbsolute(absolute: number): string {
  const year = Math.floor(absolute / 12);
  const monthIndex = ((absolute % 12) + 12) % 12;
  return monthKeyFromIndex(year, monthIndex);
}

/**
 * Serie mensual de aportes en USD, del mes más antiguo al más reciente.
 *
 * Los meses sin aportes se incluyen en cero para que la tendencia no mienta saltándose
 * huecos. La excepción es el mes en curso: si todavía no tiene aportes se omite, porque un
 * día 1 de mes dibujaría una caída vertical a cero que no es una caída real de ingresos.
 */
export function buildMonthlyTrend(
  donations: readonly TrendDonationInput[],
  options: MonthlyTrendOptions = {},
): MonthlyTrendPoint[] {
  const requested = options.months ?? DEFAULT_MONTHS;
  const months = Math.min(Math.max(Math.trunc(requested) || DEFAULT_MONTHS, 1), MAX_MONTHS);
  const reference = options.referenceDate ?? new Date();
  const includeEmptyCurrentMonth = options.includeEmptyCurrentMonth ?? false;

  const monthKeysWithData = new Set<string>();
  for (const donation of donations) {
    const key = monthKeyOf(donation.fecha);
    if (key) monthKeysWithData.add(key);
  }

  let endAbsolute = reference.getFullYear() * 12 + reference.getMonth();
  const currentMonthKey = monthKeyFromAbsolute(endAbsolute);
  if (!includeEmptyCurrentMonth && !monthKeysWithData.has(currentMonthKey)) {
    endAbsolute -= 1;
  }

  const buckets = new Map<string, { totalUsd: number; count: number }>();
  const series: MonthlyTrendPoint[] = [];

  for (let offset = months - 1; offset >= 0; offset -= 1) {
    const key = monthKeyFromAbsolute(endAbsolute - offset);
    buckets.set(key, { totalUsd: 0, count: 0 });
    series.push({ key, label: monthLabelOf(key), totalUsd: 0, count: 0 });
  }

  for (const donation of donations) {
    const key = monthKeyOf(donation.fecha);
    if (!key) continue;
    const bucket = buckets.get(key);
    if (!bucket) continue;
    bucket.totalUsd += donationAmountUsd(donation);
    bucket.count += 1;
  }

  return series.map((point) => {
    const bucket = buckets.get(point.key);
    return {
      ...point,
      totalUsd: roundTo(bucket?.totalUsd ?? 0, 2),
      count: bucket?.count ?? 0,
    };
  });
}

function normalizeCategory(raw: string | null | undefined): string {
  const value = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  return value.length > 0 ? value : SIN_CATEGORIA_KEY;
}

function categoryLabel(key: string): string {
  if (key === SIN_CATEGORIA_KEY) return 'Sin categoría';
  const known = CATEGORY_LABELS[key];
  if (known) return known;
  // Categorías personalizadas: `pro_templo_2026` -> `Pro templo 2026`.
  return key
    .split('_')
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

function toBreakdown(
  totals: Map<string, { totalUsd: number; count: number }>,
  labelOf: (key: string) => string,
): BreakdownPoint[] {
  let grandTotal = 0;
  for (const entry of totals.values()) grandTotal += entry.totalUsd;

  return [...totals.entries()]
    .map(([key, entry]) => ({
      key,
      label: labelOf(key),
      totalUsd: roundTo(entry.totalUsd, 2),
      count: entry.count,
      percentage: grandTotal > 0 ? roundTo((entry.totalUsd / grandTotal) * 100, 1) : 0,
    }))
    .sort((a, b) => b.totalUsd - a.totalUsd || a.label.localeCompare(b.label, 'es'));
}

/** Distribución de aportes en USD por categoría, de mayor a menor. */
export function buildCategoryBreakdown(donations: readonly TrendDonationInput[]): BreakdownPoint[] {
  const totals = new Map<string, { totalUsd: number; count: number }>();
  for (const donation of donations) {
    const key = normalizeCategory(donation.categoria_aporte);
    const entry = totals.get(key) ?? { totalUsd: 0, count: 0 };
    entry.totalUsd += donationAmountUsd(donation);
    entry.count += 1;
    totals.set(key, entry);
  }
  return toBreakdown(totals, categoryLabel);
}

/**
 * Distribución de aportes en USD por cuenta receptora.
 * `labelByAccountId` traduce el UUID de la cuenta a un nombre legible; las cuentas
 * desconocidas o ausentes se agrupan bajo "Sin cuenta asignada".
 */
export function buildAccountBreakdown(
  donations: readonly TrendDonationInput[],
  labelByAccountId: Record<string, string> = {},
): BreakdownPoint[] {
  const totals = new Map<string, { totalUsd: number; count: number }>();
  for (const donation of donations) {
    const rawId = donation.cuenta_receptora_id;
    const key =
      typeof rawId === 'string' && rawId.trim().length > 0 ? rawId.trim() : SIN_CUENTA_KEY;
    const entry = totals.get(key) ?? { totalUsd: 0, count: 0 };
    entry.totalUsd += donationAmountUsd(donation);
    entry.count += 1;
    totals.set(key, entry);
  }
  return toBreakdown(totals, (key) => {
    if (key === SIN_CUENTA_KEY) return 'Sin cuenta asignada';
    return labelByAccountId[key] ?? 'Cuenta desconocida';
  });
}

/** Suma de aportes en USD de una serie mensual. */
export function sumTrendTotal(series: readonly MonthlyTrendPoint[]): number {
  return roundTo(
    series.reduce((total, point) => total + point.totalUsd, 0),
    2,
  );
}

function aggregateIncomeExpense(
  series: IncomeExpenseMonthlyPoint[],
  buckets: Map<string, { ingresosUsd: number; gastosUsd: number }>,
  incomes: readonly TrendDonationInput[],
  expenses: readonly TrendDonationInput[],
  keyOf: (fecha: string | null | undefined) => string | null,
): IncomeExpenseMonthlyPoint[] {
  for (const item of incomes) {
    const key = keyOf(item.fecha);
    if (!key) continue;
    const bucket = buckets.get(key);
    if (bucket) bucket.ingresosUsd += donationAmountUsd(item);
  }

  for (const item of expenses) {
    const key = keyOf(item.fecha);
    if (!key) continue;
    const bucket = buckets.get(key);
    if (bucket) bucket.gastosUsd += donationAmountUsd(item);
  }

  return series.map((point) => {
    const bucket = buckets.get(point.key);
    return {
      ...point,
      ingresosUsd: roundTo(bucket?.ingresosUsd ?? 0, 2),
      gastosUsd: roundTo(bucket?.gastosUsd ?? 0, 2),
    };
  });
}

/**
 * Serie mensual combinada de ingresos y gastos en USD, del mes más antiguo al más reciente.
 * Sigue la misma semántica de `buildMonthlyTrend` (omite el mes actual si ambos están en cero).
 */
export function buildIncomeExpenseMonthlyTrend(
  incomes: readonly TrendDonationInput[],
  expenses: readonly TrendDonationInput[],
  options: MonthlyTrendOptions = {},
): IncomeExpenseMonthlyPoint[] {
  const requested = options.months ?? DEFAULT_MONTHS;
  const months = Math.min(Math.max(Math.trunc(requested) || DEFAULT_MONTHS, 1), MAX_MONTHS);
  const reference = options.referenceDate ?? new Date();
  const includeEmptyCurrentMonth = options.includeEmptyCurrentMonth ?? false;

  const monthKeysWithData = new Set<string>();
  for (const item of incomes) {
    const key = monthKeyOf(item.fecha);
    if (key) monthKeysWithData.add(key);
  }
  for (const item of expenses) {
    const key = monthKeyOf(item.fecha);
    if (key) monthKeysWithData.add(key);
  }

  let endAbsolute = reference.getFullYear() * 12 + reference.getMonth();
  const currentMonthKey = monthKeyFromAbsolute(endAbsolute);
  if (!includeEmptyCurrentMonth && !monthKeysWithData.has(currentMonthKey)) {
    endAbsolute -= 1;
  }

  const buckets = new Map<string, { ingresosUsd: number; gastosUsd: number }>();
  const series: IncomeExpenseMonthlyPoint[] = [];

  for (let offset = months - 1; offset >= 0; offset -= 1) {
    const key = monthKeyFromAbsolute(endAbsolute - offset);
    buckets.set(key, { ingresosUsd: 0, gastosUsd: 0 });
    series.push({ key, label: monthLabelOf(key), ingresosUsd: 0, gastosUsd: 0 });
  }

  return aggregateIncomeExpense(series, buckets, incomes, expenses, monthKeyOf);
}

function createDailyKeys(options: DailyTrendOptions = {}): string[] {
  const requested = options.days ?? DEFAULT_DAYS;
  const days = Math.min(Math.max(Math.trunc(requested) || DEFAULT_DAYS, 1), MAX_DAYS);
  const reference = options.referenceDate ?? new Date();
  const keys: string[] = [];

  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const date = new Date(
      reference.getFullYear(),
      reference.getMonth(),
      reference.getDate() - offset,
    );
    keys.push(dayKeyFromDate(date));
  }
  return keys;
}

/**
 * Serie diaria de aportes o gastos en USD para los últimos N días (por defecto 30),
 * del día más antiguo al día de referencia inclusive.
 */
export function buildDailyTrend(
  donations: readonly TrendDonationInput[],
  options: DailyTrendOptions = {},
): MonthlyTrendPoint[] {
  const keys = createDailyKeys(options);
  const buckets = new Map<string, { totalUsd: number; count: number }>();
  const series: MonthlyTrendPoint[] = [];

  for (const key of keys) {
    buckets.set(key, { totalUsd: 0, count: 0 });
    series.push({ key, label: dayLabelOf(key), totalUsd: 0, count: 0 });
  }

  for (const donation of donations) {
    const key = dayKeyOf(donation.fecha);
    if (!key) continue;
    const bucket = buckets.get(key);
    if (!bucket) continue;
    bucket.totalUsd += donationAmountUsd(donation);
    bucket.count += 1;
  }

  return series.map((point) => {
    const bucket = buckets.get(point.key);
    return {
      ...point,
      totalUsd: roundTo(bucket?.totalUsd ?? 0, 2),
      count: bucket?.count ?? 0,
    };
  });
}

/**
 * Serie diaria combinada de ingresos y gastos en USD para los últimos N días (por defecto 30),
 * del día más antiguo al día de referencia inclusive.
 */
export function buildIncomeExpenseDailyTrend(
  incomes: readonly TrendDonationInput[],
  expenses: readonly TrendDonationInput[],
  options: DailyTrendOptions = {},
): IncomeExpenseMonthlyPoint[] {
  const keys = createDailyKeys(options);
  const buckets = new Map<string, { ingresosUsd: number; gastosUsd: number }>();
  const series: IncomeExpenseMonthlyPoint[] = [];

  for (const key of keys) {
    buckets.set(key, { ingresosUsd: 0, gastosUsd: 0 });
    series.push({ key, label: dayLabelOf(key), ingresosUsd: 0, gastosUsd: 0 });
  }

  return aggregateIncomeExpense(series, buckets, incomes, expenses, dayKeyOf);
}
