import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { FinanceIncomesTable } from './FinanceIncomesTable';
import { VerificationQueueTab } from './VerificationQueueTab';
import type { Donation } from '../../services/api';
import type { ReporteAporte } from '../../services/financeApi';

const reporte: ReporteAporte = {
  id: 'rep-1',
  codigo_confirmacion: 'APO-VSKL8Y',
  ong_id: 'ong-1',
  cuenta_receptora_id: null,
  miembro_id: 'ben-1',
  miembro_nombre: 'Diego Martínez',
  miembro_cedula: 'V-12345678',
  es_anonimo: false,
  nombre_aportante: 'Diego M.',
  telefono_aportante: null,
  cedula_aportante: null,
  categoria_aporte: 'ofrenda',
  moneda: 'USD',
  monto_original: 15000,
  tasa_bcv: 918.7662,
  monto_usd: 15000,
  monto_ves: null,
  medio_pago: 'transferencia',
  referencia: '124569',
  sin_referencia_mismo_banco: false,
  banco_emisor: 'Banco Bicentenario',
  telefono_emisor: null,
  fecha_pago: '2026-11-21',
  actividad_o_responsable: null,
  comprobante_url: null,
  estado: 'pendiente',
  motivo_rechazo: null,
  verificado_por: null,
  verificado_at: null,
  donacion_id: null,
  created_at: '2026-11-21T00:00:00Z',
};

const sampleDonations: Donation[] = [
  {
    id: 'don-1',
    proyecto_id: null,
    transaccion_id: null,
    donante: 'Diego Martínez',
    monto: 16.33,
    descripcion: 'Diezmo dominical',
    fecha: '2026-11-21',
    moneda: 'VES',
    medio_pago: 'efectivo',
    monto_original: 15000,
    tasa_bcv: 918.76,
    monto_usd: 16.33,
    monto_ves: 15000,
    categoria_aporte: 'diezmo',
    referencia: 'REF-001',
  },
  {
    id: 'don-2',
    proyecto_id: null,
    transaccion_id: null,
    donante: 'Valentina Morales',
    monto: 150000,
    descripcion: 'Ofrenda misiones',
    fecha: '2026-11-21',
    moneda: 'USD',
    medio_pago: 'transferencia',
    monto_original: 150000,
    tasa_bcv: null,
    monto_usd: 150000,
    monto_ves: null,
    categoria_aporte: 'misiones',
    referencia: 'REF-002',
  },
];

