import { describe, it, expect } from 'vitest';
import {
  formatAmount,
  formatBudgetDisplayName,
  formatDateForFrontEnd,
  formatUsd,
  formatVes,
} from './formatters';
import fc from 'fast-check';

describe('formatters', () => {
  it('should format YYYY-MM-DD correctly', () => {
    expect(formatDateForFrontEnd('2026-07-09')).toBe('09/07/2026');
  });

  it('property-based test: should always return a string', () => {
    fc.assert(
      fc.property(fc.string(), (str) => {
        const result = formatDateForFrontEnd(str);
        return typeof result === 'string';
      }),
    );
  });

  it('formats amounts with dot thousands and comma decimals', () => {
    expect(formatAmount(0)).toBe('0,00');
    expect(formatAmount(1234.5)).toBe('1.234,50');
    expect(formatAmount(1250000.75)).toBe('1.250.000,75');
    expect(formatAmount(-4500.1)).toBe('-4.500,10');
    expect(formatAmount(null)).toBe('0,00');
    expect(formatUsd(1234.56)).toBe('$1.234,56');
    expect(formatVes(98765.4)).toBe('Bs. 98.765,40');
  });

  it('preserves cent amounts through localized formatting', () => {
    fc.assert(
      fc.property(fc.integer({ min: -1_000_000_000, max: 1_000_000_000 }), (cents) => {
        const formatted = formatAmount(cents / 100);
        expect(formatted).toMatch(/^-?\d{1,3}(\.\d{3})*,\d{2}$/);
        const parsed = Number(formatted.replaceAll('.', '').replace(',', '.'));
        expect(Math.round(parsed * 100)).toBe(cents);
        expect(formatUsd(cents / 100)).toBe(`$${formatted}`);
        expect(formatVes(cents / 100)).toBe(`Bs. ${formatted}`);
      }),
    );
  });

  it('normalizes ALL-CAPS budget names to clean Spanish title case while preserving acronyms', () => {
    expect(formatBudgetDisplayName('MINISTERIO EDUCACIÓN CRISTIANA')).toBe(
      'Ministerio Educación Cristiana',
    );
    expect(formatBudgetDisplayName('PROCLAMACION')).toBe('Proclamacion');
    expect(formatBudgetDisplayName('APOYO DE LA ONG EN USD')).toBe('Apoyo de la ONG en USD');
    expect(formatBudgetDisplayName('  operación del templo  ')).toBe('Operación del templo');
  });
});
