import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { crearAlcance } from '../../services/alcance';
import { crearCargos, type Asignacion } from '../../services/cargos';
import { crearOrganizacion } from '../../services/organizacion';
import { AvataresDeLideres } from './Avatares';

const lider = (n: number): Asignacion => ({
  id: `a-${n}`,
  personaId: `p-${n}`,
  unidadId: 'u-jov',
  cargoId: 'c-lider',
  desde: '2026-01-04',
  hasta: null,
});

const ORG = crearOrganizacion(
  [{ id: 'u-jov', nombre: 'Jóvenes', tipoId: null, parentId: null, archivada: false }],
  [],
);

const cargos = crearCargos({
  catalogo: [{ id: 'c-lider', nombre: 'Líder', liderazgo: true, orden: 1, activo: true }],
  activas: [1, 2, 3, 4].map(lider),
  personas: [
    { id: 'p-1', nombre: 'Ana Pérez', condicion: 'miembro_formal', fotoUrl: '/fotos/ana.jpg' },
    { id: 'p-2', nombre: 'Luis Gómez', condicion: 'congregante', fotoUrl: null },
    { id: 'p-3', nombre: 'Eva Ríos', condicion: 'miembro_formal', fotoUrl: null },
    { id: 'p-4', nombre: 'Juan Mora', condicion: 'miembro_formal', fotoUrl: null },
  ],
  alcance: crearAlcance(ORG, { roles: ['secretario'], lideradas: [] }),
});

describe('The avatars of the leaders', () => {
  it('shows the photo or the initials, up to a number, and «+N» for the rest', () => {
    const { container } = render(<AvataresDeLideres cargos={cargos} unidadId="u-jov" maximo={3} />);

    const avatares = [...container.querySelectorAll('.org-avatar')];
    expect(avatares.map((a) => a.textContent)).toEqual(['', 'ER', 'JM', '+1']);
    expect(avatares[0]).toHaveAttribute('src', '/fotos/ana.jpg');
  });

  it('shows no «+N» when every leader fits', () => {
    const { container } = render(<AvataresDeLideres cargos={cargos} unidadId="u-jov" maximo={4} />);

    expect(container.querySelectorAll('.org-avatar')).toHaveLength(4);
    expect(container).not.toHaveTextContent('+');
  });
});
