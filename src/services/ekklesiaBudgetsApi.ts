import { supabase } from '../supabaseClient';
import { supabaseConfig } from '../supabaseConfig';

const isSupabaseConfigured = !supabaseConfig.isSimulationMode;
import { postAuthenticated } from './bffClient';
import { ekklesiaExpensesApi } from './ekklesiaExpensesApi';
import { ekklesiaV2Api } from './ekklesiaV2Api';
import type { PlanCuentaEkklesia } from './ekklesiaAccountingTypes';
import type {
  AjustePresupuestoTipo,
  PartidaEkklesia,
  PartidaNivel,
  PoliticaFirmasEkklesia,
  PoliticaPresupuestoEkklesia,
  PresupuestoAjusteEkklesia,
  PresupuestoPartidaV2,
  ReglaSobregiroDefault,
  ReglaSobregiroPartida,
  TipoGastoEkklesia,
  TipoNivel1Presupuesto,
} from './ekklesiaV2Types';

export interface OrganigramaUnidadOption {
  id: string;
  nombre: string;
}

export interface UpsertPartidaBudgetCommand {
  id?: string;
  codigo: string;
  nombre: string;
  descripcion: string | null;
  nivel: PartidaNivel;
  padre_id: string | null;
  tipo_nivel1?: TipoNivel1Presupuesto | null;
  unidad_id?: string | null;
  orden?: number;
  cuenta_gasto_id: string | null;
  regla_sobregiro: ReglaSobregiroPartida;
  umbral_alerta_pct: number | null;
  activa: boolean;
}

export interface DistribuirPresupuestoAnualCommand {
  partida_id: string;
  anio: number;
  ministerio_o_fondo: string;
  monto_anual: number;
  montos_mensuales?: number[] | null;
}

export interface RegistrarAjustePresupuestoCommand {
  tipo: AjustePresupuestoTipo;
  presupuesto_origen_id: string | null;
  presupuesto_destino_id: string | null;
  monto_usd: number;
  motivo: string;
}

export interface UpdatePoliticaPresupuestoCommand {
  regla_sobregiro_default: ReglaSobregiroDefault;
  umbral_alerta_default_pct: number;
  exigir_doble_firma_sobregiro: boolean;
}

export interface EkklesiaBudgetsModuleData {
  partidas: PartidaEkklesia[];
  presupuestos: PresupuestoPartidaV2[];
  tipos_gasto: TipoGastoEkklesia[];
  cuentas_gasto: PlanCuentaEkklesia[];
  unidades: OrganigramaUnidadOption[];
  politica_presupuesto: PoliticaPresupuestoEkklesia;
  politica_firmas: PoliticaFirmasEkklesia | null;
  ajustes: PresupuestoAjusteEkklesia[];
}

const DEFAULT_POLITICA = (ongId: string): PoliticaPresupuestoEkklesia => ({
  ong_id: ongId,
  regla_sobregiro_default: 'advertir_con_firma',
  umbral_alerta_default_pct: 80,
  exigir_doble_firma_sobregiro: true,
});

function isMissingRelationOrColumn(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  const code = error.code ?? '';
  const msg = (error.message ?? '').toLowerCase();
  return (
    code === '42P01' ||
    code === '42703' ||
    code === 'PGRST205' ||
    msg.includes('does not exist') ||
    msg.includes('schema cache')
  );
}

