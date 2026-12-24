import { expect, it } from 'vitest';
import type { Beneficiary } from '../../services/api';
import { cambiosDeFicha, valoresDelFormulario } from './fichaEditada';

const persona = (datos: Partial<Beneficiary>): Beneficiary => ({
  id: 'p-1',
  jornada_id: '',
  nombre: 'Ana',
  apellido: 'Vega',
  cedula: 'V-1',
  sexo: 'Femenino',
  fecha_nacimiento: '1990-01-01',
  url_firma: null,
  created_at: '',
  ...datos,
});

it.each([
  ['without an address', {}],
  ['with an address of another format', { direccion: 'Casa 4, al lado de la plaza' }],
])('sends only the edited field of a Persona %s', (_caso, datos) => {
  const ficha = persona(datos);
  const formulario = valoresDelFormulario(ficha);

  expect(cambiosDeFicha(ficha, formulario)).toEqual({});
  expect(cambiosDeFicha(ficha, { ...formulario, telefono: '0414', foto_url: null })).toEqual({
    telefono: '0414',
  });
});

it('leaves the sex of a Persona without one until somebody chooses it', () => {
  const ficha = persona({ sexo: '' });
  const formulario = valoresDelFormulario(ficha);

  expect(cambiosDeFicha(ficha, formulario)).toEqual({});
  expect(cambiosDeFicha(ficha, { ...formulario, sexo: 'Masculino' })).toEqual({
    sexo: 'Masculino',
  });
});

it('sends a datum that was emptied', () => {
  const ficha = persona({ email: 'ana@example.test' });
  expect(cambiosDeFicha(ficha, { ...valoresDelFormulario(ficha), email: '' })).toEqual({
    email: '',
  });
});
