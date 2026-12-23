import { beforeEach, expect, it, vi } from 'vitest';

vi.mock('../supabaseConfig', () => ({
  supabaseConfig: { url: '', anonKey: '', isSimulationMode: true },
}));
vi.mock('../supabaseClient', () => ({ supabase: { from: vi.fn(), rpc: vi.fn() } }));

import { api } from './api';
import { financeApi } from './financeApi';
import { personasDemoIglesia, usuariosDemoIglesia } from './personasDemo';
import { SIMULATED_IGLESIA } from './simulatedTenants';

const iglesia = { id: SIMULATED_IGLESIA.id, nombre: SIMULATED_IGLESIA.nombre };
/** In the Alcance of Andrés Rojas, who leads Jóvenes, and outside it. */
const DENTRO = 'demo-persona-5';
const FUERA = personasDemoIglesia()[0].id;

const aporte = (id: string, miembro_id: string, nombre_aportante: string) => ({
  id,
  ong_id: iglesia.id,
  estado: 'aprobado',
  es_anonimo: false,
  miembro_id,
  nombre_aportante,
  cedula_aportante: 'V-12345678',
  monto_usd: 10,
});
const ingreso = (id: string, donante: string, resto: object = {}) => ({
  id,
  donante,
  descripcion: 'DIEZMO (APO-1)',
  fecha: '2026-12-01',
  monto: 10,
  moneda: 'USD',
  medio_pago: 'efectivo',
  ...resto,
});

beforeEach(() => {
  localStorage.clear();
  const guardar = (clave: string, valor: unknown) =>
    localStorage.setItem(clave, JSON.stringify(valor));
  guardar('cnbv_beneficiaries', personasDemoIglesia());
  guardar('cnbv_profiles', Object.fromEntries(usuariosDemoIglesia().map((u) => [u.id, u])));
  guardar('cnbv_bank_transactions', []);
  guardar('cnbv_reportes_aportes', [
    aporte('r1', DENTRO, 'Escrito uno'),
    aporte('r2', FUERA, 'Escrito dos'),
  ]);
  guardar('cnbv_donations', [
    ingreso('d1', 'Persona uno', { reporte_origen_id: 'r1', miembro_id: DENTRO }),
    ingreso('d2', 'Persona dos', { reporte_origen_id: 'r2', miembro_id: FUERA }),
    ingreso('d3', 'Ofrenda general'),
  ]);
});

// As aportes_sin_cedula_test.sql says for the database.
const COMPLETO = {
  cedulas: ['V-12345678', 'V-12345678'],
  personas: [DENTRO, FUERA],
  donantes: ['Persona uno', 'Persona dos', 'Ofrenda general'],
};
const SIN_CEDULA = {
  cedulas: [null, null],
  personas: [DENTRO, null],
  donantes: ['Persona uno', 'Escrito dos', 'Ofrenda general'],
};
it.each([
  [['pastor'], SIN_CEDULA],
  [['pastor', 'secretario'], SIN_CEDULA],
  [['pastor', 'tesorero'], COMPLETO],
  [['auditor_iglesia'], COMPLETO],
  [['admin_iglesia'], COMPLETO],
])('%j reads the contributions of the Iglesia', async (roles, esperado) => {
  const lector = { iglesia, usuario: { id: 'user-demo-lider', roles } };
  const reportes = await financeApi.getReportesAportes(iglesia.id, lector);
  const ingresos = await financeApi.getIngresos(lector);

  expect({
    cedulas: reportes.map((r) => r.cedula_aportante),
    personas: reportes.map((r) => r.miembro_id),
    donantes: ingresos.map((d) => d.donante),
  }).toEqual(esperado);
  expect(reportes.map((r) => r.nombre_aportante)).toEqual(['Escrito uno', 'Escrito dos']);
});

it('does not name who contributed in the cash movement of an Iglesia', async () => {
  await api.reconcileCashDonation('d2', true);
  expect(localStorage.getItem('cnbv_bank_transactions')).not.toContain('Persona dos');
});
