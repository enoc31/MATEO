import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { Beneficiary, Invitation, UserWithOng } from '../../services/api';
import * as AuthContextModule from '../../context/AuthContext';
import { AccesoPanel } from './AccesoPanel';

vi.mock('../../context/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../../supabaseClient', () => ({ supabase: {} }));
vi.mock('../../supabaseConfig', () => ({
  supabaseConfig: { url: '', anonKey: '', isSimulationMode: true },
}));

const IGLESIA = 'iglesia-a';

const persona = (overrides: Partial<Beneficiary> = {}): Beneficiary => ({
  id: 'p-ana',
  jornada_id: 'j-1',
  nombre: 'Ana',
  apellido: 'Díaz',
  cedula: 'V-1',
  sexo: 'Femenino',
  fecha_nacimiento: '1990-01-01',
  url_firma: null,
  created_at: '2026-01-10T12:00:00.000Z',
  ong_id: IGLESIA,
  email: 'ana@iglesia.org',
  ...overrides,
});

const perfil = (p: Partial<UserWithOng> & Pick<UserWithOng, 'id'>): UserWithOng => ({
  email: `${p.id}@iglesia.org`,
  nombre_completo: p.id,
  rol: 'tesorero',
  aprobado: true,
  ong_id: IGLESIA,
  created_at: '2026-01-01T00:00:00.000Z',
  persona_id: null,
  ...p,
});

function signIn(roles: string[]) {
  vi.mocked(AuthContextModule.useAuth).mockReturnValue({
    profile: { id: 'u-admin', nombre_completo: 'Raquel', ong_id: IGLESIA, roles },
  } as unknown as ReturnType<typeof AuthContextModule.useAuth>);
}

function guardarPerfiles(perfiles: UserWithOng[]) {
  localStorage.setItem(
    'cnbv_profiles',
    JSON.stringify(Object.fromEntries(perfiles.map((p) => [p.id, p]))),
  );
}

describe('AccesoPanel: access of a Persona to the system', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    localStorage.setItem(
      'cnbv_beneficiaries',
      JSON.stringify([persona(), persona({ id: 'p-beto', email: undefined })]),
    );
    guardarPerfiles([
      perfil({ id: 'u-zoe', nombre_completo: 'Zoe Ruiz' }),
      perfil({ id: 'u-ana', nombre_completo: 'Ana Díaz', email: 'ana@iglesia.org' }),
      perfil({ id: 'u-luis', nombre_completo: 'Luis Mora', rol: 'pastor', persona_id: 'p-beto' }),
    ]);
  });

  it('«Dar acceso» invites the Persona’s email with one Rol de sistema', async () => {
    signIn(['admin_iglesia']);
    render(<AccesoPanel persona={persona()} />);

    const form = await screen.findByRole('form', { name: 'Dar acceso' });
    expect(within(form).getByText(/Se envía una invitación a ana@iglesia.org/)).toBeInTheDocument();
    fireEvent.change(within(form).getByLabelText('Rol de sistema'), {
      target: { value: 'tesorero' },
    });
    fireEvent.click(within(form).getByRole('button', { name: 'Enviar invitación' }));

    expect(await screen.findByRole('status')).toHaveTextContent(
      'Invitación creada para ana@iglesia.org como Tesorero.',
    );
    const [invitacion] = JSON.parse(
      localStorage.getItem('cnbv_invitations') ?? '[]',
    ) as Invitation[];
    expect(invitacion).toMatchObject({ persona_id: 'p-ana', rol: 'tesorero', estado: 'pendiente' });
    const enlace = within(form).getByLabelText<HTMLInputElement>('Enlace de la invitación');
    expect(enlace.value).toContain(`/aceptar-invitacion?token=${invitacion.token}`);
  });

  it('cannot give access to a Persona without an email', async () => {
    signIn(['admin_iglesia']);
    render(<AccesoPanel persona={persona({ id: 'p-sin', email: undefined })} />);

    const form = await screen.findByRole('form', { name: 'Dar acceso' });
    expect(
      within(form).getByText('Agrega el email de la Persona para darle acceso.'),
    ).toBeVisible();
    expect(within(form).getByRole('button', { name: 'Enviar invitación' })).toBeDisabled();
  });

  it('«Vincular Usuario» suggests the Usuario with the same email first and links it', async () => {
    signIn(['admin_iglesia']);
    render(<AccesoPanel persona={persona()} />);

    const form = await screen.findByRole('form', { name: 'Vincular Usuario' });
    const select = within(form).getByLabelText('Usuario existente');
    const opciones = within(select)
      .getAllByRole('option')
      .map((o) => o.textContent);
    expect(opciones).toEqual([
      'Ana Díaz · ana@iglesia.org (mismo email)',
      'Zoe Ruiz · u-zoe@iglesia.org',
    ]);
    expect(select).toHaveValue('u-ana');

    fireEvent.click(within(form).getByRole('button', { name: 'Vincular' }));

    expect(await screen.findByText(/Usuario vinculado:/)).toHaveTextContent('Ana Díaz');
    expect(screen.getByRole('list', { name: 'Roles de sistema' })).toHaveTextContent('Tesorero');
  });

  it('shows the linked Usuario with its roles and unlinks it after confirming', async () => {
    signIn(['admin_iglesia']);
    render(<AccesoPanel persona={persona({ id: 'p-beto', email: undefined })} />);

    expect(await screen.findByText(/Usuario vinculado:/)).toHaveTextContent('Luis Mora');
    expect(screen.getByRole('list', { name: 'Roles de sistema' })).toHaveTextContent(
      'Pastor / Consejo Directivo',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Desvincular' }));
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Confirmar desvincular' })).getByRole('button', {
        name: 'Sí, desvincular',
      }),
    );

    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent('Usuario desvinculado.'),
    );
    expect(await screen.findByRole('form', { name: 'Dar acceso' })).toBeInTheDocument();
    const perfiles = JSON.parse(localStorage.getItem('cnbv_profiles') ?? '{}');
    expect(perfiles['u-luis'].persona_id).toBeNull();
  });

  it('is not shown to anybody but the Administrador', () => {
    signIn(['secretario', 'pastor']);
    const { container } = render(<AccesoPanel persona={persona()} />);

    expect(container).toBeEmptyDOMElement();
  });
});
