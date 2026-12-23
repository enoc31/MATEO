import { beforeEach, describe, expect, it, vi } from 'vitest';

const config = vi.hoisted(() => ({ url: '', anonKey: '', isSimulationMode: true }));
const supabase = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }));
vi.mock('../supabaseConfig', () => ({ supabaseConfig: config }));
vi.mock('../supabaseClient', () => ({ supabase }));

import { cargosApi } from './cargos';
import type { Beneficiary } from './api';
import { directorioApi, leeDatosSensibles, leeFichas } from './directorio';
import { organizacionApi } from './organizacion';
import { personasDemoIglesia, usuariosDemoIglesia } from './personasDemo';
import { SIMULATED_IGLESIA } from './simulatedTenants';

const IGLESIA = { id: SIMULATED_IGLESIA.id, nombre: SIMULATED_IGLESIA.nombre };
/** Andrés Rojas in the demo: his Persona leads Jóvenes. */
const como = (...roles: string[]) => ({ id: 'user-demo-lider', roles });
const nombres = (personas: { nombre: string }[]) => personas.map((p) => p.nombre).sort();
const DE_JOVENES = ['Andrés', 'Carmen', 'Javier', 'Sofía'];

beforeEach(() => {
  config.isSimulationMode = true;
  localStorage.clear();
  localStorage.setItem('cnbv_beneficiaries', JSON.stringify(personasDemoIglesia()));
  localStorage.setItem(
    'cnbv_profiles',
    JSON.stringify(Object.fromEntries(usuariosDemoIglesia().map((u) => [u.id, u]))),
  );
});

describe('The directory by Rol de sistema (simulation)', () => {
  // As directorio_por_alcance_test.sql says for the database.
  it.each([
    [['admin_iglesia'], 8, 0],
    [['secretario'], 8, 0],
    [['tesorero'], 8, 0],
    [['auditor_iglesia'], 8, 0],
    [['coordinador'], 8, 0],
    [['pastor'], 4, 0],
    [['lider_ministerio'], 0, 4],
    [['donante'], 0, 0],
  ])('%j reads %i files and %i basic cards', async (roles, fichas, tarjetas) => {
    expect(await directorioApi.fichas(IGLESIA, como(...roles))).toHaveLength(fichas);
    expect(await directorioApi.tarjetas(IGLESIA, como(...roles))).toHaveLength(tarjetas);
    expect(leeFichas({ roles })).toBe(fichas > 0);
  });

  // As fichas_limitadas_test.sql says for the database. Carmen is of Jóvenes.
  it.each([
    [['tesorero'], []],
    [['auditor_iglesia'], []],
    [['tesorero', 'pastor'], DE_JOVENES],
    [['tesorero', 'secretario'], 'todas'],
    [['pastor'], 'todas'],
  ])('%j reads the address and the health data of %j', async (roles, quienes) => {
    localStorage.setItem(
      'cnbv_beneficiaries',
      JSON.stringify(
        personasDemoIglesia().map((p) => ({ ...p, direccion: 'Calle 1', enfermedad: 'Asma' })),
      ),
    );
    const fichas = await directorioApi.fichas(IGLESIA, como(...roles));
    const conDatos = fichas.filter((p) => p.direccion || p.enfermedad);

    expect(nombres(conDatos)).toEqual(quienes === 'todas' ? nombres(fichas) : quienes);
    expect(conDatos).toEqual(fichas.filter(leeDatosSensibles));
    expect(fichas.every((p) => p.cedula)).toBe(true);
  });

  it('lets a Tesorero edit a file and keeps the data that they do not read', async () => {
    const [pedro, ...otras] = personasDemoIglesia();
    localStorage.setItem(
      'cnbv_beneficiaries',
      JSON.stringify([{ ...pedro, direccion: 'Calle 1', enfermedad: 'Asma' }, ...otras]),
    );
    const editar = (cambios: Partial<Beneficiary>) =>
      directorioApi.editar(IGLESIA, como('tesorero'), pedro.id, cambios);

    expect((await editar({ telefono: '0414' })).direccion).toBeUndefined();
    await expect(editar({ direccion: '' })).rejects.toThrow('no puede cambiar ese dato');

    const [guardada] = await directorioApi.fichas(IGLESIA, como('secretario'));
    expect(guardada).toMatchObject({
      telefono: '0414',
      direccion: 'Calle 1',
      enfermedad: 'Asma',
    });
  });

  it('gives a Líder the Personas of their Alcance, without any sensitive field', async () => {
    const tarjetas = await directorioApi.tarjetas(IGLESIA, como('lider_ministerio'));

    expect(nombres(tarjetas)).toEqual(DE_JOVENES);
    expect(Object.keys(tarjetas[0]).sort()).toEqual(
      ['apellido', 'condicion', 'email', 'foto_url', 'id', 'nombre', 'telefono'].sort(),
    );
  });

  it('leaves a Persona out as soon as her Cargo in the Alcance ends', async () => {
    const secretario = { id: 'u-marta', nombre: 'Marta', roles: ['secretario'] };
    const org = await organizacionApi.cargar(IGLESIA);
    const cargos = await cargosApi.cargar(IGLESIA, org, secretario);
    const deJavier = cargos.cargosDePersona('demo-persona-5')[0].id;
    await cargosApi.terminar(IGLESIA, org, cargos, deJavier, secretario);

    expect(nombres(await directorioApi.fichas(IGLESIA, como('pastor')))).toEqual(
      DE_JOVENES.filter((n) => n !== 'Javier'),
    );
  });
});

it('asks Supabase for the basic cards, never for the table, and says when it cannot', async () => {
  config.isSimulationMode = false;
  const range = vi.fn().mockResolvedValueOnce({ data: [], error: null });
  supabase.rpc.mockReturnValue({ order: () => ({ range }) });

  await expect(directorioApi.tarjetas(IGLESIA, como('lider_ministerio'))).resolves.toEqual([]);
  expect(supabase.rpc).toHaveBeenCalledWith('tarjetas_de_personas');
  expect(supabase.from).not.toHaveBeenCalled();

  range.mockResolvedValueOnce({ data: null, error: { message: 'timeout' } });
  await expect(directorioApi.tarjetas(IGLESIA, como('lider_ministerio'))).rejects.toThrow(
    'No se pudo cargar el directorio.',
  );
});
