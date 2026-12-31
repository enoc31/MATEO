import { supabase } from '../supabaseClient';
import { postAuthenticated } from './bffClient';
import {
  api,
  isSimulationMode,
  type BankTransaction,
  type Beneficiary,
  type Donation,
  type Ong,
} from './api';
import type { LectorDeIglesia } from './alcance';
import { alcanceDePastorDemo, directorioApi } from './directorio';
import { fuenteDeIngresos, fuenteDePersonas, leeAportesSinCedula } from './fuentes';
import { parseInternalIncome } from './internalIncomeCommand';
import { uploadToGCS } from './storage';
import { compressImage } from '../utils/imageCompression';
import {
  CATEGORIAS_APORTE,
  generateConfirmationCode,
  slugifyCategoriaAporte,
  type CategoriaAporte,
  type IncomeCategoryOption,
} from '../utils/rolePermissions';

export type TipoCuentaReceptora = 'transferencia' | 'pago_movil';
export type MedioPagoAporte = 'transferencia' | 'pago_movil' | 'efectivo';
export type EstadoReporteAporte = 'pendiente' | 'aprobado' | 'rechazado';

export interface CuentaReceptora {
  id: string;
  ong_id: string;
  tipo: TipoCuentaReceptora;
  banco: string;
  numero_cuenta: string | null;
  telefono: string | null;
  rif_cedula: string;
  titular: string;
  tipo_fondo: string;
  activa: boolean;
  created_at?: string;
}

export interface CategoriaIngreso {
  id: string;
  ong_id: string;
  slug: string;
  nombre: string;
  descripcion: string | null;
  activa: boolean;
  orden: number;
  created_at?: string;
  isDefault?: boolean;
}

export interface SaveCategoriaIngresoInput {
  id?: string;
  ong_id?: string;
  slug?: string;
  nombre: string;
  descripcion?: string | null;
  activa?: boolean;
  orden?: number;
}

/** What Tesorería wrote in a report of its own, for the income that comes from it. */
export interface DetalleInterno {
  descripcion: string;
  registrado_por: string | null;
  /** Only when it was in EUR or COP: the amounts of the report are then in USD. */
  divisa: 'EUR' | 'COP' | null;
  monto_divisa: number | null;
  tasa_divisa: number | null;
}

export interface ReporteAporte {
  id: string;
  codigo_confirmacion: string;
  ong_id: string;
  cuenta_receptora_id: string | null;
  miembro_id: string | null;
  miembro_nombre?: string | null;
  miembro_cedula?: string | null;
  es_anonimo: boolean;
  nombre_aportante: string | null;
  telefono_aportante: string | null;
  cedula_aportante: string | null;
  categoria_aporte: CategoriaAporte;
  moneda: 'USD' | 'VES';
  monto_original: number;
  tasa_bcv: number | null;
  monto_usd: number;
  monto_ves: number | null;
  medio_pago: MedioPagoAporte;
  referencia: string | null;
  sin_referencia_mismo_banco: boolean;
  banco_emisor: string | null;
  telefono_emisor: string | null;
  fecha_pago: string;
  actividad_o_responsable: string | null;
  comprobante_url: string | null;
  estado: EstadoReporteAporte;
  motivo_rechazo: string | null;
  verificado_por: string | null;
  verificado_at: string | null;
  donacion_id: string | null;
  created_at: string;
  /** Without it, the report is of the public form, is older, or this Usuario does not read it. */
  interno?: DetalleInterno | null;
}

export interface PublicOngInfo {
  id: string;
  nombre: string;
  logo_url: string | null;
  tipo_organizacion?: 'ong' | 'ekklesia';
}

export interface DuplicateReferenceInfo {
  hasDuplicate: boolean;
  reason?: string;
}

export interface SubmitReporteAporteInput {
  ong_id: string;
  cuenta_receptora_id: string | null;
  es_anonimo: boolean;
  nombre_aportante: string | null;
  telefono_aportante: string | null;
  cedula_aportante: string | null;
  categoria_aporte: CategoriaAporte;
  moneda: 'USD' | 'VES';
  monto_original: number;
  tasa_bcv: number | null;
  monto_usd: number;
  monto_ves: number | null;
  medio_pago: MedioPagoAporte;
  referencia: string | null;
  sin_referencia_mismo_banco: boolean;
  banco_emisor: string | null;
  telefono_emisor: string | null;
  fecha_pago: string;
  actividad_o_responsable: string | null;
  comprobante_url: string | null;
}

export interface ApproveReporteAporteInput {
  reporteId: string;
  tasaBcv?: number | null;
  transaccionId?: string | null;
  verifierUserId?: string;
}

export interface InternalAporteInput {
  ong_id?: string;
  miembro_id?: string | null;
  donante_nombre: string;
  categoria_aporte: CategoriaAporte;
  moneda: 'USD' | 'VES' | 'EUR' | 'COP';
  monto_original: number;
  tasa_bcv: number | null;
  monto_usd: number;
  monto_ves: number | null;
  medio_pago: MedioPagoAporte;
  referencia?: string | null;
  banco_emisor?: string | null;
  telefono_emisor?: string | null;
  fecha: string;
  actividad_o_responsable?: string | null;
  comprobante_url?: string | null;
  cuenta_receptora_id?: string | null;
  descripcion?: string;
  userId?: string;
}

