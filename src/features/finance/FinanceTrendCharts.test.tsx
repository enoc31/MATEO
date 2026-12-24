import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import type { Donation } from '../../services/api';
import type { CuentaReceptora } from '../../services/financeApi';
import { FinanceTrendCharts } from './FinanceTrendCharts';

// Recharts mide su contenedor con `getBoundingClientRect`, que en jsdom devuelve 0 y
// deja el SVG vacío. Se inyectan dimensiones fijas para que ejes y etiquetas se dibujen.
vi.mock('recharts', async () => {
  const OriginalRecharts = await vi.importActual<typeof import('recharts')>('recharts');
  return {
    ...OriginalRecharts,
    ResponsiveContainer: ({ children }: { children: React.ReactElement }) =>
      React.cloneElement(children, { width: 800, height: 400 } as Record<string, unknown>),
  };
});

const donation = (overrides: Partial<Donation> = {}): Donation => ({
  id: 'don-1',
  proyecto_id: null,
  transaccion_id: null,
  donante: 'Miembro',
  monto: 100,
  descripcion: 'Aporte',
  fecha: '2026-11-10',
  moneda: 'USD',
  medio_pago: 'transferencia',
  monto_original: 100,
  tasa_bcv: null,
  monto_usd: 100,
  monto_ves: null,
  ...overrides,
});

const cuenta = (overrides: Partial<CuentaReceptora> = {}): CuentaReceptora => ({
  id: 'acc-1',
  ong_id: 'ong-1',
  tipo: 'transferencia',
  banco: 'Banesco',
  numero_cuenta: '0134000012345678',
  telefono: null,
  rif_cedula: 'J-12345678-9',
  titular: 'Iglesia',
  tipo_fondo: 'General',
  activa: true,
  ...overrides,
});

describe('FinanceTrendCharts', () => {
  it('muestra las tres tarjetas de gráficos', () => {
    render(<FinanceTrendCharts donations={[donation()]} cuentas={[cuenta()]} />);

    expect(screen.getByText('Tendencia de aportes')).toBeInTheDocument();
    expect(screen.getByText('Aportes por categoría')).toBeInTheDocument();
    expect(screen.getByText('Aportes por cuenta receptora')).toBeInTheDocument();
  });

  it('muestra estados vacíos cuando no hay aportes', () => {
    render(<FinanceTrendCharts donations={[]} />);

    expect(screen.getByText('Aún no hay aportes registrados para graficar.')).toBeInTheDocument();
    expect(screen.getByText('Sin datos de categorías todavía.')).toBeInTheDocument();
    expect(
      screen.getByText('Sin cuentas asociadas a los aportes registrados.'),
    ).toBeInTheDocument();
  });

  it('resume el total del período visible', () => {
    const donations = [
      donation({ id: 'a', monto_usd: 250, fecha: '2026-11-02' }),
      donation({ id: 'b', monto_usd: 150, fecha: '2026-11-20' }),
    ];

    render(<FinanceTrendCharts donations={donations} />);

    // El total del período se muestra junto al título de la tendencia (formato es-VE).
    expect(screen.getByTestId('trend-period-total')).toHaveTextContent('$400,00');
  });

  it('cambia el rango entre 6 y 12 meses', () => {
    render(<FinanceTrendCharts donations={[donation()]} />);

    const six = screen.getByTestId('trend-range-6');
    const twelve = screen.getByTestId('trend-range-12');

    expect(six).toHaveAttribute('aria-pressed', 'true');
    expect(twelve).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(twelve);

    expect(twelve).toHaveAttribute('aria-pressed', 'true');
    expect(six).toHaveAttribute('aria-pressed', 'false');
  });

  it('permite cambiar la tendencia a 30 Días', () => {
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const todayIso = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    const older = new Date(now.getFullYear(), now.getMonth() - 2, 10);
    const olderIso = `${older.getFullYear()}-${pad(older.getMonth() + 1)}-${pad(older.getDate())}`;

    render(
      <FinanceTrendCharts
        donations={[
          donation({ id: 'hoy', fecha: todayIso, monto_usd: 320 }),
          donation({ id: 'antiguo', fecha: olderIso, monto_usd: 800 }),
        ]}
      />,
    );

    const btn30d = screen.getByRole('button', { name: '30 Días' });
    fireEvent.click(btn30d);

    expect(btn30d).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('trend-period-total')).toHaveTextContent('$320,00');
  });

  it('etiqueta la cuenta receptora con banco y últimos dígitos', () => {
    render(
      <FinanceTrendCharts
        donations={[donation({ cuenta_receptora_id: 'acc-1' })]}
        cuentas={[cuenta()]}
      />,
    );

    expect(screen.getByText('Banesco ····5678')).toBeInTheDocument();
  });

  it('agrupa bajo "Sin cuenta asignada" los aportes sin cuenta', () => {
    render(<FinanceTrendCharts donations={[donation({ cuenta_receptora_id: null })]} />);

    expect(screen.getByText('Sin cuenta asignada')).toBeInTheDocument();
  });

  it('no rompe si el aporte no trae categoría', () => {
    render(<FinanceTrendCharts donations={[donation({ categoria_aporte: null })]} />);

    expect(screen.getByText('Sin categoría')).toBeInTheDocument();
  });
});
