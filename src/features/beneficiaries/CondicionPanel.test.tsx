import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { Beneficiary } from '../../services/api';
import { cargosApi } from '../../services/cargos';
import { condicionApi } from '../../services/condicion';
import * as AuthContextModule from '../../context/AuthContext';
import { CondicionPanel } from './CondicionPanel';

vi.mock('../../context/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../../supabaseClient', () => ({ supabase: {} }));
vi.mock('../../supabaseConfig', () => ({
  supabaseConfig: { url: '', anonKey: '', isSimulationMode: true },
}));

const persona: Beneficiary = {
  id: 'p-1',
  jornada_id: 'j-1',
  nombre: 'Carmen',
  apellido: 'Díaz',
  cedula: 'V-1',
  sexo: 'Femenino',
  fecha_nacimiento: '1990-01-01',
  url_firma: null,
  created_at: '2026-01-10T12:00:00.000Z',
  condicion: 'congregante',
  motivo_inactividad: null,
};

function signIn(roles: string[]) {
  vi.mocked(AuthContextModule.useAuth).mockReturnValue({
    profile: { id: 'u-1', nombre_completo: 'Ana Secretaria', roles },
  } as unknown as ReturnType<typeof AuthContextModule.useAuth>);
}

describe('CondicionPanel: the Condición in the Persona’s file', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    localStorage.setItem('cnbv_beneficiaries', JSON.stringify([persona]));
  });

  it('lets the Secretario change it and shows the change in the history', async () => {
    signIn(['secretario']);
    const onCambiada = vi.fn();
    render(<CondicionPanel persona={persona} onCambiada={onCambiada} />);

    const historial = await screen.findByRole('list', { name: 'Historial de la Condición' });
    expect(within(historial).getByText('Congregante')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Nueva Condición'), {
      target: { value: 'miembro_formal' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar Condición' }));

    expect(await screen.findByRole('status')).toHaveTextContent(
      'Condición actualizada: Miembro formal.',
    );
    expect(onCambiada).toHaveBeenCalledWith({ condicion: 'miembro_formal', motivo: null });
    expect(
      await within(screen.getByRole('list', { name: 'Historial de la Condición' })).findByText(
        /por Ana Secretaria/,
      ),
    ).toBeInTheDocument();
  });

  it('asks for the motivo before marking a Persona Inactiva', async () => {
    signIn(['admin_iglesia']);
    const cambiar = vi.spyOn(condicionApi, 'cambiar');
    render(<CondicionPanel persona={persona} onCambiada={vi.fn()} />);
    await screen.findByRole('list', { name: 'Historial de la Condición' });

    fireEvent.change(screen.getByLabelText('Nueva Condición'), {
      target: { value: 'inactivo' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar Condición' }));

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Indica por qué la Persona queda Inactiva.',
    );
    expect(screen.getByLabelText('Motivo de inactividad')).toHaveAttribute('aria-invalid', 'true');
    expect(cambiar).not.toHaveBeenCalled();
  });

  it('says so when the change fails', async () => {
    signIn(['secretario']);
    vi.spyOn(condicionApi, 'cambiar').mockRejectedValueOnce(
      new Error('No se pudo cambiar la Condición. Inténtalo de nuevo.'),
    );
    render(<CondicionPanel persona={persona} onCambiada={vi.fn()} />);

    fireEvent.change(screen.getByLabelText('Nueva Condición'), {
      target: { value: 'visitante' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar Condición' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo cambiar la Condición');
  });

  it('shows a Pastor the Condición, without changing it or reading its history', () => {
    signIn(['pastor', 'lider_ministerio']);
    const historial = vi.spyOn(condicionApi, 'historial');
    render(<CondicionPanel persona={persona} onCambiada={vi.fn()} />);

    expect(screen.getByText('Congregante')).toBeInTheDocument();
    expect(screen.getByText(/Solo el Administrador o el Secretario/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Nueva Condición')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Guardar Condición' })).not.toBeInTheDocument();
    expect(historial).not.toHaveBeenCalled();
  });
});

describe('CondicionPanel: the Cargos that end when a Persona becomes Inactiva', () => {
  const IGLESIA = {
    id: 'iglesia-1',
    nombre: 'Iglesia Bautista Emanuel',
    tipo_organizacion: 'ekklesia',
  };

  function signInAt(activeOng: { id: string; nombre: string; tipo_organizacion: string }) {
    vi.mocked(AuthContextModule.useAuth).mockReturnValue({
      profile: { id: 'u-1', nombre_completo: 'Ana Secretaria', roles: ['secretario'] },
      activeOng,
    } as unknown as ReturnType<typeof AuthContextModule.useAuth>);
  }

  const elegirInactivo = () =>
    fireEvent.change(screen.getByLabelText('Nueva Condición'), { target: { value: 'inactivo' } });

  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    localStorage.setItem('cnbv_beneficiaries', JSON.stringify([persona]));
  });

  it('says which Cargos end today before saving, and that they ended after', async () => {
    signInAt(IGLESIA);
    const activos = vi.spyOn(cargosApi, 'activosDePersona').mockResolvedValue([
      { id: 'a-2', cargo: 'Diácono', unidad: 'Consejo de Diáconos', unidadId: 'u-diaconos' },
      { id: 'a-1', cargo: 'Líder', unidad: 'Ministerio de Jóvenes', unidadId: 'u-jovenes' },
    ]);
    render(<CondicionPanel persona={persona} onCambiada={vi.fn()} />);
    expect(activos).not.toHaveBeenCalled();

    elegirInactivo();
    expect(await screen.findByText('Al guardar, terminan hoy sus Cargos:')).toBeInTheDocument();
    expect(screen.getByText('Diácono en Consejo de Diáconos')).toBeInTheDocument();
    expect(screen.getByText('Líder en Ministerio de Jóvenes')).toBeInTheDocument();
    expect(activos).toHaveBeenCalledWith(
      { id: 'iglesia-1', nombre: 'Iglesia Bautista Emanuel' },
      'p-1',
    );

    fireEvent.change(screen.getByLabelText('Motivo de inactividad'), {
      target: { value: 'trasladado' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar Condición' }));
    expect(await screen.findByText(/Sus Cargos activos terminaron hoy\.$/)).toBeInTheDocument();
  });

  it('says nothing more when the Persona has no Cargos', async () => {
    signInAt(IGLESIA);
    vi.spyOn(cargosApi, 'activosDePersona').mockResolvedValue([]);
    render(<CondicionPanel persona={persona} onCambiada={vi.fn()} />);

    elegirInactivo();
    // The Cargos that end are said before saving, so saving waits for them.
    expect(screen.getByText('Revisando sus Cargos activos…')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Guardar Condición' })).toBeDisabled();
    await waitFor(() =>
      expect(screen.queryByText('Revisando sus Cargos activos…')).not.toBeInTheDocument(),
    );
    expect(screen.getByRole('button', { name: 'Guardar Condición' })).toBeEnabled();
    expect(screen.queryByText(/terminan hoy/)).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Motivo de inactividad'), {
      target: { value: 'otro' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar Condición' }));
    expect(await screen.findByText(/^Condición actualizada: Inactivo/)).not.toHaveTextContent(
      'Cargos',
    );
  });

  it('warns anyway when the Cargos cannot be read, and still lets save', async () => {
    signInAt(IGLESIA);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(cargosApi, 'activosDePersona').mockRejectedValue(new Error('Sin conexión.'));
    render(<CondicionPanel persona={persona} onCambiada={vi.fn()} />);

    elegirInactivo();
    expect(
      await screen.findByText(
        'No pudimos revisar sus Cargos. Si tiene alguno activo, terminará hoy al guardar.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Guardar Condición' })).toBeEnabled();

    fireEvent.change(screen.getByLabelText('Motivo de inactividad'), {
      target: { value: 'otro' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar Condición' }));
    expect(
      await screen.findByText(/Si tenía Cargos activos, terminaron hoy\.$/),
    ).toBeInTheDocument();
  });

  it('reads no Cargos outside an Iglesia, nor for a Persona already Inactiva', async () => {
    const activos = vi.spyOn(cargosApi, 'activosDePersona').mockResolvedValue([]);
    signInAt({ id: 'ong-1', nombre: 'Fundación', tipo_organizacion: 'ong' });
    const { unmount } = render(<CondicionPanel persona={persona} onCambiada={vi.fn()} />);
    await screen.findByRole('list', { name: 'Historial de la Condición' });
    elegirInactivo();
    unmount();

    signInAt(IGLESIA);
    render(
      <CondicionPanel
        persona={{ ...persona, condicion: 'inactivo', motivo_inactividad: 'otro' }}
        onCambiada={vi.fn()}
      />,
    );
    await screen.findByRole('list', { name: 'Historial de la Condición' });
    fireEvent.change(screen.getByLabelText('Motivo de inactividad'), {
      target: { value: 'trasladado' },
    });

    expect(activos).not.toHaveBeenCalled();
  });
});
