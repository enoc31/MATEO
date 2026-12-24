import { supabase } from '../supabaseClient';
import { supabaseConfig } from '../supabaseConfig';
import type { FuenteDeIngresos } from './fuentes';
import { getAuthenticated, postAuthenticated } from './bffClient';
import {
  ADVANCE_RETURN_ROLES,
  EKKLESIA_EXPENSE_MANAGE_ROLES,
  EKKLESIA_SIGNER_ROLES,
  hasAnyRole,
  rolesOrDefault,
  type RoleHolder,
} from '../utils/rolePermissions';
import {
  calculatePartidaBudgetImpact,
  computeV2AmountUsd,
  parseApplyAdvanceV2Command,
  parseCorrectExpenseV2Command,
  parseCreateAdvanceV2Command,
  parseDirectExpenseV2Command,
  parseEditNonAccountingV2Command,
  parseEmitOpFromRequestV2Command,
  parseExecutePayOpV2Command,
  parseLeaderRequestV2Command,
  parseRejectRequestV2Command,
  parseReturnAdvanceV2Command,
  parseReversePayV2Command,
  parseSignExpenseV2Command,
  roundV2Currency,
  type AnticipoAplicacionEkklesia,
  type AnticipoEkklesia,
  type ApplyAdvanceV2Command,
  type CorrectExpenseV2Command,
  type CreateAdvanceV2Command,
  type CuentaPagoEkklesia,
  type CuentaPagoTipo,
  type DashboardPeriodo,
  type DirectExpenseV2Command,
  type EditNonAccountingV2Command,
  type EkklesiaMoneda,
  type EkklesiaV2DashboardData,
  type EkklesiaV2Overview,
  type EmitOpFromRequestV2Command,
  type ExecutePayOpV2Command,
  type FirmaGasto,
  type LeaderRequestV2Command,
  type OrdenPagoEkklesia,
  type PagoAplicacionEkklesia,
  type PagoEkklesia,
  type PartidaEkklesia,
  type PartidaGastoResumen,
  type PoliticaFirmasEkklesia,
  type PresupuestoPartidaV2,
  type RejectRequestV2Command,
  type ReturnAdvanceV2Command,
  type ReversePayV2Command,
  type SignExpenseV2Command,
  type SolicitudGastoEkklesia,
  type TerceroEkklesia,
  type TesoreriaDashboardData,
  type TipoGastoEkklesia,
} from './ekklesiaV2Types';

const V2_STORAGE_KEY = 'mateo_ekklesia_v2_state_v1';
const DEFAULT_SIM_ONG = 'sim-ekklesia-ong';

export interface EkklesiaV2ActorContext {
  userId?: string | null;
  /** Every Rol de sistema of the Usuario; in simulation mode, Tesorero when empty. */
  roles?: readonly string[] | null;
  ongId?: string | null;
  nombre?: string | null;
  /** Where they read the incomes; `donaciones` when not given. */
  ingresos?: FuenteDeIngresos;
}

/** The actor's Roles de sistema for the simulated checks: Tesorero when none are given. */
function simulatedRoles(actor: EkklesiaV2ActorContext): RoleHolder {
  return rolesOrDefault(actor.roles, 'tesorero');
}

/** The role recorded for a simulated signature: the first of the actor's roles that signs. */
function simulatedSignerRole(actor: EkklesiaV2ActorContext, fallback: string): string {
  const signers: readonly string[] = EKKLESIA_SIGNER_ROLES;
  return actor.roles?.find((role) => signers.includes(role)) ?? fallback;
}

export interface DirectExpenseV2Response {
  gasto_id: string;
  orden_pago: OrdenPagoEkklesia;
  pago: PagoEkklesia | null;
  requiere_segunda_firma: boolean;
  modo_segunda_firma: 'exigir' | 'advertir';
}

export interface LeaderRequestV2Response {
  solicitud: SolicitudGastoEkklesia;
}

export interface EmitOpV2Response {
  solicitud: SolicitudGastoEkklesia;
  orden_pago: OrdenPagoEkklesia;
  pago: PagoEkklesia | null;
  requiere_segunda_firma: boolean;
  modo_segunda_firma: 'exigir' | 'advertir';
}

export interface SignExpenseV2Response {
  firma: FirmaGasto;
  orden_pago: OrdenPagoEkklesia;
}

export interface CorrectExpenseV2Response {
  gasto_anulado_id: string;
  asiento_reversa_id: string;
  nuevo_gasto_id: string;
  nueva_orden_pago: OrdenPagoEkklesia;
}

export interface ExecutePayOpV2Response {
  pago: PagoEkklesia;
  aplicaciones: PagoAplicacionEkklesia[];
  diferencial_cambiario_usd: number;
}

export interface ReversePayV2Response {
  pago: PagoEkklesia;
  asiento_reversa_id?: string | null;
}

export interface CreateAdvanceV2Response {
  anticipo: AnticipoEkklesia;
}

export interface ApplyAdvanceV2Response {
  anticipo: AnticipoEkklesia;
  aplicaciones: AnticipoAplicacionEkklesia[];
  cambio_partida?: boolean;
}

export interface ReturnAdvanceV2Response {
  anticipo: AnticipoEkklesia;
}

export interface PlanCuentaActivoItem {
  id: string;
  codigo: string;
  nombre: string;
}

interface SimV2State {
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
  op_seq: number;
  tasa_bcv_actual: number;
}

function makeUuid(prefix: string, index: number): string {
  const hex = index.toString(16).padStart(12, '0');
  return `${prefix}-0000-4000-8000-${hex}`;
}

function buildInitialSimState(ongId: string): SimV2State {
  const now = new Date().toISOString();
  const currentMonth = now.slice(0, 7);

  const partidas: PartidaEkklesia[] = [
    {
      id: makeUuid('11111111', 1),
      ong_id: ongId,
      codigo: '5.1',
      nombre: 'Ayuda Social y Benevolencia',
      descripcion: 'Asistencia médica, alimentos y apoyo comunitario',
      cuenta_gasto_id: makeUuid('51000000', 1),
      activa: true,
      created_at: now,
    },
    {
      id: makeUuid('11111111', 2),
      ong_id: ongId,
      codigo: '5.2',
      nombre: 'Servicios Básicos y Templo',
      descripcion: 'Electricidad, agua, internet y telefonía del templo',
      cuenta_gasto_id: makeUuid('52000000', 2),
      activa: true,
      created_at: now,
    },
    {
      id: makeUuid('11111111', 3),
      ong_id: ongId,
      codigo: '5.3',
      nombre: 'Mantenimiento e Infraestructura',
      descripcion: 'Reparaciones, limpieza, pintura y equipos',
      cuenta_gasto_id: makeUuid('53000000', 3),
      activa: true,
      created_at: now,
    },
    {
      id: makeUuid('11111111', 4),
      ong_id: ongId,
      codigo: '5.4',
      nombre: 'Ministerios y Evangelismo',
      descripcion: 'Actividades de jóvenes, niños, alabanza y misiones',
      cuenta_gasto_id: makeUuid('54000000', 4),
      activa: true,
      created_at: now,
    },
    {
      id: makeUuid('11111111', 5),
      ong_id: ongId,
      codigo: '5.5',
      nombre: 'Administración y Papelería',
      descripcion: 'Insumos de oficina, papelería y gestión administrativa',
      cuenta_gasto_id: makeUuid('55000000', 5),
      activa: true,
      created_at: now,
    },
  ];

  const tiposSeed: Array<{ nombre: string; partidaIdx: number; especial?: boolean }> = [
    { nombre: 'Mercado y alimentos para familias', partidaIdx: 0 },
    { nombre: 'Medicinas y apoyo médico', partidaIdx: 0, especial: true },
    { nombre: 'Becas y útiles escolares', partidaIdx: 0 },
    { nombre: 'Asistencia funeraria o emergencia', partidaIdx: 0, especial: true },
    { nombre: 'Servicio eléctrico (CORPOELEC)', partidaIdx: 1 },
    { nombre: 'Agua potable / cisterna', partidaIdx: 1 },
    { nombre: 'Internet y telefonía', partidaIdx: 1 },
    { nombre: 'Aseo urbano y condominio', partidaIdx: 1 },
    { nombre: 'Plomería y electricidad menor', partidaIdx: 2 },
    { nombre: 'Mantenimiento de aires acondicionados', partidaIdx: 2 },
    { nombre: 'Artículos de limpieza y desinfección', partidaIdx: 2 },
    { nombre: 'Equipos de sonido y proyección', partidaIdx: 2, especial: true },
    { nombre: 'Material didáctico Escuela Dominical', partidaIdx: 3 },
    { nombre: 'Logística de retiros y campamentos', partidaIdx: 3 },
    { nombre: 'Apoyo a misiones y plantación', partidaIdx: 3, especial: true },
    { nombre: 'Refrigerios de reuniones y eventos', partidaIdx: 3 },
    { nombre: 'Papelería, tóner e impresiones', partidaIdx: 4 },
    { nombre: 'Honorarios contables y legales', partidaIdx: 4, especial: true },
    { nombre: 'Comisiones bancarias', partidaIdx: 4 },
    { nombre: 'Transporte y mensajería', partidaIdx: 4 },
  ];

  const tipos_gasto: TipoGastoEkklesia[] = tiposSeed.map((t, idx) => ({
    id: makeUuid('22222222', idx + 1),
    ong_id: ongId,
    codigo: `TG-${String(idx + 1).padStart(2, '0')}`,
    nombre: t.nombre,
    descripcion: null,
    partida_id: partidas[t.partidaIdx].id,
    partida_nombre: partidas[t.partidaIdx].nombre,
    requiere_autorizacion_especial: Boolean(t.especial),
    activa: true,
    created_at: now,
  }));

  const terceros: TerceroEkklesia[] = [
    {
      id: makeUuid('33333333', 1),
      ong_id: ongId,
      tipo: 'proveedor',
      nombre: 'CORPOELEC',
      rif_o_cedula: 'G-20010014-1',
      telefono: '0212-5020000',
      email: null,
      direccion: 'Caracas',
      activo: true,
    },
    {
      id: makeUuid('33333333', 2),
      ong_id: ongId,
      tipo: 'proveedor',
      nombre: 'Hidrocapital',
      rif_o_cedula: 'G-20000210-3',
      telefono: '0212-5051111',
      email: null,
      direccion: 'Caracas',
      activo: true,
    },
    {
      id: makeUuid('33333333', 3),
      ong_id: ongId,
      tipo: 'proveedor',
      nombre: 'Librería El Buen Samaritano',
      rif_o_cedula: 'J-31245678-9',
      telefono: '0414-2104455',
      email: 'ventas@samaritano.example',
      direccion: 'Av. Principal',
      activo: true,
    },
    {
      id: makeUuid('33333333', 4),
      ong_id: ongId,
      tipo: 'beneficiario',
      nombre: 'Familia Mendoza (Ayuda Social)',
      rif_o_cedula: 'V-14567890',
      telefono: '0412-3334455',
      email: null,
      direccion: 'Sector Centro',
      activo: true,
    },
    {
      id: makeUuid('33333333', 5),
      ong_id: ongId,
      tipo: 'proveedor',
      nombre: 'Ferretería Central',
      rif_o_cedula: 'J-40123456-0',
      telefono: '0212-4412233',
      email: null,
      direccion: 'Calle 4',
      activo: true,
    },
  ];

  const cuentas_pago: CuentaPagoEkklesia[] = [
    {
      id: makeUuid('44444444', 1),
      ong_id: ongId,
      tipo: 'banco',
      nombre: 'Banco Mercantil (VES)',
      numero_cuenta: '0105-0012-34-1234567890',
      moneda: 'VES',
      cuenta_contable_id: makeUuid('11100000', 1),
      saldo_actual_usd: 2400,
      activa: true,
    },
    {
      id: makeUuid('44444444', 2),
      ong_id: ongId,
      tipo: 'banco',
      nombre: 'Banesco Cuenta Custodia (USD)',
      numero_cuenta: '0134-0099-11-9876543210',
      moneda: 'USD',
      cuenta_contable_id: makeUuid('11100000', 2),
      saldo_actual_usd: 4850,
      activa: true,
    },
    {
      id: makeUuid('44444444', 3),
      ong_id: ongId,
      tipo: 'caja',
      nombre: 'Caja Principal Templo (USD)',
      numero_cuenta: null,
      moneda: 'USD',
      cuenta_contable_id: makeUuid('11010000', 1),
      saldo_actual_usd: 950,
      activa: true,
    },
    {
      id: makeUuid('44444444', 4),
      ong_id: ongId,
      tipo: 'caja',
      nombre: 'Caja Chica Administración',
      numero_cuenta: null,
      moneda: 'USD',
      cuenta_contable_id: makeUuid('11010000', 2),
      saldo_actual_usd: 320,
      activa: true,
    },
    {
      id: makeUuid('44444444', 5),
      ong_id: ongId,
      tipo: 'caja',
      nombre: 'Caja Chica Ministerios',
      numero_cuenta: null,
      moneda: 'VES',
      cuenta_contable_id: makeUuid('11010000', 3),
      saldo_actual_usd: 280,
      activa: true,
    },
  ];

  const politica_firmas: PoliticaFirmasEkklesia = {
    id: makeUuid('55555555', 1),
    ong_id: ongId,
    combinacion_firmantes: 'admin_tesorero',
    modo_segunda_firma: 'advertir',
    monto_minimo_usd: 100,
    activa: true,
    updated_at: now,
  };

  const presupuestos: PresupuestoPartidaV2[] = [
    {
      id: makeUuid('66666666', 1),
      ong_id: ongId,
      partida_id: partidas[0].id,
      partida_codigo: partidas[0].codigo,
      partida_nombre: partidas[0].nombre,
      tipo_periodo: 'mensual',
      periodo: currentMonth,
      monto_asignado: 1200,
      monto_comprometido: 0,
      monto_ejecutado: 350,
      saldo_disponible: 850,
    },
    {
      id: makeUuid('66666666', 2),
      ong_id: ongId,
      partida_id: partidas[1].id,
      partida_codigo: partidas[1].codigo,
      partida_nombre: partidas[1].nombre,
      tipo_periodo: 'mensual',
      periodo: currentMonth,
      monto_asignado: 600,
      monto_comprometido: 0,
      monto_ejecutado: 480,
      saldo_disponible: 120,
    },
    {
      id: makeUuid('66666666', 3),
      ong_id: ongId,
      partida_id: partidas[2].id,
      partida_codigo: partidas[2].codigo,
      partida_nombre: partidas[2].nombre,
      tipo_periodo: 'mensual',
      periodo: currentMonth,
      monto_asignado: 800,
      monto_comprometido: 0,
      monto_ejecutado: 210,
      saldo_disponible: 590,
    },
    {
      id: makeUuid('66666666', 4),
      ong_id: ongId,
      partida_id: partidas[3].id,
      partida_codigo: partidas[3].codigo,
      partida_nombre: partidas[3].nombre,
      tipo_periodo: 'mensual',
      periodo: currentMonth,
      monto_asignado: 900,
      monto_comprometido: 0,
      monto_ejecutado: 150,
      saldo_disponible: 750,
    },
    {
      id: makeUuid('66666666', 5),
      ong_id: ongId,
      partida_id: partidas[4].id,
      partida_codigo: partidas[4].codigo,
      partida_nombre: partidas[4].nombre,
      tipo_periodo: 'mensual',
      periodo: currentMonth,
      monto_asignado: 400,
      monto_comprometido: 0,
      monto_ejecutado: 95,
      saldo_disponible: 305,
    },
  ];

  return {
    partidas,
    tipos_gasto,
    terceros,
    cuentas_pago,
    politica_firmas,
    presupuestos,
    solicitudes: [],
    ordenes_pago: [],
    firmas: [],
    pagos: [],
    anticipos: [],
    op_seq: 1,
    tasa_bcv_actual: 52.5,
  };
}