const CUENTAS_STORAGE_KEY = 'cnbv_cuentas_receptoras';
const REPORTES_STORAGE_KEY = 'cnbv_reportes_aportes';
const CATEGORIAS_INGRESO_STORAGE_KEY = 'cnbv_categorias_ingreso';

function buildDefaultCategorias(ongId: string): CategoriaIngreso[] {
  return CATEGORIAS_APORTE.map((cat, idx) => ({
    id: `default-${cat.value}`,
    ong_id: ongId,
    slug: cat.value,
    nombre: cat.label,
    descripcion: null,
    activa: true,
    orden: idx,
    isDefault: true,
  }));
}

function mergeWithDefaultCategorias(
  ongId: string,
  customRows: CategoriaIngreso[],
): CategoriaIngreso[] {
  const bySlug = new Map<string, CategoriaIngreso>();
  const defaultSlugs = new Set(CATEGORIAS_APORTE.map((c) => c.value));

  for (const def of buildDefaultCategorias(ongId)) {
    bySlug.set(def.slug, def);
  }

  for (const row of customRows) {
    bySlug.set(row.slug, {
      ...row,
      isDefault: defaultSlugs.has(row.slug),
    });
  }

  return Array.from(bySlug.values()).sort((a, b) => {
    if (a.orden !== b.orden) return a.orden - b.orden;
    return a.nombre.localeCompare(b.nombre, 'es');
  });
}

function getStoredCategoriasIngreso(): CategoriaIngreso[] {
  const raw = localStorage.getItem(CATEGORIAS_INGRESO_STORAGE_KEY);
  if (!raw) return [];
  try {
    return JSON.parse(raw) as CategoriaIngreso[];
  } catch {
    return [];
  }
}

export function toActiveIncomeCategoryOptions(
  categories: CategoriaIngreso[],
): IncomeCategoryOption[] {
  const active = categories
    .filter((c) => c.activa)
    .map((c) => ({ value: c.slug, label: c.nombre }));
  return active.length > 0 ? active : CATEGORIAS_APORTE;
}

export function toAllIncomeCategoryOptions(categories: CategoriaIngreso[]): IncomeCategoryOption[] {
  const all = categories.map((c) => ({ value: c.slug, label: c.nombre }));
  return all.length > 0 ? all : CATEGORIAS_APORTE;
}

const INITIAL_CUENTAS: CuentaReceptora[] = [
  {
    id: 'cta-sim-1',
    ong_id: '11111111-1111-1111-1111-111111111111',
    tipo: 'pago_movil',
    banco: 'Banco de Venezuela',
    numero_cuenta: null,
    telefono: '0414-0001122',
    rif_cedula: 'J-00012345-6',
    titular: 'Iglesia / Tesorería General',
    tipo_fondo: 'Diezmos y Ofrendas',
    activa: true,
    created_at: new Date().toISOString(),
  },
  {
    id: 'cta-sim-2',
    ong_id: '11111111-1111-1111-1111-111111111111',
    tipo: 'transferencia',
    banco: 'Banesco',
    numero_cuenta: '0134-0000-00-0001234567',
    telefono: null,
    rif_cedula: 'J-00012345-6',
    titular: 'Iglesia / Tesorería General',
    tipo_fondo: 'Pro-Templo y Misiones',
    activa: true,
    created_at: new Date().toISOString(),
  },
];

function getStoredCuentas(): CuentaReceptora[] {
  const raw = localStorage.getItem(CUENTAS_STORAGE_KEY);
  if (!raw) {
    localStorage.setItem(CUENTAS_STORAGE_KEY, JSON.stringify(INITIAL_CUENTAS));
    return INITIAL_CUENTAS;
  }
  return JSON.parse(raw) as CuentaReceptora[];
}

function getStoredReportes(): ReporteAporte[] {
  const raw = localStorage.getItem(REPORTES_STORAGE_KEY);
  if (!raw) return [];
  return JSON.parse(raw) as ReporteAporte[];
}

function normalizeRef(value?: string | null): string {
  return (value || '').replace(/\s+/g, '').toUpperCase();
}

