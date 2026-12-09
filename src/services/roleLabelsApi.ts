import { supabase } from '../supabaseClient';
import { supabaseConfig } from '../supabaseConfig';

/** Own labels of an Iglesia's Roles de sistema, by role (#90). Missing roles use the default. */
export type RoleLabels = Readonly<Record<string, string>>;

export const ROLE_LABEL_MAX_LENGTH = 60;

const STORAGE_KEY = 'mateo_etiquetas_rol_v1';

interface RoleLabelRow {
  rol: string;
  etiqueta: string;
}

/** The label as it will be stored, or an error a person can act on. */
export function validateRoleLabel(etiqueta: string): string {
  const clean = etiqueta.trim();
  if (!clean) {
    throw new Error('La etiqueta no puede estar vacía. Escribe un nombre o usa la predeterminada.');
  }
  if (clean.length > ROLE_LABEL_MAX_LENGTH) {
    throw new Error(`La etiqueta admite hasta ${ROLE_LABEL_MAX_LENGTH} caracteres.`);
  }
  return clean;
}

type StoredLabels = Record<string, Record<string, string>>;

function readStored(): StoredLabels {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as StoredLabels) : {};
  } catch (err) {
    console.warn('Etiquetas de rol simuladas ilegibles; se usan las predeterminadas.', err);
    return {};
  }
}

function writeStored(ongId: string, labels: Record<string, string>): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...readStored(), [ongId]: labels }));
}

export const roleLabelsApi = {
  /** The Iglesia's own labels. RLS lets any Usuario of the Iglesia read them. */
  async list(ongId: string): Promise<RoleLabels> {
    if (supabaseConfig.isSimulationMode) return { ...(readStored()[ongId] ?? {}) };

    const { data, error } = await supabase
      .from('etiquetas_rol_iglesia')
      .select('rol, etiqueta')
      .eq('ong_id', ongId);
    if (error) throw new Error(`No se pudieron leer las etiquetas de los roles: ${error.message}`);
    const rows: RoleLabelRow[] = data ?? [];
    return Object.fromEntries(rows.map((row) => [row.rol, row.etiqueta]));
  },

  /** Renames a role in the Iglesia. Only its Administrador may (RLS). */
  async save(ongId: string, rol: string, etiqueta: string): Promise<void> {
    const clean = validateRoleLabel(etiqueta);
    if (supabaseConfig.isSimulationMode) {
      writeStored(ongId, { ...(readStored()[ongId] ?? {}), [rol]: clean });
      return;
    }

    const { error } = await supabase
      .from('etiquetas_rol_iglesia')
      .upsert({ ong_id: ongId, rol, etiqueta: clean }, { onConflict: 'ong_id,rol' });
    if (error) throw new Error(`No se pudo guardar la etiqueta: ${error.message}`);
  },

  /** Goes back to the default label for a role. */
  async reset(ongId: string, rol: string): Promise<void> {
    if (supabaseConfig.isSimulationMode) {
      const rest = { ...(readStored()[ongId] ?? {}) };
      delete rest[rol];
      writeStored(ongId, rest);
      return;
    }

    const { error } = await supabase
      .from('etiquetas_rol_iglesia')
      .delete()
      .eq('ong_id', ongId)
      .eq('rol', rol);
    if (error) throw new Error(`No se pudo volver a la etiqueta predeterminada: ${error.message}`);
  },
};
