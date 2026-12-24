import { describe, expect, it, vi } from 'vitest';
import { useRef, useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { useDialogo } from './useDialogo';

function Dialogo({ onEscape }: { onEscape: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useDialogo(ref, onEscape);
  return (
    <div ref={ref} role="dialog" aria-label="Prueba">
      <button type="button">Primero</button>
      <button type="button" disabled>
        Deshabilitado
      </button>
      <button type="button">Último</button>
    </div>
  );
}

function ConPanelOculto() {
  const ref = useRef<HTMLDivElement>(null);
  useDialogo(ref, () => undefined);
  return (
    <div ref={ref} role="dialog" aria-label="Con pestañas">
      <button type="button">Primero</button>
      <div hidden>
        <button type="button">Oculto</button>
      </div>
      <button type="button">Visible</button>
      <div hidden>
        <button type="button">Oculto al final</button>
      </div>
    </div>
  );
}

function ConAbridor({ onEscape }: { onEscape: () => void }) {
  const [abierto, setAbierto] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setAbierto(true)}>
        Abrir
      </button>
      <button type="button" onClick={() => setAbierto(false)}>
        Fuera
      </button>
      {abierto && <Dialogo onEscape={onEscape} />}
    </>
  );
}

describe('useDialogo: a modal dialog for the keyboard', () => {
  it('runs its Escape action', () => {
    const onEscape = vi.fn();
    render(<Dialogo onEscape={onEscape} />);

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(onEscape).toHaveBeenCalledTimes(1);
  });

  it('keeps Tab inside the dialog, skipping disabled controls', () => {
    render(<Dialogo onEscape={vi.fn()} />);
    const primero = screen.getByRole('button', { name: 'Primero' });
    const ultimo = screen.getByRole('button', { name: 'Último' });

    ultimo.focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(primero).toHaveFocus();

    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(ultimo).toHaveFocus();
  });

  it('brings the focus inside when it was left outside', () => {
    render(<ConAbridor onEscape={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Abrir' }));

    screen.getByRole('button', { name: 'Fuera' }).focus();
    fireEvent.keyDown(document, { key: 'Tab' });

    expect(screen.getByRole('button', { name: 'Primero' })).toHaveFocus();
  });

  it('gives the focus back to whatever opened it', () => {
    render(<ConAbridor onEscape={vi.fn()} />);
    const abrir = screen.getByRole('button', { name: 'Abrir' });
    abrir.focus();
    fireEvent.click(abrir);
    screen.getByRole('button', { name: 'Primero' }).focus();

    fireEvent.click(screen.getByRole('button', { name: 'Fuera' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(abrir).toHaveFocus();
  });
  it('leaves out of the loop what a hidden panel holds', () => {
    render(<ConPanelOculto />);

    screen.getByRole('button', { name: 'Visible' }).focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(screen.getByRole('button', { name: 'Primero' })).toHaveFocus();

    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(screen.getByRole('button', { name: 'Visible' })).toHaveFocus();
  });
});
