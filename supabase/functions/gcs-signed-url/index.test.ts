import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

type Handler = (req: Request) => Promise<Response>;

const mocks = vi.hoisted(() => ({
  handler: undefined as unknown,
  usuario: vi.fn(),
  perfil: vi.fn(),
  roles: vi.fn(),
  rolDelPerfil: vi.fn(),
  google: vi.fn(),
}));

vi.mock('https://deno.land/std@0.168.0/http/server.ts', () => ({
  serve: (handler: unknown) => {
    mocks.handler = handler;
  },
}));
vi.mock('https://esm.sh/@supabase/supabase-js@2', () => ({
  createClient: () => ({
    auth: { getUser: mocks.usuario },
    from: (table: string) => ({
      select: () => ({
        eq: () =>
          table === 'usuario_roles'
            ? mocks.roles()
            : { maybeSingle: mocks.perfil, single: mocks.rolDelPerfil },
      }),
    }),
  }),
}));
vi.mock('./google.ts', () => ({ generateGoogleAccessToken: () => Promise.resolve('de-google') }));

const ONG = 'a1000000-0000-0000-0000-000000000001';
const OTRA = 'b1000000-0000-0000-0000-000000000001';
const WEBP = 'RIFF\0\0\0\0WEBPVP8 ';

const llamar = (body: BodyInit, query = '') =>
  (mocks.handler as Handler)(
    new Request(`http://localhost/gcs-signed-url${query}`, {
      method: 'POST',
      headers: { Authorization: 'Bearer sesion' },
      body,
    }),
  );
const pedir = (contentType = 'image/webp', fileName = '../../mi foto.webp') =>
  llamar(JSON.stringify({ fileName, contentType }));
const ruta = (ong: string) =>
  `?objeto=${encodeURIComponent(`uploads/${ong}/1_${crypto.randomUUID()}_foto.webp`)}`;

describe('gcs-signed-url', () => {
  beforeAll(async () => {
    vi.stubGlobal('Deno', {
      env: { get: (k: string) => (k === 'SUPABASE_URL' ? 'https://base.test' : 'configurado') },
    });
    vi.stubGlobal('fetch', mocks.google);
    await import('./index.ts');
  });

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mocks.usuario.mockResolvedValue({ data: { user: { id: 'yo' } }, error: null });
    mocks.perfil.mockResolvedValue({
      data: { id: 'yo', ong_id: ONG, aprobado: true },
      error: null,
    });
    mocks.roles.mockResolvedValue({ data: [{ rol: 'secretario', ong_id: ONG }], error: null });
    mocks.google.mockImplementation(() => Promise.resolve(new Response('{}')));
  });

  it('uploads as the app does, and the credential of the bucket stays in the function', async () => {
    const res = await pedir();
    const datos = await res.json();
    expect(datos.objectPath).toMatch(
      new RegExp(`^uploads/${ONG}/\\d+_[0-9a-f-]{36}_[\\w-]+\\.webp$`),
    );
    expect(datos.gcpAccessToken).toBe('sesion');
    expect(JSON.stringify(datos)).not.toContain('de-google');

    const subida = await llamar(WEBP, new URL(datos.uploadUrl).search);
    expect(subida.status).toBe(200);
    const [url, init] = mocks.google.mock.calls[0];
    const params = new URL(url).searchParams;
    expect(params.get('name')).toBe(datos.objectPath);
    expect(params.get('ifGenerationMatch')).toBe('0');
    expect(init.headers['Content-Type']).toBe('image/webp');
  });

  it.each([
    ['no session', () => mocks.usuario.mockResolvedValue({ data: {}, error: {} }), 401],
    [
      'a profile that is not approved',
      () => mocks.perfil.mockResolvedValue({ data: { ong_id: ONG, aprobado: false }, error: null }),
      403,
    ],
    [
      'a role that only reads',
      () => mocks.roles.mockResolvedValue({ data: [{ rol: 'auditor', ong_id: ONG }], error: null }),
      403,
    ],
    [
      'a role held in another organization',
      () =>
        mocks.roles.mockResolvedValue({ data: [{ rol: 'tesorero', ong_id: OTRA }], error: null }),
      403,
    ],
  ])('refuses both steps with %s', async (_caso, preparar, status) => {
    preparar();
    expect((await pedir()).status).toBe(status);
    expect((await llamar(WEBP, ruta(ONG))).status).toBe(status);
    expect(mocks.google).not.toHaveBeenCalled();
  });

  it('reads the role from the profile where the base has no usuario_roles', async () => {
    mocks.roles.mockResolvedValue({ data: null, error: { code: 'PGRST205' } });
    mocks.rolDelPerfil.mockResolvedValue({ data: { rol: 'tesorero' }, error: null });
    expect((await pedir()).status).toBe(200);
  });

  it.each([
    ['the folder of another organization', WEBP, ruta(OTRA), 403],
    [
      'a path out of the folder',
      WEBP,
      `?objeto=${encodeURIComponent(`uploads/${ONG}/../x.webp`)}`,
      403,
    ],
    ['content that is not an image nor a PDF', '<html></html>', ruta(ONG), 400],
  ])('does not store %s', async (_caso, body, query, status) => {
    expect((await llamar(body, query)).status).toBe(status);
    expect(mocks.google).not.toHaveBeenCalled();
  });

  it('refuses other types of file', async () => {
    expect((await pedir('text/html', 'a.html')).status).toBe(400);
  });
});
