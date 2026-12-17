-- A profile edit from the app never moves a Usuario to another Iglesia or ONG,
-- and never grants or removes the platform super admin role. Only the super
-- admin, trusted SECURITY DEFINER code and the service role may do that.
BEGIN;

SELECT plan(11);

INSERT INTO public.ongs (id, nombre) VALUES
  ('a1000000-0000-0000-0000-0000000000f1', 'Iglesia A guard'),
  ('b1000000-0000-0000-0000-0000000000f1', 'Iglesia B guard');

-- a2: Tesorero of A · a3: Administrador of A · a4: coordinador of A · d2: super_admin
INSERT INTO auth.users (id, email) VALUES
  ('a2000000-0000-0000-0000-0000000000f1', 'guard-a-tesorero@example.test'),
  ('a3000000-0000-0000-0000-0000000000f1', 'guard-a-admin@example.test'),
  ('a4000000-0000-0000-0000-0000000000f1', 'guard-a-coordinador@example.test'),
  ('d2000000-0000-0000-0000-0000000000f1', 'guard-super@example.test');

UPDATE public.usuarios_perfiles
SET ong_id = 'a1000000-0000-0000-0000-0000000000f1', rol = 'tesorero', aprobado = true
WHERE id = 'a2000000-0000-0000-0000-0000000000f1';
UPDATE public.usuarios_perfiles
SET ong_id = 'a1000000-0000-0000-0000-0000000000f1', rol = 'admin_iglesia', aprobado = true
WHERE id = 'a3000000-0000-0000-0000-0000000000f1';
UPDATE public.usuarios_perfiles
SET ong_id = 'a1000000-0000-0000-0000-0000000000f1', aprobado = true
WHERE id = 'a4000000-0000-0000-0000-0000000000f1';
UPDATE public.usuarios_perfiles
SET ong_id = NULL, rol = 'super_admin', aprobado = true
WHERE id = 'd2000000-0000-0000-0000-0000000000f1';

SET LOCAL ROLE authenticated;

-- -----------------------------------------------------------------------------
-- A Usuario editing their own profile
-- -----------------------------------------------------------------------------
SELECT set_config('request.jwt.claim.sub', 'a2000000-0000-0000-0000-0000000000f1', true);

SELECT throws_ok(
  $$UPDATE public.usuarios_perfiles SET ong_id = 'b1000000-0000-0000-0000-0000000000f1'
    WHERE id = auth.uid()$$,
  '42501',
  NULL,
  'A Usuario cannot move their own profile to another Iglesia'
);

SELECT results_eq(
  $$WITH changed AS (
      UPDATE public.usuarios_perfiles SET nombre_completo = 'Tesorero A'
      WHERE id = auth.uid() RETURNING 1
    ) SELECT COUNT(*)::int FROM changed$$,
  $$VALUES (1)$$,
  'A Usuario still edits the rest of their own profile'
);

-- -----------------------------------------------------------------------------
-- The Administrador of an Iglesia
-- -----------------------------------------------------------------------------
SELECT set_config('request.jwt.claim.sub', 'a3000000-0000-0000-0000-0000000000f1', true);

SELECT throws_ok(
  $$UPDATE public.usuarios_perfiles SET ong_id = 'b1000000-0000-0000-0000-0000000000f1'
    WHERE id = auth.uid()$$,
  '42501',
  NULL,
  'An Administrador cannot move their own profile to another Iglesia'
);

SELECT throws_ok(
  $$UPDATE public.usuarios_perfiles SET rol = 'super_admin'
    WHERE id = 'a4000000-0000-0000-0000-0000000000f1'$$,
  '42501',
  NULL,
  'An Administrador cannot make a Usuario of their Iglesia super admin'
);

SELECT throws_ok(
  $$UPDATE public.usuarios_perfiles SET rol = 'super_admin' WHERE id = auth.uid()$$,
  '42501',
  NULL,
  'An Administrador cannot make themselves super admin'
);

SELECT results_eq(
  $$WITH changed AS (
      UPDATE public.usuarios_perfiles SET rol = 'tesorero', aprobado = true
      WHERE id = 'a4000000-0000-0000-0000-0000000000f1' RETURNING 1
    ) SELECT COUNT(*)::int FROM changed$$,
  $$VALUES (1)$$,
  'An Administrador still changes the role of a Usuario of their Iglesia'
);

SELECT results_eq(
  $$SELECT rol::text FROM public.usuario_roles
    WHERE usuario_id = 'a4000000-0000-0000-0000-0000000000f1'$$,
  $$VALUES ('tesorero')$$,
  'The role table follows the new role'
);

-- -----------------------------------------------------------------------------
-- The super admin (SaaS panel)
-- -----------------------------------------------------------------------------
SELECT set_config('request.jwt.claim.sub', 'd2000000-0000-0000-0000-0000000000f1', true);

SELECT results_eq(
  $$WITH changed AS (
      UPDATE public.usuarios_perfiles
      SET ong_id = 'b1000000-0000-0000-0000-0000000000f1', rol = 'admin_iglesia'
      WHERE id = 'a4000000-0000-0000-0000-0000000000f1' RETURNING 1
    ) SELECT COUNT(*)::int FROM changed$$,
  $$VALUES (1)$$,
  'The super admin moves a Usuario to another Iglesia with a new role'
);

SELECT results_eq(
  $$WITH changed AS (
      UPDATE public.usuarios_perfiles SET rol = 'super_admin'
      WHERE id = 'a3000000-0000-0000-0000-0000000000f1' RETURNING 1
    ) SELECT COUNT(*)::int FROM changed$$,
  $$VALUES (1)$$,
  'The super admin grants the super admin role'
);

-- -----------------------------------------------------------------------------
-- Trusted server code (service role, SECURITY DEFINER functions)
-- -----------------------------------------------------------------------------
RESET ROLE;
SET LOCAL ROLE service_role;

SELECT lives_ok(
  $$UPDATE public.usuarios_perfiles SET ong_id = 'b1000000-0000-0000-0000-0000000000f1'
    WHERE id = 'a2000000-0000-0000-0000-0000000000f1'$$,
  'The service role still moves a Usuario between Iglesias'
);

RESET ROLE;

SELECT results_eq(
  $$SELECT ong_id FROM public.usuarios_perfiles WHERE id = 'a2000000-0000-0000-0000-0000000000f1'$$,
  $$VALUES ('b1000000-0000-0000-0000-0000000000f1'::uuid)$$,
  'Only the service role move took effect'
);

SELECT * FROM finish();
ROLLBACK;
