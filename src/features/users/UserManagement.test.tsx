import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { UserManagement } from './UserManagement';
import { RoleLabelsProvider } from '../../context/RoleLabelsContext';
import { api, requisitionsApi } from '../../services/api';
import { rolesUsuarioApi } from '../../services/rolesUsuarioApi';

// One session object, as AuthContext keeps it between renders.
const auth = vi.hoisted(() => ({
  activeOng: undefined as undefined | { id: string; nombre: string; tipo_organizacion: string },
  profile: {
    id: 'admin-1',
    email: 'admin@test.com',
    roles: ['administrador'],
    ong_id: 'ong-1',
  },
}));

vi.mock('../../supabaseConfig', () => ({
  supabaseConfig: {
    url: 'https://placeholder-url.supabase.co',
    anonKey: 'placeholder-anon-key',
    isSimulationMode: true,
  },
}));

vi.mock('../../services/api', () => ({
  api: {
    getUsers: vi.fn(),
    updateUserProfile: vi.fn(),
    createInvitationToken: vi.fn(),
  },
  requisitionsApi: {
    getInvitationsByOng: vi.fn(),
    cancelInvitation: vi.fn(),
  },
}));

vi.mock('../../services/rolesUsuarioApi', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/rolesUsuarioApi')>()),
  rolesUsuarioApi: { cambiar: vi.fn(), cambiarEnOng: vi.fn() },
}));

vi.mock('../../context/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'admin-1', email: 'admin@test.com' },
    profile: auth.profile,
    activeOng: auth.activeOng,
    isSuperAdmin: false,
  }),
}));

