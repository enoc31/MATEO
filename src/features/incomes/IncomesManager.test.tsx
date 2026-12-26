import { beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import * as AuthContextModule from '../../context/AuthContext';
import type { Donation } from '../../services/api';
import { IncomesManagerContent } from './IncomesManager';

const mocks = vi.hoisted(() => ({ getIngresos: vi.fn(), reconcileCashDonation: vi.fn() }));
vi.mock('../../context/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../../supabaseClient', () => ({ supabase: {} }));
vi.mock('../../services/api', () => ({
  api: {
    getProjects: vi.fn().mockResolvedValue([]),
    getDonantes: vi.fn().mockResolvedValue([]),
    reconcileCashDonation: mocks.reconcileCashDonation,
  },
  isSimulationMode: true,
}));
vi.mock('../../services/financeApi', () => ({ financeApi: { getIngresos: mocks.getIngresos } }));

beforeEach(() => {
  vi.mocked(AuthContextModule.useAuth).mockReturnValue({
    activeOng: { id: 'ong-1', nombre: 'Iglesia', tipo_organizacion: 'ekklesia' },
    profile: { id: 'u-1', roles: ['administrador'] },
  } as unknown as ReturnType<typeof AuthContextModule.useAuth>);
});

it.each([
  ['COP', 185000, 4123.4567, 44.87, /COP\s185\.000/, '4.123,4567 COP/$'],
  ['EUR', 100, 1.08, 108, /EUR\s100,00/, '1,0800 $/€'],
] as const)(
  'shows an income in %s in its currency, also before reconciling it',
  async (moneda, monto_original, tasa_bcv, monto_usd, monto, tasa) => {
    mocks.getIngresos.mockResolvedValue([
      {
        id: 'd-1',
        donante: 'Conteo',
        descripcion: 'OFRENDA',
        fecha: '2026-12-20',
        proyecto_id: null,
        transaccion_id: null,
        medio_pago: 'efectivo',
        moneda,
        monto_original,
        tasa_bcv,
        monto: monto_usd,
        monto_usd,
        monto_ves: null,
      } as Donation,
    ]);
    const confirmar = vi.spyOn(window, 'confirm').mockReturnValue(false);
    render(<IncomesManagerContent navigate={vi.fn()} />);

    expect(await screen.findByText(monto)).toBeInTheDocument();
    expect(screen.getByText(moneda)).toBeInTheDocument();
    expect(screen.getByText(tasa)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Conciliar/ }));
    await waitFor(() => expect(confirmar).toHaveBeenCalledWith(expect.stringMatching(monto)));
  },
);
