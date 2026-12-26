import React from 'react';
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ExpensesTrendCharts } from './ExpensesTrendCharts';
import type { EkklesiaV2Overview, OrdenPagoEkklesia } from '../../services/ekklesiaV2Types';

function makeOp(overrides: Partial<OrdenPagoEkklesia> = {}): OrdenPagoEkklesia {
  return {
    id: 'op-1',
    ong_id: 'ong-1',
    numero_op: 'OP-2026-00001',
    solicitud_id: null,
    gasto_id: 'g-1',
    tercero_id: 't-1',
    tercero_nombre: 'Servicios Eléctricos',
    partida_id: 'p-1',
    tipo_gasto_id: 'tg-1',
    descripcion: 'Factura de luz',
    moneda_original: 'USD',
    monto_original: 200,
    tasa_bcv: 52.5,
    monto_usd: 200,
    monto_pagado_usd: 200,
    saldo_pendiente_usd: 0,
    estado: 'pagada',
    sin_segunda_firma: false,
    en_sobregiro: false,
    firmas_requeridas: 1,
    firmas_completadas: 1,
    fecha_emision: '2026-12-05',
    documento: {
      tipo_documento: 'factura',
      numero_documento: 'FAC-1',
      fecha_documento: '2026-12-05',
      adjunto_url: 'https://example.com/fac.pdf',
    },
    justificacion_sobregiro: null,
    asiento_gasto_id: null,
    ...overrides,
  };
}

function makeOverview(ordenes: OrdenPagoEkklesia[]): EkklesiaV2Overview {
  return {
    partidas: [
      {
        id: 'p-1',
        ong_id: 'ong-1',
        codigo: '5.1',
        nombre: 'Servicios Básicos',
        descripcion: null,
        cuenta_gasto_id: 'cg-1',
        activa: true,
      },
    ],
    tipos_gasto: [],
    terceros: [],
    cuentas_pago: [],
    politica_firmas: {
      id: 'pf-1',
      ong_id: 'ong-1',
      combinacion_firmantes: 'admin_tesorero',
      modo_segunda_firma: 'advertir',
      monto_minimo_usd: 500,
      activa: true,
    },
    solicitudes: [],
    ordenes_pago: ordenes,
    firmas: [],
    pagos: [],
    anticipos: [],
    presupuestos: [],
    tasa_bcv: 52.5,
  };
}

describe('ExpensesTrendCharts', () => {
  it('renders monthly trend and horizontal breakdown charts and toggles 6m/12m range', () => {
    const now = new Date();
    const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-08`;
    const olderDate = new Date(now.getFullYear(), now.getMonth() - 8, 8);
    const olderMonth = `${olderDate.getFullYear()}-${String(olderDate.getMonth() + 1).padStart(2, '0')}-08`;

    render(
      <ExpensesTrendCharts
        overview={makeOverview([
          makeOp({ id: 'op-a', fecha_emision: currentMonth, monto_usd: 450 }),
          makeOp({ id: 'op-b', fecha_emision: olderMonth, monto_usd: 300 }),
          makeOp({ id: 'op-void', fecha_emision: currentMonth, monto_usd: 999, estado: 'anulada' }),
        ])}
      />,
    );

    expect(screen.getByTestId('expenses-trend-charts')).toBeInTheDocument();
    expect(screen.getByText(/Tendencia de gastos/i)).toBeInTheDocument();
    expect(screen.getByText(/Gastos por partida/i)).toBeInTheDocument();
    expect(screen.getByText(/Gastos por proveedor \/ beneficiario/i)).toBeInTheDocument();

    expect(screen.getByTestId('expenses-trend-total')).toHaveTextContent(/450,00/);

    fireEvent.click(screen.getByTestId('expenses-trend-range-12'));
    expect(screen.getByTestId('expenses-trend-total')).toHaveTextContent(/750,00/);
  });

  it('allows switching expenses trend chart to 30 Días daily view', () => {
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const todayIso = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    const older = new Date(now.getFullYear(), now.getMonth() - 2, 10);
    const olderIso = `${older.getFullYear()}-${pad(older.getMonth() + 1)}-${pad(older.getDate())}`;

    render(
      <ExpensesTrendCharts
        overview={makeOverview([
          makeOp({ id: 'op-hoy', fecha_emision: todayIso, monto_usd: 180 }),
          makeOp({ id: 'op-antiguo', fecha_emision: olderIso, monto_usd: 600 }),
        ])}
      />,
    );

    const btn30d = screen.getByRole('button', { name: '30 Días' });
    fireEvent.click(btn30d);

    expect(btn30d).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('expenses-trend-total')).toHaveTextContent(/180,00/);
  });

  it('shows graceful empty states when there are no active orders', () => {
    render(<ExpensesTrendCharts overview={makeOverview([])} />);
    expect(screen.getByText(/Aún no hay gastos registrados para graficar/i)).toBeInTheDocument();
  });
});
