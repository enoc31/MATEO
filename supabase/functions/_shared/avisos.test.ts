import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

type Handler = (req: Request) => Promise<Response>;
type Fila = Record<string, unknown>;

const mocks = vi.hoisted(() => ({
  handlers: [] as unknown[],
  metadatos: {} as Record<string, unknown>,
  tablas: {} as Record<string, Record<string, unknown>[]>,
  resend: vi.fn(),
}));

vi.mock('https://deno.land/std@0.168.0/http/server.ts', () => ({
  serve: (handler: unknown) => mocks.handlers.push(handler),
}));
// The token is the id of the Usuario; the tables answer with their real filters.
vi.mock('https://esm.sh/@supabase/supabase-js@2', () => ({
  createClient: () => ({
    auth: {
      getUser: (token: string) =>
        Promise.resolve(
          token === 'anon'
            ? { data: {}, error: {} }
            : { data: { user: { id: token, app_metadata: mocks.metadatos } }, error: null },
        ),
      admin: {
        updateUserById: (_id: string, cambios: { app_metadata: Fila }) => {
          Object.assign(mocks.metadatos, cambios.app_metadata);
          return Promise.resolve({ error: null });
        },
      },
    },
    from(tabla: string) {
      let filas: Fila[] = mocks.tablas[tabla];
      const consulta = {
        select: () => consulta,
        eq: (col: string, valor: unknown) => {
          filas = filas.filter((f) => f[col] === valor);
          return consulta;
        },
        in: (col: string, valores: unknown[]) => {
          filas = filas.filter((f) => valores.includes(f[col]));
          return consulta;
        },
        limit: () => consulta,
        maybeSingle: () => Promise.resolve({ data: filas[0] ?? null, error: null }),
        then: (ok: (r: { data: Fila[]; error: null }) => unknown) =>
          ok({ data: filas, error: null }),
      };
      return consulta;
    },
  }),
}));

const persona = (
  id: string,
  ong_id: string | null,
  aprobado = true,
  created_at = '2026-01-01',
) => ({
  id,
  email: `${id}@base.test`,
  nombre_completo: id,
  ong_id,
  aprobado,
  created_at,
});
const AHORA = new Date().toISOString();

const FUNCIONES = ['approval', 'registration', 'expense-signature'] as const;
const llamar = (funcion: (typeof FUNCIONES)[number], token: string, body: Fila) =>
  (mocks.handlers[FUNCIONES.indexOf(funcion)] as Handler)(
    new Request('http://localhost/', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    }),
  );
const correos = () =>
  mocks.resend.mock.calls.map(
    ([, init]) => JSON.parse(init.body) as { to: string[]; html: string },
  );

describe('notices by email', () => {
  beforeAll(async () => {
    const env: Record<string, string> = { SENDER_EMAIL: 'avisos@mateo.test' };
    env.SUPABASE_SECRET_KEYS = '{}';
    vi.stubGlobal('Deno', { env: { get: (k: string) => env[k] ?? 'configurado' } });
    vi.stubGlobal('fetch', mocks.resend);
    await import('../notify-approval/index.ts');
    await import('../notify-registration/index.ts');
    await import('../notify-expense-signature/index.ts');
  });

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.resend.mockImplementation(() => Promise.resolve(new Response('{}')));
    mocks.metadatos = {};
    mocks.tablas = {
      ongs: [{ id: 'a', nombre: 'Iglesia <A>' }],
      usuarios_perfiles: [
        persona('admin', 'a'),
        persona('suspendido', 'a', false),
        persona('tesorera', 'a'),
        persona('pastor', 'a'),
        persona('nueva', 'a', false, AHORA),
        persona('admin-b', 'b'),
        persona('plataforma', null),
      ],
      usuario_roles: [
        { usuario_id: 'admin', rol: 'admin_iglesia', ong_id: 'a' },
        { usuario_id: 'suspendido', rol: 'admin_iglesia', ong_id: 'a' },
        { usuario_id: 'tesorera', rol: 'tesorero', ong_id: 'a' },
        { usuario_id: 'pastor', rol: 'pastor', ong_id: 'a' },
        { usuario_id: 'admin-b', rol: 'admin_iglesia', ong_id: 'b' },
        { usuario_id: 'plataforma', rol: 'super_admin', ong_id: null },
      ],
      ordenes_pago_ekklesia: [
        {
          id: 'op',
          ong_id: 'a',
          numero_op: 'OP-1',
          descripcion: 'Luz',
          monto_usd: 20,
          sin_segunda_firma: true,
        },
      ],
      politica_firmas_ekklesia: [{ ong_id: 'a', par_perfiles: 'admin_tesorero' }],
      firmas_gasto: [{ orden_pago_id: 'op', firmante_id: 'tesorera' }],
    };
  });

  it.each([
    ['approval', 'anon', { usuarioId: 'pastor' }, 401],
    ['approval', 'suspendido', { usuarioId: 'pastor' }, 403],
    ['approval', 'pastor', { usuarioId: 'tesorera' }, 403],
    ['approval', 'admin-b', { usuarioId: 'pastor' }, 404],
    ['approval', 'admin', { usuarioId: 'nueva' }, 404],
    ['registration', 'anon', {}, 401],
    ['registration', 'pastor', {}, 409],
    ['expense-signature', 'anon', { numeroOp: 'OP-1' }, 401],
    ['expense-signature', 'pastor', { numeroOp: 'OP-1' }, 403],
    ['expense-signature', 'admin-b', { numeroOp: 'OP-1' }, 404],
  ] as const)('%s called by %s with %o sends nothing: %i', async (funcion, quien, body, status) => {
    expect((await llamar(funcion, quien, body)).status).toBe(status);
    expect(mocks.resend).not.toHaveBeenCalled();
  });

  it.each([
    ['approval', 'admin', { usuarioId: 'pastor' }, ['pastor']],
    ['approval', 'plataforma', { email: 'pastor@base.test', nombre: 'Otro' }, ['pastor']],
    ['registration', 'nueva', { email: 'x@y.test', nombre: 'Otro' }, ['plataforma', 'admin']],
    ['expense-signature', 'tesorera', { numeroOp: 'OP-1', email: 'x@y.test' }, ['admin']],
  ] as const)('%s called by %s with %o reaches %j', async (funcion, quien, body, destinatarios) => {
    expect((await llamar(funcion, quien, body)).status).toBe(200);
    const [correo] = correos();
    expect(correo.to).toEqual(destinatarios.map((id) => `${id}@base.test`));
    expect(correo.html).not.toContain('Otro');
  });

  it('sends the notice of a registration once', async () => {
    expect((await llamar('registration', 'nueva', {})).status).toBe(200);
    expect((await llamar('registration', 'nueva', {})).status).toBe(409);
    expect(mocks.resend).toHaveBeenCalledTimes(1);
  });

  it('escapes what comes from the base', async () => {
    await llamar('registration', 'nueva', {});
    expect(correos()[0].html).toContain('Iglesia &lt;A&gt;');
  });
});
