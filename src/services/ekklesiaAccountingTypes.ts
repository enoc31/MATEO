export type CuentaTipo = 'activo' | 'pasivo' | 'patrimonio' | 'ingreso' | 'gasto';
export type CuentaNaturaleza = 'deudora' | 'acreedora';
export type PeriodoTipo = 'mensual' | 'anual';
export type AsientoTipo =
  | 'gasto'
  | 'pago_cxp'
  | 'reversa'
  | 'manual'
  | 'anticipo'
  | 'aplicacion_anticipo'
  | 'devolucion_anticipo';
export type AsientoEstado = 'contabilizado' | 'anulado';
export type GastoModalidadPago = 'contado' | 'por_pagar';
export type MonedaEkklesia = 'USD' | 'VES';
export type GastoEkklesiaEstado =
  'pendiente_aprobacion' | 'contabilizado' | 'pendiente_pago' | 'pagado' | 'rechazado' | 'anulado';

export interface PlanCuentaEkklesia {
  id: string;
  ong_id: string;
  codigo: string;
  nombre: string;
  tipo: CuentaTipo;
  naturaleza: CuentaNaturaleza;
  nivel: 1 | 2 | 3 | 4;
  cuenta_padre_id: string | null;
  es_imputable: boolean;
  es_presupuestable: boolean;
  activa: boolean;
  cuenta_receptora_id: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface PresupuestoEkklesia {
  id: string;
  ong_id: string;
  cuenta_gasto_id: string;
  tipo_periodo: PeriodoTipo;
  periodo: string;
  ministerio_o_fondo: string;
  monto_asignado: number;
  monto_ejecutado: number;
  created_at?: string;
  updated_at?: string;
}

export interface AsientoLinea {
  id: string;
  asiento_id: string;
  ong_id: string;
  cuenta_id: string;
  descripcion: string | null;
  debe: number;
  haber: number;
  created_at?: string;
  cuenta_codigo?: string;
  cuenta_nombre?: string;
}

export interface AsientoContable {
  id: string;
  ong_id: string;
  numero_asiento: number;
  fecha: string;
  descripcion: string;
  tipo: AsientoTipo;
  origen_tipo: string | null;
  origen_id: string | null;
  asiento_reversa_id: string | null;
  estado: AsientoEstado;
  creado_por: string | null;
  created_at?: string;
  lineas?: AsientoLinea[];
}

export interface GastoEkklesia {
  id: string;
  ong_id: string;
  codigo: string | null;
  fecha_gasto: string;
  descripcion: string;
  proveedor: string | null;
  ministerio_o_fondo: string;
  cuenta_gasto_id: string;
  cuenta_contrapartida_id: string;
  modalidad_pago: GastoModalidadPago;
  moneda_original: MonedaEkklesia;
  monto_original: number;
  tasa_bcv: number | null;
  monto_usd: number;
  referencia_pago: string | null;
  comprobante_url: string | null;
  estado: GastoEkklesiaEstado;
  en_sobregiro: boolean;
  justificacion_sobregiro: string | null;
  presupuesto_id: string | null;
  asiento_gasto_id: string | null;
  asiento_pago_id: string | null;
  registrado_por: string | null;
  aprobado_por: string | null;
  aprobado_at: string | null;
  motivo_rechazo: string | null;
  anulado_por: string | null;
  anulado_at: string | null;
  motivo_anulacion: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface RegisterEkklesiaExpenseCommand {
  fecha_gasto: string;
  descripcion: string;
  cuenta_gasto_id: string;
  cuenta_contrapartida_id: string;
  modalidad_pago: GastoModalidadPago;
  moneda_original: MonedaEkklesia;
  monto_original: number;
  tasa_bcv: number | null;
  proveedor: string | null;
  ministerio_o_fondo: string;
  referencia_pago: string | null;
  comprobante_url: string | null;
  autorizar_sobregiro: boolean;
  justificacion_sobregiro: string | null;
}

export interface ApproveEkklesiaExpenseCommand {
  autorizar_sobregiro: boolean;
  justificacion_sobregiro: string | null;
}

export interface RejectEkklesiaExpenseCommand {
  motivo: string;
}

export interface PayEkklesiaExpenseCommand {
  cuenta_banco_id: string;
  fecha_pago: string;
  tasa_bcv_pago: number | null;
  referencia_pago: string | null;
}

export interface VoidEkklesiaExpenseCommand {
  motivo: string;
}

export interface UpsertPlanCuentaCommand {
  id?: string;
  codigo: string;
  nombre: string;
  tipo: CuentaTipo;
  naturaleza: CuentaNaturaleza;
  nivel: 1 | 2 | 3 | 4;
  cuenta_padre_id: string | null;
  es_imputable: boolean;
  es_presupuestable: boolean;
  activa: boolean;
  cuenta_receptora_id?: string | null;
}

export interface UpsertPresupuestoEkklesiaCommand {
  id?: string;
  cuenta_gasto_id: string;
  tipo_periodo: PeriodoTipo;
  periodo: string;
  ministerio_o_fondo: string;
  monto_asignado: number;
}

export interface JournalAccountRef {
  codigo: string;
  nombre: string;
}

export interface JournalPreviewLine {
  cuenta_codigo: string;
  cuenta_nombre: string;
  descripcion: string;
  debe: number;
  haber: number;
}

export interface JournalPreviewResult {
  lineas: JournalPreviewLine[];
  totalDebe: number;
  totalHaber: number;
  estaCuadrado: boolean;
  diferencialCambiarioUsd?: number;
}

export type ExpenseJournalPreviewInput =
  | {
      kind: 'gasto';
      descripcion: string;
      montoUsd: number;
      cuentaGasto: JournalAccountRef;
      cuentaContrapartida: JournalAccountRef;
    }
  | {
      kind: 'pago_cxp';
      descripcion: string;
      montoUsdOriginal: number;
      montoUsdPago: number;
      cuentaPasivo: JournalAccountRef;
      cuentaBanco: JournalAccountRef;
      cuentaGananciaFx?: JournalAccountRef;
      cuentaPerdidaFx?: JournalAccountRef;
    }
  | {
      kind: 'reversa';
      descripcion: string;
      lineasOriginales: ReadonlyArray<JournalPreviewLine>;
    };

export interface BudgetImpactResult {
  presupuestoId: string | null;
  tienePresupuesto: boolean;
  periodo: string | null;
  montoAsignado: number;
  montoEjecutadoAntes: number;
  montoEjecutadoDespues: number;
  saldoAntes: number;
  saldoDespues: number;
  enSobregiro: boolean;
  montoSobregiro: number;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_DATE_REGEX = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

const DEFAULT_FX_GAIN_ACCOUNT: JournalAccountRef = {
  codigo: '4.1.07',
  nombre: 'Ganancia por Diferencial Cambiario',
};

const DEFAULT_FX_LOSS_ACCOUNT: JournalAccountRef = {
  codigo: '5.5.05',
  nombre: 'Pérdida por Diferencial Cambiario',
};

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_REGEX.test(value);
}

export function roundCurrency(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function toCents(value: number): number {
  return Math.round(roundCurrency(value) * 100);
}

export function computeAmountUsd(
  moneda: MonedaEkklesia,
  montoOriginal: number,
  tasaBcv?: number | null,
): number {
  if (!Number.isFinite(montoOriginal) || montoOriginal <= 0) return 0;
  if (moneda === 'USD') return roundCurrency(montoOriginal);
  if (!tasaBcv || !Number.isFinite(tasaBcv) || tasaBcv <= 0) return 0;
  return roundCurrency(montoOriginal / tasaBcv);
}

export function isJournalBalanced(lineas: ReadonlyArray<{ debe: number; haber: number }>): boolean {
  if (lineas.length < 2) return false;
  let totalDebeCents = 0;
  let totalHaberCents = 0;
  for (const linea of lineas) {
    const debeCents = toCents(linea.debe);
    const haberCents = toCents(linea.haber);
    const validLine = (debeCents > 0 && haberCents === 0) || (haberCents > 0 && debeCents === 0);
    if (!validLine) return false;
    totalDebeCents += debeCents;
    totalHaberCents += haberCents;
  }
  return totalDebeCents > 0 && totalDebeCents === totalHaberCents;
}

export function buildExpenseJournalPreview(
  input: ExpenseJournalPreviewInput,
): JournalPreviewResult {
  const lineas: JournalPreviewLine[] = [];
  let diferencialCambiarioUsd: number | undefined;

  if (input.kind === 'gasto') {
    const amount = roundCurrency(input.montoUsd);
    if (amount > 0) {
      lineas.push(
        {
          cuenta_codigo: input.cuentaGasto.codigo,
          cuenta_nombre: input.cuentaGasto.nombre,
          descripcion: input.descripcion.trim() || 'Registro de gasto',
          debe: amount,
          haber: 0,
        },
        {
          cuenta_codigo: input.cuentaContrapartida.codigo,
          cuenta_nombre: input.cuentaContrapartida.nombre,
          descripcion: input.descripcion.trim() || 'Contrapartida de gasto',
          debe: 0,
          haber: amount,
        },
      );
    }
  } else if (input.kind === 'pago_cxp') {
    const original = roundCurrency(input.montoUsdOriginal);
    const pago = roundCurrency(input.montoUsdPago);
    const diffCents = toCents(pago) - toCents(original);
    const diff = roundCurrency(diffCents / 100);
    diferencialCambiarioUsd = diff;

    if (original > 0 && pago > 0) {
      if (diffCents === 0) {
        lineas.push(
          {
            cuenta_codigo: input.cuentaPasivo.codigo,
            cuenta_nombre: input.cuentaPasivo.nombre,
            descripcion: `Cancelación CxP: ${input.descripcion}`,
            debe: original,
            haber: 0,
          },
          {
            cuenta_codigo: input.cuentaBanco.codigo,
            cuenta_nombre: input.cuentaBanco.nombre,
            descripcion: `Desembolso: ${input.descripcion}`,
            debe: 0,
            haber: pago,
          },
        );
      } else if (diffCents < 0) {
        const gainAcct = input.cuentaGananciaFx ?? DEFAULT_FX_GAIN_ACCOUNT;
        const gainAmount = roundCurrency(Math.abs(diffCents) / 100);
        lineas.push(
          {
            cuenta_codigo: input.cuentaPasivo.codigo,
            cuenta_nombre: input.cuentaPasivo.nombre,
            descripcion: `Cancelación CxP: ${input.descripcion}`,
            debe: original,
            haber: 0,
          },
          {
            cuenta_codigo: input.cuentaBanco.codigo,
            cuenta_nombre: input.cuentaBanco.nombre,
            descripcion: `Desembolso: ${input.descripcion}`,
            debe: 0,
            haber: pago,
          },
          {
            cuenta_codigo: gainAcct.codigo,
            cuenta_nombre: gainAcct.nombre,
            descripcion: 'Ganancia por diferencial cambiario',
            debe: 0,
            haber: gainAmount,
          },
        );
      } else {
        const lossAcct = input.cuentaPerdidaFx ?? DEFAULT_FX_LOSS_ACCOUNT;
        const lossAmount = roundCurrency(diffCents / 100);
        lineas.push(
          {
            cuenta_codigo: input.cuentaPasivo.codigo,
            cuenta_nombre: input.cuentaPasivo.nombre,
            descripcion: `Cancelación CxP: ${input.descripcion}`,
            debe: original,
            haber: 0,
          },
          {
            cuenta_codigo: lossAcct.codigo,
            cuenta_nombre: lossAcct.nombre,
            descripcion: 'Pérdida por diferencial cambiario',
            debe: lossAmount,
            haber: 0,
          },
          {
            cuenta_codigo: input.cuentaBanco.codigo,
            cuenta_nombre: input.cuentaBanco.nombre,
            descripcion: `Desembolso: ${input.descripcion}`,
            debe: 0,
            haber: pago,
          },
        );
      }
    }
  } else {
    for (const orig of input.lineasOriginales) {
      lineas.push({
        cuenta_codigo: orig.cuenta_codigo,
        cuenta_nombre: orig.cuenta_nombre,
        descripcion: `Reversa: ${input.descripcion || orig.descripcion}`,
        debe: roundCurrency(orig.haber),
        haber: roundCurrency(orig.debe),
      });
    }
  }

  const totalDebe = roundCurrency(lineas.reduce((acc, item) => acc + toCents(item.debe), 0) / 100);
  const totalHaber = roundCurrency(
    lineas.reduce((acc, item) => acc + toCents(item.haber), 0) / 100,
  );

  return {
    lineas,
    totalDebe,
    totalHaber,
    estaCuadrado: isJournalBalanced(lineas),
    ...(diferencialCambiarioUsd !== undefined ? { diferencialCambiarioUsd } : {}),
  };
}

export function findMatchingBudget(
  presupuestos: ReadonlyArray<PresupuestoEkklesia>,
  cuentaGastoId: string,
  fechaGasto: string,
  ministerioOFondo = '',
): PresupuestoEkklesia | null {
  if (!cuentaGastoId || !ISO_DATE_REGEX.test(fechaGasto)) return null;
  const periodoMes = fechaGasto.slice(0, 7);
  const periodoAnio = fechaGasto.slice(0, 4);
  const minNorm = ministerioOFondo.trim();

  const candidates = presupuestos.filter(
    (p) =>
      p.cuenta_gasto_id === cuentaGastoId &&
      ((p.tipo_periodo === 'mensual' && p.periodo === periodoMes) ||
        (p.tipo_periodo === 'anual' && p.periodo === periodoAnio)) &&
      (p.ministerio_o_fondo === minNorm || p.ministerio_o_fondo === ''),
  );

  if (candidates.length === 0) return null;

  candidates.sort((a, b) => {
    const periodRankA = a.tipo_periodo === 'mensual' ? 0 : 1;
    const periodRankB = b.tipo_periodo === 'mensual' ? 0 : 1;
    if (periodRankA !== periodRankB) return periodRankA - periodRankB;
    const minRankA = a.ministerio_o_fondo === minNorm ? 0 : 1;
    const minRankB = b.ministerio_o_fondo === minNorm ? 0 : 1;
    return minRankA - minRankB;
  });

  return candidates[0];
}

export function calculateBudgetImpact(
  presupuesto: PresupuestoEkklesia | null,
  montoUsd: number,
): BudgetImpactResult {
  const safeAmount = Math.max(0, roundCurrency(montoUsd));

  if (!presupuesto) {
    return {
      presupuestoId: null,
      tienePresupuesto: false,
      periodo: null,
      montoAsignado: 0,
      montoEjecutadoAntes: 0,
      montoEjecutadoDespues: safeAmount,
      saldoAntes: 0,
      saldoDespues: roundCurrency(-safeAmount),
      enSobregiro: safeAmount > 0,
      montoSobregiro: safeAmount,
    };
  }

  const montoAsignado = roundCurrency(presupuesto.monto_asignado);
  const montoEjecutadoAntes = roundCurrency(presupuesto.monto_ejecutado);
  const saldoAntes = roundCurrency((toCents(montoAsignado) - toCents(montoEjecutadoAntes)) / 100);
  const montoEjecutadoDespues = roundCurrency(
    (toCents(montoEjecutadoAntes) + toCents(safeAmount)) / 100,
  );
  const saldoDespues = roundCurrency((toCents(saldoAntes) - toCents(safeAmount)) / 100);
  const enSobregiro = toCents(safeAmount) > toCents(saldoAntes);
  const montoSobregiro = enSobregiro
    ? roundCurrency((toCents(safeAmount) - Math.max(0, toCents(saldoAntes))) / 100)
    : 0;

  return {
    presupuestoId: presupuesto.id,
    tienePresupuesto: true,
    periodo: presupuesto.periodo,
    montoAsignado,
    montoEjecutadoAntes,
    montoEjecutadoDespues,
    saldoAntes,
    saldoDespues,
    enSobregiro,
    montoSobregiro,
  };
}

function asRecord(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('El cuerpo de la solicitud debe ser un objeto JSON válido.');
  }
  return input as Record<string, unknown>;
}

function parseOptionalString(value: unknown, maxLen = 500): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') throw new Error('Campo de texto inválido.');
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.length > maxLen)
    throw new Error(`El texto excede el máximo de ${maxLen} caracteres.`);
  return trimmed;
}

