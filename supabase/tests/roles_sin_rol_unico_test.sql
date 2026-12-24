-- Retirar el rol único (#89): usuario_roles is the source of every role check
-- and every role change; the single role only follows it.
BEGIN;

SELECT plan(32);

INSERT INTO public.ongs (id, nombre, tipo_organizacion) VALUES
  ('a1000000-0000-0000-0000-000000000089', 'Iglesia A sin rol único', 'ekklesia'),
  ('b1000000-0000-0000-0000-000000000089', 'Iglesia B sin rol único', 'ekklesia'),
  ('c1000000-0000-0000-0000-000000000089', 'ONG C sin rol único', 'ong'),
  ('d1000000-0000-0000-0000-000000000089', 'ONG D sin rol único', 'ong');

-- a1 Administrador of A · a2 Tesorero of A · a3 Pastor of A and super_admin ·
-- c1 administrador of C · c2 coordinador of C · c3 auditor of C ·
-- c4 super_admin in C · d1 administrador of D · e1 super_admin
INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
  ('a1000000-0000-0000-0000-0000000089a1', 'sin-a1@example.test', '{}'),
  ('a1000000-0000-0000-0000-0000000089a2', 'sin-a2@example.test', '{}'),
  ('a1000000-0000-0000-0000-0000000089a3', 'sin-a3@example.test', '{}'),
  ('c1000000-0000-0000-0000-0000000089c1', 'sin-c1@example.test', '{}'),
  ('c1000000-0000-0000-0000-0000000089c2', 'sin-c2@example.test',
   '{"rol": "administrador"}'),
  ('c1000000-0000-0000-0000-0000000089c3', 'sin-c3@example.test', '{}'),
  ('c1000000-0000-0000-0000-0000000089c4', 'sin-c4@example.test', '{}'),
  ('d1000000-0000-0000-0000-0000000089d1', 'sin-d1@example.test', '{}'),
  ('e1000000-0000-0000-0000-0000000089e1', 'sin-e1@example.test', '{}');

CREATE TEMP VIEW acceso_de AS
SELECT p.id, p.ong_id, p.rol::text AS rol_unico,
  (SELECT string_agg(ur.rol::text, ',' ORDER BY ur.rol) FROM public.usuario_roles ur
   WHERE ur.usuario_id = p.id AND ur.ong_id IS NOT DISTINCT FROM p.ong_id) AS roles
FROM public.usuarios_perfiles p;

SELECT results_eq(
  $$SELECT roles FROM acceso_de WHERE id = 'c1000000-0000-0000-0000-0000000089c2'$$,
  $$VALUES ('coordinador')$$,
  'Whoever signs up starts as coordinador, whatever role their metadata asks for'
);

UPDATE public.usuarios_perfiles SET aprobado = true WHERE email LIKE 'sin-%@example.test';
UPDATE public.usuarios_perfiles SET ong_id = 'c1000000-0000-0000-0000-000000000089'
WHERE id = 'c1000000-0000-0000-0000-0000000089c2';

-- Every change is checked as it happens, so each refusal shows up here.
SET CONSTRAINTS ALL IMMEDIATE;

-- ---------------------------------------------------------------------------
-- The edge functions: the service role
-- ---------------------------------------------------------------------------
SET LOCAL ROLE service_role;
SELECT set_config('request.jwt.claims', '{"role": "service_role"}', true);
SELECT lives_ok(
  format(
    'SELECT public.fijar_acceso_usuario(%L, ARRAY[%L]::public.user_role[], %L)', v.id, v.rol, v.ong_id
  ),
  'The service role gives the first access: ' || v.rol
)
FROM (VALUES
  ('a1000000-0000-0000-0000-0000000089a1', 'admin_iglesia', 'a1000000-0000-0000-0000-000000000089'),
  ('a1000000-0000-0000-0000-0000000089a2', 'tesorero', 'a1000000-0000-0000-0000-000000000089'),
  ('c1000000-0000-0000-0000-0000000089c1', 'administrador', 'c1000000-0000-0000-0000-000000000089'),
  ('c1000000-0000-0000-0000-0000000089c3', 'auditor', 'c1000000-0000-0000-0000-000000000089'),
  ('c1000000-0000-0000-0000-0000000089c4', 'super_admin', 'c1000000-0000-0000-0000-000000000089'),
  ('d1000000-0000-0000-0000-0000000089d1', 'administrador', 'd1000000-0000-0000-0000-000000000089'),
  ('e1000000-0000-0000-0000-0000000089e1', 'super_admin', NULL)
) AS v (id, rol, ong_id);
SELECT is(
  public.fijar_acceso_usuario(
    'a1000000-0000-0000-0000-0000000089a3',
    ARRAY['pastor', 'super_admin']::public.user_role[],
    'a1000000-0000-0000-0000-000000000089'
  ),
  ARRAY['super_admin', 'pastor']::public.user_role[],
  'Several roles are given at once in an Iglesia'
);
RESET ROLE;
SELECT results_eq(
  $$SELECT ong_id, rol_unico, roles FROM acceso_de WHERE id = 'a1000000-0000-0000-0000-0000000089a2'$$,
  $$VALUES ('a1000000-0000-0000-0000-000000000089'::uuid, 'tesorero', 'tesorero')$$,
  'The initial role is replaced, in the right tenant, and the single role follows'
);

-- The rest runs as the app, with a Usuario's own token.
SELECT set_config('request.jwt.claims', '', true);
SELECT set_config('request.jwt.claim.sub', 'a1000000-0000-0000-0000-0000000089a3', true);
UPDATE public.usuarios_perfiles SET rol = 'pastor' WHERE id = auth.uid();

-- ---------------------------------------------------------------------------
-- The platform administrator is whoever holds the role in the table
-- ---------------------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'a1000000-0000-0000-0000-0000000089a3', true);
SELECT ok(public.is_super_admin(), 'super_admin counts even when the single role is another one');

