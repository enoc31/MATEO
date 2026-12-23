import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { EKKLESIA_ROLE_OPTIONS, ONG_ROLE_OPTIONS } from '../../../src/utils/rolePermissions';

type Handler = (req: Request) => Promise<Response>;

const mocks = vi.hoisted(() => ({
  handler: undefined as unknown,
  getUser: vi.fn(),
  createUser: vi.fn(),
  profile: vi.fn(),
  ong: vi.fn(),
  upsert: vi.fn(),
  update: vi.fn(),
  roles: vi.fn(),
  rpc: vi.fn(),
}));

vi.mock('https://deno.land/std@0.168.0/http/server.ts', () => ({
  serve: (handler: unknown) => {
    mocks.handler = handler;
  },
}));

vi.mock('https://esm.sh/@supabase/supabase-js@2', () => ({
  createClient: () => ({
    auth: { getUser: mocks.getUser, admin: { createUser: mocks.createUser } },
    rpc: mocks.rpc,
    from(table: string) {
      if (table === 'usuarios_perfiles')
        return {
          select: () => ({ eq: () => ({ single: mocks.profile }) }),
          upsert: mocks.upsert,
          update: (values: unknown) => ({ eq: () => mocks.update(values) }),
        };
      if (table === 'usuario_roles') return { select: () => ({ eq: mocks.roles }) };
      if (table === 'ongs') return { select: () => ({ eq: () => ({ single: mocks.ong }) }) };
      throw new Error(`Unexpected table ${table}`);
    },
  }),
}));

const ONG_ID = 'a1000000-0000-0000-0000-000000000085';
const OTHER_ONG_ID = 'a1000000-0000-0000-0000-000000000086';
const ROLES_IGLESIA = EKKLESIA_ROLE_OPTIONS.map((option) => option.value);
const ROLES_ONG = ONG_ROLE_OPTIONS.map((option) => option.value);

function scenario(callerRole: string | string[], tipo: string | null, rolesOngId = ONG_ID) {
  mocks.profile.mockResolvedValue({
    data: { ong_id: ONG_ID, nombre_completo: 'Quien crea', aprobado: true },
    error: null,
  });
  mocks.roles.mockResolvedValue({
    data: [callerRole].flat().map((rol) => ({ rol, ong_id: rolesOngId })),
    error: null,
  });
  mocks.ong.mockResolvedValue({
    data: { nombre: 'Organización', tipo_organizacion: tipo },
    error: null,
  });
}

const create = (rol: unknown) =>
  (mocks.handler as Handler)(
    new Request('http://localhost/create-user', {
      method: 'POST',
      headers: { Authorization: 'Bearer user-token' },
      body: JSON.stringify({
        email: 'nuevo@example.com',
        password: 'clave-de-prueba',
        nombre_completo: 'Usuario Nuevo',
        rol,
        ong_id: OTHER_ONG_ID,
      }),
    }),
  );

async function expectCreated(rol: string, ongId: string) {
  const response = await create(rol);
  expect(response.status).toBe(200);
  expect(mocks.createUser).toHaveBeenCalledTimes(1);
  expect(mocks.upsert).toHaveBeenCalledWith(expect.objectContaining({ ong_id: ongId }));
  expect(mocks.rpc).toHaveBeenCalledWith('fijar_acceso_usuario', {
    p_usuario_id: 'nuevo',
    p_roles: [rol],
    p_ong_id: ongId,
  });
  expect(mocks.update).toHaveBeenLastCalledWith({ aprobado: true });
}

async function expectRejected(rol: unknown, status: number) {
  const response = await create(rol);
  expect(response.status).toBe(status);
  expect(await response.json()).toEqual({ error: expect.any(String) });
  expect(mocks.createUser).not.toHaveBeenCalled();
  expect(mocks.upsert).not.toHaveBeenCalled();
}