describe('Finance Figma Data Tables', () => {
  it('renders FinanceIncomesTable with formatted VES/USD amounts, tabs, and expandable detail', () => {
    render(
      <FinanceIncomesTable
        donations={sampleDonations}
        canManage={true}
        onImportStatement={vi.fn()}
        onRegisterInternal={vi.fn()}
      />,
    );

    expect(screen.getByText('Diego Martínez')).toBeInTheDocument();
    expect(screen.getByText('Bs. 15.000,00')).toBeInTheDocument();
    expect(screen.getByText('$16,33')).toBeInTheDocument();

    // Acta de Ingreso (PDF) link appears only on cash income rows (don-1) and not on bank transfer rows (don-2)
    expect(screen.getByTestId('download-acta-btn-don-1')).toBeInTheDocument();
    expect(screen.queryByTestId('download-acta-btn-don-2')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Diezmos' }));
    expect(screen.getByText('Diego Martínez')).toBeInTheDocument();
    expect(screen.queryByText('Valentina Morales')).not.toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: /Ver detalle de aporte de Diego Martínez/i }),
    );
    expect(screen.getByText('Diezmo dominical')).toBeInTheDocument();
  });

  it('allows admin/treasurer to recategorize an existing income to a custom category', async () => {
    const onUpdateCategory = vi.fn().mockResolvedValue(undefined);
    const customCategories = [
      { value: 'diezmo', label: 'Diezmo' },
      { value: 'fondo_juvenil', label: 'Fondo Juvenil' },
    ];

    render(
      <FinanceIncomesTable
        donations={sampleDonations}
        canManage={true}
        onImportStatement={vi.fn()}
        onRegisterInternal={vi.fn()}
        categories={customCategories}
        activeCategories={customCategories}
        onUpdateCategory={onUpdateCategory}
      />,
    );

    fireEvent.click(screen.getByTestId('recategorize-btn-don-1'));
    const select = screen.getByTestId('recategorize-select-don-1');
    fireEvent.change(select, { target: { value: 'fondo_juvenil' } });

    await waitFor(() => {
      expect(onUpdateCategory).toHaveBeenCalledWith('don-1', 'fondo_juvenil');
    });
  });

  it('shows whoever approves an internal income its amount in EUR and the whole count', () => {
    render(
      <VerificationQueueTab
        reportes={[
          {
            ...reporte,
            monto_original: 108,
            monto_usd: 108,
            tasa_bcv: null,
            interno: {
              descripcion: 'OFRENDA — Registro Interno | Responsable: Ana | Conteo adicional: Luis',
              registrado_por: 'u-1',
              divisa: 'EUR',
              monto_divisa: 100,
              tasa_divisa: 1.08,
            },
          },
        ]}
        donations={[]}
        bankTxs={[]}
        canManage
        onRefresh={vi.fn()}
        onFeedback={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Ver comprobante/ }));
    expect(within(screen.getByRole('dialog')).getByText(/€ 100,00/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));

    fireEvent.click(screen.getByRole('button', { name: 'Aprobar' }));
    const dialogo = within(screen.getByRole('dialog'));
    expect(dialogo.getByText(/100,00/)).toBeInTheDocument();
    expect(dialogo.getByText(/Conteo adicional: Luis/)).toBeInTheDocument();
  });

  it('renders VerificationQueueTab with a Ver comprobante link on every pending report and opens viewer modal', () => {
    render(
      <VerificationQueueTab
        reportes={[reporte]}
        donations={[]}
        bankTxs={[]}
        canManage={true}
        onRefresh={vi.fn()}
        onFeedback={vi.fn()}
      />,
    );

    expect(screen.getByText(/Diego Martínez · C\.I\. V-12345678/i)).toBeInTheDocument();
    expect(screen.getByText('Nombre en el reporte: Diego M.')).toBeInTheDocument();
    const receiptBtn = screen.getByRole('button', { name: /Ver comprobante/i });
    expect(receiptBtn).toBeInTheDocument();

    fireEvent.click(receiptBtn);
    expect(screen.getByRole('dialog', { name: /Visor de comprobante/i })).toBeInTheDocument();
    expect(screen.getByAltText(/Comprobante APO-VSKL8Y/i)).toBeInTheDocument();
  });

  it.each([
    ['another name', 'Diego M.', true],
    ['the same name in another way', '  DIEGO   martinez ', false],
  ])('approves with the Persona and %s in sight', (_caso, nombre, avisa) => {
    render(
      <VerificationQueueTab
        reportes={[{ ...reporte, nombre_aportante: nombre, cedula_aportante: 'V-12345678' }]}
        donations={[]}
        bankTxs={[]}
        canManage={true}
        onRefresh={vi.fn()}
        onFeedback={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Aprobar' }));
    const dialogo = within(screen.getByRole('dialog', { name: /Aprobar Aporte/i }));
    expect(dialogo.getByText(/Persona relacionada/)).toHaveTextContent('Diego Martínez');
    expect(dialogo.getByText(/Escrito en el reporte/)).toHaveTextContent(
      nombre.trim().split(' ')[0],
    );
    expect(dialogo.queryAllByText(/Los nombres no coinciden/)).toHaveLength(avisa ? 1 : 0);
  });

  it('shows the cédula of a report without a Persona', () => {
    render(
      <VerificationQueueTab
        reportes={[
          {
            ...reporte,
            miembro_id: null,
            miembro_nombre: null,
            miembro_cedula: null,
            cedula_aportante: 'V-99999999',
          },
        ]}
        donations={[]}
        bankTxs={[]}
        canManage={false}
        onRefresh={vi.fn()}
        onFeedback={vi.fn()}
      />,
    );
    expect(screen.getByText(/Diego M\. · C\.I\. V-99999999/)).toBeInTheDocument();
    expect(screen.getByText('Cédula sin Persona relacionada')).toBeInTheDocument();
  });
});
