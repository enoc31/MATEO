import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { RolesUsuario } from './RolesUsuario';
import type { UserRole } from '../../context/AuthContext';

const usuario = (roles: UserRole[]) => ({
  id: 'u-1',
  nombre_completo: 'Antonio Alvarado',
  rol: roles[0],
  roles,
});

const abrir = () => {
  fireEvent.click(screen.getByRole('button', { name: 'Cambiar roles de Antonio Alvarado' }));
  return screen.getByRole('form', { name: 'Roles de Antonio Alvarado' });
};

describe('RolesUsuario', () => {
  it('shows every role label and offers only the roles of an Iglesia', () => {
    render(<RolesUsuario usuario={usuario(['tesorero'])} esUnoMismo={false} onGuardar={vi.fn()} />);

    const chips = screen.getByRole('list', { name: 'Roles de Antonio Alvarado' });
    expect(
      within(chips)
        .getAllByRole('listitem')
        .map((chip) => chip.textContent),
    ).toEqual(['Tesorero']);
    const form = abrir();
    expect(within(form).getAllByRole('checkbox')).toHaveLength(6);
    expect(
      within(form).queryByRole('checkbox', { name: 'Administrador General (Legacy)' }),
    ).not.toBeInTheDocument();
  });

  it('keeps at least one role', () => {
    const onGuardar = vi.fn();
    render(
      <RolesUsuario usuario={usuario(['tesorero'])} esUnoMismo={false} onGuardar={onGuardar} />,
    );
    const form = abrir();

    fireEvent.click(within(form).getByRole('checkbox', { name: 'Tesorero' }));
    fireEvent.click(within(form).getByRole('button', { name: 'Guardar roles' }));

    expect(within(form).getByRole('alert')).toHaveTextContent(
      'Un Usuario conserva siempre al menos un rol.',
    );
    expect(onGuardar).not.toHaveBeenCalled();
  });

  it('lets the Administrador keep, never drop, their own Administrador roles', () => {
    render(
      <RolesUsuario
        usuario={{ ...usuario(['administrador', 'tesorero']), nombre_completo: 'Antonio Alvarado' }}
        esUnoMismo
        onGuardar={vi.fn()}
      />,
    );
    const form = abrir();

    const propio = within(form).getByRole('checkbox', { name: 'Administrador General (Legacy)' });
    expect(propio).toBeChecked();
    expect(propio).toBeDisabled();
    expect(within(form).getByRole('checkbox', { name: 'Tesorero' })).toBeEnabled();
    expect(form).toHaveTextContent('solo otro Administrador puede quitártelo');
  });

  it('closes the form once the roles are saved', async () => {
    const onGuardar = vi.fn().mockResolvedValue(undefined);
    render(
      <RolesUsuario usuario={usuario(['tesorero'])} esUnoMismo={false} onGuardar={onGuardar} />,
    );
    const form = abrir();

    fireEvent.click(within(form).getByRole('checkbox', { name: 'Pastor / Consejo Directivo' }));
    fireEvent.click(within(form).getByRole('button', { name: 'Guardar roles' }));

    expect(
      await screen.findByRole('button', { name: 'Cambiar roles de Antonio Alvarado' }),
    ).toBeInTheDocument();
    expect(onGuardar).toHaveBeenCalledWith(['tesorero', 'pastor']);
  });
});
