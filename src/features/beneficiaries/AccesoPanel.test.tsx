import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { Beneficiary, Invitation, UserWithOng } from '../../services/api';
import * as AuthContextModule from '../../context/AuthContext';
import { RoleLabelsContext, NO_ROLE_LABELS } from '../../context/roleLabels';
import { usuarioPersonaApi } from '../../services/usuarioPersona';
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
  roles: ['tesorero'],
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

const EVA = persona({ id: 'p-eva', nombre: 'Eva', email: 'eva@iglesia.org' });

function invitacion(overrides: Partial<Invitation>): Invitation {
  return {
    id: 'inv-1',
    ong_id: IGLESIA,
    email: 'eva@iglesia.org',
    rol: 'tesorero',
    token: 'inv-token-eva',
    estado: 'pendiente',
    created_at: '2026-12-01T00:00:00.000Z',
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    persona_id: 'p-eva',
    ...overrides,
  };
}

describe('AccesoPanel: access of a Persona to the system', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    localStorage.setItem(
      'cnbv_beneficiaries',
      JSON.stringify([persona(), EVA, persona({ id: 'p-beto', email: undefined })]),
    );
    guardarPerfiles([
      perfil({ id: 'u-zoe', nombre_completo: 'Zoe Ruiz' }),
      perfil({ id: 'u-ana', nombre_completo: 'Ana Díaz', email: 'ana@iglesia.org' }),
      perfil({
        id: 'u-luis',
        nombre_completo: 'Luis Mora',
        roles: ['pastor'],
        persona_id: 'p-beto',
      }),
    ]);
  });

  it('«Dar acceso» invites the Persona’s email with one Rol de sistema and shows its link', async () => {
    signIn(['admin_iglesia']);
    render(<AccesoPanel persona={EVA} />);

    const form = await screen.findByRole('form', { name: 'Dar acceso' });
    expect(within(form).getByText(/Se envía una invitación a eva@iglesia.org/)).toBeVisible();
    fireEvent.change(within(form).getByLabelText('Rol de sistema'), {
      target: { value: 'tesorero' },
    });
    fireEvent.click(within(form).getByRole('button', { name: 'Enviar invitación' }));

    expect(await screen.findByRole('status')).toHaveTextContent(
      'Invitación creada para eva@iglesia.org como Tesorero.',
    );
    const [creada] = JSON.parse(localStorage.getItem('cnbv_invitations') ?? '[]') as Invitation[];
    expect(creada).toMatchObject({ persona_id: 'p-eva', rol: 'tesorero', estado: 'pendiente' });
    const enlace = await screen.findByLabelText<HTMLInputElement>('Enlace de la invitación');
    expect(enlace.value).toContain(`/aceptar-invitacion?token=${creada.token}`);
    expect(screen.getByText(/En Modo Demostración no se envían correos/)).toBeVisible();
    expect(screen.queryByRole('form', { name: 'Dar acceso' })).not.toBeInTheDocument();
  });

  it('shows the pending invitation instead of inviting again, and ignores an expired one', async () => {
    localStorage.setItem(
      'cnbv_invitations',
      JSON.stringify([
        invitacion({}),
        invitacion({
          id: 'inv-vieja',
          token: 'inv-token-ana',
          email: 'ana@iglesia.org',
          persona_id: 'p-ana',
          expires_at: '2026-01-01T00:00:00.000Z',
        }),
      ]),
    );
    signIn(['admin_iglesia']);
    const { unmount } = render(<AccesoPanel persona={EVA} />);

    expect(await screen.findByText('Invitación pendiente')).toBeVisible();
    expect(screen.getByLabelText<HTMLInputElement>('Enlace de la invitación').value).toContain(
      'token=inv-token-eva',
    );
    expect(screen.queryByRole('form', { name: 'Dar acceso' })).not.toBeInTheDocument();
    unmount();

    render(<AccesoPanel persona={persona()} />);
    expect(await screen.findByRole('form', { name: 'Dar acceso' })).toBeInTheDocument();
    expect(screen.queryByText('Invitación pendiente')).not.toBeInTheDocument();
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

  it('steers to «Vincular Usuario» when a Usuario has the Persona’s email, and links it', async () => {
    signIn(['admin_iglesia']);
    render(<AccesoPanel persona={persona()} />);

    const darAcceso = await screen.findByRole('form', { name: 'Dar acceso' });
    expect(
      within(darAcceso).getByText(
        'Ya hay un Usuario con el email de esta Persona: vincúlalo abajo.',
      ),
    ).toBeVisible();
    expect(within(darAcceso).getByRole('button', { name: 'Enviar invitación' })).toBeDisabled();

    const form = screen.getByRole('form', { name: 'Vincular Usuario' });
    const select = within(form).getByLabelText('Usuario existente');
    const opciones = within(select)
      .getAllByRole('option')
      .map((o) => o.textContent);
    expect(opciones).toEqual([
      'Elige un Usuario…',
      'Ana Díaz · ana@iglesia.org (mismo email)',
      'Zoe Ruiz · u-zoe@iglesia.org',
    ]);
    expect(select).toHaveValue('u-ana');

    fireEvent.click(within(form).getByRole('button', { name: 'Vincular' }));

    expect(await screen.findByText(/Usuario vinculado:/)).toHaveTextContent('Ana Díaz');
    expect(screen.getByRole('list', { name: 'Roles de sistema' })).toHaveTextContent('Tesorero');
  });

  it('chooses nobody when no Usuario has the Persona’s email', async () => {
    signIn(['admin_iglesia']);
    render(<AccesoPanel persona={EVA} />);

    const form = await screen.findByRole('form', { name: 'Vincular Usuario' });
    const select = within(form).getByLabelText('Usuario existente');
    expect(select).toHaveValue('');
    expect(within(form).getByRole('button', { name: 'Vincular' })).toBeDisabled();

    fireEvent.change(select, { target: { value: 'u-zoe' } });
    expect(within(form).getByRole('button', { name: 'Vincular' })).toBeEnabled();
  });

  it('shows the linked Usuario with its roles and unlinks it after confirming', async () => {
    signIn(['admin_iglesia']);
    render(<AccesoPanel persona={persona({ id: 'p-beto', email: undefined })} />);

    expect(await screen.findByText(/Usuario vinculado:/)).toHaveTextContent('Luis Mora');
    expect(screen.getByRole('list', { name: 'Roles de sistema' })).toHaveTextContent(
      'Pastor / Consejo Directivo',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Desvincular' }));
    const confirmar = screen.getByRole('group', { name: 'Confirmar desvincular' });
    expect(within(confirmar).getByRole('button', { name: 'Cancelar' })).toHaveFocus();
    fireEvent.click(within(confirmar).getByRole('button', { name: 'Cancelar' }));
    expect(screen.getByRole('button', { name: 'Desvincular' })).toHaveFocus();

    fireEvent.click(screen.getByRole('button', { name: 'Desvincular' }));
    fireEvent.click(screen.getByRole('button', { name: 'Sí, desvincular' }));

    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent('Usuario desvinculado.'),
    );
    expect(await screen.findByRole('form', { name: 'Dar acceso' })).toBeInTheDocument();
    const perfiles = JSON.parse(localStorage.getItem('cnbv_profiles') ?? '{}');
    expect(perfiles['u-luis'].persona_id).toBeNull();
  });

  it('names each Rol de sistema as the Iglesia calls it', async () => {
    signIn(['admin_iglesia']);
    render(
      <RoleLabelsContext.Provider
        value={{
          labels: NO_ROLE_LABELS,
          loadError: null,
          labelFor: (rol, porDefecto) => (rol === 'pastor' ? 'Obispo' : (porDefecto ?? rol)),
          refresh: async () => undefined,
        }}
      >
        <AccesoPanel persona={persona({ id: 'p-beto', email: undefined })} />
      </RoleLabelsContext.Provider>,
    );

    expect(await screen.findByRole('list', { name: 'Roles de sistema' })).toHaveTextContent(
      'Obispo',
    );
  });

  it('says why a link was refused', async () => {
    signIn(['admin_iglesia']);
    render(<AccesoPanel persona={persona({ id: 'p-de-otra-iglesia', email: undefined })} />);

    const form = await screen.findByRole('form', { name: 'Vincular Usuario' });
    fireEvent.change(within(form).getByLabelText('Usuario existente'), {
      target: { value: 'u-zoe' },
    });
    fireEvent.click(within(form).getByRole('button', { name: 'Vincular' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No encontramos a esa Persona en tu Iglesia.',
    );
  });

  it('offers to retry when the access cannot be loaded', async () => {
    vi.spyOn(usuarioPersonaApi, 'usuarioDe').mockRejectedValueOnce(
      new Error('No se pudo consultar el acceso de la Persona.'),
    );
    signIn(['admin_iglesia']);
    render(<AccesoPanel persona={persona({ id: 'p-beto', email: undefined })} />);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No se pudo consultar el acceso de la Persona.',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByText(/Usuario vinculado:/)).toHaveTextContent('Luis Mora');
  });

  it('is not shown to anybody but the Administrador', () => {
    signIn(['secretario', 'pastor']);
    const { container } = render(<AccesoPanel persona={persona()} />);

    expect(container).toBeEmptyDOMElement();
  });
});
