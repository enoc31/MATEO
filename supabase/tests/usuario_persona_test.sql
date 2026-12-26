-- Usuario ↔ Persona (#101): an optional link, unique on both sides, inside one
-- Iglesia; only the Administrador links, unlinks and gives access.
BEGIN;

SELECT plan(26);

INSERT INTO public.ongs (id, nombre, tipo_organizacion) VALUES
  ('a1000000-0000-0000-0000-000000000101', 'Iglesia A vínculo', 'ekklesia'),
  ('b1000000-0000-0000-0000-000000000101', 'Iglesia B vínculo', 'ekklesia');

INSERT INTO public.beneficiarios (id, nombre, apellido, ong_id, email) VALUES
  ('p101-a1', 'Ana', 'Uno', 'a1000000-0000-0000-0000-000000000101', 'ana@example.test'),
  ('p101-a2', 'Beto', 'Dos', 'a1000000-0000-0000-0000-000000000101', NULL),
  ('p101-a3', 'Carla', 'Tres', 'a1000000-0000-0000-0000-000000000101', 'carla@example.test'),
  ('p101-a4', 'Dario', 'Cuatro', 'a1000000-0000-0000-0000-000000000101', NULL),
  ('p101-b1', 'Elena', 'DeB', 'b1000000-0000-0000-0000-000000000101', NULL);

-- a2 Administrador A · a3 Secretario A · a4 Pastor A · a6, a7 Tesoreros A
-- b2 Administrador B · b3 Tesorero B
INSERT INTO auth.users (id, email) VALUES
  ('a2000000-0000-0000-0000-000000000101', 'vinculo-a-admin@example.test'),
  ('a3000000-0000-0000-0000-000000000101', 'vinculo-a-secretario@example.test'),
  ('a4000000-0000-0000-0000-000000000101', 'vinculo-a-pastor@example.test'),
  ('a6000000-0000-0000-0000-000000000101', 'vinculo-a-6@example.test'),
  ('a7000000-0000-0000-0000-000000000101', 'vinculo-a-7@example.test'),
  ('b2000000-0000-0000-0000-000000000101', 'vinculo-b-admin@example.test'),
  ('b3000000-0000-0000-0000-000000000101', 'vinculo-b-3@example.test');

CREATE TEMP TABLE quien AS SELECT * FROM (VALUES
  ('a2000000-0000-0000-0000-000000000101'::uuid, 'a1000000-0000-0000-0000-000000000101'::uuid, 'admin_iglesia'),
  ('a3000000-0000-0000-0000-000000000101', 'a1000000-0000-0000-0000-000000000101', 'secretario'),
  ('a4000000-0000-0000-0000-000000000101', 'a1000000-0000-0000-0000-000000000101', 'pastor'),
  ('a6000000-0000-0000-0000-000000000101', 'a1000000-0000-0000-0000-000000000101', 'tesorero'),
  ('a7000000-0000-0000-0000-000000000101', 'a1000000-0000-0000-0000-000000000101', 'tesorero'),
  ('b2000000-0000-0000-0000-000000000101', 'b1000000-0000-0000-0000-000000000101', 'admin_iglesia'),
  ('b3000000-0000-0000-0000-000000000101', 'b1000000-0000-0000-0000-000000000101', 'tesorero')
) AS v (id, ong_id, rol);
UPDATE public.usuarios_perfiles p
SET ong_id = v.ong_id, aprobado = true
FROM quien v WHERE p.id = v.id;
UPDATE public.usuario_roles ur SET rol = v.rol::public.user_role
FROM quien v WHERE ur.usuario_id = v.id;

-- ── The database itself ──────────────────────────────────────────────────
SELECT throws_ok(
  $$UPDATE public.usuarios_perfiles SET persona_id = 'p101-b1'
    WHERE id = 'a7000000-0000-0000-0000-000000000101'$$,
  '23503',
  NULL,
  'The database refuses a link between a Usuario and a Persona of different Iglesias'
);

UPDATE public.usuarios_perfiles SET persona_id = 'p101-a4'
WHERE id = 'a7000000-0000-0000-0000-000000000101';

SELECT throws_ok(
  $$UPDATE public.usuarios_perfiles SET persona_id = 'p101-a4'
    WHERE id = 'a6000000-0000-0000-0000-000000000101'$$,
  '23505',
  NULL,
  'The database refuses two Usuarios for the same Persona'
);

SELECT throws_ok(
  $$INSERT INTO public.invitaciones (ong_id, email, rol, token, persona_id)
    VALUES ('a1000000-0000-0000-0000-000000000101', 'x@example.test', 'tesorero',
            'tok-101-otra-iglesia-000000', 'p101-b1')$$,
  '23503',
  NULL,
  'An invitation cannot be for a Persona of another Iglesia'
);

UPDATE public.usuarios_perfiles SET persona_id = NULL
WHERE id = 'a7000000-0000-0000-0000-000000000101';

-- ── The Administrador ────────────────────────────────────────────────────
SELECT set_config('request.jwt.claim.sub', 'a2000000-0000-0000-0000-000000000101', true);
SET LOCAL ROLE authenticated;

SELECT lives_ok(
  $$SELECT public.vincular_usuario_persona('a6000000-0000-0000-0000-000000000101', 'p101-a1')$$,
  'The Administrador links a Usuario with a Persona of the Iglesia'
);

SELECT is(
  (SELECT persona_id FROM public.usuarios_perfiles WHERE id = 'a6000000-0000-0000-0000-000000000101'),
  'p101-a1',
  'The Usuario is linked with that Persona'
);

SELECT throws_ok(
  $$SELECT public.vincular_usuario_persona('a7000000-0000-0000-0000-000000000101', 'p101-a1')$$,
  '23505',
  'Esa Persona ya está vinculada con otro Usuario.',
  'A Persona already linked is not linked again'
);

SELECT throws_ok(
  $$SELECT public.vincular_usuario_persona('a6000000-0000-0000-0000-000000000101', 'p101-a2')$$,
  '23505',
  'Ese Usuario ya está vinculado con otra Persona. Desvincúlalo primero.',
  'A Usuario already linked is not linked with a second Persona'
);

SELECT throws_ok(
  $$SELECT public.vincular_usuario_persona('a7000000-0000-0000-0000-000000000101', 'p101-b1')$$,
  'P0002',
  NULL,
  'The Administrador cannot link a Persona of another Iglesia'
);

SELECT throws_ok(
  $$SELECT public.vincular_usuario_persona('b3000000-0000-0000-0000-000000000101', 'p101-a2')$$,
  'P0002',
  NULL,
  'The Administrador cannot link a Usuario of another Iglesia'
);

SELECT lives_ok(
  $$INSERT INTO public.invitaciones (ong_id, email, rol, token, persona_id)
    VALUES ('a1000000-0000-0000-0000-000000000101', 'carla@example.test', 'pastor',
            'tok-101-dar-acceso-0000000', 'p101-a3')$$,
  'The Administrador gives access to a Persona with an invitation'
);

SELECT throws_ok(
  $$SELECT public.vincular_persona_de_invitacion(
      (SELECT id FROM public.invitaciones WHERE token = 'tok-101-dar-acceso-0000000'),
      'a7000000-0000-0000-0000-000000000101')$$,
  '42501',
  NULL,
  'Only the acceptance of the invitation links through it, not the app'
);

-- ── Other roles ──────────────────────────────────────────────────────────
SELECT set_config('request.jwt.claim.sub', 'a3000000-0000-0000-0000-000000000101', true);

SELECT throws_ok(
  $$SELECT public.vincular_usuario_persona('a7000000-0000-0000-0000-000000000101', 'p101-a2')$$,
  '42501',
  NULL,
  'The Secretario does not link'
);

SELECT throws_ok(
  $$INSERT INTO public.invitaciones (ong_id, email, rol, token, persona_id)
    VALUES ('a1000000-0000-0000-0000-000000000101', 'beto@example.test', 'tesorero',
            'tok-101-secretario-0000000', 'p101-a2')$$,
  '42501',
  NULL,
  'The Secretario does not give access'
);

SELECT set_config('request.jwt.claim.sub', 'a4000000-0000-0000-0000-000000000101', true);

SELECT throws_ok(
  $$SELECT public.desvincular_usuario_persona('p101-a1')$$,
  '42501',
  NULL,
  'The Pastor does not unlink'
);

SELECT set_config('request.jwt.claim.sub', 'a7000000-0000-0000-0000-000000000101', true);

SELECT throws_ok(
  $$UPDATE public.usuarios_perfiles SET persona_id = 'p101-a2'
    WHERE id = 'a7000000-0000-0000-0000-000000000101'$$,
  '42501',
  NULL,
  'A Usuario cannot link themselves by editing their own Usuario'
);

SELECT lives_ok(
  $$UPDATE public.usuarios_perfiles SET nombre_completo = 'Tesorero Siete'
    WHERE id = 'a7000000-0000-0000-0000-000000000101'$$,
  'A Usuario still edits the rest of their own data'
);

SELECT set_config('request.jwt.claim.sub', 'b2000000-0000-0000-0000-000000000101', true);

SELECT public.desvincular_usuario_persona('p101-a1');

SELECT set_config('request.jwt.claim.sub', 'a2000000-0000-0000-0000-000000000101', true);

SELECT is(
  (SELECT persona_id FROM public.usuarios_perfiles WHERE id = 'a6000000-0000-0000-0000-000000000101'),
  'p101-a1',
  'The Administrador of another Iglesia cannot unlink it'
);

SELECT public.desvincular_usuario_persona('p101-a1');

SELECT is(
  (SELECT persona_id FROM public.usuarios_perfiles WHERE id = 'a6000000-0000-0000-0000-000000000101'),
  NULL,
  'The Administrador unlinks it'
);

RESET ROLE;

-- ── Accepting an invitation from «Dar acceso» ────────────────────────────
-- What accept-invitation does: mark it accepted, create the Usuario (its
-- row comes from handle_new_user), write its data, then link.
UPDATE public.invitaciones SET estado = 'aceptada' WHERE token = 'tok-101-dar-acceso-0000000';
INSERT INTO auth.users (id, email) VALUES
  ('a8000000-0000-0000-0000-000000000101', 'carla@example.test'),
  ('a9000000-0000-0000-0000-000000000101', 'otra@example.test');
UPDATE public.usuarios_perfiles
SET ong_id = 'a1000000-0000-0000-0000-000000000101', aprobado = true
WHERE id IN ('a8000000-0000-0000-0000-000000000101', 'a9000000-0000-0000-0000-000000000101');
UPDATE public.usuario_roles SET rol = 'pastor'
WHERE usuario_id IN ('a8000000-0000-0000-0000-000000000101', 'a9000000-0000-0000-0000-000000000101');

SET LOCAL ROLE service_role;

SELECT is(
  public.vincular_persona_de_invitacion(
    (SELECT id FROM public.invitaciones WHERE token = 'tok-101-dar-acceso-0000000'),
    'a8000000-0000-0000-0000-000000000101'),
  true,
  'Accepting an invitation from «Dar acceso» links the new Usuario'
);

SELECT is(
  public.vincular_persona_de_invitacion(
    (SELECT id FROM public.invitaciones WHERE token = 'tok-101-dar-acceso-0000000'),
    'a9000000-0000-0000-0000-000000000101'),
  false,
  'The same invitation never links a second Usuario'
);

RESET ROLE;

SELECT results_eq(
  $$SELECT id::text FROM public.usuarios_perfiles WHERE persona_id = 'p101-a3'$$,
  $$VALUES ('a8000000-0000-0000-0000-000000000101')$$,
  'The Persona is linked with the Usuario who accepted'
);

-- ── The link follows the Usuario and the Persona ─────────────────────────
UPDATE public.usuarios_perfiles SET persona_id = 'p101-a1'
WHERE id = 'a6000000-0000-0000-0000-000000000101';
UPDATE public.usuarios_perfiles SET ong_id = 'b1000000-0000-0000-0000-000000000101'
WHERE id = 'a6000000-0000-0000-0000-000000000101';

SELECT is(
  (SELECT persona_id FROM public.usuarios_perfiles WHERE id = 'a6000000-0000-0000-0000-000000000101'),
  NULL,
  'A Usuario who moves to another Iglesia leaves its Persona behind'
);

SELECT set_config('request.jwt.claim.sub', 'a7000000-0000-0000-0000-000000000101', true);
SET LOCAL ROLE authenticated;
DELETE FROM public.fichas_limitadas WHERE id = 'p101-a3';
RESET ROLE;

SELECT is(
  (SELECT persona_id FROM public.usuarios_perfiles WHERE id = 'a8000000-0000-0000-0000-000000000101'),
  NULL,
  'Deleting a Persona keeps its Usuario, without a link'
);

-- An Administrador whose admin role is an additional Rol de sistema also invites.
INSERT INTO public.usuario_roles (usuario_id, rol, ong_id)
VALUES ('a7000000-0000-0000-0000-000000000101', 'admin_iglesia', 'a1000000-0000-0000-0000-000000000101');

SELECT set_config('request.jwt.claim.sub', 'a7000000-0000-0000-0000-000000000101', true);
SET LOCAL ROLE authenticated;
SELECT lives_ok(
  $$INSERT INTO public.invitaciones (ong_id, email, rol, token, persona_id)
    VALUES ('a1000000-0000-0000-0000-000000000101', 'roles@example.test', 'tesorero',
            'tok-101-rol-adicional-000000', 'p101-a2')$$,
  'An Administrador by an additional Rol de sistema creates an invitation'
);

SELECT set_config('request.jwt.claim.sub', 'a9000000-0000-0000-0000-000000000101', true);
SELECT throws_ok(
  $$INSERT INTO public.invitaciones (ong_id, email, rol, token, persona_id)
    VALUES ('a1000000-0000-0000-0000-000000000101', 'pastor@example.test', 'tesorero',
            'tok-101-pastor-000000000000', 'p101-a2')$$,
  '42501',
  NULL,
  'A Pastor cannot create an invitation'
);
RESET ROLE;

-- Even if the trigger that drops the link were off, the CHECK holds.
ALTER TABLE public.usuarios_perfiles DISABLE TRIGGER trg_soltar_persona;

SELECT throws_ok(
  $$UPDATE public.usuarios_perfiles SET ong_id = NULL, persona_id = 'p101-a2'
    WHERE id = 'a7000000-0000-0000-0000-000000000101'$$,
  '23514',
  NULL,
  'A Usuario without an Iglesia cannot be linked'
);

SELECT * FROM finish();
ROLLBACK;
