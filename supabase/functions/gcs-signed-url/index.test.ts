// The File of Node: its Request does not read the one of jsdom.
import { File } from 'node:buffer';
import { createClient } from '@supabase/supabase-js';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { uploadToGCS } from '../../../src/services/storage';

type Handler = (req: Request) => Promise<Response>;

const mocks = vi.hoisted(() => ({
  handler: undefined as unknown,
  usuario: vi.fn(),
  perfil: vi.fn(),
  roles: vi.fn(),
  rolDelPerfil: vi.fn(),
  google: vi.fn(),
  clave: vi.fn(),
}));

vi.mock('https://deno.land/std@0.168.0/http/server.ts', () => ({
  serve: (handler: unknown) => {
    mocks.handler = handler;
  },
}));
vi.mock('https://esm.sh/@supabase/supabase-js@2', () => ({
  createClient: (_url: string, clave: string) => (
    mocks.clave(clave),
    {
      auth: { getUser: mocks.usuario },
      from: (table: string) => ({
        select: () => ({
          eq: () =>
            table === 'usuario_roles'
              ? mocks.roles()
              : { maybeSingle: mocks.perfil, single: mocks.rolDelPerfil },
        }),
      }),
    }
  ),
}));
// What the app sends: its own client, without a session, and its own upload code.
vi.mock('../../../src/supabaseClient', () => ({
  get supabase() {
    return createClient('https://base.test', 'clave-publica', { auth: { persistSession: false } });
  },
}));
vi.mock('../../../src/utils/imageCompression', () => ({
  compressImage: (file: File) =>
    Promise.resolve(
      file.type.startsWith('image/')
        ? new File([WEBP], file.name.replace(/\.[^.]+$/, '.webp'), { type: 'image/webp' })
        : file,
    ),
}));
vi.mock('./google.ts', () => ({ generateGoogleAccessToken: () => Promise.resolve('de-google') }));

const ONG = 'a1000000-0000-0000-0000-000000000001';
const OTRA = 'b1000000-0000-0000-0000-000000000001';
const WEBP = 'RIFF\0\0\0\0WEBPVP8 ';

const llamar = (body: BodyInit, query = '', token = 'sesion') =>
  (mocks.handler as Handler)(
    new Request(`http://localhost/gcs-signed-url${query}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body,
      duplex: 'half',
    } as RequestInit),
  );
const pedir = (contentType = 'image/webp', fileName = '../../mi foto.webp') =>
  llamar(JSON.stringify({ fileName, contentType }));
const ruta = (ong: string) =>
  `?objeto=${encodeURIComponent(`uploads/${ong}/${crypto.randomUUID()}.webp`)}`;

describe('gcs-signed-url', () => {
  beforeAll(async () => {
    const env: Record<string, string> = {
      SUPABASE_URL: 'https://base.test',
      SUPABASE_ANON_KEY: 'clave-publica',
      SUPABASE_PUBLISHABLE_KEYS: '{"default":"sb_publishable_1"}',
      SUPABASE_SECRET_KEYS: '{"default":"sb_secret_1"}',
    };
    vi.stubGlobal('Deno', {
      env: { get: (k: string) => env[k] ?? 'configurado' },
    });
    vi.stubGlobal('fetch', (url: string, init: RequestInit) =>
      String(url).startsWith('https://base.test')
        ? (mocks.handler as Handler)(new Request(url, init))
        : mocks.google(url, init),
    );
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
    expect(datos.objectPath).toMatch(new RegExp(`^uploads/${ONG}/[0-9a-f-]{36}\\.webp$`));
    expect(mocks.clave).toHaveBeenCalledWith('sb_secret_1');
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
    [
      'the signature of /registro',
      new File(['x'], 'firma_12345678_1.png', { type: 'image/png' }),
      'webp',
    ],
    [
      'the comprobante of an aporte',
      new File(['%PDF-1.7'], 'pago ana.pdf', { type: 'application/pdf' }),
      'pdf',
    ],
  ])('stores %s without a session, as the app sends it', async (_caso, file, extension) => {
    const { url } = await uploadToGCS(file as unknown as Parameters<typeof uploadToGCS>[0]);
    expect(url).toMatch(
      new RegExp(
        `^https://storage.googleapis.com/configurado/uploads/publico/[0-9a-f-]{36}\\.${extension}$`,
      ),
    );
    const params = new URL(mocks.google.mock.calls[0][0]).searchParams;
    expect(url.endsWith(params.get('name') ?? '-')).toBe(true);
    expect(params.get('ifGenerationMatch')).toBe('0');
  });

  it('refuses both steps with a token that is neither a session nor the public key', async () => {
    mocks.usuario.mockResolvedValue({ data: {}, error: {} });
    expect((await pedir()).status).toBe(401);
    expect((await llamar(WEBP, ruta('publico'))).status).toBe(401);
    expect(mocks.google).not.toHaveBeenCalled();
  });

  it.each([
    [
      'a profile that is not approved',
      () => mocks.perfil.mockResolvedValue({ data: { ong_id: ONG, aprobado: false }, error: null }),
    ],
    [
      'a role that only reads',
      () => mocks.roles.mockResolvedValue({ data: [{ rol: 'donante', ong_id: ONG }], error: null }),
    ],
    [
      'a role held in another organization',
      () =>
        mocks.roles.mockResolvedValue({ data: [{ rol: 'tesorero', ong_id: OTRA }], error: null }),
    ],
  ])('only stores in the public folder with %s', async (_caso, preparar) => {
    preparar();
    expect((await (await pedir()).json()).objectPath).toMatch(/^uploads\/publico\//);
    expect((await llamar(WEBP, ruta(ONG))).status).toBe(403);
    expect(mocks.google).not.toHaveBeenCalled();
  });

  it.each([
    ['a session', 'sesion', ONG, 15],
    ['the public key', 'clave-publica', 'publico', 5],
  ])(
    'stops reading a body of undeclared size at the limit, with %s',
    async (_caso, token, carpeta, mb) => {
      let leidos = 0;
      const cuerpo = new ReadableStream({
        pull(c) {
          if (leidos++ === 40) c.close();
          else c.enqueue(new Uint8Array(1024 * 1024));
        },
      });
      expect((await llamar(cuerpo, ruta(carpeta), token)).status).toBe(413);
      expect(leidos).toBeLessThanOrEqual(mb + 3);
    },
  );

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

  it('stores as PNG the image of a browser that cannot write WebP', async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect((await llamar(png, ruta(ONG))).status).toBe(200);
    expect(mocks.google.mock.calls[0][1].headers['Content-Type']).toBe('image/png');
  });

  it('refuses other types of file', async () => {
    expect((await pedir('text/html', 'a.html')).status).toBe(400);
  });
});