function readSimState(ongId?: string | null): SimV2State {
  const targetOng = ongId || DEFAULT_SIM_ONG;
  try {
    const raw = window.localStorage.getItem(V2_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as SimV2State;
      if (parsed && Array.isArray(parsed.partidas) && parsed.partidas.length > 0) {
        return parsed;
      }
    }
  } catch (err) {
    console.warn('No se pudo leer el estado simulado v2 de localStorage:', err);
  }
  const seeded = buildInitialSimState(targetOng);
  writeSimState(seeded);
  return seeded;
}

function writeSimState(state: SimV2State): void {
  try {
    window.localStorage.setItem(V2_STORAGE_KEY, JSON.stringify(state));
  } catch (err) {
    console.warn('No se pudo guardar el estado simulado v2 en localStorage:', err);
  }
}

function formatNumeroOp(seq: number, dateStr: string): string {
  const year = dateStr.slice(0, 4) || String(new Date().getFullYear());
  return `OP-${year}-${String(seq).padStart(5, '0')}`;
}

function resolveSignatureRequirement(
  politica: PoliticaFirmasEkklesia,
  montoUsd: number,
): { requiereSegunda: boolean; firmasRequeridas: number } {
  const superaMinimo = politica.activa && montoUsd >= politica.monto_minimo_usd;
  return {
    requiereSegunda: superaMinimo,
    firmasRequeridas: superaMinimo ? 2 : 1,
  };
}

async function notifySignatureBestEffort(payload: {
  ongId: string;
  numeroOp: string;
  descripcion: string;
  montoUsd: number;
  modo: 'exigir' | 'advertir';
  combinacionFirmantes: string;
}): Promise<void> {
  if (supabaseConfig.isSimulationMode) return;
  try {
    await supabase.functions.invoke('notify-expense-signature', {
      body: payload,
    });
  } catch (err) {
    console.warn('Notificación de firma best-effort falló sin bloquear el gasto:', err);
  }
}

function applyBudgetExecutionSim(
  state: SimV2State,
  partidaId: string,
  montoUsd: number,
  autorizarSobregiro: boolean,
  justificacion: string | null,
  comprometidoPrevio = 0,
): { enSobregiro: boolean } {
  const budget = state.presupuestos.find((b) => b.partida_id === partidaId);
  if (!budget) return { enSobregiro: false };

  const deltaNeto = roundV2Currency(montoUsd - comprometidoPrevio);
  const impact = calculatePartidaBudgetImpact(budget, deltaNeto);
  if (impact.enSobregiro && !autorizarSobregiro) {
    throw new Error(
      `Sobregiro presupuestario en partida (${impact.montoSobregiro.toFixed(2)} USD). Requiere autorización y justificación.`,
    );
  }
  if (impact.enSobregiro && !justificacion) {
    throw new Error('Debe indicar la justificación del sobregiro presupuestario.');
  }

  budget.monto_comprometido = Math.max(
    0,
    roundV2Currency(budget.monto_comprometido - comprometidoPrevio),
  );
  budget.monto_ejecutado = roundV2Currency(budget.monto_ejecutado + montoUsd);
  budget.saldo_disponible = roundV2Currency(
    budget.monto_asignado - budget.monto_ejecutado - budget.monto_comprometido,
  );
  return { enSobregiro: impact.enSobregiro };
}

