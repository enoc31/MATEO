import type { BankTransaction, Donation, TasaBCV } from './api';
import { normalizeReference } from '../utils/bankStatementParser';

export interface ReconciliationCandidateItem {
  id: string;
  tipo: 'gasto' | 'donacion';
  montoUsd: number;
  montoOriginal?: number;
  moneda?: Donation['moneda'];
  tasaBcv?: number | null;
  referencia?: string | null;
  descripcion: string;
  actor?: string | null;
  fecha: string;
}

export type MatchConfidenceTier = 'exact' | 'suggested';

export interface ReconciliationMatchSuggestion {
  transaction: BankTransaction;
  item: ReconciliationCandidateItem;
  score: number;
  tier: MatchConfidenceTier;
  reasons: string[];
  txUsdEquivalent: number | null;
  amountDiffUsd: number | null;
  bcvRateUsed: number | null;
}

export interface ReconciliationEngineResult {
  allSuggestions: ReconciliationMatchSuggestion[];
  exactMatches: ReconciliationMatchSuggestion[];
  suggestedMatches: ReconciliationMatchSuggestion[];
  unmatchedTransactionIds: Set<string>;
  unmatchedItemIds: Set<string>;
}

const STOP_WORDS = new Set([
  'pago',
  'movil',
  'transf',
  'transferencia',
  'banco',
  'banesco',
  'mercantil',
  'venezuela',
  'donacion',
  'aporte',
  'diezmo',
  'ofrenda',
  'egreso',
  'ingreso',
  'gasto',
  'compra',
  'para',
  'desde',
  'cuenta',
]);

const normalizeText = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export const resolveBcvRateForDate = (
  dateStr: string,
  tasas: TasaBCV[],
  fallbackRate: number | null = null,
): number | null => {
  if (!tasas || tasas.length === 0) return fallbackRate;
  const exact = tasas.find((t) => t.fecha === dateStr);
  if (exact && exact.tasa > 0) return exact.tasa;
  const prior = tasas
    .filter((t) => t.fecha < dateStr && t.tasa > 0)
    .sort((a, b) => b.fecha.localeCompare(a.fecha));
  if (prior[0]) return prior[0].tasa;
  const latest = tasas.find((t) => t.tasa > 0);
  return latest?.tasa ?? fallbackRate;
};

