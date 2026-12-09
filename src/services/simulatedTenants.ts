export interface SimulatedOrganization {
  id: string;
  nombre: string;
  logo_url: string | null;
  tipo_organizacion?: 'ong' | 'ekklesia';
}

/**
 * Tenants of the simulation (Modo Demostración). The ONG is the historical
 * demo; the Iglesia shows the Ekklesia modules, such as the Organigrama.
 */
export const SIMULATED_ONG: SimulatedOrganization = {
  id: '11111111-1111-1111-1111-111111111111',
  nombre: 'Convención Nacional Bautista de Venezuela (Simulado)',
  logo_url: 'https://cnbv.org/wp-content/uploads/2020/09/logo-cnbv.jpg',
};

export const SIMULATED_IGLESIA: SimulatedOrganization = {
  id: '22222222-2222-2222-2222-222222222222',
  nombre: 'Iglesia Bautista Emanuel (Simulado)',
  logo_url: null,
  tipo_organizacion: 'ekklesia',
};

/** The simulated organization a demo profile belongs to. */
export function simulatedOrganizationFor(ongId: string | null | undefined): SimulatedOrganization {
  return ongId === SIMULATED_IGLESIA.id
    ? SIMULATED_IGLESIA
    : { ...SIMULATED_ONG, id: ongId || SIMULATED_ONG.id };
}

/** The Convención of the demo Iglesia (#92): an example name and an example contact. */
export const SIMULATED_CONVENCION = {
  nombre: 'Convención Bautista de Ejemplo',
  contacto: 'secretaria@convencion.example',
} as const;
