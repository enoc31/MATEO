import { describe, it, expect } from 'vitest';
import {
  detectBankProfile,
  normalizeReference,
  parseStatementDate,
  parseStatementRows,
  parseVenezuelanAmount,
  type ExistingStatementTransaction,
} from './bankStatementParser';

describe('bankStatementParser', () => {
  it('parses Venezuelan and US amounts including accounting parentheses and currency prefixes', () => {
    expect(parseVenezuelanAmount('1.234,56')).toBe(1234.56);
    expect(parseVenezuelanAmount('Bs. 45.890,00')).toBe(45890);
    expect(parseVenezuelanAmount('1,234.56')).toBe(1234.56);
    expect(parseVenezuelanAmount('(250,75)')).toBe(-250.75);
    expect(parseVenezuelanAmount('-$120.50')).toBe(-120.5);
    expect(parseVenezuelanAmount('--')).toBeNaN();
  });

  it('parses ISO, DD/MM/YYYY, DD-MM-YY, and Excel serial dates', () => {
    expect(parseStatementDate('2026-09-22')).toBe('2026-09-22');
    expect(parseStatementDate('22/09/2026')).toBe('2026-09-22');
    expect(parseStatementDate('05-03-26')).toBe('2026-03-05');
    // Excel serial 46287 = 2026-09-22
    expect(parseStatementDate(46287)).toBe('2026-09-22');
    expect(parseStatementDate('no-es-fecha')).toBeNull();
  });

  it('normalizes bank references stripping hyphens, spaces, and leading zeros', () => {
    expect(normalizeReference('000458912')).toBe('458912');
    expect(normalizeReference('PM-00881234')).toBe('PM00881234');
    expect(normalizeReference('  0000 ')).toBe('0');
  });

  it('auto-detects Banesco, Mercantil, and BDV statement headers', () => {
    expect(detectBankProfile(['Fecha', 'Referencia', 'Descripción', 'Monto'])).toBe('banesco');
    expect(
      detectBankProfile(['Fecha', 'Nro. Referencia', 'Descripción', 'Débito', 'Crédito', 'Saldo']),
    ).toBe('mercantil');
    expect(detectBankProfile(['Fecha', 'Referencia', 'Concepto', 'Cargo', 'Abono'])).toBe('bdv');
  });

  it('parses Mercantil debit/credit rows and deduplicates against existing transactions', () => {
    const existing: ExistingStatementTransaction[] = [
      {
        fecha: '2026-09-20',
        referencia: '00991122',
        monto: 1500,
        csv_metadata: { moneda: 'VES' },
      },
    ];

    const rows = [
      {
        Fecha: '20/09/2026',
        'Nro. Referencia': '991122',
        Descripción: 'PAGO MOVIL RECIBIDO',
        Débito: '',
        Crédito: '1.500,00',
        Saldo: '10.000,00',
      },
      {
        Fecha: '21/09/2026',
        'Nro. Referencia': '00991155',
        Descripción: 'COMPRA FERRETERIA',
        Débito: '420,50',
        Crédito: '',
        Saldo: '9.579,50',
      },
      {
        Fecha: '',
        'Nro. Referencia': '000',
        Descripción: 'FILA CORRUPTA',
        Débito: '',
        Crédito: '',
        Saldo: '',
      },
    ];

    const result = parseStatementRows(rows, {
      profile: 'auto',
      currency: 'VES',
      fileName: 'mercantil_sep.csv',
      existingTxs: existing,
    });

    expect(result.detectedProfile).toBe('mercantil');
    expect(result.duplicates).toHaveLength(1);
    expect(result.errors).toHaveLength(1);
    expect(result.newTransactions).toHaveLength(1);
    expect(result.newTransactions[0].monto).toBe(-420.5);
    expect(result.newTransactions[0].csv_metadata.bankProfile).toBe('mercantil');
    expect(result.newTransactions[0].csv_metadata.fingerprint).toMatch(/^fp_[0-9a-f]{16}$/);
  });

  it('parses BDV Cargo/Abono rows correctly', () => {
    const rows = [
      {
        Fecha: '22/09/2026',
        Referencia: '44556677',
        Concepto: 'TRANSF PAGO MOVIL DIEZMO',
        Cargo: '',
        Abono: '8.524,17',
      },
    ];

    const result = parseStatementRows(rows, {
      profile: 'bdv',
      currency: 'VES',
      fileName: 'bdv_sep.xlsx',
    });

    expect(result.detectedProfile).toBe('bdv');
    expect(result.newTransactions).toHaveLength(1);
    expect(result.newTransactions[0].fecha).toBe('2026-09-22');
    expect(result.newTransactions[0].monto).toBe(8524.17);
  });
});
