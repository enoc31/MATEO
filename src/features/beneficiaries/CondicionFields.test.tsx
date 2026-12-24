import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { CondicionFields } from './CondicionFields';

describe('CondicionFields', () => {
  it('asks for the motivo only when the Persona is Inactiva', () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <CondicionFields
        idPrefix="prueba"
        value={{ condicion: 'congregante', motivo: null }}
        onChange={onChange}
      />,
    );

    expect(screen.queryByLabelText('Motivo de inactividad')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Condición de membresía'), {
      target: { value: 'inactivo' },
    });
    expect(onChange).toHaveBeenLastCalledWith({ condicion: 'inactivo', motivo: null });

    rerender(
      <CondicionFields
        idPrefix="prueba"
        value={{ condicion: 'inactivo', motivo: 'fallecido' }}
        onChange={onChange}
      />,
    );
    expect(screen.getByLabelText('Motivo de inactividad')).toHaveValue('fallecido');

    fireEvent.change(screen.getByLabelText('Condición de membresía'), {
      target: { value: 'visitante' },
    });
    expect(onChange).toHaveBeenLastCalledWith({ condicion: 'visitante', motivo: null });
  });

  it('ties the error to the motivo for screen readers', () => {
    render(
      <CondicionFields
        idPrefix="prueba"
        value={{ condicion: 'inactivo', motivo: null }}
        onChange={vi.fn()}
        error="Indica por qué la Persona queda Inactiva."
      />,
    );

    expect(screen.getByLabelText('Motivo de inactividad')).toHaveAccessibleDescription(
      'Indica por qué la Persona queda Inactiva.',
    );
  });
});
