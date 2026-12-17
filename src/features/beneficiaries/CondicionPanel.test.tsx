import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { Beneficiary } from '../../services/api';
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

  it('asks for the motivo before marking a Persona Inactiva', () => {
    signIn(['admin_iglesia']);
    const cambiar = vi.spyOn(condicionApi, 'cambiar');
    render(<CondicionPanel persona={persona} onCambiada={vi.fn()} />);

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
