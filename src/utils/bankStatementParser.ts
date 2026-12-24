import Papa from 'papaparse';
import * as XLSX from 'xlsx';

export interface ExistingStatementTransaction {
  fecha: string;
  referencia: string;
  monto: number;
  csv_metadata?: {
    moneda?: 'USD' | 'VES';
    fingerprint?: string;
  } | null;
}

export type BankProfileId = 'auto' | 'banesco' | 'mercantil' | 'bdv' | 'generic';

export interface BankProfileMeta {
  id: BankProfileId;
  label: string;
  defaultCurrency: 'VES' | 'USD';
  hint: string;
}

export const BANK_PROFILES: BankProfileMeta[] = [
  {
    id: 'auto',
    label: 'Auto-detectar banco',
    defaultCurrency: 'VES',
    hint: 'Detecta automáticamente Banesco, Mercantil, BDV o formato genérico.',
  },
  {
    id: 'banesco',
    label: 'Banesco',
    defaultCurrency: 'VES',
    hint: 'Columnas típicas: Fecha, Referencia, Descripción, Monto (o Débito / Crédito).',
  },
  {
    id: 'mercantil',
    label: 'Mercantil',
    defaultCurrency: 'VES',
    hint: 'Columnas típicas: Fecha, Nro. Referencia, Descripción, Débito, Crédito.',
  },
  {
    id: 'bdv',
    label: 'Banco de Venezuela (BDV)',
    defaultCurrency: 'VES',
    hint: 'Columnas típicas: Fecha, Referencia, Concepto, Cargo / Abono o Monto.',
  },
  {
    id: 'generic',
    label: 'Genérico / Cuenta USD (Zelle / Otro)',
    defaultCurrency: 'USD',
    hint: 'Permite ajustar manualmente las columnas de cualquier archivo CSV o Excel.',
  },
];

export interface StatementColumnMapping {
  fecha: string;
  referencia: string;
  descripcion: string;
  monto: string;
  debito: string;
  credito: string;
}

export interface ParsedBankTransaction {
  fecha: string;
  referencia: string;
  descripcion: string;
  monto: number;
  csv_metadata: {
    rowNumber: number;
    fileName: string;
    moneda: 'USD' | 'VES';
    bankProfile: Exclude<BankProfileId, 'auto'>;
    fingerprint: string;
  };
}

export interface ParsedStatementIssue {
  rowNumber: number;
  reason: string;
  rawSummary: string;
}

export interface ParsedStatementResult {
  detectedProfile: Exclude<BankProfileId, 'auto'>;
  mapping: StatementColumnMapping;
  newTransactions: ParsedBankTransaction[];
  duplicates: ParsedStatementIssue[];
  errors: ParsedStatementIssue[];
  totalRows: number;
}

const normalizeHeader = (header: string): string =>
  header
    .replace(/^\uFEFF/, '')
    .replace(/"/g, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();

export const normalizeReference = (raw: string): string => {
  const cleaned = raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  if (!cleaned) return '';
  const stripped = cleaned.replace(/^0+/, '');
  return stripped || '0';
};

export const parseVenezuelanAmount = (raw: unknown): number => {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : Number.NaN;
  }
  if (raw === null || raw === undefined) return Number.NaN;

  let str = String(raw).trim();
  if (!str || str === '-' || str === '--') return Number.NaN;

  let isNegative = false;
  if (str.startsWith('(') && str.endsWith(')')) {
    isNegative = true;
    str = str.slice(1, -1).trim();
  }

  // Strip currency prefixes/suffixes (Bs., Bs, VES, USD, $, etc.)
  str = str.replace(/(bs\.?|ves|usd|\$|€)/gi, '').trim();

  if (str.startsWith('-')) {
    isNegative = true;
    str = str.slice(1).trim();
  } else if (str.startsWith('+')) {
    str = str.slice(1).trim();
  }

  str = str.replace(/\s+/g, '');

  if (str.includes('.') && str.includes(',')) {
    const lastDot = str.lastIndexOf('.');
    const lastComma = str.lastIndexOf(',');
    if (lastDot < lastComma) {
      // Venezuelan / European: 1.234,56
      str = str.replace(/\./g, '').replace(',', '.');
    } else {
      // US: 1,234.56
      str = str.replace(/,/g, '');
    }
  } else if (str.includes(',')) {
    const lastComma = str.lastIndexOf(',');
    const decimals = str.length - lastComma - 1;
    if (decimals <= 2) {
      str = str.replace(',', '.');
    } else {
      str = str.replace(/,/g, '');
    }
  }

  const parsed = Number.parseFloat(str);
  if (!Number.isFinite(parsed)) return Number.NaN;
  return isNegative ? -Math.abs(parsed) : parsed;
};

