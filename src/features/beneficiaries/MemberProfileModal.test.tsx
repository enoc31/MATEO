import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import * as AuthContextModule from '../../context/AuthContext';
import type { Beneficiary, Donation } from '../../services/api';
import { financeApi } from '../../services/financeApi';
import { MemberProfileModal } from './MemberProfileModal';
import type { CargosDelDirectorio } from './useCargosDelDirectorio';

vi.mock('../../context/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../../supabaseClient', () => ({ supabase: {} }));
vi.mock('../../supabaseConfig', () => ({
  supabaseConfig: { url: '', anonKey: '', isSimulationMode: true },
}));
vi.mock('../../services/api', () => ({
  api: { getDonations: vi.fn().mockResolvedValue([]) },
  isSimulationMode: true,
}));

const CARMEN: Beneficiary = {
  id: 'p-carmen',
  jornada_id: 'jor-1',
  url_firma: null,
  created_at: '2026-04-15T12:00:00Z',
  nombre: 'Carmen',
  apellido: 'Díaz',
  cedula: 'V-20193657',
  sexo: 'Femenino',
  fecha_nacimiento: '1985-03-12',
  condicion: 'congregante',
};

function entrarComo(...roles: string[]) {
  vi.mocked(AuthContextModule.useAuth).mockReturnValue({
    activeOng: {
      id: 'iglesia-1',
      nombre: 'Iglesia Bautista Emanuel',
      tipo_organizacion: 'ekklesia',
    },
    profile: { id: 'u-1', nombre_completo: 'Marta Ruiz', roles },
  } as unknown as ReturnType<typeof AuthContextModule.useAuth>);
}

function abrirFicha(soloAlcance: boolean) {
  entrarComo('secretario');
  render(
    <MemberProfileModal
      member={CARMEN}
      isOpen
      onClose={vi.fn()}
      cargos={{
        estado: 'listo',
        soloAlcance,
        porPersona: new Map([
          [
            'p-carmen',
            [
              {
                id: 'a-1',
                cargo: 'Líder',
                liderazgo: true,
                unidad: 'Ministerio de Alabanza',
                unidadId: 'u-alabanza',
              },
            ],
          ],
        ]),
      }}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: /Eclesiástico & Ministerios/ }));
  return screen.getByRole('region', { name: 'Cargos' });
}

describe('The ficha of a Persona: her Cargos (#99)', () => {
  it('lists her active Cargos, read only, each opening the Organigrama on its Unidad', () => {
    const cargos = abrirFicha(false);

    expect(
      within(cargos).getByRole('link', { name: 'Líder en Ministerio de Alabanza' }),
    ).toHaveAttribute('href', '/app/estructura?unidad=u-alabanza');
    expect(cargos).toHaveTextContent('Se asignan y terminan en «Estructura y Ministerios».');
    expect(within(cargos).queryByRole('button')).not.toBeInTheDocument();
  });

  it('says when the Usuario reads only the Cargos of their Alcance', () => {
    const cargos = abrirFicha(true);

    expect(cargos).toHaveTextContent('Ves sus Cargos en tu Alcance');
  });
});

