import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from './api';

const { fetchBase } = vi.hoisted(() => ({ fetchBase: vi.fn<typeof fetch>() }));

vi.mock('../supabaseConfig', () => ({
  supabaseConfig: { url: 'http://base.test', anonKey: 'anon', isSimulationMode: false },
}));
vi.mock('../supabaseClient', async () => {
  const { createClient } = await import('@supabase/supabase-js');
  return { supabase: createClient('http://base.test', 'anon', { global: { fetch: fetchBase } }) };
});

type Fila = Record<string, unknown>;

const COLUMNAS = (
  'id jornada_id nombre apellido cedula sexo fecha_nacimiento tipo_donacion url_firma direccion ' +
  'telefono email redes_sociales foto_url foto_cedula_url bautizado grado_instruccion enfermedad ' +
  'fecha_membresia areas_ministeriales ong_id created_at condicion motivo_inactividad'
).split(' ');

const responder = (cuerpo: unknown, status = 200) =>
  new Response(JSON.stringify(cuerpo), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

/** Like PostgREST: a write that names a column the table does not have is refused. */
function usarTabla(columnas: string[], filas: Fila[]) {
  fetchBase.mockImplementation(async (entrada, init) => {
    const peticion = new Request(entrada, init);
    const { pathname } = new URL(peticion.url);
    if (!pathname.endsWith('/beneficiarios')) throw new Error(`Unexpected request: ${pathname}`);
    if (peticion.method === 'GET') return responder(filas);
    const enviado: unknown = await peticion.json();
    const [datos] = (Array.isArray(enviado) ? enviado : [enviado]) as Fila[];
    const ajena = Object.keys(datos).find((columna) => !columnas.includes(columna));
    if (ajena) {
      return responder(
        { code: 'PGRST204', message: `Could not find '${ajena}' in the schema cache` },
        400,
      );
    }
    if (peticion.method === 'POST') {
      filas.push(datos);
      return new Response(null, { status: 201 });
    }
    Object.assign(filas[0], datos);
    return responder(filas[0]);
  });
}

// The app is deployed before the column is dropped, so it has to work both ways (#105).
describe.each([
  ['with cargo_eclesiastico still in the table', [...COLUMNAS, 'cargo_eclesiastico']],
  ['without cargo_eclesiastico', COLUMNAS],
])('Personas in a database %s', (_caso, columnas) => {
  beforeEach(() => {
    fetchBase.mockReset();
  });

  it('registers a Persona with all her data, not through the reduced fallback', async () => {
    const filas: Fila[] = [];
    usarTabla(columnas, filas);

    await api.saveBeneficiary(
      {
        jornada_id: 'jor-1',
        nombre: 'Ana',
        apellido: 'Vega',
        cedula: '',
        sexo: 'Femenino',
        fecha_nacimiento: '1990-01-01',
        telefono: '0414-1',
        tipo_donacion: ['Ekklesia'],
        condicion: 'congregante',
      },
      undefined,
      'iglesia-1',
    );

    // The fallback would leave out the phone and the Condición.
    expect(filas).toHaveLength(1);
    expect(filas[0]).toMatchObject({ telefono: '0414-1', condicion: 'congregante' });
  });

  it('edits a Persona and leaves her old cargo as it was', async () => {
    const cargo = columnas.includes('cargo_eclesiastico') ? { cargo_eclesiastico: 'PASTOR' } : {};
    const filas: Fila[] = [
      {
        id: 'p-1',
        nombre: 'Ana',
        telefono: '0414-1',
        tipo_donacion: ['Ekklesia', 'META:{"telefono":"0414-1","cargo_eclesiastico":"PASTOR"}'],
        ...cargo,
      },
    ];
    usarTabla(columnas, filas);

    await api.updateBeneficiary('p-1', { telefono: '0414-2' }, 'iglesia-1');

    expect(filas[0]).toMatchObject({ telefono: '0414-2', ...cargo });
  });
});
