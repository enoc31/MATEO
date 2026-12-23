import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import * as AuthContextModule from '../../context/AuthContext';
import { condicionApi } from '../../services/condicion';
import { pendientesApi } from '../../services/pendientes';
import { personasDemoIglesia, usuariosDemoIglesia } from '../../services/personasDemo';
import { SIMULATED_IGLESIA } from '../../services/simulatedTenants';
import { PendienteDeRevisar } from './PendienteDeRevisar';

vi.mock('../../context/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../../supabaseClient', () => ({ supabase: {} }));
vi.mock('../../supabaseConfig', () => ({
  supabaseConfig: { url: '', anonKey: '', isSimulationMode: true },
}));

const PERSONAS = personasDemoIglesia();

function abrirComo(rol: string) {
  vi.mocked(AuthContextModule.useAuth).mockReturnValue({
    activeOng: SIMULATED_IGLESIA,
    profile: {
      id: 'u-1',
      ong_id: SIMULATED_IGLESIA.id,
      nombre_completo: 'Ana Secretaria',
      roles: [rol],
    },
  } as unknown as ReturnType<typeof AuthContextModule.useAuth>);
  return render(<PendienteDeRevisar personas={PERSONAS} onVolver={vi.fn()} />);
}

describe('PendienteDeRevisar', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    localStorage.setItem('cnbv_beneficiaries', JSON.stringify(PERSONAS));
    // The Líder of the demo, without a Persona and with the email of Lucía, who leads Damas.
    const usuarios = usuariosDemoIglesia().map((u) =>
      u.id === 'user-demo-lider'
        ? { ...u, persona_id: null, email: 'lucia.fernandez@iglesia-demo.org' }
        : u,
    );
    localStorage.setItem(
      'cnbv_profiles',
      JSON.stringify(Object.fromEntries(usuarios.map((u) => [u.id, u]))),
    );
  });

  it('shows those without Alcance first, and each case with what she had before', async () => {
    abrirComo('secretario');

    const carmen = await screen.findByRole('listitem', { name: 'Carmen Díaz' });
    expect(within(carmen).getByText('Congregante')).toBeInTheDocument();
    expect(within(carmen).getByText('Líder')).toBeInTheDocument();
    expect(within(carmen).getByText('MAESTRO DE ESCUELA DOMINICAL')).toBeInTheDocument();
    expect(within(carmen).getByRole('link', { name: /Organigrama/ })).toHaveAttribute(
      'href',
      '/app/estructura',
    );
    const secciones = screen.getAllByRole('region').map((r) => r.getAttribute('aria-labelledby'));
    expect(secciones).toEqual(['revision-lideres', 'revision-casos']);
  });

  it('changes the Condición, which stays in the history, and then closes the case', async () => {
    abrirComo('secretario');
    const carmen = await screen.findByRole('listitem', { name: 'Carmen Díaz' });

    fireEvent.click(within(carmen).getByRole('button', { name: 'Cambiar Condición' }));
    fireEvent.change(within(carmen).getByLabelText('Nueva Condición'), {
      target: { value: 'miembro_formal' },
    });
    fireEvent.click(within(carmen).getByRole('button', { name: 'Guardar Condición' }));
    expect(await within(carmen).findByText(/por Ana Secretaria/)).toBeInTheDocument();

    const marcar = within(carmen).getByRole('button', { name: 'Marcar como revisado' });
    await waitFor(() => expect(marcar).toBeEnabled());
    fireEvent.click(marcar);
    await waitFor(() => expect(carmen).not.toBeInTheDocument());
    const quedan = screen.getByRole('region', { name: /Personas por revisar/ });
    expect(within(quedan).getByRole('listitem', { name: 'Andrés Rojas' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Pendiente de revisar' })).toHaveFocus();
  });

  it('keeps the case and says why when it cannot be marked', async () => {
    vi.spyOn(pendientesApi, 'marcarRevisado').mockRejectedValue(new Error('Sin conexión.'));
    abrirComo('secretario');
    const carmen = await screen.findByRole('listitem', { name: 'Carmen Díaz' });

    fireEvent.click(within(carmen).getByRole('button', { name: 'Marcar como revisado' }));

    expect(await within(carmen).findByRole('alert')).toHaveTextContent('Sin conexión.');
  });

  it('does not mark a case while its new Condición is not saved', async () => {
    abrirComo('secretario');
    const carmen = await screen.findByRole('listitem', { name: 'Carmen Díaz' });
    const marcar = within(carmen).getByRole('button', { name: 'Marcar como revisado' });
    let guardar = () => {};
    vi.spyOn(condicionApi, 'cambiar').mockReturnValue(
      new Promise((resolve) => {
        guardar = resolve;
      }),
    );

    fireEvent.click(within(carmen).getByRole('button', { name: 'Cambiar Condición' }));
    fireEvent.change(within(carmen).getByLabelText('Nueva Condición'), {
      target: { value: 'miembro_formal' },
    });
    expect(marcar).toBeDisabled();

    fireEvent.click(within(carmen).getByRole('button', { name: 'Guardar Condición' }));
    // Closing the panel would hide the change, not finish it.
    fireEvent.click(within(carmen).getByRole('button', { name: 'Cambiar Condición' }));
    expect(marcar).toBeDisabled();

    guardar();
    await waitFor(() => expect(marcar).toBeEnabled());
  });

  it('keeps a reviewed case out when a reading from before arrives', async () => {
    abrirComo('admin_iglesia');
    const carmen = await screen.findByRole('listitem', { name: 'Carmen Díaz' });
    const antes = await pendientesApi.cargar(SIMULATED_IGLESIA, { roles: ['admin_iglesia'] });
    let responder = (_: typeof antes) => {};
    vi.spyOn(pendientesApi, 'cargar').mockReturnValueOnce(
      new Promise((resolve) => {
        responder = resolve;
      }),
    );

    // Linking reads the list again, and that reading is slow.
    fireEvent.click(screen.getByRole('button', { name: 'Vincular' }));
    await screen.findByText(/quedó vinculado/);
    fireEvent.click(within(carmen).getByRole('button', { name: 'Marcar como revisado' }));
    await screen.findByText(/quedó revisado/);
    await act(async () => responder(antes));

    expect(screen.queryByRole('listitem', { name: 'Carmen Díaz' })).not.toBeInTheDocument();
  });

  it('lets the Administrador link a Líder with the Persona of the same email', async () => {
    abrirComo('admin_iglesia');

    fireEvent.click(await screen.findByRole('button', { name: 'Vincular' }));

    // Lucía already leads Damas, so nobody is without Alcance any more.
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: /Sin Alcance/ })).not.toBeInTheDocument(),
    );
  });

  it('sends the Secretario to the Administrador to link a Usuario', async () => {
    abrirComo('secretario');

    expect(await screen.findByText(/Pide al Administrador/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Vincular' })).not.toBeInTheDocument();
  });
});