function parseRequiredString(value: unknown, fieldName: string, maxLen = 300): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`El campo ${fieldName} es obligatorio.`);
  }
  const trimmed = value.trim();
  if (trimmed.length > maxLen) {
    throw new Error(`El campo ${fieldName} excede el máximo de ${maxLen} caracteres.`);
  }
  return trimmed;
}

function parsePositiveNumber(value: unknown, fieldName: string): number {
  const num = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof num !== 'number' || !Number.isFinite(num) || num <= 0) {
    throw new Error(`El campo ${fieldName} debe ser un número mayor a cero.`);
  }
  return num;
}

export function parseRegisterEkklesiaExpenseCommand(
  input: unknown,
): RegisterEkklesiaExpenseCommand {
  const raw = asRecord(input);

  const fecha_gasto = parseRequiredString(raw.fecha_gasto, 'fecha_gasto', 10);
  if (!ISO_DATE_REGEX.test(fecha_gasto)) {
    throw new Error('La fecha del gasto debe tener formato YYYY-MM-DD.');
  }

  const descripcion = parseRequiredString(raw.descripcion, 'descripcion', 300);

  if (!isUuid(raw.cuenta_gasto_id)) {
    throw new Error('Debe seleccionar una cuenta de gasto válida.');
  }
  if (!isUuid(raw.cuenta_contrapartida_id)) {
    throw new Error('Debe seleccionar una cuenta contrapartida válida.');
  }

  if (raw.modalidad_pago !== 'contado' && raw.modalidad_pago !== 'por_pagar') {
    throw new Error('Modalidad de pago inválida. Use contado o por_pagar.');
  }

  if (raw.moneda_original !== 'USD' && raw.moneda_original !== 'VES') {
    throw new Error('Moneda inválida. Use USD o VES.');
  }

  const monto_original = roundCurrency(parsePositiveNumber(raw.monto_original, 'monto_original'));

  let tasa_bcv: number | null = null;
  if (raw.tasa_bcv !== undefined && raw.tasa_bcv !== null && raw.tasa_bcv !== '') {
    tasa_bcv = parsePositiveNumber(raw.tasa_bcv, 'tasa_bcv');
  }
  if (raw.moneda_original === 'VES' && !tasa_bcv) {
    throw new Error('La tasa BCV es obligatoria para gastos registrados en VES.');
  }

  const autorizar_sobregiro = raw.autorizar_sobregiro === true;
  const justificacion_sobregiro = parseOptionalString(raw.justificacion_sobregiro, 500);

  if (autorizar_sobregiro && !justificacion_sobregiro) {
    throw new Error('Debe indicar una justificación obligatoria para autorizar un sobregiro.');
  }

  return {
    fecha_gasto,
    descripcion,
    cuenta_gasto_id: raw.cuenta_gasto_id,
    cuenta_contrapartida_id: raw.cuenta_contrapartida_id,
    modalidad_pago: raw.modalidad_pago,
    moneda_original: raw.moneda_original,
    monto_original,
    tasa_bcv,
    proveedor: parseOptionalString(raw.proveedor, 180),
    ministerio_o_fondo: parseOptionalString(raw.ministerio_o_fondo, 120) ?? '',
    referencia_pago: parseOptionalString(raw.referencia_pago, 120),
    comprobante_url: parseOptionalString(raw.comprobante_url, 600),
    autorizar_sobregiro,
    justificacion_sobregiro,
  };
}

