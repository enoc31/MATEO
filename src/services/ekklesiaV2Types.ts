export type EkklesiaMoneda = 'USD' | 'VES';
export type TipoDocumentoSoporte = 'factura' | 'recibo' | 'nota_entrega';
export type TerceroTipo = 'proveedor' | 'beneficiario' | 'miembro' | 'otro';
export type CuentaPagoTipo = 'banco' | 'caja';
export type CombinacionFirmantes = 'admin_tesorero' | 'admin_pastor' | 'tesorero_pastor';
export type ModoSegundaFirma = 'exigir' | 'advertir';
export type DashboardPeriodo = 'mes_actual' | 'mes_anterior' | 'trimestre' | 'anio';
export type ReglaSobregiroDefault = 'bloquear' | 'advertir_con_firma';
export type ReglaSobregiroPartida = 'heredar' | ReglaSobregiroDefault;
export type PresupuestoEstado = 'borrador' | 'aprobado' | 'cerrado';
export type AjustePresupuestoTipo = 'ampliacion' | 'reduccion' | 'traspaso';
export type PartidaNivel = 1 | 2 | 3;
export type TipoNivel1Presupuesto =
  'ministerio' | 'departamento' | 'org_auxiliar' | 'fondo_especial';

export type SolicitudGastoEstado =
  'solicitada' | 'pendiente_firmas' | 'con_op_emitida' | 'pagada' | 'rechazada';

export type OrdenPagoEstado =
  'emitida' | 'pendiente_firmas' | 'parcialmente_pagada' | 'pagada' | 'anulada';

