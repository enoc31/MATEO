import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ auth: vi.fn(), from: vi.fn() }));
vi.mock('../../../server/authenticatedTenant', () => ({ authenticatedTenant: mocks.auth }));

import { POST } from './route';

describe('legacy ONG expenses endpoint (/api/expenses)', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('blocks legacy ONG expense creation with 403 for ekklesia organizations', async () => {
    mocks.auth.mockResolvedValue({
      userId: 'user-a',
      ongId: 'iglesia-a',
      roles: ['administrador'],
      tipoOrganizacion: 'ekklesia',
      supabase: { from: mocks.from },
    });

    const req = new Request('http://localhost/api/expenses', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    });

    const response = await POST(req);
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error: 'Módulo legado de ONG deshabilitado para Mateo Ekklesia.',
    });
    expect(mocks.from).not.toHaveBeenCalled();
  });
});
