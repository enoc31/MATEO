-- Varios Roles de sistema por Usuario (expand): the role table mirrors the
-- single role while it exists, and has_role never crosses tenants.
BEGIN;

SELECT plan(15);

INSERT INTO public.ongs (id, nombre) VALUES
  ('a1000000-0000-0000-0000-000000000085', 'Iglesia A roles'),
  ('b1000000-0000-0000-0000-000000000085', 'Iglesia B roles'),
  ('c1000000-0000-0000-0000-000000000085', 'ONG C roles');

-- a2: Tesorero of A · a3: Secretario of A · a4: Administrador of A · b2: Tesorero of B
-- c2: administrador of ONG C · c3: coordinador of ONG C · d2: super_admin without tenant
INSERT INTO auth.users (id, email) VALUES
  ('a2000000-0000-0000-0000-000000000085', 'roles-a@example.test'),
  ('a3000000-0000-0000-0000-000000000085', 'roles-a-secretario@example.test'),
  ('a4000000-0000-0000-0000-000000000085', 'roles-a-admin@example.test'),
  ('b2000000-0000-0000-0000-000000000085', 'roles-b@example.test'),
  ('c2000000-0000-0000-0000-000000000085', 'roles-c-admin@example.test'),
  ('c3000000-0000-0000-0000-000000000085', 'roles-c@example.test'),
  ('d2000000-0000-0000-0000-000000000085', 'roles-super@example.test');

SELECT results_eq(
  $$SELECT rol::text FROM public.usuario_roles WHERE usuario_id = 'a2000000-0000-0000-0000-000000000085'$$,
  $$VALUES ('coordinador')$$,
  'A new Usuario gets their single role copied into the role table'
);

UPDATE public.usuarios_perfiles
SET ong_id = 'a1000000-0000-0000-0000-000000000085', rol = 'tesorero', aprobado = true
WHERE id = 'a2000000-0000-0000-0000-000000000085';
UPDATE public.usuarios_perfiles
SET ong_id = 'a1000000-0000-0000-0000-000000000085', rol = 'secretario', aprobado = true
WHERE id = 'a3000000-0000-0000-0000-000000000085';
UPDATE public.usuarios_perfiles
SET ong_id = 'a1000000-0000-0000-0000-000000000085', rol = 'admin_iglesia', aprobado = true
WHERE id = 'a4000000-0000-0000-0000-000000000085';
UPDATE public.usuarios_perfiles
SET ong_id = 'b1000000-0000-0000-0000-000000000085', rol = 'tesorero', aprobado = true
WHERE id = 'b2000000-0000-0000-0000-000000000085';

SELECT results_eq(
  $$SELECT rol::text, ong_id FROM public.usuario_roles WHERE usuario_id = 'a2000000-0000-0000-0000-000000000085'$$,
  $$VALUES ('tesorero', 'a1000000-0000-0000-0000-000000000085'::uuid)$$,
  'Changing the single role and Iglesia leaves exactly that role, in that Iglesia'
);

UPDATE public.usuarios_perfiles
SET ong_id = 'c1000000-0000-0000-0000-000000000085', rol = 'administrador', aprobado = true
WHERE id = 'c2000000-0000-0000-0000-000000000085';
UPDATE public.usuarios_perfiles
SET ong_id = 'c1000000-0000-0000-0000-000000000085', aprobado = true
WHERE id = 'c3000000-0000-0000-0000-000000000085';

-- The app writes the single role through PostgREST upserts (INSERT … ON CONFLICT DO UPDATE).
INSERT INTO public.usuarios_perfiles (id, email, nombre_completo, rol, aprobado)
VALUES ('d2000000-0000-0000-0000-000000000085', 'roles-super@example.test', 'Super', 'super_admin', true)
ON CONFLICT (id) DO UPDATE
SET email = EXCLUDED.email, nombre_completo = EXCLUDED.nombre_completo,
    rol = EXCLUDED.rol, aprobado = EXCLUDED.aprobado;
UPDATE public.usuarios_perfiles SET ong_id = NULL WHERE id = 'd2000000-0000-0000-0000-000000000085';