SELECT set_config('request.jwt.claim.sub', 'a1000000-0000-0000-0000-0000000089a1', true);
SELECT ok(NOT public.is_super_admin(), 'An Administrador is not the platform administrator');
SELECT throws_ok(
  $$UPDATE public.usuarios_perfiles SET rol = 'tesorero' WHERE id = 'a1000000-0000-0000-0000-0000000089a3'$$,
  '42501',
  'Solo un super admin puede otorgar o quitar el rol de super admin.',
  'Writing the single role does not take super_admin away from someone who holds it beside another'
);

-- ---------------------------------------------------------------------------
-- The Administrador of an ONG: exactly one role
-- ---------------------------------------------------------------------------
SELECT set_config('request.jwt.claim.sub', 'c1000000-0000-0000-0000-0000000089c1', true);
SELECT is(
  public.cambiar_rol_usuario_ong('c1000000-0000-0000-0000-0000000089c2', 'director'),
  ARRAY['director']::public.user_role[],
  'The Administrador of an ONG changes the role of a Usuario'
);
RESET ROLE;
SELECT results_eq(
  $$SELECT rol_unico, roles FROM acceso_de WHERE id = 'c1000000-0000-0000-0000-0000000089c2'$$,
  $$VALUES ('director', 'director')$$,
  'The Usuario is left with exactly that role'
);

SET LOCAL ROLE authenticated;
SELECT throws_ok(
  format('SELECT public.cambiar_rol_usuario_ong(%L, %L)', v.usuario, v.rol),
  v.codigo,
  NULL,
  v.caso
)
FROM (VALUES
  ('c1000000-0000-0000-0000-0000000089c2', 'super_admin', '22023', 'An ONG never gives the platform role'),
  ('c1000000-0000-0000-0000-0000000089c2', 'tesorero', '22023', 'An ONG does not give a role of an Iglesia'),
  ('c1000000-0000-0000-0000-0000000089c4', 'auditor', '42501', 'An ONG does not take super_admin away'),
  ('d1000000-0000-0000-0000-0000000089d1', 'auditor', 'P0002', 'An ONG does not reach a Usuario of another one')
) AS v (usuario, rol, codigo, caso);

SELECT throws_ok(
  $$SELECT public.fijar_acceso_usuario('c1000000-0000-0000-0000-0000000089c1', ARRAY['super_admin']::public.user_role[])$$,
  '42501',
  NULL,
  'The Administrador of an ONG cannot use the command of the platform'
);

SELECT set_config('request.jwt.claim.sub', 'c1000000-0000-0000-0000-0000000089c3', true);
SELECT throws_ok(
  $$SELECT public.cambiar_rol_usuario_ong('c1000000-0000-0000-0000-0000000089c3', 'administrador')$$,
  '42501',
  NULL,
  'A Usuario who is not Administrador cannot give themself a role'
);

