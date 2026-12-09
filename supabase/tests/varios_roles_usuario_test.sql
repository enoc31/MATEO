-- Varios Roles de sistema por Usuario (#88): only the Administrador of an
-- Iglesia writes them, a Usuario keeps at least one, and an ONG keeps one.
BEGIN;

SELECT plan(32);

INSERT INTO public.ongs (id, nombre, tipo_organizacion) VALUES
  ('a1000000-0000-0000-0000-000000000088', 'Iglesia A varios roles', 'ekklesia'),
  ('b1000000-0000-0000-0000-000000000088', 'Iglesia B varios roles', 'ekklesia'),
  ('c1000000-0000-0000-0000-000000000088', 'ONG C varios roles', 'ong');

-- a1 Administrador of A · a2 Tesorero of A · a3 Secretario of A · a5 legacy
-- administrador of A · b1 Administrador of B · c1 administrador of ONG C ·
-- c2 coordinador of ONG C
INSERT INTO auth.users (id, email) VALUES
  ('a1000000-0000-0000-0000-0000000000a1', 'varios-a1@example.test'),
  ('a1000000-0000-0000-0000-0000000000a2', 'varios-a2@example.test'),
  ('a1000000-0000-0000-0000-0000000000a3', 'varios-a3@example.test'),
  ('a1000000-0000-0000-0000-0000000000a5', 'varios-a5@example.test'),
  ('b1000000-0000-0000-0000-0000000000b1', 'varios-b1@example.test'),
  ('c1000000-0000-0000-0000-0000000000c1', 'varios-c1@example.test'),
  ('c1000000-0000-0000-0000-0000000000c2', 'varios-c2@example.test');

UPDATE public.usuarios_perfiles AS p
SET ong_id = v.ong_id, rol = v.rol::public.user_role, aprobado = true
FROM (VALUES
  ('a1000000-0000-0000-0000-0000000000a1'::uuid, 'a1000000-0000-0000-0000-000000000088'::uuid, 'admin_iglesia'),
  ('a1000000-0000-0000-0000-0000000000a2', 'a1000000-0000-0000-0000-000000000088', 'tesorero'),
  ('a1000000-0000-0000-0000-0000000000a3', 'a1000000-0000-0000-0000-000000000088', 'secretario'),
  ('a1000000-0000-0000-0000-0000000000a5', 'a1000000-0000-0000-0000-000000000088', 'administrador'),
  ('b1000000-0000-0000-0000-0000000000b1', 'b1000000-0000-0000-0000-000000000088', 'admin_iglesia'),
  ('c1000000-0000-0000-0000-0000000000c1', 'c1000000-0000-0000-0000-000000000088', 'administrador'),
  ('c1000000-0000-0000-0000-0000000000c2', 'c1000000-0000-0000-0000-000000000088', 'coordinador')
) AS v (id, ong_id, rol)
WHERE p.id = v.id;

-- Every change is checked as it happens, so each refusal shows up here.
SET CONSTRAINTS ALL IMMEDIATE;

CREATE TEMP VIEW roles_de AS
SELECT usuario_id, string_agg(rol::text, ',' ORDER BY rol) AS roles
FROM public.usuario_roles
GROUP BY usuario_id;
GRANT SELECT ON roles_de TO authenticated;

SET LOCAL ROLE authenticated;

-- ---------------------------------------------------------------------------
-- The Administrador of the Iglesia
-- ---------------------------------------------------------------------------
SELECT set_config('request.jwt.claim.sub', 'a1000000-0000-0000-0000-0000000000a1', true);

SELECT is(
  public.cambiar_roles_usuario(
    'a1000000-0000-0000-0000-0000000000a2', ARRAY['secretario', 'tesorero']::public.user_role[]
  ),
  ARRAY['tesorero', 'secretario']::public.user_role[],
  'The Administrador gives a Usuario a second role'
);
SELECT is(
  (SELECT string_agg(rol::text, ',' ORDER BY rol) FROM public.usuario_roles
   WHERE usuario_id = 'a1000000-0000-0000-0000-0000000000a2'),
  'tesorero,secretario',
  'The Administrador reads both roles in the role table'
);

SELECT is(
  public.cambiar_roles_usuario(
    'a1000000-0000-0000-0000-0000000000a2', ARRAY['secretario', 'pastor']::public.user_role[]
  ),
  ARRAY['pastor', 'secretario']::public.user_role[],
  'Removing the single role leaves exactly the roles chosen'
);
RESET ROLE;
SELECT is(
  (SELECT rol::text FROM public.usuarios_perfiles WHERE id = 'a1000000-0000-0000-0000-0000000000a2'),
  'pastor',
  'The single role moves to one of the roles the Usuario keeps'
);
SET LOCAL ROLE authenticated;

SELECT throws_ok(
  $$SELECT public.cambiar_roles_usuario('a1000000-0000-0000-0000-0000000000a2', ARRAY[]::public.user_role[])$$,
  '23514',
  'Un Usuario conserva siempre al menos un rol.',
  'A Usuario cannot be left without roles'
);
SELECT throws_ok(
  $$SELECT public.cambiar_roles_usuario('a1000000-0000-0000-0000-0000000000a2', ARRAY['director']::public.user_role[])$$,
  '22023',
  'Elige solo roles de la Iglesia.',
  'A role of an ONG is not given in an Iglesia'
);
SELECT throws_ok(
  $$SELECT public.cambiar_roles_usuario('a1000000-0000-0000-0000-0000000000a2', ARRAY['pastor', 'super_admin']::public.user_role[])$$,
  '22023',
  'Elige solo roles de la Iglesia.',
  'The Administrador of an Iglesia never gives the platform role'
);
SELECT throws_ok(
  $$SELECT public.cambiar_roles_usuario('a1000000-0000-0000-0000-0000000000a2', ARRAY['administrador']::public.user_role[])$$,
  '22023',
  'Elige solo roles de la Iglesia.',
  'The legacy administrador role is not given to someone who does not hold it'
);
SELECT throws_ok(
  $$INSERT INTO public.usuario_roles (usuario_id, rol, ong_id)
    VALUES ('a1000000-0000-0000-0000-0000000000a2', 'super_admin', 'a1000000-0000-0000-0000-000000000088')$$,
  '42501',
  NULL,
  'Not even a direct write gives the platform role'
);

SELECT is(
  public.cambiar_roles_usuario(
    'a1000000-0000-0000-0000-0000000000a5', ARRAY['administrador', 'tesorero']::public.user_role[]
  ),
  ARRAY['administrador', 'tesorero']::public.user_role[],
  'A legacy administrador role already held may be kept'
);
SELECT is(
  public.cambiar_roles_usuario(
    'a1000000-0000-0000-0000-0000000000a5', ARRAY['tesorero']::public.user_role[]
  ),
  ARRAY['tesorero']::public.user_role[],
  'A legacy administrador role may be removed'
);

SELECT throws_ok(
  $$DELETE FROM public.usuario_roles
    WHERE usuario_id = 'a1000000-0000-0000-0000-0000000000a2' AND rol = 'pastor'$$,
  '23514',
  'Un Usuario conserva siempre al menos un rol, y entre ellos su rol principal.',
  'A direct delete cannot take away the single role'
);

-- ---------------------------------------------------------------------------
-- The capabilities add up
-- ---------------------------------------------------------------------------
SELECT set_config('request.jwt.claim.sub', 'a1000000-0000-0000-0000-0000000000a2', true);
SELECT ok(
  public.has_role('pastor') AND public.has_role('secretario'),
  'The Usuario holds every role the Administrador gave'
);
DELETE FROM public.usuario_roles
WHERE usuario_id = 'a1000000-0000-0000-0000-0000000000a2' AND rol = 'secretario';
RESET ROLE;
SELECT is(
  (SELECT roles FROM roles_de WHERE usuario_id = 'a1000000-0000-0000-0000-0000000000a2'),
  'pastor,secretario',
  'A Usuario does not remove their own roles'
);
SET LOCAL ROLE authenticated;

-- ---------------------------------------------------------------------------
-- Nobody else writes roles
-- ---------------------------------------------------------------------------
SELECT set_config('request.jwt.claim.sub', 'a1000000-0000-0000-0000-0000000000a3', true);
SELECT throws_ok(
  $$SELECT public.cambiar_roles_usuario('a1000000-0000-0000-0000-0000000000a3', ARRAY['admin_iglesia', 'secretario']::public.user_role[])$$,
  '42501',
  'Solo el Administrador de la Iglesia cambia los roles de un Usuario.',
  'A Secretario cannot give themself a role'
);
SELECT throws_ok(
  $$INSERT INTO public.usuario_roles (usuario_id, rol, ong_id)
    VALUES ('a1000000-0000-0000-0000-0000000000a3', 'admin_iglesia', 'a1000000-0000-0000-0000-000000000088')$$,
  '42501',
  NULL,
  'RLS refuses a direct write from a Usuario who is not Administrador'
);
DELETE FROM public.usuario_roles WHERE usuario_id = 'a1000000-0000-0000-0000-0000000000a2';
RESET ROLE;
SELECT is(
  (SELECT roles FROM roles_de WHERE usuario_id = 'a1000000-0000-0000-0000-0000000000a2'),
  'pastor,secretario',
  'RLS lets a Usuario who is not Administrador delete no roles'
);
SET LOCAL ROLE authenticated;

SELECT set_config('request.jwt.claim.sub', 'b1000000-0000-0000-0000-0000000000b1', true);
SELECT throws_ok(
  $$SELECT public.cambiar_roles_usuario('a1000000-0000-0000-0000-0000000000a2', ARRAY['tesorero']::public.user_role[])$$,
  'P0002',
  'No encontramos ese Usuario en tu Iglesia.',
  'The Administrador of another Iglesia cannot change the roles'
);
SELECT throws_ok(
  $$INSERT INTO public.usuario_roles (usuario_id, rol, ong_id)
    VALUES ('a1000000-0000-0000-0000-0000000000a2', 'tesorero', 'a1000000-0000-0000-0000-000000000088')$$,
  '42501',
  NULL,
  'The Administrador of another Iglesia cannot write there directly'
);
DELETE FROM public.usuario_roles WHERE usuario_id = 'a1000000-0000-0000-0000-0000000000a2';
RESET ROLE;
SELECT is(
  (SELECT roles FROM roles_de WHERE usuario_id = 'a1000000-0000-0000-0000-0000000000a2'),
  'pastor,secretario',
  'The Administrador of another Iglesia deletes no roles there'
);

-- ---------------------------------------------------------------------------
-- An ONG keeps one role per Usuario
-- ---------------------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'c1000000-0000-0000-0000-0000000000c1', true);
SELECT throws_ok(
  $$SELECT public.cambiar_roles_usuario('c1000000-0000-0000-0000-0000000000c2', ARRAY['coordinador', 'director']::public.user_role[])$$,
  '23514',
  'En una ONG cada Usuario tiene un solo rol.',
  'An ONG does not give several roles'
);
SELECT throws_ok(
  $$INSERT INTO public.usuario_roles (usuario_id, rol, ong_id)
    VALUES ('c1000000-0000-0000-0000-0000000000c2', 'director', 'c1000000-0000-0000-0000-000000000088')$$,
  '42501',
  NULL,
  'RLS refuses a second role in an ONG'
);
RESET ROLE;