describe('UserManagement', () => {
  const mockUsers = [
    {
      id: '2bccc06f-5132-4290-bd5d-c94edfc3e37d',
      email: 'antonio@asgmultiplex.com',
      nombre_completo: 'Antonio Alvarado',
      roles: ['director'],
      aprobado: true,
      created_at: '2026-07-27T03:16:00.215Z',
      ong_id: 'ong-1',
    },
    {
      id: 'eaef70d8-149c-4e47-b451-22d1f1ccad9b',
      email: 'meustache@enbalances.com',
      nombre_completo: 'Maurice Germán Eustache Rondón',
      roles: ['administrador'],
      aprobado: false,
      created_at: '2026-07-04T20:47:26.031Z',
      ong_id: 'ong-1',
    },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    auth.activeOng = undefined;
    localStorage.clear();
    (api.getUsers as any).mockResolvedValue(mockUsers);
    (api.updateUserProfile as any).mockResolvedValue({ success: true });
    (requisitionsApi.getInvitationsByOng as any).mockResolvedValue([]);
  });

  it('renders pending sent invitations waiting for response', async () => {
    (requisitionsApi.getInvitationsByOng as any).mockResolvedValue([
      {
        id: 'inv-1',
        ong_id: 'ong-1',
        email: 'invitado@iglesia.org',
        rol: 'lider_ministerio',
        token: 'inv-token-123',
        estado: 'pendiente',
        created_at: '2026-11-23T12:00:00Z',
        expires_at: '2026-11-30T12:00:00Z',
      },
    ]);

    render(<UserManagement />);
    await waitFor(() => {
      expect(screen.getByText(/Invitaciones Enviadas en Espera de Respuesta/i)).toBeInTheDocument();
      expect(screen.getByText('invitado@iglesia.org')).toBeInTheDocument();
    });
  });

  it("shows invitations with the Iglesia's own role name", async () => {
    auth.activeOng = { id: 'ong-1', nombre: 'Iglesia Central', tipo_organizacion: 'ekklesia' };
    localStorage.setItem(
      'mateo_etiquetas_rol_v1',
      JSON.stringify({ 'ong-1': { lider_ministerio: 'Servidor de ministerio' } }),
    );
    vi.mocked(requisitionsApi.getInvitationsByOng).mockResolvedValue([
      {
        id: 'inv-2',
        ong_id: 'ong-1',
        email: 'servidor@iglesia.org',
        rol: 'lider_ministerio',
        token: 'inv-token-456',
        estado: 'pendiente',
        created_at: '2026-11-23T12:00:00Z',
        expires_at: '2026-11-30T12:00:00Z',
      },
    ]);

    render(
      <RoleLabelsProvider>
        <UserManagement />
      </RoleLabelsProvider>,
    );

    const invitationRow = (await screen.findByText('servidor@iglesia.org')).closest('tr');
    if (!invitationRow) throw new Error('The invitation is not shown as a table row');
    expect(await within(invitationRow).findByText('Servidor de ministerio')).toBeInTheDocument();
    expect(within(invitationRow).queryByText('Líder de Ministerio')).not.toBeInTheDocument();
  });

  it('renders user list correctly', async () => {
    render(<UserManagement />);
    await waitFor(() => {
      expect(screen.getByText('Antonio Alvarado')).toBeInTheDocument();
      expect(screen.getByText('Maurice Germán Eustache Rondón')).toBeInTheDocument();
    });
  });

  it('calls updateUserProfile when approving a pending user', async () => {
    render(<UserManagement />);
    await waitFor(() => {
      expect(screen.getByText('Maurice Germán Eustache Rondón')).toBeInTheDocument();
    });

    const approveButton = screen.getByRole('button', { name: /Aprobar Acceso/i });
    fireEvent.click(approveButton);

    await waitFor(() => {
      expect(api.updateUserProfile).toHaveBeenCalledWith('eaef70d8-149c-4e47-b451-22d1f1ccad9b', {
        aprobado: true,
      });
    });
    expect(rolesUsuarioApi.cambiarEnOng).not.toHaveBeenCalled();
  });

  it('does not approve a Usuario of an ONG whose chosen role was not saved', async () => {
    vi.mocked(rolesUsuarioApi.cambiarEnOng).mockRejectedValueOnce(new Error('Rol no guardado.'));
    render(<UserManagement />);
    const row = (await screen.findByText('Maurice Germán Eustache Rondón')).closest('tr');
    if (!row) throw new Error('The Usuario is not shown as a table row');

    fireEvent.change(within(row).getByRole('combobox'), { target: { value: 'auditor' } });
    fireEvent.click(within(row).getByRole('button', { name: /Aprobar Acceso/i }));

    expect(await screen.findByText('Rol no guardado.')).toBeInTheDocument();
    expect(rolesUsuarioApi.cambiarEnOng).toHaveBeenCalledWith(
      'eaef70d8-149c-4e47-b451-22d1f1ccad9b',
      'auditor',
      auth.profile,
    );
    expect(api.updateUserProfile).not.toHaveBeenCalled();
  });

  it('calls updateUserProfile when suspending a user', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<UserManagement />);
    await waitFor(() => {
      expect(screen.getByText('Antonio Alvarado')).toBeInTheDocument();
    });

    const suspendButton = screen.getByRole('button', { name: /Suspender/i });
    fireEvent.click(suspendButton);

    await waitFor(() => {
      expect(api.updateUserProfile).toHaveBeenCalledWith('2bccc06f-5132-4290-bd5d-c94edfc3e37d', {
        aprobado: false,
      });
    });
  });

  it('does not offer to suspend oneself', async () => {
    vi.mocked(api.getUsers).mockResolvedValue([{ ...mockUsers[0], id: auth.profile.id }] as never);
    render(<UserManagement />);
    expect(await screen.findByText('Antonio Alvarado')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Suspender/i })).not.toBeInTheDocument();
  });

  describe('Roles de sistema in an Iglesia', () => {
    const ANTONIO = {
      id: '2bccc06f-5132-4290-bd5d-c94edfc3e37d',
      email: 'antonio@iglesia.test',
      nombre_completo: 'Antonio Alvarado',
      roles: ['tesorero'],
      aprobado: true,
      created_at: '2026-07-27T03:16:00.215Z',
      ong_id: 'ong-1',
    };
    const MAURICE = {
      id: 'eaef70d8-149c-4e47-b451-22d1f1ccad9b',
      email: 'maurice@iglesia.test',
      nombre_completo: 'Maurice Rondón',
      roles: ['pastor'],
      aprobado: false,
      created_at: '2026-07-04T20:47:26.031Z',
      ong_id: 'ong-1',
    };
    const YO = {
      id: 'admin-1',
      email: 'admin@test.com',
      nombre_completo: 'Ana Administradora',
      roles: ['administrador'],
      aprobado: true,
      created_at: '2026-07-01T00:00:00.000Z',
      ong_id: 'ong-1',
    };

    beforeEach(() => {
      auth.activeOng = { id: 'ong-1', nombre: 'Iglesia Central', tipo_organizacion: 'ekklesia' };
      vi.mocked(api.getUsers).mockResolvedValue([ANTONIO, MAURICE, YO] as never);
      vi.mocked(rolesUsuarioApi.cambiar).mockResolvedValue(['tesorero', 'pastor']);
    });

    const abrirRolesDe = async (nombre: string) => {
      fireEvent.click(await screen.findByRole('button', { name: `Cambiar roles de ${nombre}` }));
      return screen.getByRole('form', { name: `Roles de ${nombre}` });
    };

    it('the Administrador gives a Usuario two roles and sees both labels', async () => {
      render(<UserManagement />);
      const form = await abrirRolesDe('Antonio Alvarado');
      expect(within(form).getByRole('checkbox', { name: 'Tesorero' })).toBeChecked();

      vi.mocked(api.getUsers).mockResolvedValue([
        { ...ANTONIO, roles: ['tesorero', 'pastor'] },
        MAURICE,
        YO,
      ] as never);
      fireEvent.click(within(form).getByRole('checkbox', { name: 'Pastor / Consejo Directivo' }));
      fireEvent.click(within(form).getByRole('button', { name: 'Guardar roles' }));

      expect(
        await screen.findByText('Roles de Antonio Alvarado actualizados.'),
      ).toBeInTheDocument();
      expect(rolesUsuarioApi.cambiar).toHaveBeenCalledWith(
        expect.objectContaining({ id: ANTONIO.id }),
        ['tesorero', 'pastor'],
        expect.objectContaining({ id: 'admin-1' }),
      );
      const roles = await screen.findByRole('list', { name: 'Roles de Antonio Alvarado' });
      await waitFor(() =>
        expect(
          within(roles)
            .getAllByRole('listitem')
            .map((chip) => chip.textContent),
        ).toEqual(['Tesorero', 'Pastor / Consejo Directivo']),
      );
      expect(screen.getByRole('columnheader', { name: 'Roles' })).toBeInTheDocument();
    });

    it('a refusal of the base shows in the form, which stays open', async () => {
      vi.mocked(rolesUsuarioApi.cambiar).mockRejectedValue(
        new Error('Solo el Administrador de la Iglesia cambia los roles de un Usuario.'),
      );
      render(<UserManagement />);
      const form = await abrirRolesDe('Antonio Alvarado');

      fireEvent.click(within(form).getByRole('checkbox', { name: 'Pastor / Consejo Directivo' }));
      fireEvent.click(within(form).getByRole('button', { name: 'Guardar roles' }));

      expect(await within(form).findByRole('alert')).toHaveTextContent(
        'Solo el Administrador de la Iglesia cambia los roles de un Usuario.',
      );
      expect(within(form).getByRole('button', { name: 'Guardar roles' })).toBeEnabled();
    });

    it('approving keeps the roles chosen for the Usuario', async () => {
      render(<UserManagement />);
      fireEvent.click(await screen.findByRole('button', { name: /Aprobar Acceso/i }));

      await waitFor(() =>
        expect(api.updateUserProfile).toHaveBeenCalledWith(MAURICE.id, { aprobado: true }),
      );
    });

    it('an ONG keeps one role per Usuario', async () => {
      auth.activeOng = { id: 'ong-1', nombre: 'ONG Central', tipo_organizacion: 'ong' };
      vi.mocked(api.getUsers).mockResolvedValue(mockUsers as never);
      render(<UserManagement />);

      expect(await screen.findByText('Antonio Alvarado')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Cambiar roles/ })).not.toBeInTheDocument();
      expect(screen.getAllByRole('combobox').length).toBeGreaterThan(0);
    });
  });
});