export const ekklesiaV2Api = {
  async getOverview(ongId?: string | null): Promise<EkklesiaV2Overview> {
    if (supabaseConfig.isSimulationMode) {
      const state = readSimState(ongId);
      return {
        partidas: state.partidas,
        tipos_gasto: state.tipos_gasto,
        terceros: state.terceros,
        cuentas_pago: state.cuentas_pago,
        politica_firmas: state.politica_firmas,
        presupuestos: state.presupuestos,
        solicitudes: state.solicitudes,
        ordenes_pago: state.ordenes_pago,
        firmas: state.firmas,
        pagos: state.pagos,
        anticipos: state.anticipos,
        tasa_bcv_actual: state.tasa_bcv_actual,
      };
    }

    return getAuthenticated<EkklesiaV2Overview>(
      '/api/expenses/v2/overview',
      'No se pudo cargar el módulo de gastos Ekklesia v2.',
      ongId,
    );
  },

  async registerDirectExpense(
    input: DirectExpenseV2Command,
    actor: EkklesiaV2ActorContext = {},
  ): Promise<DirectExpenseV2Response> {
    const cmd = parseDirectExpenseV2Command(input);

    if (!supabaseConfig.isSimulationMode) {
      const res = await postAuthenticated<DirectExpenseV2Response>(
        '/api/expenses/v2/direct',
        cmd,
        'No se pudo registrar el gasto directo.',
        actor.ongId,
      );
      if (res.requiere_segunda_firma && actor.ongId) {
        void notifySignatureBestEffort({
          ongId: actor.ongId,
          numeroOp: res.orden_pago.numero_op,
          descripcion: res.orden_pago.descripcion,
          montoUsd: res.orden_pago.monto_usd,
          modo: res.modo_segunda_firma,
          combinacionFirmantes: 'admin_tesorero',
        });
      }
      return res;
    }

    const state = readSimState(actor.ongId);
    const ongId = actor.ongId || DEFAULT_SIM_ONG;
    const now = new Date().toISOString();
    const montoUsd = computeV2AmountUsd(cmd.moneda_original, cmd.monto_original, cmd.tasa_bcv);

    const { enSobregiro } = applyBudgetExecutionSim(
      state,
      cmd.partida_id,
      montoUsd,
      cmd.autorizar_sobregiro,
      cmd.justificacion_sobregiro,
    );

    const { requiereSegunda, firmasRequeridas } = resolveSignatureRequirement(
      state.politica_firmas,
      montoUsd,
    );
    const modo = state.politica_firmas.modo_segunda_firma;
    const bloquearPorFirma = requiereSegunda && modo === 'exigir';
    const sinSegundaFirma = requiereSegunda && modo === 'advertir';

    if (cmd.pagar_ahora && bloquearPorFirma) {
      throw new Error(
        'La política de firmas exige una segunda firma antes de efectuar el pago de este monto.',
      );
    }

    const gastoId = crypto.randomUUID();
    const opId = crypto.randomUUID();
    const numeroOp = formatNumeroOp(state.op_seq, cmd.fecha_gasto);
    state.op_seq += 1;

    const terceroObj = cmd.tercero_id ? state.terceros.find((t) => t.id === cmd.tercero_id) : null;

    const op: OrdenPagoEkklesia = {
      id: opId,
      ong_id: ongId,
      numero_op: numeroOp,
      solicitud_id: null,
      gasto_id: gastoId,
      tercero_id: cmd.tercero_id,
      tercero_nombre: cmd.tercero_nombre ?? terceroObj?.nombre ?? null,
      partida_id: cmd.partida_id,
      tipo_gasto_id: cmd.tipo_gasto_id,
      descripcion: cmd.descripcion,
      moneda_original: cmd.moneda_original,
      monto_original: cmd.monto_original,
      tasa_bcv: cmd.tasa_bcv,
      monto_usd: montoUsd,
      monto_pagado_usd: cmd.pagar_ahora ? montoUsd : 0,
      saldo_pendiente_usd: cmd.pagar_ahora ? 0 : montoUsd,
      estado: cmd.pagar_ahora ? 'pagada' : bloquearPorFirma ? 'pendiente_firmas' : 'emitida',
      sin_segunda_firma: sinSegundaFirma,
      en_sobregiro: enSobregiro,
      firmas_requeridas: firmasRequeridas,
      firmas_completadas: 1,
      fecha_emision: cmd.fecha_gasto,
      documento: cmd.documento,
      justificacion_sobregiro: cmd.justificacion_sobregiro,
      asiento_gasto_id: crypto.randomUUID(),
      created_at: now,
    };

    const firma1: FirmaGasto = {
      id: crypto.randomUUID(),
      ong_id: ongId,
      gasto_id: gastoId,
      orden_pago_id: opId,
      firmante_id: actor.userId || 'sim-user',
      firmante_nombre: actor.nombre || 'Usuario Ekklesia',
      rol_firmante: simulatedSignerRole(actor, 'tesorero'),
      numero_firma: 1,
      observacion: 'Registro directo',
      firmado_at: now,
    };
    state.firmas.unshift(firma1);

    let pago: PagoEkklesia | null = null;
    if (cmd.pagar_ahora && cmd.cuenta_pago_id) {
      const cuenta = state.cuentas_pago.find((c) => c.id === cmd.cuenta_pago_id);
      if (!cuenta) throw new Error('Cuenta de pago no encontrada.');
      cuenta.saldo_actual_usd = roundV2Currency(cuenta.saldo_actual_usd - montoUsd);
      pago = {
        id: crypto.randomUUID(),
        ong_id: ongId,
        gasto_id: gastoId,
        orden_pago_id: opId,
        cuenta_pago_id: cuenta.id,
        cuenta_pago_nombre: cuenta.nombre,
        fecha_pago: cmd.fecha_gasto,
        moneda_original: cmd.moneda_original,
        monto_original: cmd.monto_original,
        tasa_bcv_pago: cmd.tasa_bcv,
        monto_usd: montoUsd,
        referencia_pago: cmd.referencia_pago || 'PAGO-DIRECTO',
        asiento_pago_id: crypto.randomUUID(),
        registrado_por: actor.userId || 'sim-user',
        created_at: now,
      };
      state.pagos.unshift(pago);
    }

    state.ordenes_pago.unshift(op);
    writeSimState(state);

    return {
      gasto_id: gastoId,
      orden_pago: op,
      pago,
      requiere_segunda_firma: requiereSegunda,
      modo_segunda_firma: modo,
    };
  },

  async submitLeaderRequest(
    input: LeaderRequestV2Command,
    actor: EkklesiaV2ActorContext = {},
  ): Promise<LeaderRequestV2Response> {
    const cmd = parseLeaderRequestV2Command(input);

    if (!supabaseConfig.isSimulationMode) {
      return postAuthenticated<LeaderRequestV2Response>(
        '/api/expenses/v2/solicitudes',
        cmd,
        'No se pudo enviar la solicitud de gasto.',
        actor.ongId,
      );
    }

    const state = readSimState(actor.ongId);
    const ongId = actor.ongId || DEFAULT_SIM_ONG;
    const now = new Date().toISOString();
    const montoUsd = computeV2AmountUsd(cmd.moneda_original, cmd.monto_original, cmd.tasa_bcv);

    const budget = state.presupuestos.find((b) => b.partida_id === cmd.partida_id);
    const impact = calculatePartidaBudgetImpact(budget, montoUsd);
    if (budget) {
      budget.monto_comprometido = roundV2Currency(budget.monto_comprometido + montoUsd);
      budget.saldo_disponible = roundV2Currency(
        budget.monto_asignado - budget.monto_ejecutado - budget.monto_comprometido,
      );
    }

    const terceroObj = cmd.tercero_id ? state.terceros.find((t) => t.id === cmd.tercero_id) : null;

    const solicitud: SolicitudGastoEkklesia = {
      id: crypto.randomUUID(),
      ong_id: ongId,
      codigo: `SOL-${String(state.solicitudes.length + 1).padStart(4, '0')}`,
      solicitante_id: actor.userId || 'sim-lider',
      solicitante_nombre: actor.nombre || 'Líder de Ministerio',
      ministerio_o_fondo: cmd.ministerio_o_fondo,
      tipo_gasto_id: cmd.tipo_gasto_id,
      partida_id: cmd.partida_id,
      tercero_id: cmd.tercero_id,
      tercero_nombre: cmd.tercero_nombre ?? terceroObj?.nombre ?? null,
      descripcion: cmd.descripcion,
      moneda_original: cmd.moneda_original,
      monto_original: cmd.monto_original,
      tasa_bcv: cmd.tasa_bcv,
      monto_usd: montoUsd,
      fecha_gasto: cmd.fecha_gasto,
      documento: cmd.documento,
      estado: 'solicitada',
      orden_pago_id: null,
      orden_pago_codigo: null,
      gasto_id: null,
      motivo_rechazo: null,
      en_sobregiro: impact.enSobregiro,
      justificacion_sobregiro: null,
      created_at: now,
    };

    state.solicitudes.unshift(solicitud);
    writeSimState(state);
    return { solicitud };
  },

  async emitOpFromRequest(
    solicitudId: string,
    input: EmitOpFromRequestV2Command,
    actor: EkklesiaV2ActorContext = {},
  ): Promise<EmitOpV2Response> {
    const cmd = parseEmitOpFromRequestV2Command(input);

    if (!supabaseConfig.isSimulationMode) {
      const res = await postAuthenticated<EmitOpV2Response>(
        `/api/expenses/v2/solicitudes/${solicitudId}/emitir-op`,
        cmd,
        'No se pudo emitir la orden de pago.',
        actor.ongId,
      );
      if (res.requiere_segunda_firma && actor.ongId) {
        void notifySignatureBestEffort({
          ongId: actor.ongId,
          numeroOp: res.orden_pago.numero_op,
          descripcion: res.orden_pago.descripcion,
          montoUsd: res.orden_pago.monto_usd,
          modo: res.modo_segunda_firma,
          combinacionFirmantes: 'admin_tesorero',
        });
      }
      return res;
    }

    const state = readSimState(actor.ongId);
    const ongId = actor.ongId || DEFAULT_SIM_ONG;
    const now = new Date().toISOString();
    const solicitud = state.solicitudes.find((s) => s.id === solicitudId);
    if (!solicitud) throw new Error('Solicitud no encontrada.');
    if (solicitud.estado !== 'solicitada') {
      throw new Error('Solo se puede emitir OP para solicitudes en estado solicitada.');
    }

    const { enSobregiro } = applyBudgetExecutionSim(
      state,
      solicitud.partida_id,
      solicitud.monto_usd,
      cmd.autorizar_sobregiro,
      cmd.justificacion_sobregiro,
      solicitud.monto_usd,
    );

    const { requiereSegunda, firmasRequeridas } = resolveSignatureRequirement(
      state.politica_firmas,
      solicitud.monto_usd,
    );
    const modo = state.politica_firmas.modo_segunda_firma;
    const bloquearPorFirma = requiereSegunda && modo === 'exigir';
    const sinSegundaFirma = requiereSegunda && modo === 'advertir';

    if (cmd.pagar_ahora && bloquearPorFirma) {
      throw new Error('La política exige segunda firma antes de pagar esta OP.');
    }

    const gastoId = crypto.randomUUID();
    const opId = crypto.randomUUID();
    const numeroOp = formatNumeroOp(state.op_seq, solicitud.fecha_gasto);
    state.op_seq += 1;

    const op: OrdenPagoEkklesia = {
      id: opId,
      ong_id: ongId,
      numero_op: numeroOp,
      solicitud_id: solicitud.id,
      gasto_id: gastoId,
      tercero_id: solicitud.tercero_id,
      tercero_nombre: solicitud.tercero_nombre,
      partida_id: solicitud.partida_id,
      tipo_gasto_id: solicitud.tipo_gasto_id,
      descripcion: solicitud.descripcion,
      moneda_original: solicitud.moneda_original,
      monto_original: solicitud.monto_original,
      tasa_bcv: solicitud.tasa_bcv,
      monto_usd: solicitud.monto_usd,
      monto_pagado_usd: cmd.pagar_ahora ? solicitud.monto_usd : 0,
      saldo_pendiente_usd: cmd.pagar_ahora ? 0 : solicitud.monto_usd,
      estado: cmd.pagar_ahora ? 'pagada' : bloquearPorFirma ? 'pendiente_firmas' : 'emitida',
      sin_segunda_firma: sinSegundaFirma,
      en_sobregiro: enSobregiro,
      firmas_requeridas: firmasRequeridas,
      firmas_completadas: 1,
      fecha_emision: now.slice(0, 10),
      documento: solicitud.documento,
      justificacion_sobregiro: cmd.justificacion_sobregiro,
      asiento_gasto_id: crypto.randomUUID(),
      created_at: now,
    };

    state.firmas.unshift({
      id: crypto.randomUUID(),
      ong_id: ongId,
      gasto_id: gastoId,
      orden_pago_id: opId,
      firmante_id: actor.userId || 'sim-tesorero',
      firmante_nombre: actor.nombre || 'Tesorería',
      rol_firmante: simulatedSignerRole(actor, 'tesorero'),
      numero_firma: 1,
      observacion: 'Emisión de OP desde solicitud',
      firmado_at: now,
    });

    let pago: PagoEkklesia | null = null;
    if (cmd.pagar_ahora && cmd.cuenta_pago_id) {
      const cuenta = state.cuentas_pago.find((c) => c.id === cmd.cuenta_pago_id);
      if (!cuenta) throw new Error('Cuenta de pago no encontrada.');
      cuenta.saldo_actual_usd = roundV2Currency(cuenta.saldo_actual_usd - solicitud.monto_usd);
      pago = {
        id: crypto.randomUUID(),
        ong_id: ongId,
        gasto_id: gastoId,
        orden_pago_id: opId,
        cuenta_pago_id: cuenta.id,
        cuenta_pago_nombre: cuenta.nombre,
        fecha_pago: now.slice(0, 10),
        moneda_original: solicitud.moneda_original,
        monto_original: solicitud.monto_original,
        tasa_bcv_pago: solicitud.tasa_bcv,
        monto_usd: solicitud.monto_usd,
        referencia_pago: cmd.referencia_pago || 'PAGO-OP',
        asiento_pago_id: crypto.randomUUID(),
        registrado_por: actor.userId || 'sim-tesorero',
        created_at: now,
      };
      state.pagos.unshift(pago);
    }

    solicitud.estado = cmd.pagar_ahora
      ? 'pagada'
      : bloquearPorFirma
        ? 'pendiente_firmas'
        : 'con_op_emitida';
    solicitud.orden_pago_id = op.id;
    solicitud.orden_pago_codigo = op.numero_op;
    solicitud.gasto_id = gastoId;
    solicitud.en_sobregiro = enSobregiro;
    solicitud.justificacion_sobregiro = cmd.justificacion_sobregiro;
    solicitud.updated_at = now;

    state.ordenes_pago.unshift(op);
    writeSimState(state);

    return {
      solicitud,
      orden_pago: op,
      pago,
      requiere_segunda_firma: requiereSegunda,
      modo_segunda_firma: modo,
    };
  },

  async rejectRequest(
    solicitudId: string,
    input: RejectRequestV2Command,
    actor: EkklesiaV2ActorContext = {},
  ): Promise<{ solicitud: SolicitudGastoEkklesia }> {
    const cmd = parseRejectRequestV2Command(input);

    if (!supabaseConfig.isSimulationMode) {
      return postAuthenticated<{ solicitud: SolicitudGastoEkklesia }>(
        `/api/expenses/v2/solicitudes/${solicitudId}/rechazar`,
        cmd,
        'No se pudo rechazar la solicitud.',
        actor.ongId,
      );
    }

    const state = readSimState(actor.ongId);
    const solicitud = state.solicitudes.find((s) => s.id === solicitudId);
    if (!solicitud) throw new Error('Solicitud no encontrada.');
    if (solicitud.estado !== 'solicitada') {
      throw new Error('Solo se pueden rechazar solicitudes en estado solicitada.');
    }

    const budget = state.presupuestos.find((b) => b.partida_id === solicitud.partida_id);
    if (budget) {
      budget.monto_comprometido = Math.max(
        0,
        roundV2Currency(budget.monto_comprometido - solicitud.monto_usd),
      );
      budget.saldo_disponible = roundV2Currency(
        budget.monto_asignado - budget.monto_ejecutado - budget.monto_comprometido,
      );
    }

    solicitud.estado = 'rechazada';
    solicitud.motivo_rechazo = cmd.motivo;
    solicitud.updated_at = new Date().toISOString();
    writeSimState(state);
    return { solicitud };
  },

  async signExpense(
    input: SignExpenseV2Command,
    actor: EkklesiaV2ActorContext = {},
  ): Promise<SignExpenseV2Response> {
    const cmd = parseSignExpenseV2Command(input);

    if (!supabaseConfig.isSimulationMode) {
      return postAuthenticated<SignExpenseV2Response>(
        '/api/expenses/v2/firmar',
        cmd,
        'No se pudo registrar la firma.',
        actor.ongId,
      );
    }

    const state = readSimState(actor.ongId);
    const ongId = actor.ongId || DEFAULT_SIM_ONG;
    const now = new Date().toISOString();
    const op = state.ordenes_pago.find(
      (o) => o.gasto_id === cmd.gasto_id || (cmd.orden_pago_id && o.id === cmd.orden_pago_id),
    );
    if (!op) throw new Error('Orden de pago no encontrada.');

    const existingCount = state.firmas.filter((f) => f.gasto_id === op.gasto_id).length;
    const numeroFirma: 1 | 2 = existingCount >= 1 ? 2 : 1;

    const firma: FirmaGasto = {
      id: crypto.randomUUID(),
      ong_id: ongId,
      gasto_id: op.gasto_id,
      orden_pago_id: op.id,
      firmante_id: actor.userId || 'sim-firmante',
      firmante_nombre: actor.nombre || 'Firmante Autorizado',
      rol_firmante: simulatedSignerRole(actor, 'pastor'),
      numero_firma: numeroFirma,
      observacion: cmd.observacion,
      firmado_at: now,
    };
    state.firmas.unshift(firma);

    op.firmas_completadas = Math.min(op.firmas_requeridas, existingCount + 1);
    if (op.firmas_completadas >= op.firmas_requeridas) {
      op.sin_segunda_firma = false;
      if (op.estado === 'pendiente_firmas') {
        op.estado = op.saldo_pendiente_usd === 0 ? 'pagada' : 'emitida';
      }
      if (op.solicitud_id) {
        const sol = state.solicitudes.find((s) => s.id === op.solicitud_id);
        if (sol && sol.estado === 'pendiente_firmas') {
          sol.estado = op.saldo_pendiente_usd === 0 ? 'pagada' : 'con_op_emitida';
        }
      }
    }
    op.updated_at = now;
    writeSimState(state);
    return { firma, orden_pago: op };
  },

  async correctExpense(
    input: CorrectExpenseV2Command,
    actor: EkklesiaV2ActorContext = {},
  ): Promise<CorrectExpenseV2Response> {
    const cmd = parseCorrectExpenseV2Command(input);

    if (!supabaseConfig.isSimulationMode) {
      return postAuthenticated<CorrectExpenseV2Response>(
        '/api/expenses/v2/corregir',
        cmd,
        'No se pudo corregir el gasto.',
        actor.ongId,
      );
    }

    const state = readSimState(actor.ongId);
    const oldOp = state.ordenes_pago.find((o) => o.gasto_id === cmd.gasto_id);
    if (!oldOp) throw new Error('Orden de pago original no encontrada.');
    if (oldOp.estado === 'anulada') {
      throw new Error('Esta orden de pago ya fue anulada/corregida.');
    }

    // Reversar presupuesto del gasto anulado
    const oldBudget = state.presupuestos.find((b) => b.partida_id === oldOp.partida_id);
    if (oldBudget) {
      oldBudget.monto_ejecutado = Math.max(
        0,
        roundV2Currency(oldBudget.monto_ejecutado - oldOp.monto_usd),
      );
      oldBudget.saldo_disponible = roundV2Currency(
        oldBudget.monto_asignado - oldBudget.monto_ejecutado - oldBudget.monto_comprometido,
      );
    }

    oldOp.estado = 'anulada';
    oldOp.saldo_pendiente_usd = 0;
    oldOp.updated_at = new Date().toISOString();
    writeSimState(state);

    const created = await this.registerDirectExpense(cmd.nuevo_gasto, actor);
    return {
      gasto_anulado_id: oldOp.gasto_id,
      asiento_reversa_id: crypto.randomUUID(),
      nuevo_gasto_id: created.gasto_id,
      nueva_orden_pago: created.orden_pago,
    };
  },

  async editNonAccounting(
    input: EditNonAccountingV2Command,
    actor: EkklesiaV2ActorContext = {},
  ): Promise<{ orden_pago: OrdenPagoEkklesia }> {
    const cmd = parseEditNonAccountingV2Command(input);

    if (!supabaseConfig.isSimulationMode) {
      return postAuthenticated<{ orden_pago: OrdenPagoEkklesia }>(
        '/api/expenses/v2/editar',
        cmd,
        'No se pudieron actualizar los datos del gasto.',
        actor.ongId,
      );
    }

    const state = readSimState(actor.ongId);
    const op = state.ordenes_pago.find((o) => o.gasto_id === cmd.gasto_id);
    if (!op) throw new Error('Orden de pago no encontrada.');

    op.descripcion = cmd.descripcion;
    op.tercero_id = cmd.tercero_id;
    op.tercero_nombre = cmd.tercero_nombre;
    op.documento = cmd.documento;
    op.updated_at = new Date().toISOString();
    writeSimState(state);
    return { orden_pago: op };
  },

  async upsertTercero(
    ongId: string,
    payload: {
      id?: string;
      tipo: TerceroEkklesia['tipo'];
      nombre: string;
      rif_o_cedula?: string | null;
      telefono?: string | null;
      email?: string | null;
      direccion?: string | null;
      activo?: boolean;
    },
  ): Promise<TerceroEkklesia> {
    if (!payload.nombre.trim())
      throw new Error('El nombre del proveedor/beneficiario es obligatorio.');
    if (supabaseConfig.isSimulationMode) {
      const state = readSimState(ongId);
      const now = new Date().toISOString();
      const existing = payload.id ? state.terceros.find((t) => t.id === payload.id) : null;
      if (existing) {
        existing.tipo = payload.tipo;
        existing.nombre = payload.nombre.trim();
        existing.rif_o_cedula = payload.rif_o_cedula ?? null;
        existing.telefono = payload.telefono ?? null;
        existing.email = payload.email ?? null;
        existing.direccion = payload.direccion ?? null;
        existing.activo = payload.activo ?? true;
        existing.updated_at = now;
        writeSimState(state);
        return existing;
      }
      const created: TerceroEkklesia = {
        id: crypto.randomUUID(),
        ong_id: ongId,
        tipo: payload.tipo,
        nombre: payload.nombre.trim(),
        rif_o_cedula: payload.rif_o_cedula ?? null,
        telefono: payload.telefono ?? null,
        email: payload.email ?? null,
        direccion: payload.direccion ?? null,
        activo: payload.activo ?? true,
        created_at: now,
      };
      state.terceros.unshift(created);
      writeSimState(state);
      return created;
    }

    const rifValue = payload.rif_o_cedula?.trim() || null;
    const row = {
      ong_id: ongId,
      tipo: payload.tipo,
      nombre: payload.nombre.trim(),
      rif_o_cedula: rifValue,
      rif_cedula: rifValue,
      telefono: payload.telefono ?? null,
      email: payload.email ?? null,
      direccion: payload.direccion ?? null,
      activo: payload.activo ?? true,
    };
    const query = payload.id
      ? supabase.from('terceros_ekklesia').update(row).eq('id', payload.id).eq('ong_id', ongId)
      : supabase.from('terceros_ekklesia').insert(row);
    const { data, error } = await query.select('*').single();
    if (error || !data) throw new Error(error?.message || 'No se pudo guardar el proveedor.');
    return data as TerceroEkklesia;
  },

  async upsertTipoGasto(
    ongId: string,
    payload: {
      id?: string;
      nombre: string;
      partida_id: string;
      codigo?: string | null;
      descripcion?: string | null;
      requiere_autorizacion_especial?: boolean;
      activa?: boolean;
    },
  ): Promise<TipoGastoEkklesia> {
    if (!payload.nombre.trim()) throw new Error('El nombre del tipo de gasto es obligatorio.');
    if (supabaseConfig.isSimulationMode) {
      const state = readSimState(ongId);
      const partida = state.partidas.find((p) => p.id === payload.partida_id);
      const now = new Date().toISOString();
      const existing = payload.id ? state.tipos_gasto.find((t) => t.id === payload.id) : null;
      if (existing) {
        existing.nombre = payload.nombre.trim();
        existing.partida_id = payload.partida_id;
        existing.partida_nombre = partida?.nombre;
        existing.codigo = payload.codigo ?? existing.codigo;
        existing.descripcion = payload.descripcion ?? null;
        existing.requiere_autorizacion_especial = Boolean(payload.requiere_autorizacion_especial);
        existing.activa = payload.activa ?? true;
        existing.updated_at = now;
        writeSimState(state);
        return existing;
      }
      const created: TipoGastoEkklesia = {
        id: crypto.randomUUID(),
        ong_id: ongId,
        codigo: payload.codigo ?? `TG-${String(state.tipos_gasto.length + 1).padStart(2, '0')}`,
        nombre: payload.nombre.trim(),
        descripcion: payload.descripcion ?? null,
        partida_id: payload.partida_id,
        partida_nombre: partida?.nombre,
        requiere_autorizacion_especial: Boolean(payload.requiere_autorizacion_especial),
        activa: payload.activa ?? true,
        created_at: now,
      };
      state.tipos_gasto.unshift(created);
      writeSimState(state);
      return created;
    }

    let cuentaGastoId: string | undefined;
    if (!payload.id) {
      const { data: expenseAccount } = await supabase
        .from('plan_cuentas_ekklesia')
        .select('id')
        .eq('ong_id', ongId)
        .eq('tipo', 'gasto')
        .order('codigo', { ascending: true })
        .limit(1)
        .maybeSingle();
      if (expenseAccount?.id) {
        cuentaGastoId = String(expenseAccount.id);
      }
    }

    const isActive = payload.activa ?? true;
    const row = {
      ong_id: ongId,
      nombre: payload.nombre.trim(),
      partida_id: payload.partida_id,
      partida_default_id: payload.partida_id,
      ...(cuentaGastoId ? { cuenta_gasto_id: cuentaGastoId } : {}),
      codigo: payload.codigo ?? null,
      descripcion: payload.descripcion ?? null,
      requiere_autorizacion_especial: Boolean(payload.requiere_autorizacion_especial),
      activa: isActive,
      activo: isActive,
    };
    const query = payload.id
      ? supabase.from('tipos_gasto_ekklesia').update(row).eq('id', payload.id).eq('ong_id', ongId)
      : supabase.from('tipos_gasto_ekklesia').insert(row);
    const { data, error } = await query.select('*').single();
    if (error || !data) throw new Error(error?.message || 'No se pudo guardar el tipo de gasto.');
    return data as TipoGastoEkklesia;
  },

  async upsertPresupuestoPartida(
    ongId: string,
    payload: {
      id?: string;
      partida_id: string;
      tipo_periodo: 'mensual' | 'anual';
      periodo: string;
      ministerio_o_fondo?: string;
      monto_asignado: number;
    },
  ): Promise<PresupuestoPartidaV2> {
    if (!Number.isFinite(payload.monto_asignado) || payload.monto_asignado < 0) {
      throw new Error('El monto asignado debe ser mayor o igual a cero.');
    }
    const minNorm = (payload.ministerio_o_fondo ?? '').trim();
    if (supabaseConfig.isSimulationMode) {
      const state = readSimState(ongId);
      const partida = state.partidas.find((p) => p.id === payload.partida_id);
      const existing = state.presupuestos.find(
        (b) =>
          (payload.id && b.id === payload.id) ||
          (b.partida_id === payload.partida_id &&
            b.periodo === payload.periodo &&
            (b.ministerio_o_fondo ?? '') === minNorm),
      );
      if (existing) {
        existing.tipo_periodo = payload.tipo_periodo;
        existing.periodo = payload.periodo;
        existing.ministerio_o_fondo = minNorm;
        existing.monto_asignado = roundV2Currency(payload.monto_asignado);
        existing.saldo_disponible = roundV2Currency(
          existing.monto_asignado - existing.monto_ejecutado - existing.monto_comprometido,
        );
        writeSimState(state);
        return existing;
      }
      const created: PresupuestoPartidaV2 = {
        id: crypto.randomUUID(),
        ong_id: ongId,
        partida_id: payload.partida_id,
        partida_codigo: partida?.codigo,
        partida_nombre: partida?.nombre,
        tipo_periodo: payload.tipo_periodo,
        periodo: payload.periodo,
        ministerio_o_fondo: minNorm,
        monto_asignado: roundV2Currency(payload.monto_asignado),
        monto_comprometido: 0,
        monto_ejecutado: 0,
        saldo_disponible: roundV2Currency(payload.monto_asignado),
      };
      state.presupuestos.push(created);
      writeSimState(state);
      return created;
    }

    const montoAsignado = roundV2Currency(payload.monto_asignado);

    const existingQuery = supabase
      .from('presupuestos_ekklesia')
      .select('id, monto_comprometido, monto_ejecutado')
      .eq('ong_id', ongId)
      .eq('partida_id', payload.partida_id)
      .eq('tipo_periodo', payload.tipo_periodo)
      .eq('periodo', payload.periodo)
      .eq('ministerio_o_fondo', minNorm)
      .maybeSingle();

    const { data: existingRow } = await existingQuery;
    const mutation = existingRow?.id
      ? supabase
          .from('presupuestos_ekklesia')
          .update({ monto_asignado: montoAsignado })
          .eq('id', existingRow.id)
          .eq('ong_id', ongId)
      : supabase.from('presupuestos_ekklesia').insert({
          ong_id: ongId,
          partida_id: payload.partida_id,
          tipo_periodo: payload.tipo_periodo,
          periodo: payload.periodo,
          ministerio_o_fondo: minNorm,
          monto_asignado: montoAsignado,
        });

    const { data, error } = await mutation.select('*').single();
    if (error || !data) throw new Error(error?.message || 'No se pudo actualizar el presupuesto.');
    const saved = data as Record<string, unknown>;
    const asignado = Number(saved.monto_asignado ?? montoAsignado);
    const comprometido = Number(saved.monto_comprometido ?? 0);
    const ejecutado = Number(saved.monto_ejecutado ?? 0);
    return {
      ...(saved as unknown as PresupuestoPartidaV2),
      monto_asignado: asignado,
      monto_comprometido: comprometido,
      monto_ejecutado: ejecutado,
      saldo_disponible: roundV2Currency(asignado - comprometido - ejecutado),
    };
  },

  async savePresupuestoPartida(
    ongId: string,
    payload: {
      id?: string;
      partida_id: string;
      tipo_periodo: 'mensual' | 'anual';
      periodo: string;
      ministerio_o_fondo?: string;
      monto_asignado: number;
    },
  ): Promise<PresupuestoPartidaV2> {
    return this.upsertPresupuestoPartida(ongId, payload);
  },

  async upsertPoliticaFirmas(
    ongId: string,
    payload: Omit<PoliticaFirmasEkklesia, 'id' | 'ong_id' | 'updated_at'>,
  ): Promise<PoliticaFirmasEkklesia> {
    if (!Number.isFinite(payload.monto_minimo_usd) || payload.monto_minimo_usd < 0) {
      throw new Error('El monto mínimo debe ser mayor o igual a cero.');
    }
    if (supabaseConfig.isSimulationMode) {
      const state = readSimState(ongId);
      state.politica_firmas = {
        ...state.politica_firmas,
        ...payload,
        monto_minimo_usd: roundV2Currency(payload.monto_minimo_usd),
        updated_at: new Date().toISOString(),
      };
      writeSimState(state);
      return state.politica_firmas;
    }

    const { data, error } = await supabase
      .from('politica_firmas_ekklesia')
      .upsert(
        {
          ong_id: ongId,
          par_perfiles: payload.combinacion_firmantes,
          modo: payload.modo_segunda_firma,
          monto_minimo_usd: roundV2Currency(payload.monto_minimo_usd),
          activa: payload.activa,
        },
        { onConflict: 'ong_id' },
      )
      .select('*')
      .single();
    if (error || !data) {
      throw new Error(error?.message || 'No se pudo guardar la política de firmas.');
    }
    const saved = data as {
      ong_id: string;
      par_perfiles: PoliticaFirmasEkklesia['combinacion_firmantes'];
      modo: PoliticaFirmasEkklesia['modo_segunda_firma'];
      monto_minimo_usd: number;
      activa: boolean;
      updated_at?: string;
    };
    return {
      id: saved.ong_id,
      ong_id: saved.ong_id,
      combinacion_firmantes: saved.par_perfiles,
      modo_segunda_firma: saved.modo,
      monto_minimo_usd: Number(saved.monto_minimo_usd ?? 0),
      activa: Boolean(saved.activa),
      updated_at: saved.updated_at,
    };
  },

  async getDashboardData(
    periodo: DashboardPeriodo,
    ongId?: string | null,
  ): Promise<EkklesiaV2DashboardData> {
    const overview = await this.getOverview(ongId);
    const factor =
      periodo === 'mes_actual'
        ? 1
        : periodo === 'mes_anterior'
          ? 0.92
          : periodo === 'trimestre'
            ? 2.85
            : 11.2;

    const gastosPorPartida: PartidaGastoResumen[] = overview.partidas.map((p) => {
      const bud = overview.presupuestos.find((b) => b.partida_id === p.id);
      const asignado = roundV2Currency(
        (bud?.monto_asignado ?? 0) * (periodo === 'anio' ? 12 : periodo === 'trimestre' ? 3 : 1),
      );
      const ejecutado = roundV2Currency((bud?.monto_ejecutado ?? 0) * factor);
      const comprometido = roundV2Currency(bud?.monto_comprometido ?? 0);
      const disponible = roundV2Currency(asignado - ejecutado - comprometido);
      const pct = asignado > 0 ? roundV2Currency(((ejecutado + comprometido) / asignado) * 100) : 0;
      const semaforo: PartidaGastoResumen['estado_semaforo'] =
        disponible < 0 ? 'sobregiro' : pct >= 80 ? 'alerta' : 'normal';

      return {
        partida_id: p.id,
        partida_codigo: p.codigo,
        partida_nombre: p.nombre,
        asignado_usd: asignado,
        ejecutado_usd: ejecutado,
        comprometido_usd: comprometido,
        disponible_usd: disponible,
        porcentaje_ejecucion: pct,
        estado_semaforo: semaforo,
      };
    });

    const totalAsignado = roundV2Currency(
      gastosPorPartida.reduce((acc, g) => acc + g.asignado_usd, 0),
    );
    const totalEjecutado = roundV2Currency(
      gastosPorPartida.reduce((acc, g) => acc + g.ejecutado_usd, 0),
    );
    const totalComprometido = roundV2Currency(
      gastosPorPartida.reduce((acc, g) => acc + g.comprometido_usd, 0),
    );
    const pctGlobal =
      totalAsignado > 0
        ? roundV2Currency(((totalEjecutado + totalComprometido) / totalAsignado) * 100)
        : 0;
    const semaforoGlobal: 'normal' | 'alerta' | 'sobregiro' =
      totalEjecutado + totalComprometido > totalAsignado
        ? 'sobregiro'
        : pctGlobal >= 80
          ? 'alerta'
          : 'normal';

    const baseIngresos = roundV2Currency(4250 * factor);
    const diezmos = roundV2Currency(baseIngresos * 0.58);
    const ofrendas = roundV2Currency(baseIngresos * 0.27);
    const proTemplo = roundV2Currency(baseIngresos - diezmos - ofrendas);

    const pendientes = overview.solicitudes.filter((s) => s.estado === 'solicitada');
    const pendientesMonto = roundV2Currency(pendientes.reduce((acc, s) => acc + s.monto_usd, 0));

    return {
      periodo,
      tasa_bcv: overview.tasa_bcv_actual,
      total_ingresos_usd: baseIngresos,
      total_gastos_usd: totalEjecutado,
      ingresos_por_categoria: [
        { categoria: 'Diezmos', monto_usd: diezmos, porcentaje: 58 },
        { categoria: 'Ofrendas Generales', monto_usd: ofrendas, porcentaje: 27 },
        { categoria: 'Pro-Templo y Misiones', monto_usd: proTemplo, porcentaje: 15 },
      ],
      gastos_por_partida: gastosPorPartida,
      ejecucion_global: {
        asignado_usd: totalAsignado,
        ejecutado_usd: totalEjecutado,
        comprometido_usd: totalComprometido,
        porcentaje: pctGlobal,
        semaforo: semaforoGlobal,
      },
      partidas_alerta_sobregiro: gastosPorPartida.filter(
        (g) => g.estado_semaforo === 'sobregiro' || g.estado_semaforo === 'alerta',
      ),
      solicitudes_por_atender: pendientes.length,
      solicitudes_monto_usd: pendientesMonto,
      aportes_por_verificar: 3,
      aportes_por_verificar_usd: 420,
    };
  },

  async executePayOp(
    input: ExecutePayOpV2Command,
    actor: EkklesiaV2ActorContext = {},
  ): Promise<ExecutePayOpV2Response> {
    const cmd = parseExecutePayOpV2Command(input);

    if (!supabaseConfig.isSimulationMode) {
      return postAuthenticated<ExecutePayOpV2Response>(
        '/api/treasury/pagos',
        cmd,
        'No se pudo ejecutar el pago de la orden de pago.',
        actor.ongId,
      );
    }

    if (!hasAnyRole(simulatedRoles(actor), EKKLESIA_EXPENSE_MANAGE_ROLES)) {
      throw new Error('Solo el Tesorero o Administrador puede ejecutar pagos.');
    }

    const state = readSimState(actor.ongId);
    const ongId = actor.ongId || DEFAULT_SIM_ONG;
    const now = new Date().toISOString();

    const cuenta = state.cuentas_pago.find((c) => c.id === cmd.cuenta_pago_id && c.activa);
    if (!cuenta) {
      throw new Error('Cuenta de pago inválida o inactiva.');
    }

    const ref = cmd.referencia_bancaria?.trim() || null;
    const comp = cmd.comprobante_caja?.trim() || null;
    if (cuenta.tipo === 'banco') {
      if (!ref) {
        throw new Error('La referencia bancaria es obligatoria para pagos por banco.');
      }
      const duplicate = state.pagos.some(
        (p) =>
          p.cuenta_pago_id === cuenta.id && (p.referencia_bancaria ?? p.referencia_pago) === ref,
      );
      if (duplicate) {
        throw new Error(
          `La referencia bancaria ${ref} ya fue utilizada en la cuenta ${cuenta.nombre}.`,
        );
      }
    } else if (!comp) {
      throw new Error('El número de comprobante de caja es obligatorio para pagos en efectivo.');
    }

    let terceroId: string | null = null;
    let terceroNombre: string | null = null;
    let totalAplicadoUsd = 0;
    let totalVesEquiv = 0;
    let hasVesOp = false;

    const lockedOps: Array<{ op: OrdenPagoEkklesia; monto: number }> = [];
    for (const app of cmd.aplicaciones) {
      const op = state.ordenes_pago.find((o) => o.id === app.orden_pago_id);
      if (!op) {
        throw new Error(`Orden de pago ${app.orden_pago_id} no encontrada.`);
      }
      if (op.estado !== 'emitida' && op.estado !== 'parcialmente_pagada') {
        throw new Error(`La OP ${op.numero_op} no admite pagos en estado ${op.estado}.`);
      }
      if (terceroId === null) {
        terceroId = op.tercero_id;
        terceroNombre = op.tercero_nombre;
      } else if (terceroId !== op.tercero_id) {
        throw new Error(
          'Todas las órdenes de pago de un mismo pago deben pertenecer al mismo proveedor/beneficiario.',
        );
      }
      if (app.monto_aplicado_usd > op.saldo_pendiente_usd + 0.001) {
        throw new Error(
          `El monto aplicado (${app.monto_aplicado_usd.toFixed(2)}) excede el saldo pendiente (${op.saldo_pendiente_usd.toFixed(2)}) de la OP ${op.numero_op}.`,
        );
      }
      totalAplicadoUsd = roundV2Currency(totalAplicadoUsd + app.monto_aplicado_usd);
      if (op.moneda_original === 'VES') {
        hasVesOp = true;
        totalVesEquiv = roundV2Currency(
          totalVesEquiv + (app.monto_aplicado_usd / op.monto_usd) * op.monto_original,
        );
      }
      lockedOps.push({ op, monto: app.monto_aplicado_usd });
    }

    let montoPagadoMoneda: number;
    let montoPagadoUsd: number;
    if (cuenta.moneda === 'VES') {
      if (!cmd.tasa_bcv_pago || cmd.tasa_bcv_pago <= 0) {
        throw new Error('Debe indicar una tasa BCV de pago válida (> 0) para cuentas en VES.');
      }
      montoPagadoMoneda =
        cmd.monto_pagado_moneda && cmd.monto_pagado_moneda > 0
          ? roundV2Currency(cmd.monto_pagado_moneda)
          : hasVesOp && totalVesEquiv > 0
            ? totalVesEquiv
            : roundV2Currency(totalAplicadoUsd * cmd.tasa_bcv_pago);
      montoPagadoUsd = roundV2Currency(montoPagadoMoneda / cmd.tasa_bcv_pago);
    } else {
      montoPagadoMoneda =
        cmd.monto_pagado_moneda && cmd.monto_pagado_moneda > 0
          ? roundV2Currency(cmd.monto_pagado_moneda)
          : totalAplicadoUsd;
      montoPagadoUsd = montoPagadoMoneda;
    }

    const diferencialCambiarioUsd = roundV2Currency(montoPagadoUsd - totalAplicadoUsd);
    const pagoId = crypto.randomUUID();
    const codigo = `PAG-${String(state.pagos.length + 1).padStart(4, '0')}`;
    const aplicacionesOut: PagoAplicacionEkklesia[] = [];

    for (const { op, monto } of lockedOps) {
      op.monto_pagado_usd = roundV2Currency(op.monto_pagado_usd + monto);
      op.saldo_pendiente_usd = roundV2Currency(Math.max(0, op.monto_usd - op.monto_pagado_usd));
      op.estado = op.saldo_pendiente_usd <= 0 ? 'pagada' : 'parcialmente_pagada';
      op.updated_at = now;

      const bud = state.presupuestos.find((b) => b.partida_id === op.partida_id);
      if (bud) {
        bud.monto_comprometido = Math.max(0, roundV2Currency(bud.monto_comprometido - monto));
        bud.monto_ejecutado = roundV2Currency(bud.monto_ejecutado + monto);
        bud.saldo_disponible = roundV2Currency(
          bud.monto_asignado - bud.monto_ejecutado - bud.monto_comprometido,
        );
      }

      if (op.solicitud_id && op.estado === 'pagada') {
        const sol = state.solicitudes.find((s) => s.id === op.solicitud_id);
        if (sol) {
          sol.estado = 'pagada';
          sol.updated_at = now;
        }
      }

      aplicacionesOut.push({
        id: crypto.randomUUID(),
        pago_id: pagoId,
        orden_pago_id: op.id,
        numero_op: op.numero_op,
        monto_aplicado_usd: monto,
        estado_op: op.estado,
      });
    }

    cuenta.saldo_actual_usd = roundV2Currency(cuenta.saldo_actual_usd - montoPagadoUsd);

    const pago: PagoEkklesia = {
      id: pagoId,
      ong_id: ongId,
      codigo,
      gasto_id: lockedOps[0].op.gasto_id,
      orden_pago_id: lockedOps.length === 1 ? lockedOps[0].op.id : null,
      tercero_id: terceroId,
      tercero_nombre: terceroNombre,
      cuenta_pago_id: cuenta.id,
      cuenta_pago_nombre: cuenta.nombre,
      fecha_pago: cmd.fecha_pago,
      moneda_original: cuenta.moneda,
      moneda_pago: cuenta.moneda,
      monto_original: montoPagadoMoneda,
      monto_pagado_moneda: montoPagadoMoneda,
      tasa_bcv_pago: cmd.tasa_bcv_pago,
      monto_usd: montoPagadoUsd,
      monto_pagado_usd: montoPagadoUsd,
      diferencial_cambiario_usd: diferencialCambiarioUsd,
      referencia_pago: (cuenta.tipo === 'banco' ? ref : comp) ?? '',
      referencia_bancaria: cuenta.tipo === 'banco' ? ref : null,
      comprobante_caja: cuenta.tipo === 'caja' ? comp : null,
      estado: 'ejecutado',
      asiento_pago_id: crypto.randomUUID(),
      registrado_por: actor.userId ?? 'sim-user',
      ejecutado_por: actor.userId ?? 'sim-user',
      aplicaciones: aplicacionesOut,
      created_at: now,
    };

    state.pagos.unshift(pago);
    writeSimState(state);
    return {
      pago,
      aplicaciones: aplicacionesOut,
      diferencial_cambiario_usd: diferencialCambiarioUsd,
    };
  },

  async reversePayment(
    pagoId: string,
    input: ReversePayV2Command,
    actor: EkklesiaV2ActorContext = {},
  ): Promise<ReversePayV2Response> {
    const cmd = parseReversePayV2Command(input);

    if (!supabaseConfig.isSimulationMode) {
      return postAuthenticated<ReversePayV2Response>(
        `/api/treasury/pagos/${pagoId}/reversar`,
        cmd,
        'No se pudo reversar el pago.',
        actor.ongId,
      );
    }

    if (!hasAnyRole(simulatedRoles(actor), EKKLESIA_EXPENSE_MANAGE_ROLES)) {
      throw new Error('Solo el Tesorero o Administrador puede reversar pagos.');
    }

    const state = readSimState(actor.ongId);
    const pago = state.pagos.find((p) => p.id === pagoId);
    if (!pago) {
      throw new Error('Pago no encontrado.');
    }
    if (pago.estado === 'reversado') {
      throw new Error('El pago ya fue reversado.');
    }

    const now = new Date().toISOString();
    const apps: PagoAplicacionEkklesia[] =
      pago.aplicaciones && pago.aplicaciones.length > 0
        ? pago.aplicaciones
        : pago.orden_pago_id
          ? [{ orden_pago_id: pago.orden_pago_id, monto_aplicado_usd: pago.monto_usd }]
          : [];

    for (const app of apps) {
      const op = state.ordenes_pago.find((o) => o.id === app.orden_pago_id);
      if (!op) continue;
      op.monto_pagado_usd = Math.max(
        0,
        roundV2Currency(op.monto_pagado_usd - app.monto_aplicado_usd),
      );
      op.saldo_pendiente_usd = roundV2Currency(op.monto_usd - op.monto_pagado_usd);
      op.estado = op.monto_pagado_usd === 0 ? 'emitida' : 'parcialmente_pagada';
      op.updated_at = now;

      const bud = state.presupuestos.find((b) => b.partida_id === op.partida_id);
      if (bud) {
        bud.monto_ejecutado = Math.max(
          0,
          roundV2Currency(bud.monto_ejecutado - app.monto_aplicado_usd),
        );
        bud.monto_comprometido = roundV2Currency(bud.monto_comprometido + app.monto_aplicado_usd);
        bud.saldo_disponible = roundV2Currency(
          bud.monto_asignado - bud.monto_ejecutado - bud.monto_comprometido,
        );
      }

      if (op.solicitud_id) {
        const sol = state.solicitudes.find((s) => s.id === op.solicitud_id);
        if (sol && sol.estado === 'pagada') {
          sol.estado = 'con_op_emitida';
          sol.updated_at = now;
        }
      }
    }

    const cuenta = state.cuentas_pago.find((c) => c.id === pago.cuenta_pago_id);
    if (cuenta) {
      cuenta.saldo_actual_usd = roundV2Currency(
        cuenta.saldo_actual_usd + (pago.monto_pagado_usd ?? pago.monto_usd),
      );
    }

    const asientoReversaId = crypto.randomUUID();
    pago.estado = 'reversado';
    pago.asiento_reversa_id = asientoReversaId;
    pago.reversado_por = actor.userId ?? 'sim-user';
    pago.reversado_at = now;
    pago.motivo_reversa = cmd.motivo;

    writeSimState(state);
    return { pago, asiento_reversa_id: asientoReversaId };
  },

  async createAdvance(
    input: CreateAdvanceV2Command,
    actor: EkklesiaV2ActorContext = {},
  ): Promise<CreateAdvanceV2Response> {
    const cmd = parseCreateAdvanceV2Command(input);

    if (!supabaseConfig.isSimulationMode) {
      return postAuthenticated<CreateAdvanceV2Response>(
        '/api/treasury/anticipos',
        cmd,
        'No se pudo registrar el anticipo.',
        actor.ongId,
      );
    }

    if (!hasAnyRole(simulatedRoles(actor), EKKLESIA_EXPENSE_MANAGE_ROLES)) {
      throw new Error('Solo el Tesorero o Administrador puede registrar anticipos.');
    }

    const state = readSimState(actor.ongId);
    const ongId = actor.ongId || DEFAULT_SIM_ONG;
    const now = new Date().toISOString();

    const tercero = state.terceros.find((t) => t.id === cmd.tercero_id);
    const partida = state.partidas.find((p) => p.id === cmd.partida_id);
    const cuenta = state.cuentas_pago.find((c) => c.id === cmd.cuenta_pago_id && c.activa);
    if (!cuenta) {
      throw new Error('Cuenta de pago inválida o inactiva.');
    }
    if (cuenta.tipo === 'banco' && !cmd.referencia_bancaria) {
      throw new Error('La referencia bancaria es obligatoria para anticipos por banco.');
    }
    if (cuenta.tipo === 'caja' && !cmd.comprobante_caja) {
      throw new Error('El comprobante de caja es obligatorio para anticipos en efectivo.');
    }

    const montoUsd = computeV2AmountUsd(cmd.moneda_original, cmd.monto_original, cmd.tasa_bcv);
    const bud = state.presupuestos.find((b) => b.partida_id === cmd.partida_id);
    let enSobregiro = false;
    if (bud) {
      const impact = calculatePartidaBudgetImpact(bud, montoUsd);
      if (impact.enSobregiro && !cmd.autorizar_sobregiro) {
        throw new Error(
          `Sobregiro presupuestario en partida (${impact.montoSobregiro.toFixed(2)} USD). Requiere autorización y justificación.`,
        );
      }
      enSobregiro = impact.enSobregiro;
      bud.monto_comprometido = roundV2Currency(bud.monto_comprometido + montoUsd);
      bud.saldo_disponible = roundV2Currency(
        bud.monto_asignado - bud.monto_ejecutado - bud.monto_comprometido,
      );
    }

    cuenta.saldo_actual_usd = roundV2Currency(cuenta.saldo_actual_usd - montoUsd);

    const anticipo: AnticipoEkklesia = {
      id: crypto.randomUUID(),
      ong_id: ongId,
      codigo: `ANT-${String(state.anticipos.length + 1).padStart(4, '0')}`,
      fecha: cmd.fecha,
      fecha_anticipo: cmd.fecha,
      tercero_id: cmd.tercero_id,
      tercero_nombre: tercero?.nombre ?? 'Beneficiario',
      partida_id: cmd.partida_id,
      partida_nombre: partida?.nombre ?? null,
      presupuesto_id: bud?.id ?? null,
      cuenta_pago_id: cuenta.id,
      cuenta_pago_nombre: cuenta.nombre,
      descripcion: cmd.descripcion,
      moneda_original: cmd.moneda_original,
      monto_original: cmd.monto_original,
      tasa_bcv: cmd.tasa_bcv,
      monto_usd: montoUsd,
      monto_rendido_usd: 0,
      monto_aplicado_usd: 0,
      monto_devuelto_usd: 0,
      saldo_por_rendir_usd: montoUsd,
      referencia_bancaria: cuenta.tipo === 'banco' ? cmd.referencia_bancaria : null,
      comprobante_caja: cuenta.tipo === 'caja' ? cmd.comprobante_caja : null,
      asiento_anticipo_id: crypto.randomUUID(),
      en_sobregiro: enSobregiro,
      justificacion_sobregiro: cmd.justificacion_sobregiro,
      estado: 'activo',
      aplicaciones: [],
      created_at: now,
    };

    state.anticipos.unshift(anticipo);
    writeSimState(state);
    return { anticipo };
  },

  async applyAdvance(
    anticipoId: string,
    input: ApplyAdvanceV2Command,
    actor: EkklesiaV2ActorContext = {},
  ): Promise<ApplyAdvanceV2Response> {
    const cmd = parseApplyAdvanceV2Command(input);

    if (!supabaseConfig.isSimulationMode) {
      return postAuthenticated<ApplyAdvanceV2Response>(
        `/api/treasury/anticipos/${anticipoId}/aplicar`,
        cmd,
        'No se pudo aplicar el anticipo a las órdenes de pago.',
        actor.ongId,
      );
    }

    if (!hasAnyRole(simulatedRoles(actor), EKKLESIA_EXPENSE_MANAGE_ROLES)) {
      throw new Error('Solo el Tesorero o Administrador puede aplicar anticipos.');
    }

    const state = readSimState(actor.ongId);
    const anticipo = state.anticipos.find((a) => a.id === anticipoId);
    if (!anticipo) {
      throw new Error('Anticipo no encontrado.');
    }
    if (
      anticipo.estado === 'devuelto' ||
      anticipo.estado === 'aplicado_total' ||
      anticipo.estado === 'rendido'
    ) {
      throw new Error('El anticipo no tiene saldo disponible para aplicar.');
    }

    const saldoDisp = roundV2Currency(
      anticipo.monto_usd -
        (anticipo.monto_aplicado_usd ?? anticipo.monto_rendido_usd ?? 0) -
        (anticipo.monto_devuelto_usd ?? 0),
    );
    const totalAplicar = roundV2Currency(
      cmd.aplicaciones.reduce((acc, item) => acc + item.monto_aplicado_usd, 0),
    );
    if (totalAplicar > saldoDisp + 0.001) {
      throw new Error(
        `El monto total a aplicar (${totalAplicar.toFixed(2)}) supera el saldo disponible del anticipo (${saldoDisp.toFixed(2)}).`,
      );
    }

    const now = new Date().toISOString();
    let cambioPartida = false;
    const appsOut: AnticipoAplicacionEkklesia[] = [];

    for (const item of cmd.aplicaciones) {
      const op = state.ordenes_pago.find((o) => o.id === item.orden_pago_id);
      if (!op) {
        throw new Error(`Orden de pago ${item.orden_pago_id} no encontrada.`);
      }
      if (op.tercero_id !== anticipo.tercero_id) {
        throw new Error('El anticipo solo puede aplicarse a órdenes de pago del mismo proveedor.');
      }
      if (op.estado !== 'emitida' && op.estado !== 'parcialmente_pagada') {
        throw new Error(`La OP ${op.numero_op} no admite aplicaciones en estado ${op.estado}.`);
      }
      if (item.monto_aplicado_usd > op.saldo_pendiente_usd + 0.001) {
        throw new Error(`El monto aplicado supera el saldo pendiente de la OP ${op.numero_op}.`);
      }

      const budAnticipo = state.presupuestos.find((b) => b.partida_id === anticipo.partida_id);
      const budOp = state.presupuestos.find((b) => b.partida_id === op.partida_id);

      if (op.partida_id !== anticipo.partida_id) {
        cambioPartida = true;
        if (budAnticipo) {
          budAnticipo.monto_comprometido = Math.max(
            0,
            roundV2Currency(budAnticipo.monto_comprometido - item.monto_aplicado_usd),
          );
          budAnticipo.saldo_disponible = roundV2Currency(
            budAnticipo.monto_asignado -
              budAnticipo.monto_ejecutado -
              budAnticipo.monto_comprometido,
          );
        }
        if (budOp) {
          budOp.monto_comprometido = Math.max(
            0,
            roundV2Currency(budOp.monto_comprometido - item.monto_aplicado_usd),
          );
          budOp.monto_ejecutado = roundV2Currency(budOp.monto_ejecutado + item.monto_aplicado_usd);
          budOp.saldo_disponible = roundV2Currency(
            budOp.monto_asignado - budOp.monto_ejecutado - budOp.monto_comprometido,
          );
        }
      } else if (budOp) {
        budOp.monto_comprometido = Math.max(
          0,
          roundV2Currency(budOp.monto_comprometido - item.monto_aplicado_usd),
        );
        budOp.monto_ejecutado = roundV2Currency(budOp.monto_ejecutado + item.monto_aplicado_usd);
        budOp.saldo_disponible = roundV2Currency(
          budOp.monto_asignado - budOp.monto_ejecutado - budOp.monto_comprometido,
        );
      }

      op.monto_pagado_usd = roundV2Currency(op.monto_pagado_usd + item.monto_aplicado_usd);
      op.saldo_pendiente_usd = roundV2Currency(Math.max(0, op.monto_usd - op.monto_pagado_usd));
      op.estado = op.saldo_pendiente_usd <= 0 ? 'pagada' : 'parcialmente_pagada';
      op.updated_at = now;

      appsOut.push({
        id: crypto.randomUUID(),
        anticipo_id: anticipo.id,
        orden_pago_id: op.id,
        numero_op: op.numero_op,
        monto_aplicado_usd: item.monto_aplicado_usd,
        cambio_partida: op.partida_id !== anticipo.partida_id,
        asiento_aplicacion_id: crypto.randomUUID(),
        created_at: now,
      });
    }

    const nuevoAplicado = roundV2Currency(
      (anticipo.monto_aplicado_usd ?? anticipo.monto_rendido_usd ?? 0) + totalAplicar,
    );
    const nuevoSaldo = roundV2Currency(
      Math.max(0, anticipo.monto_usd - nuevoAplicado - (anticipo.monto_devuelto_usd ?? 0)),
    );
    anticipo.monto_aplicado_usd = nuevoAplicado;
    anticipo.monto_rendido_usd = nuevoAplicado;
    anticipo.saldo_por_rendir_usd = nuevoSaldo;
    anticipo.estado = nuevoSaldo <= 0 ? 'aplicado_total' : 'activo';
    anticipo.aplicaciones = [...(anticipo.aplicaciones ?? []), ...appsOut];

    writeSimState(state);
    return { anticipo, aplicaciones: appsOut, cambio_partida: cambioPartida };
  },

  async returnAdvance(
    anticipoId: string,
    input: ReturnAdvanceV2Command,
    actor: EkklesiaV2ActorContext = {},
  ): Promise<ReturnAdvanceV2Response> {
    const cmd = parseReturnAdvanceV2Command(input);

    if (!supabaseConfig.isSimulationMode) {
      return postAuthenticated<ReturnAdvanceV2Response>(
        `/api/treasury/anticipos/${anticipoId}/devolver`,
        cmd,
        'No se pudo devolver el saldo del anticipo.',
        actor.ongId,
      );
    }

    if (!hasAnyRole(simulatedRoles(actor), ADVANCE_RETURN_ROLES)) {
      throw new Error('Solo el Administrador puede devolver el saldo de un anticipo.');
    }

    const state = readSimState(actor.ongId);
    const anticipo = state.anticipos.find((a) => a.id === anticipoId);
    if (!anticipo) {
      throw new Error('Anticipo no encontrado.');
    }

    const saldo = roundV2Currency(
      anticipo.monto_usd -
        (anticipo.monto_aplicado_usd ?? anticipo.monto_rendido_usd ?? 0) -
        (anticipo.monto_devuelto_usd ?? 0),
    );
    if (saldo <= 0) {
      throw new Error('El anticipo no tiene saldo pendiente por devolver.');
    }

    const cuenta = state.cuentas_pago.find((c) => c.id === cmd.cuenta_pago_id && c.activa);
    if (!cuenta) {
      throw new Error('Cuenta de pago inválida o inactiva.');
    }
    if (cuenta.tipo === 'banco' && !cmd.referencia_bancaria) {
      throw new Error('La referencia bancaria es obligatoria para devoluciones por banco.');
    }
    if (cuenta.tipo === 'caja' && !cmd.comprobante_caja) {
      throw new Error('El comprobante de caja es obligatorio para devoluciones en efectivo.');
    }

    const bud = state.presupuestos.find((b) => b.partida_id === anticipo.partida_id);
    if (bud) {
      bud.monto_comprometido = Math.max(0, roundV2Currency(bud.monto_comprometido - saldo));
      bud.saldo_disponible = roundV2Currency(
        bud.monto_asignado - bud.monto_ejecutado - bud.monto_comprometido,
      );
    }

    cuenta.saldo_actual_usd = roundV2Currency(cuenta.saldo_actual_usd + saldo);
    anticipo.monto_devuelto_usd = roundV2Currency((anticipo.monto_devuelto_usd ?? 0) + saldo);
    anticipo.saldo_por_rendir_usd = 0;
    anticipo.estado = 'devuelto';
    anticipo.cuenta_devolucion_id = cuenta.id;
    anticipo.referencia_devolucion = cuenta.tipo === 'banco' ? cmd.referencia_bancaria : null;
    anticipo.comprobante_devolucion = cuenta.tipo === 'caja' ? cmd.comprobante_caja : null;
    anticipo.asiento_devolucion_id = crypto.randomUUID();

    writeSimState(state);
    return { anticipo };
  },

  async saveCuentaPago(
    ongId: string,
    payload: {
      id?: string;
      nombre: string;
      tipo: CuentaPagoTipo;
      moneda: EkklesiaMoneda;
      cuenta_contable_id: string;
      medio_pago?: string | null;
      numero_cuenta?: string | null;
      activa?: boolean;
    },
  ): Promise<CuentaPagoEkklesia> {
    if (!payload.nombre.trim()) {
      throw new Error('El nombre de la cuenta de pago es obligatorio.');
    }
    if (!payload.cuenta_contable_id) {
      throw new Error('Debe asociar una cuenta contable 1.1.x.');
    }

    if (supabaseConfig.isSimulationMode) {
      const state = readSimState(ongId);
      const now = new Date().toISOString();
      if (payload.id) {
        const idx = state.cuentas_pago.findIndex((c) => c.id === payload.id);
        if (idx < 0) throw new Error('Cuenta de pago no encontrada.');
        state.cuentas_pago[idx] = {
          ...state.cuentas_pago[idx],
          nombre: payload.nombre.trim(),
          tipo: payload.tipo,
          moneda: payload.moneda,
          cuenta_contable_id: payload.cuenta_contable_id,
          medio_pago: payload.medio_pago ?? null,
          numero_cuenta: payload.numero_cuenta ?? null,
          activa: payload.activa ?? state.cuentas_pago[idx].activa,
          updated_at: now,
        };
        writeSimState(state);
        return state.cuentas_pago[idx];
      }

      const created: CuentaPagoEkklesia = {
        id: crypto.randomUUID(),
        ong_id: ongId,
        nombre: payload.nombre.trim(),
        tipo: payload.tipo,
        moneda: payload.moneda,
        cuenta_contable_id: payload.cuenta_contable_id,
        medio_pago: payload.medio_pago ?? null,
        numero_cuenta: payload.numero_cuenta ?? null,
        saldo_actual_usd: 0,
        activa: payload.activa ?? true,
        created_at: now,
      };
      state.cuentas_pago.push(created);
      writeSimState(state);
      return created;
    }

    const row = {
      ong_id: ongId,
      nombre: payload.nombre.trim(),
      tipo: payload.tipo,
      moneda: payload.moneda,
      cuenta_contable_id: payload.cuenta_contable_id,
      medio_pago: payload.medio_pago ?? null,
      activa: payload.activa ?? true,
    };
    const query = payload.id
      ? supabase.from('cuentas_pago_ekklesia').update(row).eq('id', payload.id).eq('ong_id', ongId)
      : supabase.from('cuentas_pago_ekklesia').insert(row);
    const { data, error } = await query.select('*').single();
    if (error || !data) throw new Error(error?.message || 'No se pudo guardar la cuenta de pago.');
    return data as CuentaPagoEkklesia;
  },

  async toggleCuentaPago(
    ongId: string,
    cuentaId: string,
    activa: boolean,
  ): Promise<CuentaPagoEkklesia> {
    if (supabaseConfig.isSimulationMode) {
      const state = readSimState(ongId);
      const target = state.cuentas_pago.find((c) => c.id === cuentaId);
      if (!target) throw new Error('Cuenta de pago no encontrada.');
      target.activa = activa;
      target.updated_at = new Date().toISOString();
      writeSimState(state);
      return target;
    }

    const { data, error } = await supabase
      .from('cuentas_pago_ekklesia')
      .update({ activa })
      .eq('id', cuentaId)
      .eq('ong_id', ongId)
      .select('*')
      .single();
    if (error || !data) {
      throw new Error(error?.message || 'No se pudo actualizar el estado de la cuenta de pago.');
    }
    return data as CuentaPagoEkklesia;
  },

  async listPlanCuentasActivo11x(ongId: string): Promise<PlanCuentaActivoItem[]> {
    if (supabaseConfig.isSimulationMode) {
      return [
        { id: makeUuid('11100000', 1), codigo: '1.1.02', nombre: 'Bancos Moneda Nacional (VES)' },
        { id: makeUuid('11100000', 2), codigo: '1.1.03', nombre: 'Bancos Moneda Extranjera (USD)' },
        { id: makeUuid('11010000', 1), codigo: '1.1.01', nombre: 'Caja Principal USD' },
        { id: makeUuid('11010000', 2), codigo: '1.1.01.02', nombre: 'Caja Chica Administración' },
        {
          id: makeUuid('11010000', 3),
          codigo: '1.1.01.03',
          nombre: 'Caja Chica Ministerios (VES)',
        },
      ];
    }

    const { data, error } = await supabase
      .from('plan_cuentas_ekklesia')
      .select('id, codigo, nombre')
      .eq('ong_id', ongId)
      .eq('activa', true)
      .like('codigo', '1.1.%')
      .order('codigo');
    if (error) {
      throw new Error(error.message || 'No se pudieron consultar las cuentas contables 1.1.x.');
    }
    return (data ?? []) as PlanCuentaActivoItem[];
  },

  async getTesoreriaDashboardData(
    periodo: DashboardPeriodo,
    ongId?: string | null,
    ingresos: FuenteDeIngresos = 'donaciones',
  ): Promise<TesoreriaDashboardData> {
    const overview = await this.getOverview(ongId);
    const factor =
      periodo === 'mes_actual'
        ? 1
        : periodo === 'mes_anterior'
          ? 0.92
          : periodo === 'trimestre'
            ? 2.85
            : 11.2;

    const activas = overview.cuentas_pago.filter((c) => c.activa);
    const cuentasSaldo = activas.map((c) => ({
      id: c.id,
      nombre: c.nombre,
      tipo: c.tipo,
      moneda: c.moneda,
      saldo_usd: roundV2Currency(c.saldo_actual_usd ?? 0),
    }));
    const totalSaldosUsd = roundV2Currency(cuentasSaldo.reduce((acc, c) => acc + c.saldo_usd, 0));

    const opsPendientes = overview.ordenes_pago
      .filter((op) => op.estado === 'emitida' || op.estado === 'parcialmente_pagada')
      .sort((a, b) => a.fecha_emision.localeCompare(b.fecha_emision));
    const montoPendientesUsd = roundV2Currency(
      opsPendientes.reduce((acc, op) => acc + op.saldo_pendiente_usd, 0),
    );

    const anticiposActivos = overview.anticipos.filter((a) => {
      const saldo =
        a.saldo_por_rendir_usd ??
        roundV2Currency(
          a.monto_usd -
            (a.monto_aplicado_usd ?? a.monto_rendido_usd ?? 0) -
            (a.monto_devuelto_usd ?? 0),
        );
      return (
        saldo > 0 &&
        a.estado !== 'devuelto' &&
        a.estado !== 'aplicado_total' &&
        a.estado !== 'rendido'
      );
    });
    const anticiposSaldoUsd = roundV2Currency(
      anticiposActivos.reduce(
        (acc, a) =>
          acc +
          (a.saldo_por_rendir_usd ??
            roundV2Currency(
              a.monto_usd -
                (a.monto_aplicado_usd ?? a.monto_rendido_usd ?? 0) -
                (a.monto_devuelto_usd ?? 0),
            )),
        0,
      ),
    );

    let movSinConciliarCant = 4;
    let movSinConciliarUsd = 385;
    let ultimoArqueoFecha: string | null = new Date().toISOString().slice(0, 10);

    if (!supabaseConfig.isSimulationMode && ongId) {
      const [movRes, arqRes] = await Promise.all([
        supabase
          .from('transacciones_bancarias')
          .select('monto')
          .eq('ong_id', ongId)
          .eq('estado', 'pendiente'),
        supabase
          .from(ingresos)
          .select('fecha')
          .eq('ong_id', ongId)
          .eq('medio_pago', 'efectivo')
          .order('fecha', { ascending: false })
          .limit(1)
          .maybeSingle(),
      ]);
      if (!movRes.error && movRes.data) {
        const rows = movRes.data as Array<{ monto?: number | null }>;
        movSinConciliarCant = rows.length;
        movSinConciliarUsd = roundV2Currency(
          rows.reduce((acc, r) => acc + Math.abs(Number(r.monto ?? 0)), 0),
        );
      }
      if (!arqRes.error) {
        ultimoArqueoFecha = (arqRes.data as { fecha?: string } | null)?.fecha ?? null;
      }
    }

    const saldoCajaUsd = roundV2Currency(
      cuentasSaldo.filter((c) => c.tipo === 'caja').reduce((acc, c) => acc + c.saldo_usd, 0),
    );

    const pagosEjecutadosTotal = roundV2Currency(
      overview.pagos
        .filter((p) => p.estado !== 'reversado')
        .reduce((acc, p) => acc + (p.monto_pagado_usd ?? p.monto_usd), 0),
    );
    const salidasUsd = roundV2Currency(
      (pagosEjecutadosTotal > 0 ? pagosEjecutadosTotal : 1450) * factor,
    );
    const entradasUsd = roundV2Currency(4250 * factor);

    return {
      periodo,
      tasa_bcv: overview.tasa_bcv_actual,
      cuentas_saldo: cuentasSaldo,
      total_saldos_usd: totalSaldosUsd,
      pagos_pendientes: {
        cantidad: opsPendientes.length,
        monto_usd: montoPendientesUsd,
        mas_antiguas: opsPendientes.slice(0, 3).map((op) => ({
          id: op.id,
          numero_op: op.numero_op,
          tercero_nombre: op.tercero_nombre,
          fecha_emision: op.fecha_emision,
          saldo_pendiente_usd: op.saldo_pendiente_usd,
        })),
      },
      anticipos_por_aplicar: {
        cantidad: anticiposActivos.length,
        saldo_usd: anticiposSaldoUsd,
      },
      movimientos_sin_conciliar: {
        cantidad: movSinConciliarCant,
        monto_usd: movSinConciliarUsd,
      },
      efectivo_caja: {
        saldo_usd: saldoCajaUsd,
        ultimo_arqueo_fecha: ultimoArqueoFecha,
      },
      flujo_caja: {
        entradas_usd: entradasUsd,
        salidas_usd: salidasUsd,
        neto_usd: roundV2Currency(entradasUsd - salidasUsd),
      },
    };
  },
};
