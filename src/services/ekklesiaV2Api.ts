import { supabase } from '../supabaseClient';
import { supabaseConfig } from '../supabaseConfig';
import { getAuthenticated, postAuthenticated } from './bffClient';
import {
  calculatePartidaBudgetImpact,
  computeV2AmountUsd,
  parseCorrectExpenseV2Command,
  parseDirectExpenseV2Command,
  parseEditNonAccountingV2Command,
  parseEmitOpFromRequestV2Command,
  parseLeaderRequestV2Command,
  parseRejectRequestV2Command,
  parseSignExpenseV2Command,
  roundV2Currency,
  type AnticipoEkklesia,
  type CorrectExpenseV2Command,
  type CuentaPagoEkklesia,
  type DashboardPeriodo,
  type DirectExpenseV2Command,
  type EditNonAccountingV2Command,
  type EkklesiaV2DashboardData,
  type EkklesiaV2Overview,
  type EmitOpFromRequestV2Command,
  type FirmaGasto,
  type LeaderRequestV2Command,
  type OrdenPagoEkklesia,
  type PagoEkklesia,
  type PartidaEkklesia,
  type PartidaGastoResumen,
  type PoliticaFirmasEkklesia,
  type PresupuestoPartidaV2,
  type RejectRequestV2Command,
  type SignExpenseV2Command,
  type SolicitudGastoEkklesia,
  type TerceroEkklesia,
  type TipoGastoEkklesia,
} from './ekklesiaV2Types';

const V2_STORAGE_KEY = 'mateo_ekklesia_v2_state_v1';
const DEFAULT_SIM_ONG = 'sim-ekklesia-ong';

export interface EkklesiaV2ActorContext {
  userId?: string | null;
  role?: string | null;
  ongId?: string | null;
  nombre?: string | null;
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
      rol_firmante: actor.role || 'tesorero',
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
      rol_firmante: actor.role || 'tesorero',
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
      rol_firmante: actor.role || 'pastor',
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

    const row = {
      ong_id: ongId,
      tipo: payload.tipo,
      nombre: payload.nombre.trim(),
      rif_o_cedula: payload.rif_o_cedula ?? null,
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

    const row = {
      ong_id: ongId,
      nombre: payload.nombre.trim(),
      partida_id: payload.partida_id,
      codigo: payload.codigo ?? null,
      descripcion: payload.descripcion ?? null,
      requiere_autorizacion_especial: Boolean(payload.requiere_autorizacion_especial),
      activa: payload.activa ?? true,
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
      partida_id: string;
      tipo_periodo: 'mensual' | 'anual';
      periodo: string;
      monto_asignado: number;
    },
  ): Promise<PresupuestoPartidaV2> {
    if (!Number.isFinite(payload.monto_asignado) || payload.monto_asignado < 0) {
      throw new Error('El monto asignado debe ser mayor o igual a cero.');
    }
    if (supabaseConfig.isSimulationMode) {
      const state = readSimState(ongId);
      const partida = state.partidas.find((p) => p.id === payload.partida_id);
      const existing = state.presupuestos.find(
        (b) => b.partida_id === payload.partida_id && b.periodo === payload.periodo,
      );
      if (existing) {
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
        monto_asignado: roundV2Currency(payload.monto_asignado),
        monto_comprometido: 0,
        monto_ejecutado: 0,
        saldo_disponible: roundV2Currency(payload.monto_asignado),
      };
      state.presupuestos.push(created);
      writeSimState(state);
      return created;
    }

    const { data, error } = await supabase
      .from('presupuestos_partidas_v2')
      .upsert(
        {
          ong_id: ongId,
          partida_id: payload.partida_id,
          tipo_periodo: payload.tipo_periodo,
          periodo: payload.periodo,
          monto_asignado: roundV2Currency(payload.monto_asignado),
        },
        { onConflict: 'ong_id,partida_id,tipo_periodo,periodo' },
      )
      .select('*')
      .single();
    if (error || !data) throw new Error(error?.message || 'No se pudo actualizar el presupuesto.');
    return data as PresupuestoPartidaV2;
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
          combinacion_firmantes: payload.combinacion_firmantes,
          modo_segunda_firma: payload.modo_segunda_firma,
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
    return data as PoliticaFirmasEkklesia;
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
};
