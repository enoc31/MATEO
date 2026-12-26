import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import type { CargoDePersona } from '../../services/cargos';
import { CargosDePersona } from './CargosDePersona';

const LIDER: CargoDePersona = {
  id: 'a-1',
  cargo: 'Líder',
  liderazgo: true,
  unidad: 'Jóvenes',
  unidadId: 'u-jov',
};
const MIEMBRO: CargoDePersona = {
  id: 'a-2',
  cargo: 'Miembro',
  liderazgo: false,
  unidad: 'Coro',
  unidadId: 'u-coro',
};
const LEIDOS = {
  estado: 'listo' as const,
  porPersona: new Map([['p-1', [MIEMBRO, LIDER]]]),
  soloAlcance: false,
};

describe('The Cargos of a Persona in the directory (#99)', () => {
  it('links each Cargo to the Organigrama opened on its Unidad', () => {
    render(<CargosDePersona cargos={LEIDOS} personaId="p-1" nombre="Ana Pérez" />);

    const lista = screen.getByRole('list', { name: 'Cargos de Ana Pérez' });
    expect(
      within(lista)
        .getAllByRole('link')
        .map((a) => a.textContent),
    ).toEqual(['Miembro en Coro', 'Líder en Jóvenes']);
    expect(within(lista).getByRole('link', { name: 'Líder en Jóvenes' })).toHaveAttribute(
      'href',
      '/app/estructura?unidad=u-jov',
    );
  });

  it('says when she has none, while they load and when they could not be read', () => {
    const { rerender, container } = render(
      <CargosDePersona cargos={LEIDOS} personaId="p-2" nombre="Luis Mora" />,
    );
    expect(screen.getByText('Sin Cargos')).toBeInTheDocument();

    // Reading only their Alcance, a Usuario cannot say she has none at all.
    rerender(
      <CargosDePersona
        cargos={{ ...LEIDOS, soloAlcance: true }}
        personaId="p-2"
        nombre="Luis Mora"
      />,
    );
    expect(screen.getByText('Sin Cargos en tu Alcance')).toBeInTheDocument();

    rerender(<CargosDePersona cargos={{ estado: 'cargando' }} personaId="p-1" nombre="Ana" />);
    expect(screen.getByText('Cargando Cargos…')).toBeInTheDocument();

    rerender(<CargosDePersona cargos={{ estado: 'error' }} personaId="p-1" nombre="Ana" />);
    expect(screen.getByText('Cargos no disponibles')).toBeInTheDocument();

    // Outside an Iglesia there are no Cargos to speak of.
    rerender(<CargosDePersona cargos={null} personaId="p-1" nombre="Ana" />);
    expect(container).toBeEmptyDOMElement();
  });
});
