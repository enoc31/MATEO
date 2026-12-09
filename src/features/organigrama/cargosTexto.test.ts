import { describe, expect, it } from 'vitest';
import { crearCargos, type Asignacion } from '../../services/cargos';
import { fechaCorta, iniciales, resumenCargos, textoLideres, textoPersonas } from './cargosTexto';

const lider = (id: string, personaId: string): Asignacion => ({
  id,
  personaId,
  unidadId: 'u-jov',
  cargoId: 'c-lider',
  desde: '2026-01-04',
  hasta: null,
});

const cargos = (leeTodas: boolean, activas: Asignacion[]) =>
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
  it('names up to two leaders and counts the rest', () => {
    const tres = cargos(true, [lider('a-1', 'p-1'), lider('a-2', 'p-2'), lider('a-3', 'p-3')]);

    expect(textoLideres(tres, 'u-jov', 2)).toBe('Ana Pérez, Eva Ríos y 1 más');
    expect(textoLideres(cargos(true, []), 'u-jov', 2)).toBe('Sin líder');
  });

  it('counts the Personas, or says the Unidad is outside the Alcance', () => {
    expect(textoPersonas(0)).toBe('Sin Personas');
    expect(textoPersonas(1)).toBe('1 Persona');
    expect(textoPersonas(4)).toBe('4 Personas');
    expect(textoPersonas(null)).toBe('Fuera de tu Alcance');
  });

  it('tells a screen reader every leader and the Personas', () => {
    const tres = [lider('a-1', 'p-1'), lider('a-2', 'p-2'), lider('a-3', 'p-3')];

    expect(resumenCargos(cargos(true, tres), 'u-jov')).toBe(
      'Líderes: Ana Pérez, Eva Ríos, Luis Gómez. 3 Personas.',
    );
    expect(resumenCargos(cargos(false, [lider('a-1', 'p-1')]), 'u-jov')).toBe(
      'Líder: Ana Pérez. Fuera de tu Alcance.',
    );
    expect(resumenCargos(cargos(true, []), 'u-jov')).toBe('Sin líder. Sin Personas.');
  });

  it('writes initials and dates without a time zone', () => {
    expect(iniciales('Andrés  Rojas Díaz')).toBe('AR');
    expect(iniciales('ana')).toBe('A');
    expect(fechaCorta('2026-12-09')).toBe('09/12/2026');
  });
});