const dateDiffInDays = (dateA: string, dateB: string): number => {
  const a = Date.parse(`${dateA.slice(0, 10)}T00:00:00Z`);
  const b = Date.parse(`${dateB.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 999;
  return Math.abs(Math.round((a - b) / 86_400_000));
};

const extractCandidateReferences = (item: ReconciliationCandidateItem): string[] => {
  const refs: string[] = [];
  if (item.referencia) {
    const norm = normalizeReference(item.referencia);
    if (norm && norm.length >= 4) refs.push(norm);
  }
  // Extraer posibles números de referencia de 6+ dígitos dentro de la descripción
  const digitMatches = item.descripcion.match(/\b\d{6,}\b/g) || [];
  for (const token of digitMatches) {
    const norm = normalizeReference(token);
    if (norm && norm.length >= 4 && !refs.includes(norm)) {
      refs.push(norm);
    }
  }
  return refs;
};

const referencesMatch = (txRefRaw: string, candidateRefs: string[]): boolean => {
  const txNorm = normalizeReference(txRefRaw);
  if (!txNorm || txNorm.length < 4 || candidateRefs.length === 0) return false;

  for (const cand of candidateRefs) {
    if (txNorm === cand) return true;
    // Coincidencia de últimos 6+ dígitos (frecuente en Pago Móvil venezolano con prefijos de banco)
    if (txNorm.length >= 6 && cand.length >= 6) {
      const txTail = txNorm.slice(-6);
      const candTail = cand.slice(-6);
      if (txTail === candTail && (txNorm.endsWith(cand) || cand.endsWith(txNorm))) {
        return true;
      }
    }
  }
  return false;
};

const hasActorOrDescriptionOverlap = (
  txDescription: string,
  item: ReconciliationCandidateItem,
): boolean => {
  const txNorm = normalizeText(txDescription);
  if (!txNorm) return false;

  const source = normalizeText(`${item.actor ?? ''} ${item.descripcion}`);
  const tokens = source.split(' ').filter((tok) => tok.length >= 4 && !STOP_WORDS.has(tok));
  return tokens.some((tok) => txNorm.includes(tok));
};

export const scoreTransactionPair = (
  tx: BankTransaction,
  item: ReconciliationCandidateItem,
  tasas: TasaBCV[],
  fallbackRate: number | null = null,
): ReconciliationMatchSuggestion | null => {
  // 1. Regla estricta de signo: créditos -> ingresos/donaciones, débitos -> gastos
  if (tx.monto > 0 && item.tipo !== 'donacion') return null;
  if (tx.monto < 0 && item.tipo !== 'gasto') return null;
  if (tx.monto === 0) return null;

  const txCurrency: 'USD' | 'VES' = tx.csv_metadata?.moneda === 'VES' ? 'VES' : 'USD';
  const txAbs = Math.abs(tx.monto);
  const bcvRateUsed =
    txCurrency === 'VES'
      ? resolveBcvRateForDate(tx.fecha, tasas, item.tasaBcv ?? fallbackRate)
      : null;

  const txUsdEquivalent =
    txCurrency === 'VES' ? (bcvRateUsed && bcvRateUsed > 0 ? txAbs / bcvRateUsed : null) : txAbs;

  const itemUsd = Math.abs(item.montoUsd);
  const amountDiffUsd = txUsdEquivalent !== null ? Math.abs(txUsdEquivalent - itemUsd) : null;

  let score = 0;
  const reasons: string[] = [];

  // 2. Coincidencia de referencia (+55 pts)
  const candidateRefs = extractCandidateReferences(item);
  const hasRefMatch = referencesMatch(tx.referencia, candidateRefs);
  if (hasRefMatch) {
    score += 55;
    reasons.push('Referencia exacta');
  }

  // 3. Coincidencia de monto (+30 exacto, +20 tolerancia BCV, +10 aproximado)
  let amountMatched = false;
  if (
    item.moneda === txCurrency &&
    typeof item.montoOriginal === 'number' &&
    Math.abs(txAbs - Math.abs(item.montoOriginal)) <= 0.01
  ) {
    score += 30;
    amountMatched = true;
    reasons.push(`Monto exacto (${txCurrency})`);
  } else if (amountDiffUsd !== null) {
    const relDiff = itemUsd > 0 ? amountDiffUsd / itemUsd : 1;
    if (amountDiffUsd <= 0.02) {
      score += 30;
      amountMatched = true;
      reasons.push(txCurrency === 'VES' ? 'Monto exacto (equiv. USD)' : 'Monto exacto (USD)');
    } else if (amountDiffUsd <= 0.5 || relDiff <= 0.005) {
      score += 20;
      amountMatched = true;
      reasons.push('Monto en tolerancia BCV');
    } else if (hasRefMatch && (amountDiffUsd <= 1.5 || relDiff <= 0.02)) {
      score += 10;
      amountMatched = true;
      reasons.push('Monto aproximado (±2%)');
    }
  }

  // Evitar falsos positivos si no coincide ni la referencia ni el monto
  if (!hasRefMatch && !amountMatched) {
    return null;
  }

  // 4. Proximidad de fecha (hasta +15 pts)
  const days = dateDiffInDays(tx.fecha, item.fecha);
  if (days === 0) {
    score += 15;
    reasons.push('Misma fecha');
  } else if (days <= 2) {
    score += 10;
    reasons.push(`Fecha ±${days}d`);
  } else if (days <= 5) {
    score += 5;
    reasons.push(`Fecha ±${days}d`);
  }

  // 5. Coincidencia de actor / descripción (+10 pts)
  if (hasActorOrDescriptionOverlap(tx.descripcion, item)) {
    score += 10;
    reasons.push('Glosa/beneficiario coincide');
  }

  const finalScore = Math.min(100, score);
  if (finalScore < 65) return null;

  return {
    transaction: tx,
    item,
    score: finalScore,
    tier: finalScore >= 95 ? 'exact' : 'suggested',
    reasons,
    txUsdEquivalent,
    amountDiffUsd,
    bcvRateUsed,
  };
};

export const computeReconciliationSuggestions = (
  pendingTransactions: BankTransaction[],
  pendingItems: ReconciliationCandidateItem[],
  tasas: TasaBCV[],
  fallbackRate: number | null = null,
): ReconciliationEngineResult => {
  const candidates: ReconciliationMatchSuggestion[] = [];

  for (const tx of pendingTransactions) {
    for (const item of pendingItems) {
      const scored = scoreTransactionPair(tx, item, tasas, fallbackRate);
      if (scored) {
        candidates.push(scored);
      }
    }
  }

  // Ordenar por mayor score, luego menor diferencia en USD, luego menor diferencia de fecha
  candidates.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const diffA = a.amountDiffUsd ?? Number.MAX_SAFE_INTEGER;
    const diffB = b.amountDiffUsd ?? Number.MAX_SAFE_INTEGER;
    if (diffA !== diffB) return diffA - diffB;
    return (
      dateDiffInDays(a.transaction.fecha, a.item.fecha) -
      dateDiffInDays(b.transaction.fecha, b.item.fecha)
    );
  });

  const usedTxIds = new Set<string>();
  const usedItemIds = new Set<string>();
  const allSuggestions: ReconciliationMatchSuggestion[] = [];

  for (const cand of candidates) {
    if (usedTxIds.has(cand.transaction.id) || usedItemIds.has(cand.item.id)) {
      continue;
    }
    usedTxIds.add(cand.transaction.id);
    usedItemIds.add(cand.item.id);
    allSuggestions.push(cand);
  }

  const exactMatches = allSuggestions.filter((s) => s.tier === 'exact');
  const suggestedMatches = allSuggestions.filter((s) => s.tier === 'suggested');

  const unmatchedTransactionIds = new Set(
    pendingTransactions.filter((t) => !usedTxIds.has(t.id)).map((t) => t.id),
  );
  const unmatchedItemIds = new Set(
    pendingItems.filter((i) => !usedItemIds.has(i.id)).map((i) => i.id),
  );

  return {
    allSuggestions,
    exactMatches,
    suggestedMatches,
    unmatchedTransactionIds,
    unmatchedItemIds,
  };
};
