import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../supabaseConfig', () => ({
  supabaseConfig: {
    url: 'https://placeholder-url.supabase.co',
    anonKey: 'placeholder-anon-key',
    isSimulationMode: true,
  },
}));

import { api } from './api';
import {
  CONVENCION_CONTACTO_MAXIMO,
  CONVENCION_NOMBRE_MAXIMO,
  camposConvencion,
  cargarConvencion,
  convencionDe,
  validarConvencion,
} from './convencion';
import { SIMULATED_CONVENCION, SIMULATED_IGLESIA } from './simulatedTenants';

describe('La Convención of an Iglesia', () => {
  beforeEach(() => localStorage.clear());

  it('is the name and the contact of the profile, or nothing without a name', () => {
    expect(
      convencionDe({ convencion_nombre: ' Convención Bautista ', convencion_contacto: ' 0212 ' }),
    ).toEqual({ nombre: 'Convención Bautista', contacto: '0212' });
    expect(convencionDe({ convencion_nombre: 'Convención Bautista' })).toEqual({
      nombre: 'Convención Bautista',
      contacto: null,
    });
    expect(convencionDe({ convencion_nombre: '  ', convencion_contacto: '0212' })).toBeNull();
    expect(convencionDe(null)).toBeNull();
  });

  it('asks for a name before a contact and keeps the lengths of the database', () => {
    expect(validarConvencion('', '')).toBeNull();
    expect(validarConvencion('Convención Bautista', '')).toBeNull();
    expect(validarConvencion(' ', '0212-555-0100')).toBe(
      'Escribe el nombre de la Convención antes de su contacto.',
    );
    expect(validarConvencion('C'.repeat(CONVENCION_NOMBRE_MAXIMO + 1), '')).toBe(
      `El nombre de la Convención admite hasta ${CONVENCION_NOMBRE_MAXIMO} caracteres.`,
    );
    expect(validarConvencion('Convención', 'c'.repeat(CONVENCION_CONTACTO_MAXIMO + 1))).toBe(
      `El contacto de la Convención admite hasta ${CONVENCION_CONTACTO_MAXIMO} caracteres.`,
    );
  });

  it('saves trimmed fields, and empty fields remove it', () => {
    expect(camposConvencion(' Convención Bautista ', ' 0212 ')).toEqual({
      convencion_nombre: 'Convención Bautista',
      convencion_contacto: '0212',
    });
    expect(camposConvencion('', '')).toEqual({
      convencion_nombre: null,
      convencion_contacto: null,
    });
  });

  it('the demo Iglesia starts with an example Convención, and keeps what the profile saves', async () => {
    expect(await cargarConvencion(SIMULATED_IGLESIA.id)).toEqual(SIMULATED_CONVENCION);

    await api.updateOng(SIMULATED_IGLESIA.id, camposConvencion('Convención del Centro', ''));
    expect(await cargarConvencion(SIMULATED_IGLESIA.id)).toEqual({
      nombre: 'Convención del Centro',
      contacto: null,
    });

    await api.updateOng(SIMULATED_IGLESIA.id, camposConvencion('', ''));
    expect(await cargarConvencion(SIMULATED_IGLESIA.id)).toBeNull();
  });

  it('adds the demo Iglesia to a list saved by an older version', async () => {
    localStorage.setItem(
      'cnbv_ongs',
      JSON.stringify([{ id: 'ong-antigua', nombre: 'ONG guardada', logo_url: null }]),
    );

    const ongs = await api.getOngs();

    expect(ongs.map((o) => o.id)).toEqual(
      expect.arrayContaining(['ong-antigua', SIMULATED_IGLESIA.id]),
    );
    expect(await cargarConvencion(SIMULATED_IGLESIA.id)).toEqual(SIMULATED_CONVENCION);
  });
});
