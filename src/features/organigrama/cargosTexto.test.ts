import { describe, expect, it } from 'vitest';
import { crearCargos, type Asignacion } from '../../services/cargos';
import { iniciales, resumenCargos, textoPersonas } from './cargosTexto';

const lider = (id: string, personaId: string): Asignacion => ({
  id,
  personaId,
  unidadId: 'u-jov',
  cargoId: 'c-lider',
  desde: '2026-01-04',
  hasta: null,
});

const cargosDePrueba = (leeTodas: boolean, activas: Asignacion[]) =>
  crearCargos({
    catalogo: [{ id: 'c-lider', nombre: 'Líder', liderazgo: true, orden: 1, activo: true }],
    activas,
    personas: [
      { id: 'p-1', nombre: 'Ana Pérez', condicion: 'miembro_formal', fotoUrl: null },
      { id: 'p-2', nombre: 'Luis Gómez', condicion: 'congregante', fotoUrl: null },
      { id: 'p-3', nombre: 'Eva Ríos', condicion: 'miembro_formal', fotoUrl: null },
    ],
    leeTodas,
  });

describe('What the Organigrama says of the Cargos', () => {
  it('counts the Personas', () => {
    expect(textoPersonas(0)).toBe('Sin Personas');
    expect(textoPersonas(1)).toBe('1 Persona');
    expect(textoPersonas(4)).toBe('4 Personas');
  });

  it('tells a screen reader every leader, and the Personas when the Usuario sees them', () => {
    const tres = [lider('a-1', 'p-1'), lider('a-2', 'p-2'), lider('a-3', 'p-3')];

    expect(resumenCargos(cargosDePrueba(true, tres), 'u-jov')).toBe(
      'Líderes: Ana Pérez, Eva Ríos, Luis Gómez. 3 Personas.',
    );
    expect(resumenCargos(cargosDePrueba(false, [lider('a-1', 'p-1')]), 'u-jov')).toBe(
      'Líder: Ana Pérez.',
    );
    expect(resumenCargos(cargosDePrueba(true, []), 'u-jov')).toBe('Sin líder. Sin Personas.');
  });

  it('writes the initials of a name', () => {
    expect(iniciales('Andrés  Rojas Díaz')).toBe('AR');
    expect(iniciales('ana')).toBe('A');
  });
});
