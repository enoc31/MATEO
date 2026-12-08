import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { TesoreriaCards } from './TesoreriaCards';
import type { TesoreriaDashboardData } from '../../services/ekklesiaV2Types';

const mockData: TesoreriaDashboardData = {
  periodo: 'mes_actual',
  tasa_bcv: 52.5,
  cuentas_saldo: [
    { id: 'c1', nombre: 'Banesco USD', tipo: 'banco', moneda: 'USD', saldo_usd: 4500 },
    { id: 'c2', nombre: 'Caja Principal', tipo: 'caja', moneda: 'USD', saldo_usd: 800 },
  ],
  total_saldos_usd: 5300,
  pagos_pendientes: {
    cantidad: 2,
    monto_usd: 350,
    mas_antiguas: [
      {
        id: 'op-1',
        numero_op: 'OP-2026-00010',
        tercero_nombre: 'Servicios Eléctricos',
        fecha_emision: '2026-12-01',
        saldo_pendiente_usd: 200,
      },
    ],
  },
  anticipos_por_aplicar: {
    cantidad: 1,
    saldo_usd: 150,
  },
  movimientos_sin_conciliar: {
    cantidad: 4,
    monto_usd: 385,
  },
  efectivo_caja: {
    saldo_usd: 800,
    ultimo_arqueo_fecha: '2026-12-05',
  },
  flujo_caja: {
    entradas_usd: 4250,
    salidas_usd: 1450,
    neto_usd: 2800,
  },
};

describe('TesoreriaCards', () => {
  it('renders all 6 treasury cards with highlighted cash flow and handles period change', () => {
    const onPeriodoChange = vi.fn();
    const onNavigate = vi.fn();

    render(
      <TesoreriaCards
        data={mockData}
        periodo="mes_actual"
        onPeriodoChange={onPeriodoChange}
        onNavigate={onNavigate}
      />,
    );

    const flujoCard = screen.getByTestId('card-flujo-caja');
    expect(flujoCard).toHaveAttribute('data-highlight', 'true');
    expect(screen.getByTestId('card-saldos-cuentas')).toHaveTextContent('Banesco USD');
    expect(screen.getByTestId('card-pagos-pendientes')).toHaveTextContent('OP-2026-00010');
    expect(screen.getByTestId('card-anticipos-saldo')).toHaveTextContent(/150[.,]00/);
    expect(screen.getByTestId('card-movimientos-sin-conciliar')).toHaveTextContent(/385[.,]00/);
    expect(screen.getByTestId('card-efectivo-caja')).toHaveTextContent('2026-12-05');

    fireEvent.click(screen.getByRole('button', { name: 'Trimestre' }));
    expect(onPeriodoChange).toHaveBeenCalledWith('trimestre');

    fireEvent.click(screen.getByRole('button', { name: /Ir a pagos pendientes/i }));
    expect(onNavigate).toHaveBeenCalledWith('/app/pagos-pendientes');
  });
});