export const parseStatementDate = (raw: unknown): string | null => {
  if (raw === null || raw === undefined) return null;

  // Excel serial date number
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 25000 && raw < 75000) {
    const epochMs = Date.UTC(1899, 11, 30) + Math.round(raw) * 86_400_000;
    const d = new Date(epochMs);
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, '0');
    const day = String(d.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  const str = String(raw).trim();
  if (!str) return null;

  // ISO YYYY-MM-DD (optionally with time)
  const isoMatch = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/.exec(str);
  if (isoMatch) {
    const [, y, m, d] = isoMatch;
    const month = Number(m);
    const day = Number(d);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
    }
  }

  // DD/MM/YYYY or DD-MM-YYYY (or 2-digit year DD/MM/YY)
  const dmyMatch = /^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})/.exec(str);
  if (dmyMatch) {
    const [, d, m, yRaw] = dmyMatch;
    const year = yRaw.length === 2 ? `20${yRaw}` : yRaw;
    const month = Number(m);
    const day = Number(d);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
    }
  }

  return null;
};

export const detectBankProfile = (headers: string[]): Exclude<BankProfileId, 'auto'> => {
  const norm = headers.map(normalizeHeader);
  const joined = norm.join(' | ');

  if (
    joined.includes('nro. referencia') ||
    joined.includes('nro referencia') ||
    joined.includes('numero de referencia') ||
    (norm.some((h) => h.includes('debito')) &&
      norm.some((h) => h.includes('credito')) &&
      norm.some((h) => h.includes('saldo')))
  ) {
    return 'mercantil';
  }

  if (
    norm.some((h) => h.includes('cargo') || h.includes('abono')) ||
    (norm.some((h) => h.includes('concepto')) && norm.some((h) => h.includes('referencia')))
  ) {
    return 'bdv';
  }

  if (
    norm.some((h) => h === 'fecha' || h === 'fecha valor' || h === 'fecha operacion') &&
    norm.some((h) => h.includes('referencia') || h === 'ref' || h === 'ref.') &&
    norm.some((h) => h.includes('descripcion') || h.includes('detalle'))
  ) {
    return 'banesco';
  }

  return 'generic';
};

export const inferColumnMapping = (
  headers: string[],
  profile: Exclude<BankProfileId, 'auto'>,
): StatementColumnMapping => {
  const findByKeywords = (keywords: string[]): string =>
    headers.find((h) => {
      const n = normalizeHeader(h);
      return keywords.some((k) => n.includes(k));
    }) || '';

  const fecha = findByKeywords(['fecha operacion', 'fecha valor', 'fecha', 'date', 'dia']);
  const referencia = findByKeywords([
    'nro. referencia',
    'nro referencia',
    'referencia',
    'ref',
    'comprobante',
    'documento',
    'numero',
  ]);
  const descripcion =
    profile === 'bdv'
      ? findByKeywords(['concepto', 'descripcion', 'detalle', 'glosa', 'movimiento'])
      : findByKeywords(['descripcion', 'concepto', 'detalle', 'glosa', 'movimiento']);

  const debito = findByKeywords(['debito', 'cargo', 'retiro', 'egreso', 'salida', 'debe']);
  const credito = findByKeywords(['credito', 'abono', 'deposito', 'ingreso', 'entrada', 'haber']);
  const monto = findByKeywords(['monto', 'importe', 'amount', 'valor']);

  return {
    fecha,
    referencia,
    descripcion,
    monto: debito && credito ? '' : monto,
    debito,
    credito,
  };
};

