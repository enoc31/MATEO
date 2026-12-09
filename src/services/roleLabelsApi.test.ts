import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../supabaseConfig', () => ({
  supabaseConfig: {
    url: 'https://placeholder-url.supabase.co',
    anonKey: 'placeholder-anon-key',
    isSimulationMode: true,
  },
}));

import { roleLabelsApi, validateRoleLabel } from './roleLabelsApi';

describe('roleLabelsApi: own labels of an Iglesia’s Roles de sistema (simulation)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('saves a label, lists it for that Iglesia only, and goes back to the default', async () => {
    await roleLabelsApi.save('iglesia-a', 'pastor', '  Obispo  ');

    expect(await roleLabelsApi.list('iglesia-a')).toEqual({ pastor: 'Obispo' });
    expect(await roleLabelsApi.list('iglesia-b')).toEqual({});

    await roleLabelsApi.reset('iglesia-a', 'pastor');
    expect(await roleLabelsApi.list('iglesia-a')).toEqual({});
  });

  it('refuses an empty label with a clear message', async () => {
    await expect(roleLabelsApi.save('iglesia-a', 'pastor', '   ')).rejects.toThrow(
      'El nombre del rol no puede quedar vacío',
    );
    expect(await roleLabelsApi.list('iglesia-a')).toEqual({});
  });

  it('refuses a label longer than 60 characters', () => {
    expect(() => validateRoleLabel('x'.repeat(61))).toThrow('hasta 60 caracteres');
    expect(validateRoleLabel('x'.repeat(60))).toHaveLength(60);
  });
});
