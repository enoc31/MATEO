import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const config = vi.hoisted(() => ({
  url: 'https://placeholder-url.supabase.co',
  anonKey: 'placeholder-anon-key',
  isSimulationMode: true,
}));
const supabase = vi.hoisted(() => ({
  rpc: vi.fn(),
  from: vi.fn(),
  functions: { invoke: vi.fn() },
}));
vi.mock('../supabaseConfig', () => ({ supabaseConfig: config }));
vi.mock('../supabaseClient', () => ({ supabase }));

import { requisitionsApi, type Invitation, type UserWithOng } from './api';
import { usuarioPersonaApi, type ActorAcceso } from './usuarioPersona';

const IGLESIA = 'iglesia-a';
const ADMIN: ActorAcceso = { id: 'u-admin', ong_id: IGLESIA, roles: ['admin_iglesia'] };
const SECRETARIO: ActorAcceso = { id: 'u-sec', ong_id: IGLESIA, roles: ['secretario'] };

const perfil = (p: Partial<UserWithOng> & Pick<UserWithOng, 'id'>): UserWithOng => ({
  email: `${p.id}@iglesia.org`,
  nombre_completo: p.id,
  rol: 'tesorero',
  roles: [p.rol ?? 'tesorero'],
  aprobado: true,
  ong_id: IGLESIA,
  created_at: '2026-01-01T00:00:00.000Z',
  persona_id: null,
  ...p,
});

function guardar(perfiles: UserWithOng[]) {
  localStorage.setItem(
    'cnbv_profiles',
    JSON.stringify(Object.fromEntries(perfiles.map((p) => [p.id, p]))),
  );
}

const leerPerfil = (id: string): UserWithOng =>
  JSON.parse(localStorage.getItem('cnbv_profiles') ?? '{}')[id];

describe('Usuario ↔ Persona in the simulation', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem(
      'cnbv_beneficiaries',
      JSON.stringify([
        { id: 'p-ana', ong_id: IGLESIA, email: 'ana@iglesia.org' },
        { id: 'p-beto', ong_id: IGLESIA },
        { id: 'p-carla', ong_id: IGLESIA },
        { id: 'p-otra', ong_id: 'iglesia-b' },
      ]),
    );
    guardar([
      perfil({ id: 'u-luis', nombre_completo: 'Luis', persona_id: 'p-beto', rol: 'pastor' }),
      perfil({ id: 'u-zoe', nombre_completo: 'Zoe' }),
      perfil({ id: 'u-ana', nombre_completo: 'Ana', email: 'ANA@iglesia.org ' }),
      perfil({ id: 'u-pendiente', nombre_completo: 'Pendiente', aprobado: false }),
      perfil({ id: 'u-fuera', nombre_completo: 'Fuera', ong_id: 'iglesia-b' }),
    ]);
  });

  it('finds the Usuario linked with a Persona, with its roles', async () => {
    expect(await usuarioPersonaApi.usuarioDe('p-beto')).toEqual({
      id: 'u-luis',
      nombre: 'Luis',
      email: 'u-luis@iglesia.org',
      roles: ['pastor'],
    });
    expect(await usuarioPersonaApi.usuarioDe('p-ana')).toBeNull();
  });

  it('suggests the approved Usuarios of the Iglesia without a Persona, same email first', async () => {
    const sugerencias = await usuarioPersonaApi.sugerencias(
      { id: 'p-ana', email: 'ana@iglesia.org' },
      IGLESIA,
    );
    expect(sugerencias.map((s) => [s.id, s.coincideEmail])).toEqual([
      ['u-ana', true],
      ['u-zoe', false],
    ]);
  });

  it('links a Usuario with a Persona, once on each side', async () => {
    await usuarioPersonaApi.vincular('u-zoe', 'p-ana', ADMIN);
    expect(leerPerfil('u-zoe').persona_id).toBe('p-ana');

    await expect(usuarioPersonaApi.vincular('u-ana', 'p-ana', ADMIN)).rejects.toThrow(
      'Esa Persona ya está vinculada con otro Usuario.',
    );
    await expect(usuarioPersonaApi.vincular('u-luis', 'p-carla', ADMIN)).rejects.toThrow(
      'Desvincúlalo primero',
    );
    await expect(usuarioPersonaApi.vincular('u-ana', 'p-otra', ADMIN)).rejects.toThrow(
      'No encontramos a esa Persona en tu Iglesia.',
    );
    await expect(usuarioPersonaApi.vincular('u-fuera', 'p-ana', ADMIN)).rejects.toThrow(
      'No encontramos a ese Usuario en tu Iglesia.',
    );
  });

  it('unlinks, and only the Administrador links or unlinks', async () => {
    await expect(usuarioPersonaApi.desvincular('p-beto', SECRETARIO)).rejects.toThrow(
      'Solo el Administrador',
    );
    await expect(usuarioPersonaApi.vincular('u-zoe', 'p-ana', SECRETARIO)).rejects.toThrow(
      'Solo el Administrador',
    );

    await usuarioPersonaApi.desvincular('p-beto', ADMIN);
    expect(leerPerfil('u-luis').persona_id).toBeNull();
  });

  it('gives access with an invitation that links the new Usuario on accepting', async () => {
    const dado = await usuarioPersonaApi.darAcceso(
      { id: 'p-ana', email: ' Ana@Iglesia.org' },
      'lider_ministerio',
      ADMIN,
    );

    expect(dado.invitacion).toMatchObject({
      email: 'ana@iglesia.org',
      rol: 'lider_ministerio',
      ong_id: IGLESIA,
      persona_id: 'p-ana',
      invitado_por: 'u-admin',
    });
    expect(dado.enlace).toContain(`/aceptar-invitacion?token=${dado.invitacion.token}`);
    expect(dado.avisoCorreo).toMatch(/Modo Demostración/);
    expect(await usuarioPersonaApi.invitacionPendiente('p-ana', IGLESIA)).toMatchObject({
      id: dado.invitacion.id,
    });

    await requisitionsApi.acceptInvitation({
      token: dado.invitacion.token,
      nombreCompleto: 'Ana Nueva',
      password: 'secreta',
    });

    expect(await usuarioPersonaApi.usuarioDe('p-ana')).toMatchObject({
      nombre: 'Ana Nueva',
      roles: ['lider_ministerio'],
    });
  });

  it('does not invite without a valid email or with a role outside the Iglesia', async () => {
    await expect(
      usuarioPersonaApi.darAcceso({ id: 'p-beto', email: null }, 'tesorero', ADMIN),
    ).rejects.toThrow('Agrega el email de la Persona');
    await expect(
      usuarioPersonaApi.darAcceso({ id: 'p-beto', email: 'sin-arroba' }, 'tesorero', ADMIN),
    ).rejects.toThrow('no es válido');
    await expect(
      usuarioPersonaApi.darAcceso({ id: 'p-beto', email: 'b@iglesia.org' }, 'super_admin', ADMIN),
    ).rejects.toThrow('Rol de sistema de la Iglesia');
    await expect(
      usuarioPersonaApi.darAcceso({ id: 'p-beto', email: 'b@iglesia.org' }, 'tesorero', SECRETARIO),
    ).rejects.toThrow('Solo el Administrador');
  });
});