SELECT results_eq(
  $$SELECT rol::text, ong_id FROM public.usuario_roles WHERE usuario_id = 'd2000000-0000-0000-0000-000000000085'$$,
  $$VALUES ('super_admin', NULL::uuid)$$,
  'An upsert of the single role, as the app does it, keeps the role table in sync'
);

-- A stray row in another Iglesia (not the Usuario's current tenant).
INSERT INTO public.usuario_roles (usuario_id, rol, ong_id)
VALUES ('a2000000-0000-0000-0000-000000000085', 'secretario', 'b1000000-0000-0000-0000-000000000085');

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'a2000000-0000-0000-0000-000000000085', true);

SELECT ok(public.has_role('tesorero'), 'has_role is true for the role the Usuario holds');
SELECT ok(NOT public.has_role('admin_iglesia'), 'has_role is false for a role the Usuario does not hold');
SELECT ok(NOT public.has_role('secretario'), 'A role row in another Iglesia never grants that role');
SELECT ok(
  public.has_any_role(ARRAY['admin_iglesia', 'tesorero']),
  'has_any_role is true when the Usuario holds one of the roles'
);
SELECT ok(
  NOT public.has_any_role(ARRAY['admin_iglesia', 'secretario']),
  'has_any_role is false when the Usuario holds none of the roles in their Iglesia'
);

SELECT set_config('request.jwt.claim.sub', 'a3000000-0000-0000-0000-000000000085', true);
SELECT results_eq(
  $$SELECT usuario_id, rol::text FROM public.usuario_roles ORDER BY 1, 2$$,
  $$VALUES ('a3000000-0000-0000-0000-000000000085'::uuid, 'secretario')$$,
  'A Usuario who is not Administrador reads only their own roles'
);

SELECT set_config('request.jwt.claim.sub', 'a4000000-0000-0000-0000-000000000085', true);
SELECT results_eq(
  $$SELECT usuario_id, rol::text FROM public.usuario_roles ORDER BY 1, 2$$,
  $$VALUES
    ('a2000000-0000-0000-0000-000000000085'::uuid, 'tesorero'),
    ('a3000000-0000-0000-0000-000000000085'::uuid, 'secretario'),
    ('a4000000-0000-0000-0000-000000000085'::uuid, 'admin_iglesia')$$,
  'The Administrador reads the roles of their own Iglesia and nothing from another tenant'
);

SELECT set_config('request.jwt.claim.sub', 'b2000000-0000-0000-0000-000000000085', true);
SELECT results_eq(
  $$SELECT usuario_id, rol::text FROM public.usuario_roles ORDER BY 1, 2$$,
  $$VALUES ('b2000000-0000-0000-0000-000000000085'::uuid, 'tesorero')$$,
  'A Usuario of another Iglesia sees none of the first Iglesia roles'
);

SELECT set_config('request.jwt.claim.sub', 'c2000000-0000-0000-0000-000000000085', true);
SELECT results_eq(
  $$SELECT usuario_id, rol::text FROM public.usuario_roles ORDER BY 1, 2$$,
  $$VALUES
    ('c2000000-0000-0000-0000-000000000085'::uuid, 'administrador'),
    ('c3000000-0000-0000-0000-000000000085'::uuid, 'coordinador')$$,
  'The administrador of an ONG reads the roles of their own ONG'
);

SELECT set_config('request.jwt.claim.sub', 'd2000000-0000-0000-0000-000000000085', true);
SELECT ok(public.has_role('super_admin'), 'has_role recognises a super_admin who has no tenant');
SELECT results_eq(
  $$SELECT usuario_id, rol::text FROM public.usuario_roles ORDER BY 1, 2$$,
  $$VALUES ('d2000000-0000-0000-0000-000000000085'::uuid, 'super_admin')$$,
  'A super_admin without tenant reads their own roles, and no one else''s'
);

SELECT throws_ok(
  $$INSERT INTO public.usuario_roles (usuario_id, rol, ong_id)
    VALUES ('b2000000-0000-0000-0000-000000000085', 'admin_iglesia', 'b1000000-0000-0000-0000-000000000085')$$,
  '42501',
  NULL,
  'A Usuario cannot grant themselves a role by writing the role table'
);

SELECT * FROM finish();
ROLLBACK;
