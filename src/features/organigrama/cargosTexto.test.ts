import { describe, expect, it } from 'vitest';
import { crearAlcance } from '../../services/alcance';
import { crearCargos, type Asignacion } from '../../services/cargos';
import { crearOrganizacion } from '../../services/organizacion';
import { avisoDeLiderazgo, iniciales, loTienen, resumenCargos, textoPersonas } from './cargosTexto';

const lider = (id: string, personaId: string): Asignacion => ({
  id,
  personaId,
  unidadId: 'u-jov',
  cargoId: 'c-lider',
  desde: '2026-01-04',
  hasta: null,
});

const ORG = crearOrganizacion(
  [{ id: 'u-jov', nombre: 'Jóvenes', tipoId: null, parentId: null, archivada: false }],
  [],
);

const cargosDePrueba = (enAlcance: boolean, activas: Asignacion[]) =>
  crearCargos({
    catalogo: [{ id: 'c-lider', nombre: 'Líder', liderazgo: true, orden: 1, activo: true }],
    activas,
    personas: [
      { id: 'p-1', nombre: 'Ana Pérez', condicion: 'miembro_formal', fotoUrl: null },
      { id: 'p-2', nombre: 'Luis Gómez', condicion: 'congregante', fotoUrl: null },
      { id: 'p-3', nombre: 'Eva Ríos', condicion: 'miembro_formal', fotoUrl: null },
    ],
    alcance: crearAlcance(ORG, { roles: [enAlcance ? 'secretario' : 'pastor'], lideradas: [] }),
  });

describe('What the Organigrama says of the Cargos', () => {
  it('counts the Personas', () => {
    expect(textoPersonas(0)).toBe('Sin Personas');
    expect(textoPersonas(1)).toBe('1 Persona');
    expect(textoPersonas(4)).toBe('4 Personas');
  });

  it('tells a screen reader every leader, and the Personas or that they are outside the Alcance', () => {
    const tres = [lider('a-1', 'p-1'), lider('a-2', 'p-2'), lider('a-3', 'p-3')];

    expect(resumenCargos(cargosDePrueba(true, tres), 'u-jov')).toBe(
      'Líderes: Ana Pérez, Eva Ríos, Luis Gómez. 3 Personas.',
    );
    expect(resumenCargos(cargosDePrueba(false, [lider('a-1', 'p-1')]), 'u-jov')).toBe(
      'Líder: Ana Pérez. Fuera de tu Alcance.',
    );
    expect(resumenCargos(cargosDePrueba(true, []), 'u-jov')).toBe('Sin líder. Sin Personas.');
  });

  it('writes the initials of a name', () => {
    expect(iniciales('Andrés  Rojas Díaz')).toBe('AR');
    expect(iniciales('ana')).toBe('A');
  });
  it('says who holds a Cargo', () => {
    expect(loTienen(1)).toBe('Lo tiene 1 Persona');
    expect(loTienen(3)).toBe('Lo tienen 3 Personas');
  });

  it('warns of a change of leadership only when someone has the Cargo', () => {
    expect(avisoDeLiderazgo({ nombre: 'Maestro', liderazgo: false }, 0)).toBeNull();
    expect(avisoDeLiderazgo({ nombre: 'Maestro', liderazgo: false }, 2)).toBe(
      'Hoy lo tienen 2 Personas. Si «Maestro» pasa a ser de liderazgo, se verán como líderes de sus Unidades en todo el Organigrama, también para los Usuarios que solo ven los Cargos de liderazgo.',
    );
    expect(avisoDeLiderazgo({ nombre: 'Líder', liderazgo: true }, 1)).toMatch(
      /^Hoy lo tiene 1 Persona\. Si «Líder» deja de ser de liderazgo/,
    );
  });
});