export function parseApproveEkklesiaExpenseCommand(input: unknown): ApproveEkklesiaExpenseCommand {
  if (input === undefined || input === null) {
    return { autorizar_sobregiro: false, justificacion_sobregiro: null };
  }
  const raw = asRecord(input);
  const autorizar_sobregiro = raw.autorizar_sobregiro === true;
  const justificacion_sobregiro = parseOptionalString(raw.justificacion_sobregiro, 500);
  if (autorizar_sobregiro && !justificacion_sobregiro) {
    throw new Error('Debe indicar una justificación obligatoria para autorizar un sobregiro.');
  }
  return { autorizar_sobregiro, justificacion_sobregiro };
}

export function parseRejectEkklesiaExpenseCommand(input: unknown): RejectEkklesiaExpenseCommand {
  const raw = asRecord(input);
  return {
    motivo: parseRequiredString(raw.motivo, 'motivo', 500),
  };
}

export function parsePayEkklesiaExpenseCommand(input: unknown): PayEkklesiaExpenseCommand {
  const raw = asRecord(input);
  if (!isUuid(raw.cuenta_banco_id)) {
    throw new Error('Debe seleccionar una cuenta de caja o banco válida.');
  }
  const fecha_pago = parseRequiredString(raw.fecha_pago, 'fecha_pago', 10);
  if (!ISO_DATE_REGEX.test(fecha_pago)) {
    throw new Error('La fecha de pago debe tener formato YYYY-MM-DD.');
  }
  let tasa_bcv_pago: number | null = null;
  if (raw.tasa_bcv_pago !== undefined && raw.tasa_bcv_pago !== null && raw.tasa_bcv_pago !== '') {
    tasa_bcv_pago = parsePositiveNumber(raw.tasa_bcv_pago, 'tasa_bcv_pago');
  }
  return {
    cuenta_banco_id: raw.cuenta_banco_id,
    fecha_pago,
    tasa_bcv_pago,
    referencia_pago: parseOptionalString(raw.referencia_pago, 120),
  };
}

export function parseVoidEkklesiaExpenseCommand(input: unknown): VoidEkklesiaExpenseCommand {
  const raw = asRecord(input);
  return {
    motivo: parseRequiredString(raw.motivo, 'motivo', 500),
  };
}
