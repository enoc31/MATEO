import { describe, it, expect } from 'vitest';
import {
  SIN_CATEGORIA_KEY,
  SIN_CUENTA_KEY,
  buildAccountBreakdown,
  buildCategoryBreakdown,
  buildDailyTrend,
  buildIncomeExpenseDailyTrend,
  buildMonthlyTrend,
  dayKeyOf,
  dayLabelOf,
  donationAmountUsd,
  monthKeyOf,
  monthLabelOf,
  sumTrendTotal,
  type TrendDonationInput,
} from './financeTrends';

const referenceDate = new Date(2026, 10, 15); // 15 de noviembre de 2026 (hora local)

const donation = (overrides: Partial<TrendDonationInput> = {}): TrendDonationInput => ({
  fecha: '2026-11-10',
  monto_usd: 100,
  monto: 100,
  ...overrides,
});

describe('donationAmountUsd', () => {
  it('prioriza monto_usd sobre monto', () => {
    expect(donationAmountUsd({ fecha: '2026-11-01', monto_usd: 80, monto: 500 })).toBe(80);
  });

  it('usa monto cuando monto_usd no viene', () => {
    expect(donationAmountUsd({ fecha: '2026-11-01', monto: 42 })).toBe(42);
  });

  it('devuelve 0 ante valores ausentes o no numéricos', () => {
    expect(donationAmountUsd({ fecha: '2026-11-01' })).toBe(0);
    expect(donationAmountUsd({ fecha: '2026-11-01', monto_usd: Number.NaN })).toBe(0);
  });
});

describe('monthKeyOf', () => {
  it('extrae la clave YYYY-MM de una fecha ISO', () => {
    expect(monthKeyOf('2026-11-21T03:00:00+00:00')).toBe('2026-11');
  });

  it('normaliza meses de un dígito', () => {
    expect(monthKeyOf('2026-3-05')).toBe('2026-03');
  });

  it('no desplaza el mes por zona horaria (Venezuela es UTC-4)', () => {
    expect(monthKeyOf('2026-11-01')).toBe('2026-11');
  });

  it('devuelve null para fechas inválidas o vacías', () => {
    expect(monthKeyOf('')).toBeNull();
    expect(monthKeyOf(null)).toBeNull();
    expect(monthKeyOf(undefined)).toBeNull();
    expect(monthKeyOf('sin fecha')).toBeNull();
    expect(monthKeyOf('2026-13-01')).toBeNull();
  });
});

describe('monthLabelOf', () => {
  it('traduce la clave a una etiqueta legible', () => {
    expect(monthLabelOf('2026-11')).toBe('nov 2026');
    expect(monthLabelOf('2026-01')).toBe('ene 2026');
  });

  it('devuelve la entrada original si no es una clave válida', () => {
    expect(monthLabelOf('2026')).toBe('2026');
  });
});

describe('buildMonthlyTrend', () => {
  it('devuelve los meses en orden cronológico y rellena los vacíos en cero', () => {
    const series = buildMonthlyTrend([donation()], { months: 3, referenceDate });

    expect(series.map((point) => point.key)).toEqual(['2026-09', '2026-10', '2026-11']);
    expect(series.map((point) => point.totalUsd)).toEqual([0, 0, 100]);
    expect(series.map((point) => point.count)).toEqual([0, 0, 1]);
  });

  it('agrupa varios aportes del mismo mes', () => {
    const series = buildMonthlyTrend(
      [
        donation({ monto_usd: 100 }),
        donation({ monto_usd: 50 }),
        donation({ fecha: '2026-10-02', monto_usd: 25 }),
      ],
      { months: 2, referenceDate },
    );

    expect(series[1]).toMatchObject({ key: '2026-11', totalUsd: 150, count: 2 });
    expect(series[0]).toMatchObject({ key: '2026-10', totalUsd: 25, count: 1 });
  });

  it('ignora aportes fuera del rango y fechas inválidas', () => {
    const series = buildMonthlyTrend(
      [
        donation({ fecha: '2020-01-01', monto_usd: 999 }),
        donation({ fecha: 'sin fecha', monto_usd: 999 }),
        donation({ monto_usd: 10 }),
      ],
      { months: 2, referenceDate },
    );

    expect(sumTrendTotal(series)).toBe(10);
  });

  it('cruza el cambio de año correctamente', () => {
    const series = buildMonthlyTrend([], {
      months: 3,
      referenceDate: new Date(2027, 0, 10), // enero 2027
      includeEmptyCurrentMonth: true,
    });

    expect(series.map((point) => point.key)).toEqual(['2026-11', '2026-12', '2027-01']);
  });

  it('omite el mes en curso cuando todavía no tiene aportes', () => {
    // Un día 1 de mes no debe dibujar una caída a cero: diciembre aún no tiene datos.
    const series = buildMonthlyTrend([], {
      months: 3,
      referenceDate: new Date(2026, 11, 1), // 1 de diciembre de 2026
    });

    expect(series.map((point) => point.key)).toEqual(['2026-09', '2026-10', '2026-11']);
  });

  it('mantiene el mes en curso cuando ya registra aportes', () => {
    const series = buildMonthlyTrend([donation({ fecha: '2026-12-01', monto_usd: 40 })], {
      months: 3,
      referenceDate: new Date(2026, 11, 1),
    });

    expect(series.map((point) => point.key)).toEqual(['2026-10', '2026-11', '2026-12']);
    expect(series[2]).toMatchObject({ totalUsd: 40, count: 1 });
  });

  it('por defecto devuelve seis meses', () => {
    expect(buildMonthlyTrend([], { referenceDate })).toHaveLength(6);
  });

  it('acota el rango pedido a un máximo de 24 meses', () => {
    expect(buildMonthlyTrend([], { months: 500, referenceDate })).toHaveLength(24);
  });
});