-- ---------------------------------------------------------------------------
-- Writing the single role
-- ---------------------------------------------------------------------------
SELECT set_config('request.jwt.claim.sub', 'a1000000-0000-0000-0000-0000000000a2', true);
UPDATE public.usuarios_perfiles SET rol = 'secretario' WHERE id = 'a1000000-0000-0000-0000-0000000000a2';
SELECT is(
  (SELECT roles FROM roles_de WHERE usuario_id = 'a1000000-0000-0000-0000-0000000000a2'),
  'pastor,secretario',
  'A Usuario switching their single role to one they hold keeps every role'
);

SELECT set_config('request.jwt.claim.sub', 'a1000000-0000-0000-0000-0000000000a1', true);
UPDATE public.usuarios_perfiles SET rol = rol WHERE id = 'a1000000-0000-0000-0000-0000000000a2';
SELECT is(
  (SELECT roles FROM roles_de WHERE usuario_id = 'a1000000-0000-0000-0000-0000000000a2'),
  'pastor,secretario',
  'Writing the same single role again takes nothing away'
);

UPDATE public.usuarios_perfiles SET rol = 'pastor' WHERE id = 'a1000000-0000-0000-0000-0000000000a2';
SELECT is(
  (SELECT roles FROM roles_de WHERE usuario_id = 'a1000000-0000-0000-0000-0000000000a2'),
  'pastor',
  'A single role written by someone else leaves exactly that role, even one already held'
);