export function findDuplicateReferences(
  reportes: ReporteAporte[],
  donations: Donation[],
): Record<string, DuplicateReferenceInfo> {
  const result: Record<string, DuplicateReferenceInfo> = {};

  const refCountInReportes = new Map<string, string[]>();
  for (const r of reportes) {
    if (r.estado === 'rechazado') continue;
    const norm = normalizeRef(r.referencia);
    if (!norm) continue;
    const list = refCountInReportes.get(norm) || [];
    list.push(r.id);
    refCountInReportes.set(norm, list);
  }

  const donationRefs = new Set<string>();
  for (const d of donations) {
    const norm = normalizeRef(d.referencia);
    if (norm) donationRefs.add(norm);
  }

  for (const r of reportes) {
    const norm = normalizeRef(r.referencia);
    if (!norm) {
      result[r.id] = { hasDuplicate: false };
      continue;
    }

    const otherReports = (refCountInReportes.get(norm) || []).filter((id) => id !== r.id);
    const matchesExistingDonation = r.estado === 'pendiente' && donationRefs.has(norm);

    if (otherReports.length > 0 && matchesExistingDonation) {
      result[r.id] = {
        hasDuplicate: true,
        reason: `Referencia "${r.referencia}" ya existe en otro reporte y en un ingreso confirmado.`,
      };
    } else if (otherReports.length > 0) {
      result[r.id] = {
        hasDuplicate: true,
        reason: `Referencia "${r.referencia}" aparece duplicada en otro reporte de aporte.`,
      };
    } else if (matchesExistingDonation) {
      result[r.id] = {
        hasDuplicate: true,
        reason: `Referencia "${r.referencia}" ya fue registrada en un ingreso confirmado previo.`,
      };
    } else {
      result[r.id] = { hasDuplicate: false };
    }
  }

  return result;
}

/** Modo Demostración: the Persona of a cédula, with the rule of personas_de_aportes(). */
async function personaSimuladaDe(cedula: string | null): Promise<string | null> {
  const limpia = (valor: string | null) => (valor ?? '').replace(/[^0-9A-Za-z]/g, '').toUpperCase();
  const digitos = (valor: string) => valor.replace(/[^0-9]/g, '');
  const buscada = limpia(cedula);
  if (buscada.length < 4 || !digitos(buscada)) return null;

  const fichas = (await api.getBeneficiaries()).map((p: Beneficiary) => ({
    id: p.id,
    cedula: limpia(p.cedula),
  }));
  const conLetra = fichas.find((f) => /[A-Z]/.test(f.cedula) && f.cedula === buscada);
  if (conLetra) return conLetra.id;
  const sinLetra = fichas.filter((f) => f.cedula === digitos(buscada));
  return sinLetra.length === 1 ? sinLetra[0].id : null;
}

/** The pending reports with the Persona of their cédula, when the Usuario may read her. */
async function conPersonas(reportes: ReporteAporte[], ongId?: string): Promise<ReporteAporte[]> {
  if (!reportes.some((r) => r.estado === 'pendiente' && !r.miembro_id && r.cedula_aportante)) {
    return reportes;
  }
  const { data, error } = await supabase.rpc('personas_de_aportes', { p_ong_id: ongId ?? null });
  if (error?.code === 'PGRST202') {
    console.warn('La base aún no relaciona los aportes con Personas:', error.message);
    return reportes;
  }
  if (error) throw error;
  const personas = new Map(
    ((data ?? []) as { reporte_id: string; miembro_id: string }[]).map((p) => [
      p.reporte_id,
      p.miembro_id,
    ]),
  );
  return reportes.map((r) => ({ ...r, miembro_id: r.miembro_id ?? personas.get(r.id) ?? null }));
}

/** A new pending report, in the demo. */
function guardarReporteDemo(
  datos: SubmitReporteAporteInput & Pick<ReporteAporte, 'miembro_id' | 'interno'>,
): ReporteAporte {
  const creado: ReporteAporte = {
    ...datos,
    id: `rep-${crypto.randomUUID()}`,
    codigo_confirmacion: generateConfirmationCode(),
    estado: 'pendiente',
    motivo_rechazo: null,
    verificado_por: null,
    verificado_at: null,
    donacion_id: null,
    created_at: new Date().toISOString(),
  };
  localStorage.setItem(REPORTES_STORAGE_KEY, JSON.stringify([creado, ...getStoredReportes()]));
  return creado;
}

/** The reports of the table, with the detail of the internal ones once the base has it. */
async function leerReportes(tabla: string, ongId?: string): Promise<ReporteAporte[]> {
  const leer = async (columnas: string) => {
    const query = supabase.from(tabla).select(columnas).order('created_at', { ascending: false });
    return ongId ? query.eq('ong_id', ongId) : query;
  };
  let { data, error } = await leer(
    tabla === 'reportes_aportes' ? '*, interno:aportes_internos(*)' : '*',
  );
  if (error?.code === 'PGRST200') {
    console.warn('La base aún no guarda el detalle de los ingresos internos:', error.message);
    ({ data, error } = await leer('*'));
  }
  if (error) throw error;
  return (data ?? []) as unknown as ReporteAporte[];
}

/** The reports as this Usuario reads them, in the demo: the rule of aportes_sin_cedula. */
async function comoLosLeeDemo(
  reportes: ReporteAporte[],
  lector?: LectorDeIglesia | null,
): Promise<ReporteAporte[]> {
  if (!lector || !leeAportesSinCedula(lector.usuario, true)) return reportes;
  const alcance = await alcanceDePastorDemo(lector.iglesia, lector.usuario);
  return reportes.map((r) => ({
    ...r,
    cedula_aportante: null,
    interno: null,
    miembro_id: r.miembro_id && alcance.has(r.miembro_id) ? r.miembro_id : null,
  }));
}

