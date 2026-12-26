-- Etiquetas de Rol de sistema por Iglesia (#90): any Usuario of the Iglesia
-- reads them, only its Administrador writes them, never across tenants, and
-- ONGs have no such option.
BEGIN;

SELECT plan(23);

SELECT has_table('public', 'etiquetas_rol_iglesia', 'The table of role labels per Iglesia exists');

SELECT ok(
  (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.etiquetas_rol_iglesia'::regclass),
  'Row level security is enabled on the role labels'
);

SELECT is(
  (
    SELECT COUNT(*)::int
    FROM pg_policies p
    CROSS JOIN LATERAL (VALUES (p.qual), (p.with_check)) AS e(expr)
    WHERE p.schemaname = 'public'
      AND p.tablename = 'etiquetas_rol_iglesia'
      AND e.expr IS NOT NULL
      AND e.expr NOT LIKE '%(ong_id = get_user_ong_id())%'
  ),
  0,
  'Every policy expression on the role labels ties the row to the Usuario''s tenant'
);

-- -----------------------------------------------------------------------------
-- Fixtures
-- -----------------------------------------------------------------------------
INSERT INTO public.ongs (id, nombre, tipo_organizacion) VALUES
  ('a1000000-0000-0000-0000-000000000090', 'Iglesia A etiquetas', 'ekklesia'),
  ('b1000000-0000-0000-0000-000000000090', 'Iglesia B etiquetas', 'ekklesia'),
  ('c1000000-0000-0000-0000-000000000090', 'ONG C etiquetas', 'ong');

-- a2: Administrador de Iglesia A · a3: Pastor A · b2: Administrador de Iglesia B
-- c2: Administrador de la ONG C · a4: Administrador General (legacy) de Iglesia A
-- a5: Pastor de Iglesia A who is also its Administrador through usuario_roles
INSERT INTO auth.users (id, email) VALUES
  ('a2000000-0000-0000-0000-000000000090', 'etiquetas-a-admin@example.test'),
  ('a3000000-0000-0000-0000-000000000090', 'etiquetas-a-pastor@example.test'),
  ('a4000000-0000-0000-0000-000000000090', 'etiquetas-a-legacy@example.test'),
  ('a5000000-0000-0000-0000-000000000090', 'etiquetas-a-pastor-admin@example.test'),
  ('b2000000-0000-0000-0000-000000000090', 'etiquetas-b-admin@example.test'),
  ('c2000000-0000-0000-0000-000000000090', 'etiquetas-c-admin@example.test');

UPDATE public.usuarios_perfiles
SET ong_id = 'a1000000-0000-0000-0000-000000000090', aprobado = true
WHERE id = 'a2000000-0000-0000-0000-000000000090';
UPDATE public.usuario_roles SET rol = 'admin_iglesia'
WHERE usuario_id = 'a2000000-0000-0000-0000-000000000090';
UPDATE public.usuarios_perfiles
SET ong_id = 'a1000000-0000-0000-0000-000000000090', aprobado = true
WHERE id = 'a3000000-0000-0000-0000-000000000090';
UPDATE public.usuario_roles SET rol = 'pastor'
WHERE usuario_id = 'a3000000-0000-0000-0000-000000000090';
UPDATE public.usuarios_perfiles
SET ong_id = 'a1000000-0000-0000-0000-000000000090', aprobado = true
WHERE id = 'a4000000-0000-0000-0000-000000000090';
UPDATE public.usuario_roles SET rol = 'administrador'
WHERE usuario_id = 'a4000000-0000-0000-0000-000000000090';
UPDATE public.usuarios_perfiles
SET ong_id = 'a1000000-0000-0000-0000-000000000090', aprobado = true
WHERE id = 'a5000000-0000-0000-0000-000000000090';
UPDATE public.usuario_roles SET rol = 'pastor'
WHERE usuario_id = 'a5000000-0000-0000-0000-000000000090';
INSERT INTO public.usuario_roles (usuario_id, rol, ong_id)
VALUES ('a5000000-0000-0000-0000-000000000090', 'admin_iglesia', 'a1000000-0000-0000-0000-000000000090');
UPDATE public.usuarios_perfiles
SET ong_id = 'b1000000-0000-0000-0000-000000000090', aprobado = true
WHERE id = 'b2000000-0000-0000-0000-000000000090';
UPDATE public.usuario_roles SET rol = 'admin_iglesia'
WHERE usuario_id = 'b2000000-0000-0000-0000-000000000090';
UPDATE public.usuarios_perfiles
SET ong_id = 'c1000000-0000-0000-0000-000000000090', aprobado = true
WHERE id = 'c2000000-0000-0000-0000-000000000090';
UPDATE public.usuario_roles SET rol = 'administrador'
WHERE usuario_id = 'c2000000-0000-0000-0000-000000000090';

INSERT INTO public.etiquetas_rol_iglesia (ong_id, rol, etiqueta) VALUES
  ('b1000000-0000-0000-0000-000000000090', 'pastor', 'Anciano');

SET LOCAL ROLE authenticated;

-- -----------------------------------------------------------------------------
-- The Administrador of the Iglesia renames, edits and resets a label.
-- -----------------------------------------------------------------------------
SELECT set_config('request.jwt.claim.sub', 'a2000000-0000-0000-0000-000000000090', true);

SELECT lives_ok(
  $$INSERT INTO public.etiquetas_rol_iglesia (ong_id, rol, etiqueta)
    VALUES ('a1000000-0000-0000-0000-000000000090', 'pastor', 'Obispo')$$,
  'The Administrador renames the Pastor role of their Iglesia'
);

SELECT lives_ok(
  $$UPDATE public.etiquetas_rol_iglesia SET etiqueta = 'Obispo general'
    WHERE ong_id = 'a1000000-0000-0000-0000-000000000090' AND rol = 'pastor'$$,
  'The Administrador edits the label'
);

SELECT throws_ok(
  $$INSERT INTO public.etiquetas_rol_iglesia (ong_id, rol, etiqueta)
    VALUES ('a1000000-0000-0000-0000-000000000090', 'tesorero', '   ')$$,
  '23514',
  NULL,
  'An empty label is refused'
);

SELECT throws_ok(
  $$INSERT INTO public.etiquetas_rol_iglesia (ong_id, rol, etiqueta)
    VALUES ('a1000000-0000-0000-0000-000000000090', 'super_admin', 'Dueño')$$,
  '23514',
  NULL,
  'The platform role cannot be renamed'
);

SELECT throws_ok(
  $$INSERT INTO public.etiquetas_rol_iglesia (ong_id, rol, etiqueta)
    VALUES ('a1000000-0000-0000-0000-000000000090', 'coordinador', 'Gerente')$$,
  '23514',
  NULL,
  'A role of an ONG cannot be renamed in an Iglesia'
);

SELECT throws_ok(
  $$INSERT INTO public.etiquetas_rol_iglesia (ong_id, rol, etiqueta)
    VALUES ('b1000000-0000-0000-0000-000000000090', 'tesorero', 'Mayordomo')$$,
  '42501',
  NULL,
  'The Administrador cannot write the labels of another Iglesia'
);

UPDATE public.etiquetas_rol_iglesia SET etiqueta = 'Cambiada desde A'
WHERE ong_id = 'b1000000-0000-0000-0000-000000000090';
DELETE FROM public.etiquetas_rol_iglesia
WHERE ong_id = 'b1000000-0000-0000-0000-000000000090';

SELECT throws_ok(
  $$UPDATE public.etiquetas_rol_iglesia SET ong_id = 'b1000000-0000-0000-0000-000000000090'
    WHERE ong_id = 'a1000000-0000-0000-0000-000000000090' AND rol = 'pastor'$$,
  '42501',
  NULL,
  'The Administrador cannot move a label to another Iglesia'
);

SELECT results_eq(
  $$SELECT rol::text, etiqueta FROM public.etiquetas_rol_iglesia ORDER BY rol$$,
  $$VALUES ('pastor'::text, 'Obispo general'::text)$$,
  'The Administrador reads the labels of their Iglesia only'
);

-- -----------------------------------------------------------------------------
-- Other roles only read.
-- -----------------------------------------------------------------------------
SELECT set_config('request.jwt.claim.sub', 'a3000000-0000-0000-0000-000000000090', true);

SELECT results_eq(
  $$SELECT etiqueta FROM public.etiquetas_rol_iglesia WHERE rol = 'pastor'$$,
  $$VALUES ('Obispo general'::text)$$,
  'A Pastor reads the labels of their Iglesia'
);

SELECT throws_ok(
  $$INSERT INTO public.etiquetas_rol_iglesia (ong_id, rol, etiqueta)
    VALUES ('a1000000-0000-0000-0000-000000000090', 'tesorero', 'Mayordomo')$$,
  '42501',
  NULL,
  'A Pastor cannot add a label'
);

UPDATE public.etiquetas_rol_iglesia SET etiqueta = 'Apóstol'
WHERE ong_id = 'a1000000-0000-0000-0000-000000000090' AND rol = 'pastor';
DELETE FROM public.etiquetas_rol_iglesia
WHERE ong_id = 'a1000000-0000-0000-0000-000000000090' AND rol = 'pastor';

SELECT results_eq(
  $$SELECT etiqueta FROM public.etiquetas_rol_iglesia WHERE rol = 'pastor'$$,
  $$VALUES ('Obispo general'::text)$$,
  'A Pastor can neither change nor remove a label'
);

-- -----------------------------------------------------------------------------
-- The Administrador General (legacy) and a Usuario who is Administrador only
-- through their set of roles also write.
-- -----------------------------------------------------------------------------
SELECT set_config('request.jwt.claim.sub', 'a4000000-0000-0000-0000-000000000090', true);

SELECT lives_ok(
  $$INSERT INTO public.etiquetas_rol_iglesia (ong_id, rol, etiqueta)
    VALUES ('a1000000-0000-0000-0000-000000000090', 'secretario', 'Escriba')$$,
  'The Administrador General of the Iglesia renames a role'
);

SELECT set_config('request.jwt.claim.sub', 'a5000000-0000-0000-0000-000000000090', true);

SELECT lives_ok(
  $$UPDATE public.etiquetas_rol_iglesia SET etiqueta = 'Secretaría'
    WHERE ong_id = 'a1000000-0000-0000-0000-000000000090' AND rol = 'secretario'$$,
  'A Pastor who is also Administrador edits the labels'
);

SELECT is(
  (SELECT etiqueta FROM public.etiquetas_rol_iglesia WHERE rol = 'secretario'),
  'Secretaría',
  'The edit by the role set took effect'
);

SELECT lives_ok(
  $$DELETE FROM public.etiquetas_rol_iglesia
    WHERE ong_id = 'a1000000-0000-0000-0000-000000000090' AND rol = 'secretario'$$,
  'A Pastor who is also Administrador goes back to the default label'
);

-- -----------------------------------------------------------------------------
-- ONGs have no role labels.
-- -----------------------------------------------------------------------------
SELECT set_config('request.jwt.claim.sub', 'c2000000-0000-0000-0000-000000000090', true);

SELECT throws_ok(
  $$INSERT INTO public.etiquetas_rol_iglesia (ong_id, rol, etiqueta)
    VALUES ('c1000000-0000-0000-0000-000000000090', 'coordinador', 'Gerente')$$,
  '42501',
  NULL,
  'The Administrador of an ONG cannot rename roles'
);

-- -----------------------------------------------------------------------------
-- Back to the default label.
-- -----------------------------------------------------------------------------
SELECT set_config('request.jwt.claim.sub', 'a2000000-0000-0000-0000-000000000090', true);

SELECT lives_ok(
  $$DELETE FROM public.etiquetas_rol_iglesia
    WHERE ong_id = 'a1000000-0000-0000-0000-000000000090' AND rol = 'pastor'$$,
  'The Administrador goes back to the default label'
);

SELECT is(
  (SELECT COUNT(*)::int FROM public.etiquetas_rol_iglesia),
  0,
  'Without its own label the Iglesia uses the default one'
);

RESET ROLE;

SELECT is(
  (SELECT etiqueta FROM public.etiquetas_rol_iglesia
   WHERE ong_id = 'b1000000-0000-0000-0000-000000000090' AND rol = 'pastor'),
  'Anciano',
  'The other Iglesia''s label survives the edits and deletes of Iglesia A''s Administrador'
);

SELECT isnt(
  (SELECT actualizado_por FROM public.etiquetas_rol_iglesia
   WHERE ong_id = 'b1000000-0000-0000-0000-000000000090' AND rol = 'pastor'),
  'a2000000-0000-0000-0000-000000000090'::uuid,
  'Iglesia A''s Administrador never stamped the other Iglesia''s label'
);

SELECT * FROM finish();
ROLLBACK;
