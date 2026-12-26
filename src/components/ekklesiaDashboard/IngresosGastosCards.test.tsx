import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { IngresosGastosCards } from './IngresosGastosCards';
import type { EkklesiaV2DashboardData } from '../../services/ekklesiaV2Types';

const mockData: EkklesiaV2DashboardData = {
  periodo: 'mes_actual',
  tasa_bcv: 52.5,
  total_ingresos_usd: 4250,
  total_gastos_usd: 1285,
  ingresos_por_categoria: [
    { categoria: 'Diezmos', monto_usd: 2465, porcentaje: 58 },
    { categoria: 'Ofrendas Generales', monto_usd: 1147.5, porcentaje: 27 },
  ],
  gastos_por_partida: [
    {
      partida_id: 'p-1',
      partida_codigo: '5.1',
      partida_nombre: 'Ayuda Social',
      asignado_usd: 1200,
      ejecutado_usd: 350,
      comprometido_usd: 0,
      disponible_usd: 850,
      porcentaje_ejecucion: 29.17,
      estado_semaforo: 'normal',
    },
    {
      partida_id: 'p-2',
      partida_codigo: '5.2',
      partida_nombre: 'Servicios Básicos',
      asignado_usd: 600,
      ejecutado_usd: 480,
      comprometido_usd: 0,
      disponible_usd: 120,
      porcentaje_ejecucion: 80,
      estado_semaforo: 'alerta',
    },
  ],
  ejecucion_global: {
    asignado_usd: 1800,
    ejecutado_usd: 830,
    comprometido_usd: 0,
    porcentaje: 46.1,
    semaforo: 'normal',
  },
  partidas_alerta_sobregiro: [
    {
      partida_id: 'p-2',
      partida_codigo: '5.2',
      partida_nombre: 'Servicios Básicos',
      asignado_usd: 600,
      ejecutado_usd: 480,
      comprometido_usd: 0,
      disponible_usd: 120,
      porcentaje_ejecucion: 80,
      estado_semaforo: 'alerta',
    },
  ],
  solicitudes_por_atender: 2,
  solicitudes_monto_usd: 175,
  aportes_por_verificar: 3,
  aportes_por_verificar_usd: 420,
};

describe('IngresosGastosCards', () => {
  it('renders all 6 cards with 3 highlighted and switches period', () => {
    const onPeriodoChange = vi.fn();
    render(
      <IngresosGastosCards
        data={mockData}
        periodo="mes_actual"
        onPeriodoChange={onPeriodoChange}
        onNavigate={vi.fn()}
      />,
    );

    expect(screen.getByTestId('card-ingresos-categoria')).toHaveAttribute('data-highlight', 'true');
    expect(screen.getByTestId('card-ejecucion-presupuesto')).toHaveAttribute(
      'data-highlight',
      'true',
    );
    expect(screen.getByTestId('card-partidas-alerta')).toHaveAttribute('data-highlight', 'true');
    expect(screen.getByTestId('card-gastos-partida')).toHaveAttribute('data-highlight', 'false');
    expect(screen.getByTestId('card-solicitudes-atender')).toHaveAttribute(
      'data-highlight',
      'false',
    );
    expect(screen.getByTestId('card-aportes-verificar')).toHaveAttribute('data-highlight', 'false');

    expect(screen.getByText(/\$4\.250,00/)).toBeInTheDocument();
    expect(screen.getByText(/Semáforo: Saludable/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Trimestre' }));
    expect(onPeriodoChange).toHaveBeenCalledWith('trimestre');
  });

  it('renders Recharts trend and breakdown section with 6m/12m toggle', () => {
    const now = new Date();
    const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-10`;
    const olderDate = new Date(now.getFullYear(), now.getMonth() - 8, 10);
    const olderMonth = `${olderDate.getFullYear()}-${String(olderDate.getMonth() + 1).padStart(2, '0')}-10`;

    render(
      <IngresosGastosCards
        data={mockData}
        periodo="mes_actual"
        onPeriodoChange={vi.fn()}
        donations={[
          { fecha: currentMonth, monto_usd: 1000 },
          { fecha: olderMonth, monto_usd: 500 },
        ]}
        expenses={[
          { fecha: currentMonth, monto_usd: 300 },
          { fecha: olderMonth, monto_usd: 200 },
        ]}
      />,
    );

    expect(screen.getByTestId('ig-trend-charts')).toBeInTheDocument();
    expect(screen.getByText(/Tendencia de ingresos vs gastos/i)).toBeInTheDocument();
    expect(screen.getByTestId('ig-trend-incomes-total')).toHaveTextContent(/1\.000,00/);
    expect(screen.getByTestId('ig-trend-expenses-total')).toHaveTextContent(/300,00/);

    fireEvent.click(screen.getByTestId('ig-trend-range-12'));
    expect(screen.getByTestId('ig-trend-incomes-total')).toHaveTextContent(/1\.500,00/);
    expect(screen.getByTestId('ig-trend-expenses-total')).toHaveTextContent(/500,00/);
  });

  it('allows switching the trend chart to 30 Días daily view', () => {
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const todayIso = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    const older = new Date(now.getFullYear(), now.getMonth() - 2, 10);
    const olderIso = `${older.getFullYear()}-${pad(older.getMonth() + 1)}-${pad(older.getDate())}`;

    render(
      <IngresosGastosCards
        data={mockData}
        periodo="mes_actual"
        onPeriodoChange={vi.fn()}
        donations={[
          { fecha: todayIso, monto_usd: 250 },
          { fecha: olderIso, monto_usd: 900 },
        ]}
        expenses={[{ fecha: todayIso, monto_usd: 75 }]}
      />,
    );

    const btn30d = screen.getByRole('button', { name: '30 Días' });
    fireEvent.click(btn30d);

    expect(btn30d).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('ig-trend-incomes-total')).toHaveTextContent(/250,00/);
    expect(screen.getByTestId('ig-trend-expenses-total')).toHaveTextContent(/75,00/);
  });
});
