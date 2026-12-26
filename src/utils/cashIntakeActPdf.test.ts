import { describe, expect, it, vi } from 'vitest';
import autoTable from 'jspdf-autotable';
import {
  buildCashActDescription,
  generateCashIntakeActPdf,
  parseCashActDescription,
  resolveSessionCashDonations,
  type CashActDonationItem,
} from './cashIntakeActPdf';
import { calculateConeSummary } from './currencyDenominations';

vi.mock('jspdf-autotable', async (importOriginal) => {
  const actual = await importOriginal<typeof import('jspdf-autotable')>();
  return {
    ...actual,
    default: vi.fn(actual.default),
  };
});

describe('cashIntakeActPdf', () => {
  it('builds and parses cash act description with responsible user, additional counters, session tag, and bill breakdown', () => {
    const coneSummary = calculateConeSummary('VES', { 500: 4, 200: 5 }, 50);
    const desc = buildCashActDescription({
      categoria: 'ofrenda',
      actividad: 'Culto Dominical',
      responsibleUser: 'Juan Tesorero',
      additionalCounters: ['Pedro Gómez', 'María Rodríguez'],
      sessionTag: 'ACTA-123',
      coneSummary,
    });

    const parsed = parseCashActDescription(desc, 'VES');
    expect(parsed.activity).toBe('Culto Dominical');
    expect(parsed.responsibleUser).toBe('Juan Tesorero');
    expect(parsed.additionalCounters).toEqual(['Pedro Gómez', 'María Rodríguez']);
    expect(parsed.sessionTag).toBe('ACTA-123');
    expect(parsed.denominationLines).toEqual([
      {
        currency: 'VES',
        count: 5,
        denominationLabel: 'Bs. 200,00',
        subtotalLabel: 'Bs. 1.000,00',
      },
      {
        currency: 'VES',
        count: 4,
        denominationLabel: 'Bs. 500,00',
        subtotalLabel: 'Bs. 2.000,00',
      },
    ]);
  });

  it('groups multi-currency cash donations belonging to the same counting session tag', () => {
    const vesSummary = calculateConeSummary('VES', { 500: 2 }, 50);
    const usdSummary = calculateConeSummary('USD', { 20: 3 }, 1);

    const d1: CashActDonationItem = {
      id: 'don-ves-1',
      donante: 'Conteo de Ofrenda',
      monto: 20,
      descripcion: buildCashActDescription({
        categoria: 'ofrenda',
        responsibleUser: 'Tesorero Central',
        additionalCounters: ['Hermano Luis'],
        sessionTag: 'LOTE-999',
        coneSummary: vesSummary,
      }),
      fecha: '2026-11-23',
      moneda: 'VES',
      medio_pago: 'efectivo',
      monto_original: 1000,
      tasa_bcv: 50,
      monto_usd: 20,
      monto_ves: 1000,
      categoria_aporte: 'ofrenda',
    };

    const d2: CashActDonationItem = {
      id: 'don-usd-2',
      donante: 'Conteo de Ofrenda',
      monto: 60,
      descripcion: buildCashActDescription({
        categoria: 'ofrenda',
        responsibleUser: 'Tesorero Central',
        additionalCounters: ['Hermano Luis'],
        sessionTag: 'LOTE-999',
        coneSummary: usdSummary,
      }),
      fecha: '2026-11-23',
      moneda: 'USD',
      medio_pago: 'efectivo',
      monto_original: 60,
      tasa_bcv: 50,
      monto_usd: 60,
      monto_ves: 3000,
      categoria_aporte: 'ofrenda',
    };

    const resolved = resolveSessionCashDonations(d1, [d1, d2]);
    expect(resolved).toHaveLength(2);

    const doc = generateCashIntakeActPdf({
      donation: d1,
      allDonations: [d1, d2],
      organizationName: 'Iglesia Central',
    });
    expect(typeof doc.save).toBe('function');
  });

  it.each([
    [
      'who made the count',
      'OFRENDA — Registro Interno | Responsable: Ana Conteo | Lote: ACTA-1',
      'Ana Conteo',
    ],
    ['nobody else when it was not recorded', 'OFRENDA (APO-1) — Culto', 'No registrado'],
  ])('names as responsible %s', (_caso, descripcion, responsable) => {
    const autoTableMock = vi.mocked(autoTable);
    autoTableMock.mockClear();
    generateCashIntakeActPdf({
      donation: {
        id: 'don-responsable',
        donante: 'Conteo',
        monto: 108,
        descripcion,
        fecha: '2026-11-23',
        moneda: 'EUR',
        medio_pago: 'efectivo',
        monto_original: 100,
        tasa_bcv: 1.08,
        monto_usd: 108,
        monto_ves: null,
        categoria_aporte: 'ofrenda',
      },
    });
    const datos = autoTableMock.mock.calls[0][1].body as string[][];
    expect(datos.find(([dato]) => dato.includes('Responsable'))?.[1]).toBe(responsable);
  });

  it('omits donor names from the Acta PDF and displays only categories', () => {
    const autoTableMock = vi.mocked(autoTable);
    autoTableMock.mockClear();

    const usdSummary = calculateConeSummary('USD', { 50: 3 }, 1);
    const d1: CashActDonationItem = {
      id: 'don-priv-1',
      donante: 'Carlos Pérez',
      monto: 50,
      descripcion: buildCashActDescription({
        categoria: 'diezmo',
        actividad: 'Culto Dominical',
        responsibleUser: 'Tesorero Central',
        additionalCounters: ['Testigo Ana'],
        sessionTag: 'LOTE-PRIV-1',
        coneSummary: usdSummary,
      }),
      fecha: '2026-11-23',
      moneda: 'USD',
      medio_pago: 'efectivo',
      monto_original: 50,
      tasa_bcv: 50,
      monto_usd: 50,
      monto_ves: 2500,
      categoria_aporte: 'diezmo',
    };

    const d2: CashActDonationItem = {
      id: 'don-priv-2',
      donante: 'María Gómez',
      monto: 100,
      descripcion: buildCashActDescription({
        categoria: 'diezmo',
        actividad: 'Culto Dominical',
        responsibleUser: 'Tesorero Central',
        additionalCounters: ['Testigo Ana'],
        sessionTag: 'LOTE-PRIV-1',
      }),
      fecha: '2026-11-23',
      moneda: 'USD',
      medio_pago: 'efectivo',
      monto_original: 100,
      tasa_bcv: 50,
      monto_usd: 100,
      monto_ves: 5000,
      categoria_aporte: 'diezmo',
    };

    generateCashIntakeActPdf({
      donation: d1,
      allDonations: [d1, d2],
      organizationName: 'Iglesia Central',
    });

    const tableCalls = autoTableMock.mock.calls.map(([, options]) => options);
    const serialized = JSON.stringify(tableCalls);

    expect(serialized).not.toContain('Carlos Pérez');
    expect(serialized).not.toContain('María Gómez');
    expect(serialized).not.toContain('Aportante / Miembro');
    expect(serialized).not.toContain('Concepto / Aportante');
    expect(serialized).toContain('Diezmo');
    // Aggregated total for Diezmo in USD ($50 + $100 = $150)
    expect(tableCalls[2]?.body).toHaveLength(1);
    expect(tableCalls[2]?.head).toEqual([
      ['Categoría', 'Moneda', 'Monto Origen', 'Tasa', 'Equivalente USD'],
    ]);
  });
});