/**
 * Hash determinista FNV-1a (dos rondas de 32 bits -> 16 hex chars) para deduplicación
 * sincrónica compatible con navegador y Node/Vitest.
 */
const fnv1aHex = (input: string): string => {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
};

export const computeTransactionFingerprint = (params: {
  fecha: string;
  referencia: string;
  monto: number;
  moneda: 'USD' | 'VES';
  occurrenceIndex: number;
}): string => {
  const refNorm = normalizeReference(params.referencia);
  const amountFixed = params.monto.toFixed(2);
  const key = `${params.fecha}|${refNorm}|${amountFixed}|${params.moneda}|${params.occurrenceIndex}`;
  return `fp_${fnv1aHex(key)}`;
};

export const buildExistingFingerprints = (
  existingTxs: ExistingStatementTransaction[],
): Set<string> => {
  const result = new Set<string>();
  const occurrenceCounter = new Map<string, number>();

  for (const tx of existingTxs) {
    const existingFp = (tx.csv_metadata as { fingerprint?: string } | null | undefined)
      ?.fingerprint;
    if (existingFp) {
      result.add(existingFp);
      continue;
    }

    const moneda: 'USD' | 'VES' = tx.csv_metadata?.moneda === 'VES' ? 'VES' : 'USD';
    const baseKey = `${tx.fecha}|${normalizeReference(tx.referencia)}|${tx.monto.toFixed(2)}|${moneda}`;
    const occ = occurrenceCounter.get(baseKey) ?? 0;
    occurrenceCounter.set(baseKey, occ + 1);

    result.add(
      computeTransactionFingerprint({
        fecha: tx.fecha,
        referencia: tx.referencia,
        monto: tx.monto,
        moneda,
        occurrenceIndex: occ,
      }),
    );
  }

  return result;
};

