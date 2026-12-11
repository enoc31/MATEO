import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import * as AuthContextModule from '../../context/AuthContext';

vi.mock('../../supabaseConfig', () => ({
  supabaseConfig: {
    url: 'https://placeholder-url.supabase.co',
    anonKey: 'placeholder-anon-key',
    isSimulationMode: true,
  },
}));
vi.mock('../../supabaseClient', () => ({ supabase: {} }));
vi.mock('../../context/AuthContext', () => ({ useAuth: vi.fn() }));

import { RoleLabelsProvider } from '../../context/RoleLabelsContext';
import { RoleLabelsEditor } from './RoleLabelsEditor';
import { UserInviteModal } from './UserInviteModal';

const IGLESIA = { id: 'iglesia-1', nombre: 'Iglesia Central', tipo_organizacion: 'ekklesia' };

function signInAs(roles: string[], activeOng: Record<string, string> = IGLESIA) {
  vi.mocked(AuthContextModule.useAuth).mockReturnValue({
    profile: { id: 'u-1', ong_id: activeOng.id, rol: roles[0], roles },
    activeOng,
  } as unknown as ReturnType<typeof AuthContextModule.useAuth>);
}

function renderWithInviteModal() {
  return render(
    <RoleLabelsProvider>
      <RoleLabelsEditor />
      <UserInviteModal isOpen onClose={vi.fn()} />
    </RoleLabelsProvider>,
  );
}

const pastorOption = () =>
  within(screen.getByRole('combobox')).getByRole('option', { name: /Consulta finanzas/ });

describe('RoleLabelsEditor: the Iglesia renames its Roles de sistema', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.mocked(AuthContextModule.useAuth).mockReset();
  });

  it('renames Pastor as «Obispo», the invite form shows it, and it goes back to the default', async () => {
    signInAs(['admin_iglesia']);
    renderWithInviteModal();

    fireEvent.change(screen.getByLabelText('Nombre para Pastor / Consejo Directivo'), {
      target: { value: 'Obispo' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'Guardar nombre de Pastor / Consejo Directivo' }),
    );

    expect(await screen.findByRole('status')).toHaveTextContent('«Obispo»');
    expect(pastorOption()).toHaveTextContent(/^Obispo \(/);

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Usar el nombre predeterminado de Pastor / Consejo Directivo',
      }),
    );

    expect(await screen.findByRole('status')).toHaveTextContent('nombre predeterminado');
    expect(pastorOption()).toHaveTextContent(/^Pastor \/ Consejo Directivo \(/);
  });

  it('refuses an empty name with a clear message', async () => {
    signInAs(['admin_iglesia']);
    renderWithInviteModal();

    fireEvent.change(screen.getByLabelText('Nombre para Tesorero'), { target: { value: '   ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar nombre de Tesorero' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'El nombre del rol no puede quedar vacío',
    );
    const field = screen.getByLabelText('Nombre para Tesorero');
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(field).toHaveAccessibleDescription(/no puede quedar vacío/);
  });

  it('lets other roles read the names but not change them', async () => {
    localStorage.setItem(
      'mateo_etiquetas_rol_v1',
      JSON.stringify({ 'iglesia-1': { pastor: 'Obispo' } }),
    );
    signInAs(['pastor']);
    render(
      <RoleLabelsProvider>
        <RoleLabelsEditor />
      </RoleLabelsProvider>,
    );

    expect(await screen.findByText('Obispo')).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Guardar/ })).not.toBeInTheDocument();
  });

  it('has no role names to edit in an ONG', () => {
    signInAs(['administrador'], { id: 'ong-1', nombre: 'ONG', tipo_organizacion: 'ong' });
    render(
      <RoleLabelsProvider>
        <RoleLabelsEditor />
      </RoleLabelsProvider>,
    );

    expect(screen.queryByRole('heading', { name: /Nombres de los roles/ })).not.toBeInTheDocument();
  });
});