describe('buildCategoryBreakdown', () => {
  it('agrega por categoría, ordena de mayor a menor y calcula porcentajes', () => {
    const result = buildCategoryBreakdown([
      donation({ categoria_aporte: 'diezmo', monto_usd: 300 }),
      donation({ categoria_aporte: 'diezmo', monto_usd: 100 }),
      donation({ categoria_aporte: 'ofrenda', monto_usd: 100 }),
    ]);

    expect(result).toHaveLength(2);
    expect(result[0]).toMatchObject({
      key: 'diezmo',
      label: 'Diezmo',
      totalUsd: 400,
      count: 2,
      percentage: 80,
    });
    expect(result[1]).toMatchObject({ key: 'ofrenda', percentage: 20 });
  });

  it('agrupa aportes sin categoría bajo "Sin categoría"', () => {
    const result = buildCategoryBreakdown([
      donation({ categoria_aporte: null, monto_usd: 50 }),
      donation({ categoria_aporte: '   ', monto_usd: 50 }),
    ]);

    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      key: SIN_CATEGORIA_KEY,
      label: 'Sin categoría',
      totalUsd: 100,
    });
  });

  it('normaliza categorías personalizadas y las vuelve legibles', () => {
    const result = buildCategoryBreakdown([
      donation({ categoria_aporte: 'pro_templo_2026', monto_usd: 10 }),
    ]);

    expect(result[0]).toMatchObject({ key: 'pro_templo_2026', label: 'Pro Templo 2026' });
  });

  it('no divide entre cero cuando el total es 0', () => {
    const result = buildCategoryBreakdown([donation({ categoria_aporte: 'diezmo', monto_usd: 0 })]);

    expect(result[0].percentage).toBe(0);
  });

  it('devuelve un arreglo vacío sin aportes', () => {
    expect(buildCategoryBreakdown([])).toEqual([]);
  });
});

describe('buildAccountBreakdown', () => {
  it('traduce el id de cuenta a una etiqueta legible', () => {
    const result = buildAccountBreakdown(
      [donation({ cuenta_receptora_id: 'acc-1', monto_usd: 70 })],
      { 'acc-1': 'Banesco ····1234' },
    );

    expect(result[0]).toMatchObject({ label: 'Banesco ····1234', totalUsd: 70, percentage: 100 });
  });

  it('agrupa aportes sin cuenta asignada', () => {
    const result = buildAccountBreakdown([
      donation({ cuenta_receptora_id: null, monto_usd: 30 }),
      donation({ cuenta_receptora_id: undefined, monto_usd: 20 }),
    ]);

    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      key: SIN_CUENTA_KEY,
      label: 'Sin cuenta asignada',
      totalUsd: 50,
    });
  });

  it('marca como desconocida una cuenta que no está en el mapa', () => {
    const result = buildAccountBreakdown([donation({ cuenta_receptora_id: 'acc-x' })]);

    expect(result[0].label).toBe('Cuenta desconocida');
  });
});

describe('dayKeyOf y dayLabelOf', () => {
  it('extrae YYYY-MM-DD sin desplazar el día por zona horaria', () => {
    expect(dayKeyOf('2026-12-23T23:50:00+00:00')).toBe('2026-12-23');
    expect(dayKeyOf('2026-5-7')).toBe('2026-05-07');
    expect(dayKeyOf('2026-02-30')).toBeNull();
    expect(dayKeyOf('')).toBeNull();
  });

  it('formatea etiquetas diarias legibles', () => {
    expect(dayLabelOf('2026-12-23')).toBe('23 dic');
    expect(dayLabelOf('2026-01-05')).toBe('5 ene');
  });
});

describe('buildIncomeExpenseDailyTrend', () => {
  it('genera 30 días en orden cronológico terminando en la fecha de referencia', () => {
    const series = buildIncomeExpenseDailyTrend(
      [
        donation({ fecha: '2026-11-15', monto_usd: 120 }),
        donation({ fecha: '2026-11-15', monto_usd: 30 }),
        donation({ fecha: '2026-10-01', monto_usd: 999 }),
      ],
      [donation({ fecha: '2026-11-14', monto_usd: 45 })],
      { days: 30, referenceDate },
    );

    expect(series).toHaveLength(30);
    expect(series[0].key).toBe('2026-10-17');
    expect(series[29]).toMatchObject({
      key: '2026-11-15',
      label: '15 nov',
      ingresosUsd: 150,
      gastosUsd: 0,
    });
    expect(series[28]).toMatchObject({
      key: '2026-11-14',
      ingresosUsd: 0,
      gastosUsd: 45,
    });
  });
});

describe('buildDailyTrend', () => {
  it('agrupa movimientos por día para los últimos 30 días', () => {
    const series = buildDailyTrend(
      [
        donation({ fecha: '2026-11-15', monto_usd: 80 }),
        donation({ fecha: '2026-11-15', monto_usd: 20 }),
        donation({ fecha: '2026-09-01', monto_usd: 500 }),
      ],
      { days: 30, referenceDate },
    );

    expect(series).toHaveLength(30);
    expect(series[0].key).toBe('2026-10-17');
    expect(series[29]).toMatchObject({
      key: '2026-11-15',
      label: '15 nov',
      totalUsd: 100,
      count: 2,
    });
  });
});