describe('Usuario ↔ Persona with Supabase', () => {
  beforeEach(() => {
    config.isSimulationMode = false;
  });
  afterEach(() => {
    config.isSimulationMode = true;
    vi.restoreAllMocks();
    supabase.rpc.mockReset();
    supabase.from.mockReset();
    supabase.functions.invoke.mockReset();
  });

  it('shows every Rol de sistema of the linked Usuario', async () => {
    supabase.from.mockImplementation((tabla: string) =>
      tabla === 'usuarios_perfiles'
        ? {
            select: () => ({
              eq: () => ({
                maybeSingle: () =>
                  Promise.resolve({
                    data: { id: 'u-1', nombre_completo: 'Luis', email: 'l@i.org', rol: 'pastor' },
                    error: null,
                  }),
              }),
            }),
          }
        : {
            select: () => ({
              eq: () =>
                Promise.resolve({
                  data: [{ rol: 'pastor' }, { rol: 'tesorero' }],
                  error: null,
                }),
            }),
          },
    );

    const usuario = await usuarioPersonaApi.usuarioDe('p-1');

    expect(usuario?.roles).toEqual(['pastor', 'tesorero']);
  });

  it('links through the command and explains a refusal of the database', async () => {
    supabase.rpc.mockResolvedValueOnce({ error: null });
    await usuarioPersonaApi.vincular('u-1', 'p-1', ADMIN);
    expect(supabase.rpc).toHaveBeenCalledWith('vincular_usuario_persona', {
      p_usuario_id: 'u-1',
      p_persona_id: 'p-1',
    });

    const failure = { code: '23505', message: 'Esa Persona ya está vinculada con otro Usuario.' };
    supabase.rpc.mockResolvedValueOnce({ error: failure });
    await expect(usuarioPersonaApi.vincular('u-2', 'p-1', ADMIN)).rejects.toMatchObject({
      message: 'Esa Persona ya está vinculada con otro Usuario.',
      cause: failure,
    });
  });

  it('sends the invitation email by its id, and says when it did not go out', async () => {
    const invitacion = { id: 'inv-1', token: 'tok', email: 'a@i.org' } as Invitation;
    const crear = vi.spyOn(requisitionsApi, 'createInvitation').mockResolvedValue(invitacion);
    supabase.functions.invoke.mockResolvedValueOnce({ data: { id: 'email-1' }, error: null });

    const enviado = await usuarioPersonaApi.darAcceso(
      { id: 'p-1', email: 'a@i.org' },
      'pastor',
      ADMIN,
    );

    expect(crear).toHaveBeenCalledWith(expect.objectContaining({ persona_id: 'p-1' }));
    expect(supabase.functions.invoke).toHaveBeenCalledWith('notify-invitation', {
      body: { invitationId: 'inv-1' },
    });
    expect(enviado.avisoCorreo).toBeNull();

    supabase.functions.invoke.mockResolvedValueOnce({ data: null, error: new Error('down') });
    const sinCorreo = await usuarioPersonaApi.darAcceso(
      { id: 'p-1', email: 'a@i.org' },
      'pastor',
      ADMIN,
    );
    expect(sinCorreo.avisoCorreo).toMatch(/el correo no salió/);

    supabase.functions.invoke.mockRejectedValueOnce(new Error('no answer'));
    const sinRespuesta = await usuarioPersonaApi.darAcceso(
      { id: 'p-1', email: 'a@i.org' },
      'pastor',
      ADMIN,
    );
    expect(sinRespuesta.avisoCorreo).toMatch(/el correo no salió/);

    supabase.functions.invoke.mockResolvedValueOnce({
      data: { sandboxRedirected: true },
      error: null,
    });
    const dePrueba = await usuarioPersonaApi.darAcceso(
      { id: 'p-1', email: 'a@i.org' },
      'pastor',
      ADMIN,
    );
    expect(dePrueba.avisoCorreo).toMatch(/modo de prueba y no se lo envió a a@i.org/);
  });
});