export const parseStatementRows = (
  rows: Record<string, unknown>[],
  options: {
    profile: BankProfileId;
    currency: 'USD' | 'VES';
    fileName: string;
    mappingOverride?: Partial<StatementColumnMapping>;
    existingTxs?: ExistingStatementTransaction[];
  },
): ParsedStatementResult => {
  const headers = rows.length > 0 ? Object.keys(rows[0]) : [];
  const detectedProfile: Exclude<BankProfileId, 'auto'> =
    options.profile === 'auto' ? detectBankProfile(headers) : options.profile;

  const inferred = inferColumnMapping(headers, detectedProfile);
  const mapping: StatementColumnMapping = {
    ...inferred,
    ...options.mappingOverride,
  };

  const existingFingerprints = buildExistingFingerprints(options.existingTxs ?? []);
  const seenInBatch = new Set<string>();
  const batchOccurrenceCounter = new Map<string, number>();

  const newTransactions: ParsedBankTransaction[] = [];
  const duplicates: ParsedStatementIssue[] = [];
  const errors: ParsedStatementIssue[] = [];

  rows.forEach((row, idx) => {
    const rowNumber = idx + 2; // +1 header, +1 1-based
    const rawDate = mapping.fecha ? row[mapping.fecha] : '';
    const rawRef = mapping.referencia ? String(row[mapping.referencia] ?? '').trim() : '';
    const rawDesc = mapping.descripcion ? String(row[mapping.descripcion] ?? '').trim() : '';

    const fecha = parseStatementDate(rawDate);
    if (!fecha) {
      errors.push({
        rowNumber,
        reason: 'Fecha inválida o vacía',
        rawSummary: `${String(rawDate ?? '')} · ${rawDesc || rawRef || 'Fila sin detalle'}`,
      });
      return;
    }

    let monto = Number.NaN;
    if (mapping.debito && mapping.credito && !mapping.monto) {
      const deb = parseVenezuelanAmount(row[mapping.debito]);
      const cred = parseVenezuelanAmount(row[mapping.credito]);
      if (Number.isFinite(cred) && Math.abs(cred) > 0) {
        monto = Math.abs(cred);
      } else if (Number.isFinite(deb) && Math.abs(deb) > 0) {
        monto = -Math.abs(deb);
      }
    } else if (mapping.monto) {
      monto = parseVenezuelanAmount(row[mapping.monto]);
    } else if (mapping.debito || mapping.credito) {
      const deb = mapping.debito ? parseVenezuelanAmount(row[mapping.debito]) : Number.NaN;
      const cred = mapping.credito ? parseVenezuelanAmount(row[mapping.credito]) : Number.NaN;
      if (Number.isFinite(cred) && Math.abs(cred) > 0) monto = Math.abs(cred);
      else if (Number.isFinite(deb) && Math.abs(deb) > 0) monto = -Math.abs(deb);
    }

    if (!Number.isFinite(monto) || monto === 0) {
      errors.push({
        rowNumber,
        reason: 'Monto inválido o en cero',
        rawSummary: `${fecha} · ${rawRef || 'S/R'} · ${rawDesc || 'Sin descripción'}`,
      });
      return;
    }

    const referencia = rawRef || `REF-${fecha.replace(/-/g, '')}-${rowNumber}`;
    const descripcion = rawDesc || 'Movimiento bancario importado';

    const baseKey = `${fecha}|${normalizeReference(referencia)}|${monto.toFixed(2)}|${options.currency}`;
    const occ = batchOccurrenceCounter.get(baseKey) ?? 0;
    batchOccurrenceCounter.set(baseKey, occ + 1);

    const fingerprint = computeTransactionFingerprint({
      fecha,
      referencia,
      monto,
      moneda: options.currency,
      occurrenceIndex: occ,
    });

    if (existingFingerprints.has(fingerprint) || seenInBatch.has(fingerprint)) {
      duplicates.push({
        rowNumber,
        reason: existingFingerprints.has(fingerprint)
          ? 'Ya existe en el sistema'
          : 'Duplicado dentro del archivo',
        rawSummary: `${fecha} · ${referencia} · ${monto.toFixed(2)} ${options.currency}`,
      });
      return;
    }

    seenInBatch.add(fingerprint);

    newTransactions.push({
      fecha,
      referencia,
      descripcion,
      monto,
      csv_metadata: {
        rowNumber,
        fileName: options.fileName,
        moneda: options.currency,
        bankProfile: detectedProfile,
        fingerprint,
      },
    });
  });

  return {
    detectedProfile,
    mapping,
    newTransactions,
    duplicates,
    errors,
    totalRows: rows.length,
  };
};

export const parseStatementFile = async (
  file: File,
): Promise<{ headers: string[]; rows: Record<string, unknown>[] }> => {
  const lowerName = file.name.toLowerCase();

  if (lowerName.endsWith('.xlsx') || lowerName.endsWith('.xls')) {
    const buffer = await file.arrayBuffer();
    const workbook = XLSX.read(buffer, { type: 'array' });
    const firstSheetName = workbook.SheetNames[0];
    if (!firstSheetName) {
      return { headers: [], rows: [] };
    }
    const sheet = workbook.Sheets[firstSheetName];
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
    const headers = rows.length > 0 ? Object.keys(rows[0]) : [];
    return { headers, rows };
  }

  return new Promise((resolve, reject) => {
    Papa.parse<Record<string, unknown>>(file, {
      header: true,
      skipEmptyLines: true,
      encoding: 'ISO-8859-1',
      complete: (results) => {
        const rows = (results.data || []).filter((r) => r && Object.keys(r).length > 0);
        const headers = rows.length > 0 ? Object.keys(rows[0]) : [];
        resolve({ headers, rows });
      },
      error: (err) => reject(new Error(err.message)),
    });
  });
};
