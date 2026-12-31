-- The platform gives the roles that belong to the type of organization.
BEGIN;

SELECT plan(7);

INSERT INTO public.ongs (id, nombre, tipo_organizacion) VALUES
  ('a1000000-0000-0000-0000-000000000227', 'Iglesia A tipos', 'ekklesia'),
  ('b1000000-0000-0000-0000-000000000227', 'ONG B tipos', 'ong');

-- a2 Tesorero of A · a3 coordinador of A, from before this rule ·
-- b1 administrador of B · e1 super_admin
INSERT INTO auth.users (id, email) VALUES
  ('a1000000-0000-0000-0000-0000000227a2', 'tipo-a2@example.test'),
  ('a1000000-0000-0000-0000-0000000227a3', 'tipo-a3@example.test'),
  ('b1000000-0000-0000-0000-0000000227b1', 'tipo-b1@example.test'),
  ('e1000000-0000-0000-0000-0000000227e1', 'tipo-e1@example.test');

CREATE TEMP TABLE quien AS SELECT * FROM (VALUES
  ('a1000000-0000-0000-0000-0000000227a2', 'a1000000-0000-0000-0000-000000000227', 'tesorero'),
  ('a1000000-0000-0000-0000-0000000227a3', 'a1000000-0000-0000-0000-000000000227', 'coordinador'),
  ('b1000000-0000-0000-0000-0000000227b1', 'b1000000-0000-0000-0000-000000000227', 'administrador'),
  ('e1000000-0000-0000-0000-0000000227e1', NULL, 'super_admin')
) AS v (id, ong_id, rol);
UPDATE public.usuarios_perfiles p
SET ong_id = v.ong_id::uuid, aprobado = true
FROM quien v WHERE p.id = v.id::uuid;
UPDATE public.usuario_roles ur SET rol = v.rol::public.user_role
FROM quien v WHERE ur.usuario_id = v.id::uuid;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'e1000000-0000-0000-0000-0000000227e1', true);

SELECT throws_ok(
  format('SELECT public.fijar_acceso_usuario(%L, ARRAY[%L]::public.user_role[], %L)', v.usuario, v.rol, v.ong),
  '22023', NULL, v.caso
)
FROM (VALUES
  ('b1000000-0000-0000-0000-0000000227b1', 'admin_iglesia', NULL, 'No role of an Iglesia in an ONG'),
  ('a1000000-0000-0000-0000-0000000227a2', 'director', NULL, 'No role of an ONG in an Iglesia'),
  ('a1000000-0000-0000-0000-0000000227a2', 'tesorero', 'b1000000-0000-0000-0000-000000000227',
   'A Usuario does not take a role of an Iglesia to an ONG')
) AS v (usuario, rol, ong, caso);
SELECT lives_ok(
  format('SELECT public.fijar_acceso_usuario(%L, ARRAY[%L]::public.user_role[], %L)', v.usuario, v.rol, v.ong),
  v.caso
)
FROM (VALUES
  ('b1000000-0000-0000-0000-0000000227b1', 'super_admin', NULL, 'super_admin belongs to any organization'),
  ('a1000000-0000-0000-0000-0000000227a2', 'administrador', NULL, 'Administrador General also manages an Iglesia'),
  ('a1000000-0000-0000-0000-0000000227a2', 'auditor', 'b1000000-0000-0000-0000-000000000227',
   'A Usuario moves with a role of the new organization')
) AS v (usuario, rol, ong, caso);

SELECT lives_ok(
  $$SELECT public.fijar_acceso_usuario('a1000000-0000-0000-0000-0000000227a3', ARRAY['coordinador']::public.user_role[])$$,
  'A role the Usuario already holds in that organization is kept'
);

SELECT * FROM finish();
ROLLBACK;