describe('create-user: the role of the new Usuario', () => {
  beforeAll(async () => {
    vi.stubGlobal('Deno', {
      env: {
        get: (name: string) =>
          ({ SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'key' })[name],
      },
    });
    // The function waits for a database trigger that does not exist here.
    vi.stubGlobal('setTimeout', (callback: () => void) => queueMicrotask(callback));
    await import('./index.ts');
  });

  beforeEach(() => {
    vi.resetAllMocks();
    mocks.getUser.mockResolvedValue({ data: { user: { id: 'admin' } }, error: null });
    mocks.createUser.mockResolvedValue({ data: { user: { id: 'nuevo' } }, error: null });
    mocks.upsert.mockResolvedValue({ error: null });
    mocks.update.mockResolvedValue({ error: null });
    mocks.rpc.mockResolvedValue({ error: null });
  });

  it('lets in whoever is Administrador by their second role', async () => {
    scenario(['tesorero', 'admin_iglesia'], 'ekklesia');
    await expectCreated('pastor', ONG_ID);
  });

  it('refuses a Usuario who is not Administrador in their current tenant', async () => {
    scenario('tesorero', 'ekklesia');
    await expectRejected('pastor', 400);
    scenario('admin_iglesia', 'ekklesia', OTHER_ONG_ID);
    await expectRejected('pastor', 400);
  });

  it('refuses an Administrador whose profile is not approved', async () => {
    scenario('admin_iglesia', 'ekklesia');
    mocks.profile.mockResolvedValue({
      data: { ong_id: ONG_ID, nombre_completo: 'Quien crea', aprobado: false },
      error: null,
    });
    await expectRejected('pastor', 400);
  });

  it('gives the role with the single role while the base lacks the command', async () => {
    scenario('admin_iglesia', 'ekklesia');
    mocks.rpc.mockResolvedValue({ error: { code: 'PGRST202', message: 'not found' } });
    expect((await create('pastor')).status).toBe(200);
    expect(mocks.update).toHaveBeenCalledWith({ rol: 'pastor', ong_id: ONG_ID });
  });

  it('leaves the account without approval when the base refuses its role', async () => {
    scenario('admin_iglesia', 'ekklesia');
    mocks.rpc.mockResolvedValue({ error: { code: '23514', message: 'refused' } });
    expect((await create('pastor')).status).toBe(400);
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it.each(ROLES_IGLESIA)('lets the Administrador of an Iglesia give %s', async (rol) => {
    scenario('admin_iglesia', 'ekklesia');
    await expectCreated(rol, ONG_ID);
  });

  it.each(ROLES_ONG)('lets the Administrador of an ONG give %s', async (rol) => {
    scenario('administrador', 'ong');
    await expectCreated(rol, ONG_ID);
  });

  it('treats a tenant without a type as an ONG', async () => {
    scenario('administrador', null);
    await expectCreated('coordinador', ONG_ID);
  });

  it.each(['administrador', 'coordinador', 'super_admin'])(
    'rejects %s in an Iglesia',
    async (rol) => {
      scenario('administrador', 'ekklesia');
      await expectRejected(rol, 403);
    },
  );

  it.each(['admin_iglesia', 'tesorero', 'super_admin'])('rejects %s in an ONG', async (rol) => {
    scenario('administrador', 'ong');
    await expectRejected(rol, 403);
  });

  it.each(['administrador', 'admin_iglesia', 'super_admin'])(
    'rejects an unknown role from %s',
    async (callerRole) => {
      scenario(callerRole, 'ekklesia');
      await expectRejected('inventado', 400);
    },
  );

  it('rejects a role that is not text', async () => {
    scenario('administrador', 'ong');
    await expectRejected(['coordinador'], 400);
  });

  it('rejects when the organization cannot be read', async () => {
    scenario('administrador', 'ong');
    mocks.ong.mockResolvedValue({ data: null, error: { message: 'unavailable' } });
    await expectRejected('coordinador', 400);
  });

  it('rejects a role of an ONG from the platform panel in an Iglesia', async () => {
    scenario('super_admin', 'ekklesia');
    await expectRejected('coordinador', 403);
  });

  it.each(['administrador', 'pastor', 'super_admin'])(
    'lets the platform panel give %s in the chosen tenant',
    async (rol) => {
      scenario('super_admin', 'ekklesia');
      await expectCreated(rol, OTHER_ONG_ID);
    },
  );
});