describe('The carnet of a Persona: her Cargos (#157)', () => {
  const cargo = (id: string, nombre: string, unidad: string, liderazgo: boolean) => ({
    id,
    cargo: nombre,
    liderazgo,
    unidad,
    unidadId: `u-${id}`,
  });
  const leidos = (porPersona: [string, ReturnType<typeof cargo>[]][]): CargosDelDirectorio => ({
    estado: 'listo',
    soloAlcance: false,
    porPersona: new Map(porPersona),
  });
  function abrirCarnet(cargos: CargosDelDirectorio) {
    entrarComo('secretario');
    render(<MemberProfileModal member={CARMEN} isOpen onClose={vi.fn()} cargos={cargos} />);
    fireEvent.click(screen.getByRole('button', { name: 'Carnet Digital' }));
    return screen.getByRole('group', { name: 'Carnet' });
  }

  it('shows every active Cargo, of liderazgo or not', () => {
    const carnet = abrirCarnet(
      leidos([
        [CARMEN.id, [cargo('1', 'Miembro', 'Coro', false), cargo('2', 'Líder', 'Damas', true)]],
      ]),
    );

    expect(carnet).toHaveTextContent('Cargos: Miembro en Coro · Líder en Damas');
  });

  it('leaves the line out when she has none', () => {
    const carnet = abrirCarnet(leidos([['otra', [cargo('1', 'Líder', 'Damas', true)]]]));

    expect(carnet).toHaveTextContent('Carmen Díaz');
    expect(carnet).not.toHaveTextContent('Cargos');
  });

  it('says beside the carnet, not in it, that the Cargos could not be read', () => {
    const carnet = abrirCarnet({ estado: 'error' });

    expect(carnet).not.toHaveTextContent('Cargos');
    expect(screen.getByRole('status')).toHaveTextContent('No pudimos leer los Cargos');
  });
});

describe('The ficha of a Persona: her contributions', () => {
  const ingreso = (descripcion: string, monto: number, resto: Partial<Donation>) =>
    ({
      id: descripcion,
      descripcion,
      monto,
      moneda: 'USD',
      fecha: '2026-12-01',
      ...resto,
    }) as Donation;

  // Whoever reads the contributions without cédula gets the name written in them.
  it.each([
    [['pastor'], ['Suyo', 'A mano'], /15\.00/],
    [['pastor', 'tesorero'], ['Suyo', 'A mano', 'De otra Persona'], /55\.00/],
  ])('%j sees there %j', async (roles, esperados, total) => {
    entrarComo(...roles);
    vi.spyOn(financeApi, 'getIngresos').mockResolvedValue([
      ingreso('Suyo', 10, { donante: 'Carmen D.', miembro_id: CARMEN.id, reporte_origen_id: 'r1' }),
      ingreso('A mano', 5, { donante: 'Carmen Díaz', miembro_id: null }),
      ingreso('De otra Persona', 40, {
        donante: 'Carmen',
        miembro_id: null,
        reporte_origen_id: 'r2',
      }),
    ]);
    render(<MemberProfileModal member={CARMEN} isOpen onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Ingresos|Aportes|Diezmos/ }));

    await screen.findByText('Suyo');
    const vistos = ['Suyo', 'A mano', 'De otra Persona'].filter((d) => screen.queryByText(d));
    expect(vistos).toEqual(esperados);
    expect(screen.getByText(total)).toBeInTheDocument();
  });

  it('adds those in EUR and COP by their USD, and shows each one as it was given', async () => {
    entrarComo('tesorero');
    const suyo = { donante: 'Carmen Díaz', miembro_id: CARMEN.id };
    vi.spyOn(financeApi, 'getIngresos').mockResolvedValue([
      ingreso('Dólares', 10, { ...suyo, monto_original: 10 }),
      ingreso('Euros', 108, { ...suyo, moneda: 'EUR', monto_original: 100, monto_usd: 108 }),
      ingreso('Pesos', 12.2, { ...suyo, moneda: 'COP', monto_original: 50000, monto_usd: 12.2 }),
      ingreso('Bolívares', 20, { ...suyo, moneda: 'VES', monto_original: 1000, monto_usd: 20 }),
    ]);
    render(<MemberProfileModal member={CARMEN} isOpen onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Ingresos|Aportes|Diezmos/ }));

    const fila = async (texto: string) => (await screen.findByText(texto)).closest('tr');
    expect(await fila('Euros')).toHaveTextContent('€ 100,00');
    expect(await fila('Pesos')).toHaveTextContent('COP $50.000');
    expect(await fila('Bolívares')).toHaveTextContent('Bs. 1.000,00');
    expect(screen.getByText('$130.20')).toBeInTheDocument();
  });
});
