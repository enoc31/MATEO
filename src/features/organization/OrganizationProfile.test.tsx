import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, it, expect, vi } from 'vitest';
import type { Ong, UpdateOngParams } from '../../services/api';
import { OrganizationProfile } from './OrganizationProfile';

const apiMock = vi.hoisted(() => ({
  getOngById: vi.fn(),
  updateOng: vi.fn(),
}));

// Mock AuthContext
vi.mock('../../context/AuthContext', () => ({
  useAuth: () => ({
    activeOng: {
      id: 'ong-123',
      nombre: 'Iglesia Test',
      logo_url: null,
      tipo_organizacion: 'ekklesia',
    },
    profile: {
      id: 'user-1',
      email: 'admin@test.org',
      nombre_completo: 'Admin Test',
      rol: 'administrador',
      roles: ['administrador'],
      aprobado: true,
      ong_id: 'ong-123',
    },
    refreshProfile: vi.fn(),
  }),
}));

// Mock NotificationProvider
vi.mock('../../components/NotificationProvider', () => ({
  useNotifications: () => ({
    addNotification: vi.fn(),
  }),
}));

vi.mock('../../services/api', () => ({ api: apiMock, isSimulationMode: false }));

const IGLESIA: Ong = {
  id: 'ong-123',
  nombre: 'Iglesia Test',
  logo_url: null,
  tipo_organizacion: 'ekklesia',
  plan: 'trial',
  estado: 'trial',
  trial_ends_at: '2026-10-10T00:00:00.000Z',
  rif_identificacion: 'J-12345678-0',
  pais: 'Venezuela',
  telefono: '0212-1234567',
  direccion: 'Distrito Capital | Libertador | Candelaria | Av. Urdaneta Edif Centro',
  sitio_web: 'https://iglesiatest.org',
  convencion_nombre: null,
  convencion_contacto: null,
};

/** The profile as it loads, then the Convención section. */
async function convencionDelPerfil() {
  render(<OrganizationProfile />);
  const titulo = await screen.findByRole('heading', { name: 'Convención' });
  return titulo.closest('section') as HTMLElement;
}

async function editarConvencion(nombre: string, contacto: string) {
  render(<OrganizationProfile />);
  fireEvent.click(await screen.findByRole('button', { name: 'Editar datos de la organización' }));
  fireEvent.change(screen.getByLabelText('Nombre de la Convención'), { target: { value: nombre } });
  fireEvent.change(screen.getByLabelText('Contacto de la Convención'), {
    target: { value: contacto },
  });
  fireEvent.click(screen.getByRole('button', { name: /Guardar datos de la organización/ }));
}

describe('OrganizationProfile Component', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    apiMock.getOngById.mockResolvedValue(IGLESIA);
    apiMock.updateOng.mockImplementation(async (_id: string, cambios: UpdateOngParams) => ({
      ...IGLESIA,
      ...cambios,
    }));
  });

  it('renders organization profile data correctly after loading', async () => {
    render(<OrganizationProfile />);

    expect(screen.getByText(/Cargando datos de la organización/i)).toBeInTheDocument();

    const title = await screen.findByText(/Perfil de la Iglesia/i);
    expect(title).toBeInTheDocument();

    expect(screen.getByText('Iglesia Test')).toBeInTheDocument();
    expect(screen.getByText('J-12345678-0')).toBeInTheDocument();
    expect(screen.getByText(/0212-1234567/i)).toBeInTheDocument();
    expect(screen.getByText(/https:\/\/iglesiatest.org/i)).toBeInTheDocument();
  });

  it('shows the Convención of the Iglesia', async () => {
    apiMock.getOngById.mockResolvedValue({
      ...IGLESIA,
      convencion_nombre: 'Convención Bautista Regional',
      convencion_contacto: 'secretaria@convencion.example',
    });

    const convencion = await convencionDelPerfil();

    expect(within(convencion).getByText('Convención Bautista Regional')).toBeInTheDocument();
    expect(within(convencion).getByText('secretaria@convencion.example')).toBeInTheDocument();
  });

  it('says when the Iglesia has no Convención registered', async () => {
    const convencion = await convencionDelPerfil();

    expect(within(convencion).getByText('Sin Convención registrada.')).toBeInTheDocument();
  });

  it('the Administrador registers the Convención, and the profile shows it', async () => {
    await editarConvencion('  Convención Bautista Regional ', ' 0212-555-0100 ');

    const convencion = (await screen.findByText('Convención Bautista Regional')).closest(
      'section',
    ) as HTMLElement;
    expect(within(convencion).getByText('0212-555-0100')).toBeInTheDocument();
    expect(apiMock.updateOng).toHaveBeenCalledWith(
      'ong-123',
      expect.objectContaining({
        convencion_nombre: 'Convención Bautista Regional',
        convencion_contacto: '0212-555-0100',
      }),
    );
  });

  it('asks for the name of the Convención before its contact, and saves nothing', async () => {
    await editarConvencion('', 'secretaria@convencion.example');

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Escribe el nombre de la Convención antes de su contacto.',
    );
    expect(screen.getByLabelText('Nombre de la Convención')).toHaveAttribute(
      'aria-invalid',
      'true',
    );
    expect(apiMock.updateOng).not.toHaveBeenCalled();
  });

  it('empty fields remove the Convención', async () => {
    apiMock.getOngById.mockResolvedValue({
      ...IGLESIA,
      convencion_nombre: 'Convención Bautista Regional',
      convencion_contacto: '0212-555-0100',
    });

    await editarConvencion('', '');

    expect(await screen.findByText('Sin Convención registrada.')).toBeInTheDocument();
    expect(apiMock.updateOng).toHaveBeenCalledWith(
      'ong-123',
      expect.objectContaining({ convencion_nombre: null, convencion_contacto: null }),
    );
  });

  it('an ONG has no Convención', async () => {
    const ong: Ong = { ...IGLESIA, tipo_organizacion: 'ong' };
    apiMock.getOngById.mockResolvedValue(ong);
    apiMock.updateOng.mockImplementation(async (_id: string, cambios: UpdateOngParams) => ({
      ...ong,
      ...cambios,
    }));
    render(<OrganizationProfile />);
    fireEvent.click(await screen.findByRole('button', { name: 'Editar datos de la organización' }));

    expect(screen.queryByLabelText('Nombre de la Convención')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Guardar datos de la organización/ }));

    // Saved: back at the profile, which has no Convención either.
    await screen.findByRole('button', { name: 'Editar datos de la organización' });
    expect(screen.queryByRole('heading', { name: 'Convención' })).not.toBeInTheDocument();
    expect(apiMock.updateOng.mock.calls[0][1]).not.toHaveProperty('convencion_nombre');
  });
});