/** The name that an approved report gives to its income without a Persona. */
function nombreEscrito(reporte: ReporteAporte): string {
  return reporte.es_anonimo
    ? 'Aporte Anónimo / Visitante'
    : reporte.nombre_aportante?.trim() || 'Visitante';
}

export const financeApi = {
  getPublicTasaBcv: async (ongId: string, fecha: string): Promise<number | null> => {
    if (!isSimulationMode && ongId) {
      const { data, error } = await supabase.rpc('get_public_tasa_bcv', {
        p_ong_id: ongId,
        p_fecha: fecha,
      });
      if (!error && data !== null && data !== undefined) {
        const parsed = Number(data);
        if (Number.isFinite(parsed) && parsed > 1) {
          return parsed;
        }
      }
    }

    let rateObj = await api.getTasaByDate(fecha);
    if (!rateObj || rateObj.tasa <= 1) {
      const todas = await api.getTasasBCV();
      if (todas && todas.length > 0) {
        rateObj = todas[0];
      }
    }
    return rateObj && rateObj.tasa > 1 ? rateObj.tasa : null;
  },

  getPublicOngInfo: async (ongId: string): Promise<PublicOngInfo | null> => {
    if (!isSimulationMode) {
      const { data, error } = await supabase
        .from('ongs')
        .select('id, nombre, logo_url, tipo_organizacion')
        .eq('id', ongId)
        .single();
      if (error || !data) return null;
      return data as PublicOngInfo;
    }

    const ongs = JSON.parse(localStorage.getItem('cnbv_ongs') || '[]') as Ong[];
    const match = ongs.find((o) => o.id === ongId);
    if (match) {
      return {
        id: match.id,
        nombre: match.nombre,
        logo_url: match.logo_url,
        tipo_organizacion: match.tipo_organizacion || 'ekklesia',
      };
    }
    return {
      id: ongId,
      nombre: 'Iglesia / Organización (Modo Demo)',
      logo_url: '/mateo_logo.png',
      tipo_organizacion: 'ekklesia',
    };
  },

  getCuentasReceptoras: async (ongId?: string): Promise<CuentaReceptora[]> => {
    if (!isSimulationMode) {
      let query = supabase
        .from('cuentas_receptoras_iglesia')
        .select('*')
        .order('created_at', { ascending: false });
      if (ongId) {
        query = query.eq('ong_id', ongId);
      }
      const { data, error } = await query;
      if (error) throw error;
      return (data || []) as CuentaReceptora[];
    }

    const all = getStoredCuentas();
    return ongId ? all.filter((c) => c.ong_id === ongId || c.ong_id.startsWith('11111111')) : all;
  },

  getPublicCuentasReceptoras: async (ongId: string): Promise<CuentaReceptora[]> => {
    if (!isSimulationMode) {
      const { data, error } = await supabase
        .from('cuentas_receptoras_iglesia')
        .select('*')
        .eq('ong_id', ongId)
        .eq('activa', true)
        .order('created_at', { ascending: true });
      if (error) throw error;
      return (data || []) as CuentaReceptora[];
    }

    const all = getStoredCuentas();
    return all.filter(
      (c) =>
        c.activa && (c.ong_id === ongId || ongId === 'demo' || c.ong_id.startsWith('11111111')),
    );
  },

  createCuentaReceptora: async (
    input: Omit<CuentaReceptora, 'id' | 'created_at' | 'ong_id'>,
    ongId?: string,
  ): Promise<CuentaReceptora> => {
    if (!isSimulationMode) {
      const payload = ongId ? { ...input, ong_id: ongId } : input;
      const { data, error } = await supabase
        .from('cuentas_receptoras_iglesia')
        .insert([payload])
        .select()
        .single();
      if (error) throw error;
      return data as CuentaReceptora;
    }

    const all = getStoredCuentas();
    const created: CuentaReceptora = {
      ...input,
      id: `cta-${Date.now()}`,
      ong_id: ongId || '11111111-1111-1111-1111-111111111111',
      created_at: new Date().toISOString(),
    };
    all.unshift(created);
    localStorage.setItem(CUENTAS_STORAGE_KEY, JSON.stringify(all));
    return created;
  },

  updateCuentaReceptora: async (
    id: string,
    updates: Partial<Omit<CuentaReceptora, 'id' | 'ong_id' | 'created_at'>>,
  ): Promise<CuentaReceptora> => {
    if (!isSimulationMode) {
      const { data, error } = await supabase
        .from('cuentas_receptoras_iglesia')
        .update(updates)
        .eq('id', id)
        .select()
        .single();
      if (error) throw error;
      return data as CuentaReceptora;
    }

    const all = getStoredCuentas();
    const idx = all.findIndex((c) => c.id === id);
    if (idx === -1) throw new Error('Cuenta receptora no encontrada');
    const updated = { ...all[idx], ...updates };
    all[idx] = updated;
    localStorage.setItem(CUENTAS_STORAGE_KEY, JSON.stringify(all));
    return updated;
  },

  deleteCuentaReceptora: async (id: string): Promise<void> => {
    if (!isSimulationMode) {
      const { error } = await supabase.from('cuentas_receptoras_iglesia').delete().eq('id', id);
      if (error) throw error;
      return;
    }

    const all = getStoredCuentas().filter((c) => c.id !== id);
    localStorage.setItem(CUENTAS_STORAGE_KEY, JSON.stringify(all));
  },

  uploadComprobanteAporte: async (file: File): Promise<string> => {
    const fileToDataUrl = async (input: File): Promise<string> => {
      let targetFile = input;
      try {
        targetFile = await compressImage(input, 1200, 0.72);
      } catch {
        targetFile = input;
      }
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('No se pudo procesar el comprobante adjunto'));
        reader.readAsDataURL(targetFile);
      });
    };

    if (!isSimulationMode) {
      try {
        const uploaded = await uploadToGCS(file);
        return uploaded.url;
      } catch (err) {
        console.warn(
          'Fallo subida a GCS (Edge Function), aplicando respaldo Data URL comprimido:',
          err,
        );
        return fileToDataUrl(file);
      }
    }

    return fileToDataUrl(file);
  },

  submitReporteAporte: async (input: SubmitReporteAporteInput): Promise<ReporteAporte> => {
    const codigo = generateConfirmationCode();

    if (!isSimulationMode) {
      const { data, error } = await supabase.rpc('registrar_reporte_aporte', {
        p_ong_id: input.ong_id,
        p_cuenta_receptora_id: input.cuenta_receptora_id,
        p_es_anonimo: input.es_anonimo,
        p_nombre_aportante: input.nombre_aportante,
        p_telefono_aportante: input.telefono_aportante,
        p_cedula_aportante: input.cedula_aportante,
        p_categoria_aporte: input.categoria_aporte,
        p_moneda: input.moneda,
        p_monto_original: input.monto_original,
        p_tasa_bcv: input.tasa_bcv,
        p_monto_usd: input.monto_usd,
        p_monto_ves: input.monto_ves,
        p_medio_pago: input.medio_pago,
        p_banco_emisor: input.banco_emisor,
        p_telefono_emisor: input.telefono_emisor,
        p_referencia: input.referencia,
        p_sin_referencia_mismo_banco: input.sin_referencia_mismo_banco,
        p_fecha_pago: input.fecha_pago,
        p_actividad_o_responsable: input.actividad_o_responsable,
        p_comprobante_url: input.comprobante_url,
        p_codigo_confirmacion: codigo,
      });
      if (error) throw error;
      return data as ReporteAporte;
    }

    return guardarReporteDemo({
      ...input,
      miembro_id: input.es_anonimo ? null : await personaSimuladaDe(input.cedula_aportante),
    });
  },

  /**
   * The reports of the organization, with the name of the Persona when the
   * Usuario reads her. In an Iglesia, `lector` says where they read them: a
   * Pastor gets them without the cédula written in them.
   */
  getReportesAportes: async (
    ongId?: string,
    lector?: LectorDeIglesia | null,
  ): Promise<ReporteAporte[]> => {
    if (!isSimulationMode) {
      const tabla = leeAportesSinCedula(lector?.usuario, Boolean(lector))
        ? 'aportes_sin_cedula'
        : 'reportes_aportes';
      const reports = await conPersonas(await leerReportes(tabla, ongId), ongId);
      const memberIds = Array.from(
        new Set(reports.map((r) => r.miembro_id).filter((id): id is string => Boolean(id))),
      );
      if (memberIds.length > 0) {
        const { data: membersData } = await supabase
          .from(fuenteDePersonas(lector?.usuario, Boolean(lector)))
          .select('id, nombre, apellido, cedula')
          .in('id', memberIds);
        const memberMap = new Map<string, { nombre: string; cedula: string | null }>();
        for (const m of (membersData || []) as {
          id: string;
          nombre: string;
          apellido: string;
          cedula?: string | null;
        }[]) {
          const fullName = `${m.nombre || ''} ${m.apellido || ''}`.trim();
          memberMap.set(m.id, { nombre: fullName, cedula: m.cedula || null });
        }
        return reports.map((r) => {
          const info = r.miembro_id ? memberMap.get(r.miembro_id) : undefined;
          return info
            ? {
                ...r,
                miembro_nombre: info.nombre || null,
                miembro_cedula: info.cedula,
              }
            : r;
        });
      }
      return reports;
    }

    const all = getStoredReportes();
    const filtered = await comoLosLeeDemo(
      ongId ? all.filter((r) => r.ong_id === ongId || r.ong_id.startsWith('11111111')) : all,
      lector,
    );
    const hasMemberLinks = filtered.some((r) => Boolean(r.miembro_id));
    if (hasMemberLinks) {
      const members = lector
        ? await directorioApi.fichas(lector.iglesia, lector.usuario)
        : await api.getBeneficiaries();
      const memberMap = new Map<string, { nombre: string; cedula: string | null }>();
      for (const m of members) {
        const fullName = `${m.nombre || ''} ${m.apellido || ''}`.trim();
        memberMap.set(m.id, { nombre: fullName, cedula: m.cedula || null });
      }
      return filtered.map((r) => {
        const info = r.miembro_id ? memberMap.get(r.miembro_id) : undefined;
        return info
          ? {
              ...r,
              miembro_nombre: info.nombre || null,
              miembro_cedula: info.cedula,
            }
          : r;
      });
    }
    return filtered;
  },

  /**
   * The latest incomes. A Pastor gets those of a contribution with the Persona
   * only when she is in their Alcance, and otherwise with the name written in it.
   */
  getIngresos: async (lector: LectorDeIglesia | null): Promise<Donation[]> => {
    const ingresos = await api.getDonations(fuenteDeIngresos(lector?.usuario, Boolean(lector)));
    if (!isSimulationMode || !lector || !leeAportesSinCedula(lector.usuario, true)) {
      return ingresos;
    }
    const alcance = await alcanceDePastorDemo(lector.iglesia, lector.usuario);
    const reportes = new Map(getStoredReportes().map((r) => [r.id, r]));
    return ingresos.map((d) => {
      const reporte = d.reporte_origen_id ? reportes.get(d.reporte_origen_id) : undefined;
      if (!reporte || (d.miembro_id && alcance.has(d.miembro_id))) return d;
      return { ...d, miembro_id: null, donante: nombreEscrito(reporte) };
    });
  },

  aprobarReporteAporte: async (input: ApproveReporteAporteInput): Promise<string> => {
    const { reporteId, tasaBcv, transaccionId, verifierUserId } = input;

    if (!isSimulationMode) {
      const { data, error } = await supabase.rpc('aprobar_reporte_aporte', {
        p_reporte_id: reporteId,
        p_tasa_bcv: tasaBcv ?? null,
        p_transaccion_id: transaccionId ?? null,
      });
      if (error) throw error;
      return String(data);
    }

    const reportes = getStoredReportes();
    const idx = reportes.findIndex((r) => r.id === reporteId);
    if (idx === -1) throw new Error('Reporte de aporte no encontrado');
    const rep = reportes[idx];
    if (rep.estado !== 'pendiente') {
      throw new Error('Este reporte ya fue procesado');
    }

    const finalTasa = tasaBcv ?? rep.tasa_bcv;
    const finalUsd =
      rep.moneda === 'VES' && finalTasa && finalTasa > 0
        ? parseFloat((rep.monto_original / finalTasa).toFixed(2))
        : rep.monto_usd;
    const finalVes = rep.moneda === 'VES' ? rep.monto_original : rep.monto_ves;

    let donanteLabel = rep.nombre_aportante || 'Visitante';
    if (rep.es_anonimo) {
      donanteLabel = 'Aporte Anónimo / Visitante';
    } else if (rep.miembro_id) {
      const members = await api.getBeneficiaries();
      const member = members.find((m) => m.id === rep.miembro_id);
      if (member) {
        donanteLabel = `${member.nombre} ${member.apellido}`.trim();
      }
    }

    const createdDonation = await api.createDonation({
      proyecto_id: null,
      transaccion_id: transaccionId ?? null,
      donante: donanteLabel,
      monto: finalUsd,
      descripcion:
        rep.interno?.descripcion ??
        `${rep.categoria_aporte.toUpperCase()} (${rep.codigo_confirmacion})${
          rep.actividad_o_responsable ? ` — ${rep.actividad_o_responsable}` : ''
        }`,
      fecha: rep.fecha_pago,
      moneda: rep.interno?.divisa ?? rep.moneda,
      medio_pago: rep.medio_pago,
      monto_original: rep.interno?.monto_divisa ?? rep.monto_original,
      tasa_bcv: rep.interno?.tasa_divisa ?? finalTasa,
      monto_usd: finalUsd,
      monto_ves: finalVes,
      categoria_aporte: rep.categoria_aporte,
      referencia: rep.referencia,
      banco_emisor: rep.banco_emisor,
      telefono_emisor: rep.telefono_emisor,
      comprobante_url: rep.comprobante_url,
      miembro_id: rep.miembro_id,
      cuenta_receptora_id: rep.cuenta_receptora_id,
      reporte_origen_id: rep.id,
      actividad_o_responsable: rep.actividad_o_responsable,
    });

    if (transaccionId) {
      const txs = JSON.parse(
        localStorage.getItem('cnbv_bank_transactions') || '[]',
      ) as BankTransaction[];
      const txIdx = txs.findIndex((t) => t.id === transaccionId);
      if (txIdx !== -1) {
        txs[txIdx] = { ...txs[txIdx], estado: 'conciliado' };
        localStorage.setItem('cnbv_bank_transactions', JSON.stringify(txs));
      }
    }

    reportes[idx] = {
      ...rep,
      estado: 'aprobado',
      tasa_bcv: finalTasa,
      monto_usd: finalUsd,
      monto_ves: finalVes,
      verificado_por: verifierUserId || 'sim-verifier',
      verificado_at: new Date().toISOString(),
      donacion_id: createdDonation.id,
    };
    localStorage.setItem(REPORTES_STORAGE_KEY, JSON.stringify(reportes));
    return createdDonation.id;
  },

  rechazarReporteAporte: async (
    reporteId: string,
    motivo: string,
    verifierUserId?: string,
  ): Promise<void> => {
    const cleanMotivo = motivo.trim();
    if (!cleanMotivo) {
      throw new Error('Debe indicar un motivo de rechazo.');
    }

    if (!isSimulationMode) {
      const { error } = await supabase.rpc('rechazar_reporte_aporte', {
        p_reporte_id: reporteId,
        p_motivo: cleanMotivo,
      });
      if (error) throw error;
      return;
    }

    const reportes = getStoredReportes();
    const idx = reportes.findIndex((r) => r.id === reporteId);
    if (idx === -1) throw new Error('Reporte de aporte no encontrado');
    if (reportes[idx].estado !== 'pendiente') {
      throw new Error('Este reporte ya fue procesado');
    }

    reportes[idx] = {
      ...reportes[idx],
      estado: 'rechazado',
      motivo_rechazo: cleanMotivo,
      verificado_por: verifierUserId || 'sim-verifier',
      verificado_at: new Date().toISOString(),
    };
    localStorage.setItem(REPORTES_STORAGE_KEY, JSON.stringify(reportes));
  },

  /**
   * Registers an internal contribution as a `pendiente` report: it reaches the
   * income ledger, with everything written in it, when it is approved.
   */
  registrarAporteInterno: async (input: InternalAporteInput): Promise<ReporteAporte> => {
    if (!isSimulationMode) {
      return postAuthenticated<ReporteAporte>(
        '/api/incomes/internal',
        input,
        'No se pudo registrar el ingreso.',
      );
    }

    const row = parseInternalIncome(input);
    const divisa = row.moneda === 'EUR' || row.moneda === 'COP' ? row.moneda : null;
    return guardarReporteDemo({
      ong_id: input.ong_id ?? '11111111-1111-1111-1111-111111111111',
      cuenta_receptora_id: row.cuenta_receptora_id ?? null,
      miembro_id: row.miembro_id ?? null,
      es_anonimo: false,
      nombre_aportante: row.donante,
      telefono_aportante: null,
      cedula_aportante: null,
      categoria_aporte: input.categoria_aporte,
      moneda: row.moneda === 'VES' ? 'VES' : 'USD',
      monto_original: divisa ? row.monto : input.monto_original,
      tasa_bcv: divisa ? null : input.tasa_bcv,
      monto_usd: row.monto,
      monto_ves: row.monto_ves ?? null,
      medio_pago: input.medio_pago,
      referencia: row.referencia ?? null,
      sin_referencia_mismo_banco: false,
      banco_emisor: row.banco_emisor ?? null,
      telefono_emisor: row.telefono_emisor ?? null,
      fecha_pago: row.fecha,
      actividad_o_responsable: row.actividad_o_responsable ?? null,
      comprobante_url: row.comprobante_url ?? null,
      interno: {
        descripcion: row.descripcion ?? '',
        registrado_por: input.userId ?? null,
        divisa,
        monto_divisa: divisa ? input.monto_original : null,
        tasa_divisa: divisa ? input.tasa_bcv : null,
      },
    });
  },

  getCategoriasIngreso: async (ongId?: string): Promise<CategoriaIngreso[]> => {
    const resolvedOngId = ongId || '11111111-1111-1111-1111-111111111111';
    if (!isSimulationMode) {
      let query = supabase
        .from('categorias_ingreso')
        .select('*')
        .order('orden', { ascending: true })
        .order('nombre', { ascending: true });
      if (ongId) {
        query = query.eq('ong_id', ongId);
      }
      const { data, error } = await query;
      if (error) {
        console.warn('Error consultando categorias_ingreso, usando catálogo base:', error.message);
        return buildDefaultCategorias(resolvedOngId);
      }
      return mergeWithDefaultCategorias(resolvedOngId, (data || []) as CategoriaIngreso[]);
    }

    const stored = getStoredCategoriasIngreso().filter(
      (c) => !ongId || c.ong_id === ongId || c.ong_id.startsWith('11111111'),
    );
    return mergeWithDefaultCategorias(resolvedOngId, stored);
  },

  getPublicCategoriasIngreso: async (ongId: string): Promise<IncomeCategoryOption[]> => {
    try {
      const all = await financeApi.getCategoriasIngreso(ongId);
      return toActiveIncomeCategoryOptions(all);
    } catch (err) {
      console.warn('Error cargando categorías públicas de ingreso:', err);
      return CATEGORIAS_APORTE;
    }
  },

  saveCategoriaIngreso: async (input: SaveCategoriaIngresoInput): Promise<CategoriaIngreso> => {
    const cleanNombre = input.nombre.trim();
    if (!cleanNombre || cleanNombre.length > 80) {
      throw new Error('El nombre de la categoría debe tener entre 1 y 80 caracteres.');
    }
    const cleanDesc = input.descripcion?.trim() || null;
    const resolvedOngId = input.ong_id || '11111111-1111-1111-1111-111111111111';
    const slug = (input.slug?.trim() || slugifyCategoriaAporte(cleanNombre)).slice(0, 60);
    const activa = input.activa ?? true;
    const orden = input.orden ?? 100;
    const isPersistedId = Boolean(input.id && !input.id.startsWith('default-'));

    if (!isSimulationMode) {
      if (isPersistedId && input.id) {
        const { data, error } = await supabase
          .from('categorias_ingreso')
          .update({
            nombre: cleanNombre,
            descripcion: cleanDesc,
            activa,
            orden,
          })
          .eq('id', input.id)
          .select()
          .single();
        if (error) throw error;
        return data as CategoriaIngreso;
      }

      const payload = {
        ong_id: resolvedOngId,
        slug,
        nombre: cleanNombre,
        descripcion: cleanDesc,
        activa,
        orden,
      };
      const { data, error } = await supabase
        .from('categorias_ingreso')
        .upsert([payload], { onConflict: 'ong_id,slug' })
        .select()
        .single();
      if (error) throw error;
      return data as CategoriaIngreso;
    }

    const stored = getStoredCategoriasIngreso();
    const existingIdx = stored.findIndex(
      (c) =>
        (isPersistedId && c.id === input.id) || (c.ong_id === resolvedOngId && c.slug === slug),
    );
    const saved: CategoriaIngreso =
      existingIdx !== -1
        ? {
            ...stored[existingIdx],
            nombre: cleanNombre,
            descripcion: cleanDesc,
            activa,
            orden,
          }
        : {
            id: `cat-ing-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            ong_id: resolvedOngId,
            slug,
            nombre: cleanNombre,
            descripcion: cleanDesc,
            activa,
            orden,
            created_at: new Date().toISOString(),
          };
    if (existingIdx !== -1) {
      stored[existingIdx] = saved;
    } else {
      stored.push(saved);
    }
    localStorage.setItem(CATEGORIAS_INGRESO_STORAGE_KEY, JSON.stringify(stored));
    return saved;
  },

  deleteCategoriaIngreso: async (id: string): Promise<void> => {
    if (id.startsWith('default-')) {
      throw new Error('Las categorías base no se eliminan; puedes desactivarlas o renombrarlas.');
    }

    if (!isSimulationMode) {
      const { error } = await supabase.from('categorias_ingreso').delete().eq('id', id);
      if (error) throw error;
      return;
    }

    const remaining = getStoredCategoriasIngreso().filter((c) => c.id !== id);
    localStorage.setItem(CATEGORIAS_INGRESO_STORAGE_KEY, JSON.stringify(remaining));
  },

  updateDonationCategoria: async (
    donationId: string,
    categoriaAporte: CategoriaAporte,
  ): Promise<Donation> => {
    const cleanCat = categoriaAporte.trim();
    if (!cleanCat || cleanCat.length > 80) {
      throw new Error('Debe seleccionar una categoría válida.');
    }

    if (!isSimulationMode) {
      const { data, error } = await supabase
        .from('donaciones')
        .update({ categoria_aporte: cleanCat })
        .eq('id', donationId)
        .select()
        .single();
      if (error) throw error;
      return data as Donation;
    }

    const donations = JSON.parse(localStorage.getItem('cnbv_donations') || '[]') as Donation[];
    const idx = donations.findIndex((d) => d.id === donationId);
    if (idx === -1) throw new Error('Ingreso no encontrado');
    donations[idx] = { ...donations[idx], categoria_aporte: cleanCat };
    localStorage.setItem('cnbv_donations', JSON.stringify(donations));
    return donations[idx];
  },

  updateReporteCategoria: async (
    reporteId: string,
    categoriaAporte: CategoriaAporte,
  ): Promise<ReporteAporte> => {
    const cleanCat = categoriaAporte.trim();
    if (!cleanCat || cleanCat.length > 80) {
      throw new Error('Debe seleccionar una categoría válida.');
    }

    if (!isSimulationMode) {
      const { data, error } = await supabase
        .from('reportes_aportes')
        .update({ categoria_aporte: cleanCat })
        .eq('id', reporteId)
        .select()
        .single();
      if (error) throw error;
      return data as ReporteAporte;
    }

    const reportes = getStoredReportes();
    const idx = reportes.findIndex((r) => r.id === reporteId);
    if (idx === -1) throw new Error('Reporte de aporte no encontrado');
    reportes[idx] = { ...reportes[idx], categoria_aporte: cleanCat };
    localStorage.setItem(REPORTES_STORAGE_KEY, JSON.stringify(reportes));
    return reportes[idx];
  },
};
