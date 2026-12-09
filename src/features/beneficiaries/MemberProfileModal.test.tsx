import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import * as AuthContextModule from '../../context/AuthContext';
import type { Beneficiary } from '../../services/api';
import { MemberProfileModal } from './MemberProfileModal';

vi.mock('../../context/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../../supabaseClient', () => ({ supabase: {} }));
vi.mock('../../supabaseConfig', () => ({
  supabaseConfig: { url: '', anonKey: '', isSimulationMode: true },
}));
vi.mock('../../services/api', () => ({
  api: { getDonations: vi.fn().mockResolvedValue([]) },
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

function abrirFicha(soloLiderazgo: boolean) {
  vi.mocked(AuthContextModule.useAuth).mockReturnValue({
    activeOng: {
      id: 'iglesia-1',
      nombre: 'Iglesia Bautista Emanuel',
      tipo_organizacion: 'ekklesia',
    },
    profile: { id: 'u-1', nombre_completo: 'Marta Ruiz', roles: ['secretario'] },
  } as unknown as ReturnType<typeof AuthContextModule.useAuth>);
  render(
    <MemberProfileModal
      member={CARMEN}
      isOpen
      onClose={vi.fn()}
      cargos={{
        estado: 'listo',
        soloLiderazgo,
        porPersona: new Map([
          [
            'p-carmen',
            [
              {
                id: 'a-1',
                cargo: 'Líder',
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

  it('says when the Usuario reads the Cargos de liderazgo only', () => {
    const cargos = abrirFicha(true);

    expect(cargos).toHaveTextContent('Por ahora ves solo los Cargos de liderazgo.');
  });
});