export const ekklesiaBudgetsApi = {
  async getModuleData(ongId?: string | null): Promise<EkklesiaBudgetsModuleData> {
    const resolvedOngId = ongId || 'sim-ekklesia-ong';
    const [overview, cuentasAll] = await Promise.all([
      ekklesiaV2Api.getOverview(resolvedOngId),
      ekklesiaExpensesApi.getPlanCuentas(resolvedOngId).catch((err) => {
        console.warn('No se pudo cargar plan_cuentas_ekklesia:', err);
        return [] as PlanCuentaEkklesia[];
      }),
    ]);

    const cuentasGasto = cuentasAll.filter((c) => c.activa && c.es_imputable && c.tipo === 'gasto');

    if (!isSupabaseConfigured || !ongId) {
      return {
        partidas: overview.partidas,
        presupuestos: overview.presupuestos,
        tipos_gasto: overview.tipos_gasto,
        cuentas_gasto: cuentasGasto,
        unidades: [],
        politica_presupuesto: DEFAULT_POLITICA(resolvedOngId),
        politica_firmas: overview.politica_firmas,
        ajustes: [],
      };
    }

    const [polRes, ajustesRes, unidadesRes] = await Promise.all([
      supabase.from('politica_presupuesto_ekklesia').select('*').eq('ong_id', ongId).maybeSingle(),
      supabase
        .from('presupuesto_ajustes_ekklesia')
        .select('*')
        .eq('ong_id', ongId)
        .order('created_at', { ascending: false })
        .limit(100),
      supabase
        .from('unidades')
        .select('id, nombre')
        .eq('ong_id', ongId)
        .is('archivada_at', null)
        .not('unidad_superior_id', 'is', null)
        .order('nombre', { ascending: true }),
    ]);

    let politica = DEFAULT_POLITICA(ongId);
    if (!polRes.error && polRes.data) {
      const row = polRes.data as Record<string, unknown>;
      politica = {
        ong_id: ongId,
        regla_sobregiro_default:
          row.regla_sobregiro_default === 'bloquear' ? 'bloquear' : 'advertir_con_firma',
        umbral_alerta_default_pct: Number(row.umbral_alerta_default_pct ?? 80),
        exigir_doble_firma_sobregiro: row.exigir_doble_firma_sobregiro !== false,
        updated_by: typeof row.updated_by === 'string' ? row.updated_by : null,
        updated_at: typeof row.updated_at === 'string' ? row.updated_at : undefined,
      };
    } else if (polRes.error && !isMissingRelationOrColumn(polRes.error)) {
      throw new Error(polRes.error.message || 'No se pudo leer la política presupuestaria.');
    }

    let ajustes: PresupuestoAjusteEkklesia[] = [];
    if (!ajustesRes.error && Array.isArray(ajustesRes.data)) {
      ajustes = (ajustesRes.data as Record<string, unknown>[]).map((r) => ({
        id: String(r.id),
        ong_id: String(r.ong_id),
        tipo: (r.tipo as AjustePresupuestoTipo) || 'ampliacion',
        presupuesto_origen_id:
          typeof r.presupuesto_origen_id === 'string' ? r.presupuesto_origen_id : null,
        presupuesto_destino_id:
          typeof r.presupuesto_destino_id === 'string' ? r.presupuesto_destino_id : null,
        monto_usd: Number(r.monto_usd ?? 0),
        motivo: String(r.motivo ?? ''),
        estado: r.estado === 'anulado' ? 'anulado' : 'aplicado',
        creado_por: String(r.creado_por ?? ''),
        aprobado_por: typeof r.aprobado_por === 'string' ? r.aprobado_por : null,
        created_at: String(r.created_at ?? ''),
      }));
    } else if (ajustesRes.error && !isMissingRelationOrColumn(ajustesRes.error)) {
      throw new Error(ajustesRes.error.message || 'No se pudo cargar el historial de ajustes.');
    }

    const unidades: OrganigramaUnidadOption[] =
      !unidadesRes.error && Array.isArray(unidadesRes.data)
        ? (unidadesRes.data as Array<{ id: string; nombre: string }>).map((u) => ({
            id: String(u.id),
            nombre: String(u.nombre),
          }))
        : [];

    return {
      partidas: overview.partidas,
      presupuestos: overview.presupuestos,
      tipos_gasto: overview.tipos_gasto,
      cuentas_gasto: cuentasGasto,
      unidades,
      politica_presupuesto: politica,
      politica_firmas: overview.politica_firmas,
      ajustes,
    };
  },

  async upsertPartida(ongId: string, cmd: UpsertPartidaBudgetCommand): Promise<PartidaEkklesia> {
    if (!cmd.codigo.trim() || !cmd.nombre.trim()) {
      throw new Error('El código y el nombre son obligatorios.');
    }
    if (cmd.nivel === 2 && !cmd.cuenta_gasto_id) {
      throw new Error('Debe seleccionar una cuenta contable de gasto (5.x) para la partida.');
    }
    if (cmd.nivel === 3 && !cmd.padre_id) {
      throw new Error('Una sub-partida (Nivel 3) debe pertenecer a una partida de Nivel 2.');
    }
    if (!isSupabaseConfigured) {
      return {
        id: cmd.id || `sim-par-${Date.now()}`,
        ong_id: ongId,
        codigo: cmd.codigo.trim().toUpperCase(),
        nombre: cmd.nombre.trim(),
        descripcion: cmd.descripcion?.trim() || null,
        nivel: cmd.nivel,
        padre_id: cmd.nivel === 1 ? null : cmd.padre_id,
        tipo_nivel1: cmd.nivel === 1 ? (cmd.tipo_nivel1 ?? 'departamento') : null,
        unidad_id: cmd.nivel === 1 ? (cmd.unidad_id ?? null) : null,
        orden: cmd.orden ?? 0,
        cuenta_gasto_id: cmd.nivel === 1 ? null : cmd.cuenta_gasto_id,
        regla_sobregiro: cmd.regla_sobregiro,
        umbral_alerta_pct: cmd.umbral_alerta_pct,
        activa: cmd.activa,
      };
    }

    const payload = {
      ong_id: ongId,
      codigo: cmd.codigo.trim().toUpperCase(),
      nombre: cmd.nombre.trim(),
      descripcion: cmd.descripcion?.trim() || null,
      nivel: cmd.nivel,
      padre_id: cmd.nivel === 1 ? null : cmd.padre_id,
      tipo_nivel1: cmd.nivel === 1 ? (cmd.tipo_nivel1 ?? 'departamento') : null,
      unidad_id: cmd.nivel === 1 ? (cmd.unidad_id ?? null) : null,
      orden: cmd.orden ?? 0,
      cuenta_gasto_id: cmd.nivel === 1 ? null : cmd.cuenta_gasto_id,
      regla_sobregiro: cmd.regla_sobregiro,
      umbral_alerta_pct: cmd.umbral_alerta_pct,
      activa: cmd.activa,
    };

    const query = cmd.id
      ? supabase
          .from('partidas_ekklesia')
          .update(payload)
          .eq('id', cmd.id)
          .eq('ong_id', ongId)
          .select('*')
          .single()
      : supabase.from('partidas_ekklesia').insert(payload).select('*').single();

    const { data, error } = await query;
    if (error) {
      throw new Error(error.message || 'No se pudo guardar la partida presupuestaria.');
    }
    return data as PartidaEkklesia;
  },

  async savePoliticaPresupuesto(
    ongId: string,
    cmd: UpdatePoliticaPresupuestoCommand,
  ): Promise<PoliticaPresupuestoEkklesia> {
    if (
      !Number.isFinite(cmd.umbral_alerta_default_pct) ||
      cmd.umbral_alerta_default_pct <= 0 ||
      cmd.umbral_alerta_default_pct > 100
    ) {
      throw new Error('El umbral de alerta debe estar entre 1% y 100%.');
    }
    if (!isSupabaseConfigured) {
      return {
        ong_id: ongId,
        ...cmd,
      };
    }

    const { data: sessionData } = await supabase.auth.getUser();
    const { data, error } = await supabase
      .from('politica_presupuesto_ekklesia')
      .upsert(
        {
          ong_id: ongId,
          regla_sobregiro_default: cmd.regla_sobregiro_default,
          umbral_alerta_default_pct: cmd.umbral_alerta_default_pct,
          exigir_doble_firma_sobregiro: cmd.exigir_doble_firma_sobregiro,
          updated_by: sessionData.user?.id ?? null,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'ong_id' },
      )
      .select('*')
      .single();

    if (error) {
      throw new Error(error.message || 'No se pudo guardar la política de presupuesto.');
    }
    return data as PoliticaPresupuestoEkklesia;
  },

  async savePartidaPeriodoMonto(
    ongId: string,
    cmd: {
      partida_id: string;
      tipo_periodo: 'mensual' | 'anual';
      periodo: string;
      ministerio_o_fondo?: string;
      monto_asignado: number;
    },
  ): Promise<PresupuestoPartidaV2> {
    if (!Number.isFinite(cmd.monto_asignado) || cmd.monto_asignado < 0) {
      throw new Error('El monto asignado debe ser un número mayor o igual a cero.');
    }
    return ekklesiaV2Api.upsertPresupuestoPartida(ongId, {
      partida_id: cmd.partida_id,
      tipo_periodo: cmd.tipo_periodo,
      periodo: cmd.periodo,
      ministerio_o_fondo: cmd.ministerio_o_fondo ?? '',
      monto_asignado: Math.round((cmd.monto_asignado + Number.EPSILON) * 100) / 100,
    });
  },

  async distribuirPresupuestoAnual(
    cmd: DistribuirPresupuestoAnualCommand,
    ongId?: string | null,
  ): Promise<{ presupuesto_anual_id: string; anio: number; monto_anual: number }> {
    return postAuthenticated(
      '/api/budgets/v2/distribuir',
      cmd,
      'No se pudo distribuir el presupuesto anual.',
      ongId,
    );
  },

  async aprobarPresupuestos(
    presupuestoIds: string[],
    ongId?: string | null,
  ): Promise<{ aprobados: number }> {
    return postAuthenticated(
      '/api/budgets/v2/aprobar',
      { presupuesto_ids: presupuestoIds },
      'No se pudieron aprobar los presupuestos seleccionados.',
      ongId,
    );
  },

  async registrarAjuste(
    cmd: RegistrarAjustePresupuestoCommand,
    ongId?: string | null,
  ): Promise<{ ajuste: PresupuestoAjusteEkklesia }> {
    return postAuthenticated(
      '/api/budgets/v2/ajustes',
      cmd,
      'No se pudo registrar el ajuste presupuestario.',
      ongId,
    );
  },
};
