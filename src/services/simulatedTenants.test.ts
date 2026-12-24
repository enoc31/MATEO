import { describe, expect, it } from 'vitest';
import { SIMULATED_IGLESIA, SIMULATED_ONG, simulatedOrganizationFor } from './simulatedTenants';

describe('simulatedOrganizationFor', () => {
  it('gives the demo Iglesia to its profiles', () => {
    expect(simulatedOrganizationFor(SIMULATED_IGLESIA.id)).toEqual(SIMULATED_IGLESIA);
    expect(simulatedOrganizationFor(SIMULATED_IGLESIA.id).tipo_organizacion).toBe('ekklesia');
  });

  it('gives the demo ONG to every other profile, keeping its id', () => {
    expect(simulatedOrganizationFor('otra-ong')).toEqual({ ...SIMULATED_ONG, id: 'otra-ong' });
    expect(simulatedOrganizationFor(null)).toEqual(SIMULATED_ONG);
    expect(simulatedOrganizationFor(undefined).tipo_organizacion).toBeUndefined();
  });
});