UPDATE public.usuarios_perfiles SET rol = 'lider_ministerio' WHERE id = 'a1000000-0000-0000-0000-0000000000a2';
SELECT is(
  (SELECT roles FROM roles_de WHERE usuario_id = 'a1000000-0000-0000-0000-0000000000a2'),
  'lider_ministerio',
  'A new single role written by someone else replaces every role'
);

UPDATE public.usuarios_perfiles SET rol = 'director'
WHERE id = 'c1000000-0000-0000-0000-0000000000c2';
SELECT is(
  (SELECT roles FROM roles_de WHERE usuario_id = 'c1000000-0000-0000-0000-0000000000c2'),
  'director',
  'In an ONG the role table stays a mirror of the single role'
);

-- ---------------------------------------------------------------------------
-- The Administrador's own role
-- ---------------------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'a1000000-0000-0000-0000-0000000000a1', true);
SELECT throws_ok(
  $$SELECT public.cambiar_roles_usuario('a1000000-0000-0000-0000-0000000000a1', ARRAY['tesorero']::public.user_role[])$$,
  '42501',
  'No puedes quitarte el rol de Administrador: pídeselo a otro Administrador.',
  'An Administrador does not take away their own Administrador role'
);
SELECT is(
  public.cambiar_roles_usuario('a1000000-0000-0000-0000-0000000000a1', ARRAY['admin_iglesia', 'tesorero']::public.user_role[]),
  ARRAY['admin_iglesia', 'tesorero']::public.user_role[],
  'An Administrador adds a role to themself'
);
RESET ROLE;
UPDATE public.usuarios_perfiles SET rol = 'tesorero' WHERE id = 'a1000000-0000-0000-0000-0000000000a1';
SET LOCAL ROLE authenticated;
DELETE FROM public.usuario_roles WHERE usuario_id = 'a1000000-0000-0000-0000-0000000000a1' AND rol = 'admin_iglesia';
RESET ROLE;
SELECT is(
  (SELECT roles FROM roles_de WHERE usuario_id = 'a1000000-0000-0000-0000-0000000000a1'),
  'admin_iglesia,tesorero',
  'Not even a direct delete takes away their own Administrador role'
);

-- Administrador only through their second role: the capabilities add up.
SET LOCAL ROLE authenticated;
SELECT is(
  public.cambiar_roles_usuario('a1000000-0000-0000-0000-0000000000a3', ARRAY['secretario', 'pastor']::public.user_role[]),
  ARRAY['pastor', 'secretario']::public.user_role[],
  'An Administrador by a second role changes the roles of the Iglesia'
);
RESET ROLE;

SELECT is(
  ARRAY(
    SELECT r FROM unnest(enum_range(NULL::public.user_role)) AS r WHERE public.es_rol_de_iglesia(r)
  ),
  ARRAY['admin_iglesia', 'tesorero', 'pastor', 'lider_ministerio', 'auditor_iglesia', 'secretario']::public.user_role[],
  'An Iglesia gives the six Roles de sistema the app offers'
);

SELECT * FROM finish();
ROLLBACK;