SELECT set_config('request.jwt.claim.sub', 'a1000000-0000-0000-0000-0000000089a1', true);
SELECT throws_ok(
  $$SELECT public.cambiar_rol_usuario_ong('a1000000-0000-0000-0000-0000000089a2', 'auditor')$$,
  '23514',
  NULL,
  'The command of an ONG does not apply in an Iglesia'
);

-- ---------------------------------------------------------------------------
-- The platform panel: roles and tenant
-- ---------------------------------------------------------------------------
SELECT set_config('request.jwt.claim.sub', 'e1000000-0000-0000-0000-0000000089e1', true);
SELECT ok(
  EXISTS (SELECT 1 FROM public.usuario_roles WHERE ong_id = 'a1000000-0000-0000-0000-000000000089')
  AND EXISTS (SELECT 1 FROM public.usuario_roles WHERE ong_id = 'c1000000-0000-0000-0000-000000000089'),
  'The super admin reads the roles of every tenant'
);
SELECT is(
  public.fijar_acceso_usuario(
    'a1000000-0000-0000-0000-0000000089a2', ARRAY['secretario', 'tesorero']::public.user_role[]
  ),
  ARRAY['tesorero', 'secretario']::public.user_role[],
  'The super admin changes the roles without naming a tenant'
);
UPDATE public.usuarios_perfiles SET ong_id = 'b1000000-0000-0000-0000-000000000089'
WHERE id = 'a1000000-0000-0000-0000-0000000089a2';
RESET ROLE;
SELECT results_eq(
  $$SELECT ong_id, roles FROM acceso_de WHERE id = 'a1000000-0000-0000-0000-0000000089a2'$$,
  $$VALUES ('b1000000-0000-0000-0000-000000000089'::uuid, 'tesorero,secretario')$$,
  'A Usuario moved to another Iglesia keeps every role there'
);

SET LOCAL ROLE authenticated;
SELECT throws_ok(
  $$UPDATE public.usuarios_perfiles SET ong_id = 'c1000000-0000-0000-0000-000000000089'
    WHERE id = 'a1000000-0000-0000-0000-0000000089a2'$$,
  '23514',
  NULL,
  'A Usuario with several roles does not enter an ONG with all of them'
);
SELECT throws_ok(
  $$SELECT public.fijar_acceso_usuario('a1000000-0000-0000-0000-0000000089a2',
      ARRAY['auditor', 'director']::public.user_role[], 'c1000000-0000-0000-0000-000000000089')$$,
  '23514',
  NULL,
  'Not even the platform gives two roles in an ONG'
);
SELECT public.fijar_acceso_usuario(
  'a1000000-0000-0000-0000-0000000089a2',
  ARRAY['auditor']::public.user_role[],
  'c1000000-0000-0000-0000-000000000089'
);
RESET ROLE;
SELECT results_eq(
  $$SELECT ong_id, rol_unico, roles FROM acceso_de WHERE id = 'a1000000-0000-0000-0000-0000000089a2'$$,
  $$VALUES ('c1000000-0000-0000-0000-000000000089'::uuid, 'auditor', 'auditor')$$,
  'The super admin moves a Usuario to an ONG with one role'
);

-- ---------------------------------------------------------------------------
-- At least one role
-- ---------------------------------------------------------------------------
SELECT throws_ok(
  $$DELETE FROM public.usuario_roles WHERE usuario_id = 'c1000000-0000-0000-0000-0000000089c2'$$,
  '23514',
  'Un Usuario conserva siempre al menos un rol.',
  'Not even trusted code leaves a Usuario without roles'
);
SELECT lives_ok(
  $$DELETE FROM auth.users WHERE id = 'c1000000-0000-0000-0000-0000000089c2'$$,
  'A Usuario can still be deleted, with their roles'
);

-- ---------------------------------------------------------------------------
-- Nothing needs get_user_role() any more
-- ---------------------------------------------------------------------------
SELECT is_empty(
  $$SELECT tablename || '.' || policyname FROM pg_policies
    WHERE schemaname IN ('public', 'storage')
      AND COALESCE(qual, '') || COALESCE(with_check, '') LIKE '%get_user_role%'$$,
  'No policy calls get_user_role()'
);
SELECT is_empty(
  $$SELECT p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname <> 'get_user_role' AND p.prosrc LIKE '%get_user_role(%'$$,
  'No function calls get_user_role()'
);

SELECT * FROM finish();
ROLLBACK;