export interface PartidaEkklesia {
  id: string;
  ong_id: string;
  codigo: string;
  nombre: string;
  descripcion: string | null;
  cuenta_gasto_id: string | null;
  nivel?: PartidaNivel;
  padre_id?: string | null;
  tipo_nivel1?: TipoNivel1Presupuesto | null;
  unidad_id?: string | null;
  orden?: number;
  regla_sobregiro?: ReglaSobregiroPartida;
  umbral_alerta_pct?: number | null;
  activa: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface TipoGastoEkklesia {
  id: string;
  ong_id: string;
  codigo: string | null;
  nombre: string;
  descripcion: string | null;
  partida_id: string;
  partida_nombre?: string;
  requiere_autorizacion_especial: boolean;
  activa: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface TerceroEkklesia {
  id: string;
  ong_id: string;
  tipo: TerceroTipo;
  nombre: string;
  rif_o_cedula: string | null;
  telefono: string | null;
  email: string | null;
  direccion: string | null;
  activo: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface CuentaPagoEkklesia {
  id: string;
  ong_id: string;
  tipo: CuentaPagoTipo;
  nombre: string;
  medio_pago?: string | null;
  numero_cuenta: string | null;
  moneda: EkklesiaMoneda;
  cuenta_contable_id: string;
  cuenta_receptora_id?: string | null;
  saldo_actual_usd: number;
  activa: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface PoliticaFirmasEkklesia {
  id: string;
  ong_id: string;
  combinacion_firmantes: CombinacionFirmantes;
  modo_segunda_firma: ModoSegundaFirma;
  monto_minimo_usd: number;
  activa: boolean;
  updated_at?: string;
}

export interface DocumentoGasto {
  id?: string;
  tipo_documento: TipoDocumentoSoporte;
  numero_documento: string;
  fecha_documento: string;
  adjunto_url: string;
  nombre_archivo?: string | null;
}

export interface SolicitudGastoEkklesia {
  id: string;
  ong_id: string;
  codigo: string | null;
  solicitante_id: string | null;
  solicitante_nombre: string | null;
  ministerio_o_fondo: string;
  tipo_gasto_id: string;
  partida_id: string;
  tercero_id: string | null;
  tercero_nombre: string | null;
  descripcion: string;
  moneda_original: EkklesiaMoneda;
  monto_original: number;
  tasa_bcv: number | null;
  monto_usd: number;
  fecha_gasto: string;
  documento: DocumentoGasto;
  estado: SolicitudGastoEstado;
  orden_pago_id: string | null;
  orden_pago_codigo: string | null;
  gasto_id: string | null;
  motivo_rechazo: string | null;
  en_sobregiro: boolean;
  justificacion_sobregiro: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface OrdenPagoEkklesia {
  id: string;
  ong_id: string;
  numero_op: string;
  solicitud_id: string | null;
  gasto_id: string;
  tercero_id: string | null;
  tercero_nombre: string | null;
  partida_id: string;
  tipo_gasto_id: string;
  descripcion: string;
  moneda_original: EkklesiaMoneda;
  monto_original: number;
  tasa_bcv: number | null;
  monto_usd: number;
  monto_pagado_usd: number;
  saldo_pendiente_usd: number;
  estado: OrdenPagoEstado;
  sin_segunda_firma: boolean;
  en_sobregiro: boolean;
  firmas_requeridas: number;
  firmas_completadas: number;
  fecha_emision: string;
  documento: DocumentoGasto;
  justificacion_sobregiro: string | null;
  asiento_gasto_id: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface FirmaGasto {
  id: string;
  ong_id: string;
  gasto_id: string;
  orden_pago_id: string | null;
  firmante_id: string;
  firmante_nombre: string | null;
  rol_firmante: string;
  numero_firma: 1 | 2;
  observacion: string | null;
  firmado_at: string;
}

export interface PagoAplicacionEkklesia {
  id?: string;
  pago_id?: string;
  orden_pago_id: string;
  numero_op?: string;
  monto_aplicado_usd: number;
  estado_op?: OrdenPagoEstado;
}

export interface PagoEkklesia {
  id: string;
  ong_id: string;
  codigo?: string;
  gasto_id: string;
  orden_pago_id: string | null;
  tercero_id?: string | null;
  tercero_nombre?: string | null;
  cuenta_pago_id: string;
  cuenta_pago_nombre: string | null;
  fecha_pago: string;
  moneda_original: EkklesiaMoneda;
  moneda_pago?: EkklesiaMoneda;
  monto_original: number;
  monto_pagado_moneda?: number;
  tasa_bcv_pago: number | null;
  monto_usd: number;
  monto_pagado_usd?: number;
  diferencial_cambiario_usd?: number;
  referencia_pago: string;
  referencia_bancaria?: string | null;
  comprobante_caja?: string | null;
  estado?: 'ejecutado' | 'reversado';
  asiento_pago_id: string | null;
  asiento_reversa_id?: string | null;
  registrado_por: string | null;
  ejecutado_por?: string | null;
  reversado_por?: string | null;
  reversado_at?: string | null;
  motivo_reversa?: string | null;
  aplicaciones?: PagoAplicacionEkklesia[];
  created_at?: string;
}

export interface AnticipoAplicacionEkklesia {
  id?: string;
  anticipo_id: string;
  orden_pago_id: string;
  numero_op?: string;
  monto_aplicado_usd: number;
  cambio_partida?: boolean;
  asiento_aplicacion_id?: string | null;
  created_at?: string;
}

export interface AnticipoEkklesia {
  id: string;
  ong_id: string;
  codigo: string | null;
  fecha?: string;
  tercero_id: string;
  tercero_nombre: string | null;
  partida_id: string;
  partida_nombre?: string | null;
  presupuesto_id?: string | null;
  cuenta_pago_id?: string;
  cuenta_pago_nombre?: string | null;
  descripcion: string;
  moneda_original: EkklesiaMoneda;
  monto_original: number;
  tasa_bcv: number | null;
  monto_usd: number;
  monto_rendido_usd: number;
  monto_aplicado_usd?: number;
  monto_devuelto_usd?: number;
  saldo_por_rendir_usd: number;
  referencia_bancaria?: string | null;
  comprobante_caja?: string | null;
  asiento_anticipo_id?: string | null;
  asiento_devolucion_id?: string | null;
  cuenta_devolucion_id?: string | null;
  referencia_devolucion?: string | null;
  comprobante_devolucion?: string | null;
  en_sobregiro?: boolean;
  justificacion_sobregiro?: string | null;
  estado: 'pendiente' | 'parcial' | 'rendido' | 'devuelto' | 'activo' | 'aplicado_total';
  fecha_anticipo: string;
  aplicaciones?: AnticipoAplicacionEkklesia[];
  created_at?: string;
}

export interface PresupuestoPartidaV2 {
  id: string;
  ong_id: string;
  partida_id: string;
  partida_codigo?: string;
  partida_nombre?: string;
  tipo_periodo: 'mensual' | 'anual';
  periodo: string;
  ministerio_o_fondo?: string;
  monto_asignado: number;
  monto_comprometido: number;
  monto_ejecutado: number;
  saldo_disponible: number;
  estado?: PresupuestoEstado;
  aprobado_por?: string | null;
  aprobado_at?: string | null;
  presupuesto_anual_id?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface PoliticaPresupuestoEkklesia {
  ong_id: string;
  regla_sobregiro_default: ReglaSobregiroDefault;
  umbral_alerta_default_pct: number;
  exigir_doble_firma_sobregiro: boolean;
  updated_by?: string | null;
  updated_at?: string;
}

export interface PresupuestoAjusteEkklesia {
  id: string;
  ong_id: string;
  tipo: AjustePresupuestoTipo;
  presupuesto_origen_id: string | null;
  presupuesto_destino_id: string | null;
  monto_usd: number;
  motivo: string;
  estado: 'aplicado' | 'anulado';
  creado_por: string;
  aprobado_por: string | null;
  created_at: string;
}

export interface PartidaBudgetImpact {
  asignado: number;
  comprometido: number;
  ejecutado: number;
  disponibleAntes: number;
  disponibleDespues: number;
  enSobregiro: boolean;
  montoSobregiro: number;
}

export interface DirectExpenseV2Command {
  tipo_gasto_id: string;
  partida_id: string;
  tercero_id: string | null;
  tercero_nombre: string | null;
  descripcion: string;
  moneda_original: EkklesiaMoneda;
  monto_original: number;
  tasa_bcv: number | null;
  fecha_gasto: string;
  documento: DocumentoGasto;
  pagar_ahora: boolean;
  cuenta_pago_id: string | null;
  referencia_pago: string | null;
  autorizar_sobregiro: boolean;
  justificacion_sobregiro: string | null;
}

export interface LeaderRequestV2Command {
  tipo_gasto_id: string;
  partida_id: string;
  tercero_id: string | null;
  tercero_nombre: string | null;
  ministerio_o_fondo: string;
  descripcion: string;
  moneda_original: EkklesiaMoneda;
  monto_original: number;
  tasa_bcv: number | null;
  fecha_gasto: string;
  documento: DocumentoGasto;
}

export interface SignExpenseV2Command {
  gasto_id: string;
  orden_pago_id: string | null;
  observacion: string | null;
}

export interface CorrectExpenseV2Command {
  gasto_id: string;
  motivo_correccion: string;
  nuevo_gasto: DirectExpenseV2Command;
}

export interface EditNonAccountingV2Command {
  gasto_id: string;
  descripcion: string;
  tercero_id: string | null;
  tercero_nombre: string | null;
  documento: DocumentoGasto;
}

export interface EmitOpFromRequestV2Command {
  autorizar_sobregiro: boolean;
  justificacion_sobregiro: string | null;
  cuenta_pago_id: string | null;
  pagar_ahora: boolean;
  referencia_pago: string | null;
}

export interface RejectRequestV2Command {
  motivo: string;
}

export interface ExecutePayOpApplicationItem {
  orden_pago_id: string;
  monto_aplicado_usd: number;
}

export interface ExecutePayOpV2Command {
  fecha_pago: string;
  cuenta_pago_id: string;
  aplicaciones: ExecutePayOpApplicationItem[];
  tasa_bcv_pago: number | null;
  referencia_bancaria: string | null;
  comprobante_caja: string | null;
  monto_pagado_moneda: number | null;
}

export interface ReversePayV2Command {
  motivo: string;
}

export interface CreateAdvanceV2Command {
  fecha: string;
  descripcion: string;
  tercero_id: string;
  partida_id: string;
  cuenta_pago_id: string;
  moneda_original: EkklesiaMoneda;
  monto_original: number;
  tasa_bcv: number | null;
  ministerio_o_fondo: string;
  referencia_bancaria: string | null;
  comprobante_caja: string | null;
  autorizar_sobregiro: boolean;
  justificacion_sobregiro: string | null;
}

export interface ApplyAdvanceV2Command {
  fecha: string;
  aplicaciones: ExecutePayOpApplicationItem[];
}

export interface ReturnAdvanceV2Command {
  fecha: string;
  cuenta_pago_id: string;
  referencia_bancaria: string | null;
  comprobante_caja: string | null;
}

export interface EkklesiaV2Overview {
  partidas: PartidaEkklesia[];
  tipos_gasto: TipoGastoEkklesia[];
  terceros: TerceroEkklesia[];
  cuentas_pago: CuentaPagoEkklesia[];
  politica_firmas: PoliticaFirmasEkklesia;
  presupuestos: PresupuestoPartidaV2[];
  solicitudes: SolicitudGastoEkklesia[];
  ordenes_pago: OrdenPagoEkklesia[];
  firmas: FirmaGasto[];
  pagos: PagoEkklesia[];
  anticipos: AnticipoEkklesia[];
  tasa_bcv_actual: number;
}

export interface CategoriaIngresoResumen {
  categoria: string;
  monto_usd: number;
  porcentaje: number;
}

export interface PartidaGastoResumen {
  partida_id: string;
  partida_codigo: string;
  partida_nombre: string;
  asignado_usd: number;
  ejecutado_usd: number;
  comprometido_usd: number;
  disponible_usd: number;
  porcentaje_ejecucion: number;
  estado_semaforo: 'normal' | 'alerta' | 'sobregiro';
}

export interface EkklesiaV2DashboardData {
  periodo: DashboardPeriodo;
  tasa_bcv: number;
  total_ingresos_usd: number;
  total_gastos_usd: number;
  ingresos_por_categoria: CategoriaIngresoResumen[];
  gastos_por_partida: PartidaGastoResumen[];
  ejecucion_global: {
    asignado_usd: number;
    ejecutado_usd: number;
    comprometido_usd: number;
    porcentaje: number;
    semaforo: 'normal' | 'alerta' | 'sobregiro';
  };
  partidas_alerta_sobregiro: PartidaGastoResumen[];
  solicitudes_por_atender: number;
  solicitudes_monto_usd: number;
  aportes_por_verificar: number;
  aportes_por_verificar_usd: number;
}

export interface TesoreriaCuentaSaldoResumen {
  id: string;
  nombre: string;
  tipo: CuentaPagoTipo;
  moneda: EkklesiaMoneda;
  saldo_usd: number;
}

export interface TesoreriaOpPendienteResumen {
  id: string;
  numero_op: string;
  tercero_nombre: string | null;
  fecha_emision: string;
  saldo_pendiente_usd: number;
}

export interface TesoreriaDashboardData {
  periodo: DashboardPeriodo;
  tasa_bcv: number;
  cuentas_saldo: TesoreriaCuentaSaldoResumen[];
  total_saldos_usd: number;
  pagos_pendientes: {
    cantidad: number;
    monto_usd: number;
    mas_antiguas: TesoreriaOpPendienteResumen[];
  };
  anticipos_por_aplicar: {
    cantidad: number;
    saldo_usd: number;
  };
  movimientos_sin_conciliar: {
    cantidad: number;
    monto_usd: number;
  };
  efectivo_caja: {
    saldo_usd: number;
    ultimo_arqueo_fecha: string | null;
  };
  flujo_caja: {
    entradas_usd: number;
    salidas_usd: number;
    neto_usd: number;
  };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function roundV2Currency(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function computeV2AmountUsd(
  moneda: EkklesiaMoneda,
  montoOriginal: number,
  tasaBcv: number | null,
): number {
  if (!Number.isFinite(montoOriginal) || montoOriginal <= 0) {
    throw new Error('El monto debe ser mayor que cero.');
  }
  if (moneda === 'USD') return roundV2Currency(montoOriginal);
  if (!tasaBcv || !Number.isFinite(tasaBcv) || tasaBcv <= 0) {
    throw new Error('La tasa BCV es obligatoria y debe ser mayor que cero para montos en VES.');
  }
  return roundV2Currency(montoOriginal / tasaBcv);
}

export function calculatePartidaBudgetImpact(
  presupuesto: PresupuestoPartidaV2 | null | undefined,
  montoUsd: number,
): PartidaBudgetImpact {
  const safeAmount = Number.isFinite(montoUsd) && montoUsd > 0 ? roundV2Currency(montoUsd) : 0;
  const asignado = presupuesto ? roundV2Currency(presupuesto.monto_asignado) : 0;
  const comprometido = presupuesto ? roundV2Currency(presupuesto.monto_comprometido) : 0;
  const ejecutado = presupuesto ? roundV2Currency(presupuesto.monto_ejecutado) : 0;
  const disponibleAntes = presupuesto ? roundV2Currency(presupuesto.saldo_disponible) : 0;
  const disponibleDespues = roundV2Currency(disponibleAntes - safeAmount);
  const enSobregiro = disponibleDespues < 0;
  const montoSobregiro = enSobregiro ? roundV2Currency(Math.abs(disponibleDespues)) : 0;

  return {
    asignado,
    comprometido,
    ejecutado,
    disponibleAntes,
    disponibleDespues,
    enSobregiro,
    montoSobregiro,
  };
}

function asRecord(input: unknown, errorMsg: string): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error(errorMsg);
  }
  return input as Record<string, unknown>;
}

function readRequiredString(obj: Record<string, unknown>, key: string, label: string): string {
  const val = obj[key];
  if (typeof val !== 'string' || !val.trim()) {
    throw new Error(`El campo ${label} es obligatorio.`);
  }
  return val.trim();
}

function readOptionalString(obj: Record<string, unknown>, key: string): string | null {
  const val = obj[key];
  if (val === undefined || val === null) return null;
  if (typeof val !== 'string') throw new Error(`El campo ${key} debe ser texto.`);
  const trimmed = val.trim();
  return trimmed ? trimmed : null;
}

function readUuidOrNonEmptyId(obj: Record<string, unknown>, key: string, label: string): string {
  const val = readRequiredString(obj, key, label);
  if (!UUID_RE.test(val) && val.length < 3) {
    throw new Error(`El identificador de ${label} no es válido.`);
  }
  return val;
}

function readOptionalId(obj: Record<string, unknown>, key: string): string | null {
  const val = readOptionalString(obj, key);
  if (!val) return null;
  if (!UUID_RE.test(val) && val.length < 3) {
    throw new Error(`El identificador de ${key} no es válido.`);
  }
  return val;
}

function readDate(obj: Record<string, unknown>, key: string, label: string): string {
  const val = readRequiredString(obj, key, label);
  if (!DATE_RE.test(val)) {
    throw new Error(`La fecha de ${label} debe tener formato YYYY-MM-DD.`);
  }
  return val;
}

function readPositiveNumber(obj: Record<string, unknown>, key: string, label: string): number {
  const val = obj[key];
  if (typeof val !== 'number' || !Number.isFinite(val) || val <= 0) {
    throw new Error(`El campo ${label} debe ser un número mayor que cero.`);
  }
  return roundV2Currency(val);
}

function readMoneda(obj: Record<string, unknown>): EkklesiaMoneda {
  const val = obj.moneda_original;
  if (val !== 'USD' && val !== 'VES') {
    throw new Error('La moneda debe ser USD o VES.');
  }
  return val;
}

function parseDocumentoGasto(raw: unknown): DocumentoGasto {
  const doc = asRecord(raw, 'El documento soporte del gasto es obligatorio.');
  const tipo = doc.tipo_documento;
  if (tipo !== 'factura' && tipo !== 'recibo' && tipo !== 'nota_entrega') {
    throw new Error('El tipo de documento soporte debe ser factura, recibo o nota_entrega.');
  }
  const numero_documento = readRequiredString(doc, 'numero_documento', 'número de documento');
  const fecha_documento = readDate(doc, 'fecha_documento', 'documento soporte');
  const adjunto_url = readRequiredString(doc, 'adjunto_url', 'adjunto del documento soporte');
  const nombre_archivo = readOptionalString(doc, 'nombre_archivo');
  return {
    tipo_documento: tipo,
    numero_documento,
    fecha_documento,
    adjunto_url,
    nombre_archivo,
  };
}

export function parseDirectExpenseV2Command(input: unknown): DirectExpenseV2Command {
  const obj = asRecord(input, 'Datos de gasto directo inválidos.');
  const tipo_gasto_id = readUuidOrNonEmptyId(obj, 'tipo_gasto_id', 'tipo de gasto');
  const partida_id = readUuidOrNonEmptyId(obj, 'partida_id', 'partida');
  const tercero_id = readOptionalId(obj, 'tercero_id');
  const tercero_nombre = readOptionalString(obj, 'tercero_nombre');
  const descripcion = readRequiredString(obj, 'descripcion', 'descripción');
  const moneda_original = readMoneda(obj);
  const monto_original = readPositiveNumber(obj, 'monto_original', 'monto');
  const rawTasa = obj.tasa_bcv;
  const tasa_bcv =
    rawTasa === undefined || rawTasa === null
      ? null
      : typeof rawTasa === 'number' && Number.isFinite(rawTasa) && rawTasa > 0
        ? rawTasa
        : (() => {
            throw new Error('La tasa BCV debe ser un número mayor que cero.');
          })();
  if (moneda_original === 'VES' && !tasa_bcv) {
    throw new Error('La tasa BCV es obligatoria cuando la moneda es VES.');
  }
  const fecha_gasto = readDate(obj, 'fecha_gasto', 'gasto');
  const documento = parseDocumentoGasto(obj.documento);
  const pagar_ahora = Boolean(obj.pagar_ahora);
  const cuenta_pago_id = readOptionalId(obj, 'cuenta_pago_id');
  const referencia_pago = readOptionalString(obj, 'referencia_pago');

  if (pagar_ahora && !cuenta_pago_id) {
    throw new Error('Debe seleccionar la cuenta de pago (banco o caja) al pagar ahora.');
  }
  if (pagar_ahora && !referencia_pago) {
    throw new Error('Debe indicar la referencia bancaria o número de comprobante de caja.');
  }

  const autorizar_sobregiro = Boolean(obj.autorizar_sobregiro);
  const justificacion_sobregiro = readOptionalString(obj, 'justificacion_sobregiro');
  if (autorizar_sobregiro && !justificacion_sobregiro) {
    throw new Error('Debe indicar la justificación del sobregiro presupuestario.');
  }

  return {
    tipo_gasto_id,
    partida_id,
    tercero_id,
    tercero_nombre,
    descripcion,
    moneda_original,
    monto_original,
    tasa_bcv,
    fecha_gasto,
    documento,
    pagar_ahora,
    cuenta_pago_id,
    referencia_pago,
    autorizar_sobregiro,
    justificacion_sobregiro,
  };
}

export function parseLeaderRequestV2Command(input: unknown): LeaderRequestV2Command {
  const obj = asRecord(input, 'Datos de solicitud inválidos.');
  const tipo_gasto_id = readUuidOrNonEmptyId(obj, 'tipo_gasto_id', 'tipo de gasto');
  const partida_id = readUuidOrNonEmptyId(obj, 'partida_id', 'partida');
  const tercero_id = readOptionalId(obj, 'tercero_id');
  const tercero_nombre = readOptionalString(obj, 'tercero_nombre');
  const ministerio_o_fondo = readOptionalString(obj, 'ministerio_o_fondo') ?? 'General';
  const descripcion = readRequiredString(obj, 'descripcion', 'descripción');
  const moneda_original = readMoneda(obj);
  const monto_original = readPositiveNumber(obj, 'monto_original', 'monto');
  const rawTasa = obj.tasa_bcv;
  const tasa_bcv =
    rawTasa === undefined || rawTasa === null
      ? null
      : typeof rawTasa === 'number' && Number.isFinite(rawTasa) && rawTasa > 0
        ? rawTasa
        : (() => {
            throw new Error('La tasa BCV debe ser un número mayor que cero.');
          })();
  if (moneda_original === 'VES' && !tasa_bcv) {
    throw new Error('La tasa BCV es obligatoria cuando la moneda es VES.');
  }
  const fecha_gasto = readDate(obj, 'fecha_gasto', 'gasto');
  const documento = parseDocumentoGasto(obj.documento);

  return {
    tipo_gasto_id,
    partida_id,
    tercero_id,
    tercero_nombre,
    ministerio_o_fondo,
    descripcion,
    moneda_original,
    monto_original,
    tasa_bcv,
    fecha_gasto,
    documento,
  };
}

export function parseSignExpenseV2Command(input: unknown): SignExpenseV2Command {
  const obj = asRecord(input, 'Datos de firma inválidos.');
  const gasto_id = readUuidOrNonEmptyId(obj, 'gasto_id', 'gasto');
  const orden_pago_id = readOptionalId(obj, 'orden_pago_id');
  const observacion = readOptionalString(obj, 'observacion');
  return { gasto_id, orden_pago_id, observacion };
}

export function parseCorrectExpenseV2Command(input: unknown): CorrectExpenseV2Command {
  const obj = asRecord(input, 'Datos de corrección inválidos.');
  const gasto_id = readUuidOrNonEmptyId(obj, 'gasto_id', 'gasto original');
  const motivo_correccion = readRequiredString(obj, 'motivo_correccion', 'motivo de corrección');
  const nuevo_gasto = parseDirectExpenseV2Command(obj.nuevo_gasto);
  return { gasto_id, motivo_correccion, nuevo_gasto };
}

export function parseEditNonAccountingV2Command(input: unknown): EditNonAccountingV2Command {
  const obj = asRecord(input, 'Datos de edición inválidos.');
  const gasto_id = readUuidOrNonEmptyId(obj, 'gasto_id', 'gasto');
  const descripcion = readRequiredString(obj, 'descripcion', 'descripción');
  const tercero_id = readOptionalId(obj, 'tercero_id');
  const tercero_nombre = readOptionalString(obj, 'tercero_nombre');
  const documento = parseDocumentoGasto(obj.documento);
  return { gasto_id, descripcion, tercero_id, tercero_nombre, documento };
}

export function parseEmitOpFromRequestV2Command(input: unknown): EmitOpFromRequestV2Command {
  const obj = asRecord(input ?? {}, 'Datos de emisión de OP inválidos.');
  const autorizar_sobregiro = Boolean(obj.autorizar_sobregiro);
  const justificacion_sobregiro = readOptionalString(obj, 'justificacion_sobregiro');
  if (autorizar_sobregiro && !justificacion_sobregiro) {
    throw new Error('Debe indicar la justificación del sobregiro presupuestario.');
  }
  const pagar_ahora = Boolean(obj.pagar_ahora);
  const cuenta_pago_id = readOptionalId(obj, 'cuenta_pago_id');
  const referencia_pago = readOptionalString(obj, 'referencia_pago');
  if (pagar_ahora && (!cuenta_pago_id || !referencia_pago)) {
    throw new Error('Debe seleccionar cuenta de pago y referencia al emitir y pagar.');
  }
  return {
    autorizar_sobregiro,
    justificacion_sobregiro,
    cuenta_pago_id,
    pagar_ahora,
    referencia_pago,
  };
}

export function parseRejectRequestV2Command(input: unknown): RejectRequestV2Command {
  const obj = asRecord(input, 'Datos de rechazo inválidos.');
  const motivo = readRequiredString(obj, 'motivo', 'motivo de rechazo');
  return { motivo };
}

function parseOpApplications(raw: unknown): ExecutePayOpApplicationItem[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new Error('Debe indicar al menos una orden de pago.');
  }
  const seen = new Set<string>();
  return raw.map((entry) => {
    const item = asRecord(entry, 'Detalle de aplicación de orden de pago inválido.');
    const orden_pago_id = readUuidOrNonEmptyId(item, 'orden_pago_id', 'orden de pago');
    if (seen.has(orden_pago_id)) {
      throw new Error(`Orden de pago duplicada en aplicaciones: ${orden_pago_id}.`);
    }
    seen.add(orden_pago_id);
    const monto_aplicado_usd = readPositiveNumber(item, 'monto_aplicado_usd', 'monto aplicado USD');
    return { orden_pago_id, monto_aplicado_usd };
  });
}

function readOptionalPositiveNumber(
  obj: Record<string, unknown>,
  key: string,
  label: string,
): number | null {
  const raw = obj[key];
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0) {
    throw new Error(`El campo ${label} debe ser un número mayor que cero.`);
  }
  return roundV2Currency(raw);
}

export function parseExecutePayOpV2Command(input: unknown): ExecutePayOpV2Command {
  const obj = asRecord(input, 'Datos de pago inválidos.');
  const fecha_pago = readDate(obj, 'fecha_pago', 'pago');
  const cuenta_pago_id = readUuidOrNonEmptyId(obj, 'cuenta_pago_id', 'cuenta de pago');
  const aplicaciones = parseOpApplications(obj.aplicaciones);
  const rawTasa = obj.tasa_bcv_pago;
  const tasa_bcv_pago =
    rawTasa === undefined || rawTasa === null
      ? null
      : typeof rawTasa === 'number' && Number.isFinite(rawTasa) && rawTasa > 0
        ? rawTasa
        : (() => {
            throw new Error('La tasa BCV de pago debe ser un número mayor que cero.');
          })();
  const referencia_bancaria = readOptionalString(obj, 'referencia_bancaria');
  const comprobante_caja = readOptionalString(obj, 'comprobante_caja');
  if (!referencia_bancaria && !comprobante_caja) {
    throw new Error('Debe indicar la referencia bancaria o el número de comprobante de caja.');
  }
  const monto_pagado_moneda = readOptionalPositiveNumber(
    obj,
    'monto_pagado_moneda',
    'monto pagado en moneda de la cuenta',
  );

  return {
    fecha_pago,
    cuenta_pago_id,
    aplicaciones,
    tasa_bcv_pago,
    referencia_bancaria,
    comprobante_caja,
    monto_pagado_moneda,
  };
}

export function parseReversePayV2Command(input: unknown): ReversePayV2Command {
  const obj = asRecord(input, 'Datos de reverso de pago inválidos.');
  const motivo = readRequiredString(obj, 'motivo', 'motivo de reverso');
  return { motivo };
}

export function parseCreateAdvanceV2Command(input: unknown): CreateAdvanceV2Command {
  const obj = asRecord(input, 'Datos de anticipo inválidos.');
  const fecha = readDate(obj, 'fecha', 'anticipo');
  const descripcion = readRequiredString(obj, 'descripcion', 'descripción');
  const tercero_id = readUuidOrNonEmptyId(obj, 'tercero_id', 'proveedor o beneficiario');
  const partida_id = readUuidOrNonEmptyId(obj, 'partida_id', 'partida');
  const cuenta_pago_id = readUuidOrNonEmptyId(obj, 'cuenta_pago_id', 'cuenta de pago');
  const moneda_original = readMoneda(obj);
  const monto_original = readPositiveNumber(obj, 'monto_original', 'monto');
  const rawTasa = obj.tasa_bcv;
  const tasa_bcv =
    rawTasa === undefined || rawTasa === null
      ? null
      : typeof rawTasa === 'number' && Number.isFinite(rawTasa) && rawTasa > 0
        ? rawTasa
        : (() => {
            throw new Error('La tasa BCV debe ser un número mayor que cero.');
          })();
  if (moneda_original === 'VES' && !tasa_bcv) {
    throw new Error('La tasa BCV es obligatoria cuando la moneda del anticipo es VES.');
  }
  const ministerio_o_fondo = readOptionalString(obj, 'ministerio_o_fondo') ?? '';
  const referencia_bancaria = readOptionalString(obj, 'referencia_bancaria');
  const comprobante_caja = readOptionalString(obj, 'comprobante_caja');
  if (!referencia_bancaria && !comprobante_caja) {
    throw new Error('Debe indicar la referencia bancaria o el número de comprobante de caja.');
  }
  const autorizar_sobregiro = Boolean(obj.autorizar_sobregiro);
  const justificacion_sobregiro = readOptionalString(obj, 'justificacion_sobregiro');
  if (autorizar_sobregiro && !justificacion_sobregiro) {
    throw new Error('Debe indicar la justificación del sobregiro presupuestario.');
  }

  return {
    fecha,
    descripcion,
    tercero_id,
    partida_id,
    cuenta_pago_id,
    moneda_original,
    monto_original,
    tasa_bcv,
    ministerio_o_fondo,
    referencia_bancaria,
    comprobante_caja,
    autorizar_sobregiro,
    justificacion_sobregiro,
  };
}

export function parseApplyAdvanceV2Command(input: unknown): ApplyAdvanceV2Command {
  const obj = asRecord(input, 'Datos de aplicación de anticipo inválidos.');
  const fecha = readDate(obj, 'fecha', 'aplicación');
  const aplicaciones = parseOpApplications(obj.aplicaciones);
  return { fecha, aplicaciones };
}

export function parseReturnAdvanceV2Command(input: unknown): ReturnAdvanceV2Command {
  const obj = asRecord(input, 'Datos de devolución de anticipo inválidos.');
  const fecha = readDate(obj, 'fecha', 'devolución');
  const cuenta_pago_id = readUuidOrNonEmptyId(obj, 'cuenta_pago_id', 'cuenta de pago');
  const referencia_bancaria = readOptionalString(obj, 'referencia_bancaria');
  const comprobante_caja = readOptionalString(obj, 'comprobante_caja');
  if (!referencia_bancaria && !comprobante_caja) {
    throw new Error('Debe indicar la referencia bancaria o el número de comprobante de caja.');
  }
  return {
    fecha,
    cuenta_pago_id,
    referencia_bancaria,
    comprobante_caja,
  };
}
