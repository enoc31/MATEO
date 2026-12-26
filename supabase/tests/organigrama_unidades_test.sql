-- Organigrama (#91): Unidades and Tipos de unidad per Iglesia. One root per
-- Iglesia, the template on creation and as backfill, read by any Usuario of
-- the Iglesia, written only by its Administrador and Secretario, never across
-- tenants.
BEGIN;

SELECT plan(35);

SELECT has_table('public', 'unidades', 'The table of Unidades exists');
SELECT has_table('public', 'tipos_unidad', 'The table of Tipos de unidad exists');

SELECT is(
  (SELECT COUNT(*)::int FROM pg_class
   WHERE oid IN ('public.unidades'::regclass, 'public.tipos_unidad'::regclass)
     AND relrowsecurity),
  2,
  'Row level security is enabled on Unidades and Tipos de unidad'
);

SELECT is(
  (
    SELECT COUNT(*)::int
    FROM pg_policies p
    CROSS JOIN LATERAL (VALUES (p.qual), (p.with_check)) AS e(expr)
    WHERE p.schemaname = 'public'
      AND p.tablename IN ('unidades', 'tipos_unidad')
      AND e.expr IS NOT NULL
      AND e.expr NOT LIKE '%(ong_id = get_user_ong_id())%'
  ),
  0,
  'Every policy expression on the Organigrama ties the row to the Usuario''s tenant'
);

-- -----------------------------------------------------------------------------
-- Template: backfill for existing Iglesias, and on creation.
-- -----------------------------------------------------------------------------
ALTER TABLE public.ongs DISABLE TRIGGER trg_organigrama_plantilla;
INSERT INTO public.ongs (id, nombre, tipo_organizacion) VALUES
  ('e1000000-0000-0000-0000-000000000091', 'Iglesia previa', 'ekklesia');
ALTER TABLE public.ongs ENABLE TRIGGER trg_organigrama_plantilla;

SELECT public._organigrama_plantilla(o.id)
FROM public.ongs o
WHERE o.tipo_organizacion = 'ekklesia' AND o.id = 'e1000000-0000-0000-0000-000000000091';

SELECT results_eq(
  $$SELECT nombre, tipo_unidad_id IS NULL FROM public.unidades
    WHERE ong_id = 'e1000000-0000-0000-0000-000000000091'$$,
  $$VALUES ('Iglesia previa'::text, true)$$,
  'The backfill gives an existing Iglesia its root, named after it and without a Tipo'
);

SELECT results_eq(
  $$SELECT nombre FROM public.tipos_unidad
    WHERE ong_id = 'e1000000-0000-0000-0000-000000000091' ORDER BY orden$$,
  $$VALUES ('Ministerio'::text), ('Consejo'::text), ('Comité'::text)$$,
  'The backfill gives an existing Iglesia the template Tipos de unidad'
);

SELECT public._organigrama_plantilla('e1000000-0000-0000-0000-000000000091');

SELECT is(
  (SELECT COUNT(*)::int FROM public.unidades WHERE ong_id = 'e1000000-0000-0000-0000-000000000091')
  + (SELECT COUNT(*)::int FROM public.tipos_unidad WHERE ong_id = 'e1000000-0000-0000-0000-000000000091'),
  4,
  'Running the template again adds nothing'
);

SELECT is(
  (SELECT COUNT(*)::int FROM public.ongs o
   WHERE o.tipo_organizacion = 'ekklesia'
     AND NOT EXISTS (SELECT 1 FROM public.unidades u
                     WHERE u.ong_id = o.id AND u.unidad_superior_id IS NULL)),
  0,
  'Every Iglesia has its root'
);

INSERT INTO public.ongs (id, nombre, tipo_organizacion) VALUES
  ('a1000000-0000-0000-0000-000000000091', 'Iglesia A organigrama', 'ekklesia'),
  ('b1000000-0000-0000-0000-000000000091', 'Iglesia B organigrama', 'ekklesia'),
  ('c1000000-0000-0000-0000-000000000091', 'ONG C organigrama', 'ong');

SELECT results_eq(
  $$SELECT u.nombre, (SELECT COUNT(*)::int FROM public.tipos_unidad t WHERE t.ong_id = u.ong_id)
    FROM public.unidades u WHERE u.ong_id = 'a1000000-0000-0000-0000-000000000091'$$,
  $$VALUES ('Iglesia A organigrama'::text, 3)$$,
  'A new Iglesia receives its root and the template Tipos when it is created'
);

SELECT is(
  (SELECT COUNT(*)::int FROM public.unidades WHERE ong_id = 'c1000000-0000-0000-0000-000000000091')
  + (SELECT COUNT(*)::int FROM public.tipos_unidad WHERE ong_id = 'c1000000-0000-0000-0000-000000000091'),
  0,
  'An ONG receives no Organigrama'
);

UPDATE public.ongs SET nombre = 'Iglesia A renombrada'
WHERE id = 'a1000000-0000-0000-0000-000000000091';

SELECT is(
  (SELECT nombre FROM public.unidades
   WHERE ong_id = 'a1000000-0000-0000-0000-000000000091' AND unidad_superior_id IS NULL),
  'Iglesia A renombrada',
  'The root keeps the name of the Iglesia'
);

INSERT INTO public.ongs (id, nombre, tipo_organizacion)
VALUES ('d1000000-0000-0000-0000-000000000091', '  ' || repeat('Iglesia de nombre largo ', 7), 'ekklesia');

SELECT is(
  (SELECT nombre FROM public.unidades
   WHERE ong_id = 'd1000000-0000-0000-0000-000000000091' AND unidad_superior_id IS NULL),
  btrim(left(repeat('Iglesia de nombre largo ', 7), 120)),
  'An Iglesia with a long name is still created; its root takes the first 120 characters'
);

-- -----------------------------------------------------------------------------
-- Shape: one root, Tipo and Unidad superior null only in the root.
-- -----------------------------------------------------------------------------
SELECT throws_ok(
  $$INSERT INTO public.unidades (ong_id, nombre)
    VALUES ('a1000000-0000-0000-0000-000000000091', 'Segunda raíz')$$,
  '23505',
  NULL,
  'The database refuses a second root'
);

SELECT throws_ok(
  $$INSERT INTO public.unidades (ong_id, nombre, unidad_superior_id)
    SELECT ong_id, 'Sin tipo', id FROM public.unidades
    WHERE ong_id = 'a1000000-0000-0000-0000-000000000091' AND unidad_superior_id IS NULL$$,
  '23514',
  NULL,
  'A Unidad below the root needs a Tipo de unidad'
);

SELECT throws_ok(
  $$INSERT INTO public.unidades (ong_id, nombre, tipo_unidad_id)
    SELECT ong_id, 'Tipo sin superior', id FROM public.tipos_unidad
    WHERE ong_id = 'a1000000-0000-0000-0000-000000000091' AND nombre = 'Ministerio'$$,
  '23514',
  NULL,
  'Only the root has no Unidad superior'
);

-- -----------------------------------------------------------------------------
-- Usuarios: a2 Administrador A · a3 Pastor A · a4 Secretario A · a5 Tesorero A
-- a8 Auditor A · a9 Líder de ministerio A · ab Administrador General (legacy) A
-- b2 Administrador B · c2 Administrador de la ONG C
-- -----------------------------------------------------------------------------
INSERT INTO auth.users (id, email) VALUES
  ('a2000000-0000-0000-0000-000000000091', 'organigrama-a-admin@example.test'),
  ('a3000000-0000-0000-0000-000000000091', 'organigrama-a-pastor@example.test'),
  ('a4000000-0000-0000-0000-000000000091', 'organigrama-a-secretario@example.test'),
  ('a5000000-0000-0000-0000-000000000091', 'organigrama-a-tesorero@example.test'),
  ('a8000000-0000-0000-0000-000000000091', 'organigrama-a-auditor@example.test'),
  ('a9000000-0000-0000-0000-000000000091', 'organigrama-a-lider@example.test'),
  ('ab000000-0000-0000-0000-000000000091', 'organigrama-a-general@example.test'),
  ('b2000000-0000-0000-0000-000000000091', 'organigrama-b-admin@example.test'),
  ('c2000000-0000-0000-0000-000000000091', 'organigrama-c-admin@example.test');

CREATE TEMP TABLE quien AS SELECT * FROM (VALUES
  ('a2000000-0000-0000-0000-000000000091'::uuid, 'a1000000-0000-0000-0000-000000000091'::uuid, 'admin_iglesia'),
  ('a3000000-0000-0000-0000-000000000091', 'a1000000-0000-0000-0000-000000000091', 'pastor'),
  ('a4000000-0000-0000-0000-000000000091', 'a1000000-0000-0000-0000-000000000091', 'secretario'),
  ('a5000000-0000-0000-0000-000000000091', 'a1000000-0000-0000-0000-000000000091', 'tesorero'),
  ('a8000000-0000-0000-0000-000000000091', 'a1000000-0000-0000-0000-000000000091', 'auditor_iglesia'),
  ('a9000000-0000-0000-0000-000000000091', 'a1000000-0000-0000-0000-000000000091', 'lider_ministerio'),
  ('ab000000-0000-0000-0000-000000000091', 'a1000000-0000-0000-0000-000000000091', 'administrador'),
  ('b2000000-0000-0000-0000-000000000091', 'b1000000-0000-0000-0000-000000000091', 'admin_iglesia'),
  ('c2000000-0000-0000-0000-000000000091', 'c1000000-0000-0000-0000-000000000091', 'administrador')
) AS v (id, ong_id, rol);
UPDATE public.usuarios_perfiles p
SET ong_id = v.ong_id, aprobado = true
FROM quien v WHERE p.id = v.id;
UPDATE public.usuario_roles ur SET rol = v.rol::public.user_role
FROM quien v WHERE ur.usuario_id = v.id;

SET LOCAL ROLE authenticated;

SELECT throws_ok(
  $$SELECT public._organigrama_plantilla('c1000000-0000-0000-0000-000000000091')$$,
  '42501',
  NULL,
  'No Usuario can run the template by hand'
);

-- The Administrador and the Secretario build the structure.
SELECT set_config('request.jwt.claim.sub', 'a2000000-0000-0000-0000-000000000091', true);

SELECT lives_ok(
  $$INSERT INTO public.unidades (id, ong_id, nombre, tipo_unidad_id, unidad_superior_id)
    SELECT 'a6000000-0000-0000-0000-000000000091', r.ong_id, 'Ministerio de Jóvenes', t.id, r.id
    FROM public.unidades r
    JOIN public.tipos_unidad t ON t.ong_id = r.ong_id AND t.nombre = 'Ministerio'
    WHERE r.ong_id = 'a1000000-0000-0000-0000-000000000091' AND r.unidad_superior_id IS NULL$$,
  'The Administrador adds a Ministerio below the root'
);

SELECT set_config('request.jwt.claim.sub', 'a4000000-0000-0000-0000-000000000091', true);

SELECT lives_ok(
  $$INSERT INTO public.unidades (id, ong_id, nombre, tipo_unidad_id, unidad_superior_id)
    SELECT 'a7000000-0000-0000-0000-000000000091', ong_id, 'Adolescentes', tipo_unidad_id, id
    FROM public.unidades WHERE id = 'a6000000-0000-0000-0000-000000000091'$$,
  'The Secretario adds a sub-ministerio'
);

SELECT lives_ok(
  $$UPDATE public.tipos_unidad SET orden = 9
    WHERE ong_id = 'a1000000-0000-0000-0000-000000000091' AND nombre = 'Comité'$$,
  'The Secretario edits a Tipo de unidad'
);

-- Other roles read the whole structure of their Iglesia, but never write it.
SELECT set_config('request.jwt.claim.sub', 'a3000000-0000-0000-0000-000000000091', true);

SELECT results_eq(
  $$SELECT nombre FROM public.unidades ORDER BY nombre$$,
  $$VALUES ('Adolescentes'::text), ('Iglesia A renombrada'::text), ('Ministerio de Jóvenes'::text)$$,
  'A Pastor reads every Unidad of their Iglesia and none of another'
);

SELECT throws_ok(
  $$INSERT INTO public.unidades (ong_id, nombre, tipo_unidad_id, unidad_superior_id)
    SELECT ong_id, 'Del Pastor', tipo_unidad_id, id
    FROM public.unidades WHERE id = 'a6000000-0000-0000-0000-000000000091'$$,
  '42501',
  NULL,
  'A Pastor cannot add a Unidad'
);

SELECT set_config('request.jwt.claim.sub', 'a5000000-0000-0000-0000-000000000091', true);

UPDATE public.unidades SET nombre = 'Cambiado por Tesorero'
WHERE id = 'a6000000-0000-0000-0000-000000000091';
UPDATE public.tipos_unidad SET nombre = 'Cambiado por Tesorero'
WHERE ong_id = 'a1000000-0000-0000-0000-000000000091' AND nombre = 'Consejo';

SELECT is(
  (SELECT COUNT(*)::int FROM public.unidades WHERE nombre = 'Cambiado por Tesorero')
  + (SELECT COUNT(*)::int FROM public.tipos_unidad WHERE nombre = 'Cambiado por Tesorero'),
  0,
  'A Tesorero can change neither a Unidad nor a Tipo de unidad'
);

SELECT set_config('request.jwt.claim.sub', 'a8000000-0000-0000-0000-000000000091', true);

SELECT throws_ok(
  $$INSERT INTO public.unidades (ong_id, nombre, tipo_unidad_id, unidad_superior_id)
    SELECT ong_id, 'Del Auditor', tipo_unidad_id, id
    FROM public.unidades WHERE id = 'a6000000-0000-0000-0000-000000000091'$$,
  '42501',
  NULL,
  'An Auditor cannot add a Unidad'
);

SELECT set_config('request.jwt.claim.sub', 'a9000000-0000-0000-0000-000000000091', true);

SELECT throws_ok(
  $$INSERT INTO public.unidades (ong_id, nombre, tipo_unidad_id, unidad_superior_id)
    SELECT ong_id, 'Del Líder', tipo_unidad_id, id
    FROM public.unidades WHERE id = 'a6000000-0000-0000-0000-000000000091'$$,
  '42501',
  NULL,
  'A Líder de ministerio cannot add a Unidad'
);

-- The legacy Administrador General keeps writing, as in the other Iglesia policies.
SELECT set_config('request.jwt.claim.sub', 'ab000000-0000-0000-0000-000000000091', true);

SELECT lives_ok(
  $$INSERT INTO public.unidades (ong_id, nombre, tipo_unidad_id, unidad_superior_id)
    SELECT r.ong_id, 'Comité de Finanzas', t.id, r.id
    FROM public.unidades r
    JOIN public.tipos_unidad t ON t.ong_id = r.ong_id AND t.nombre = 'Comité'
    WHERE r.ong_id = 'a1000000-0000-0000-0000-000000000091' AND r.unidad_superior_id IS NULL$$,
  'The legacy Administrador General adds a Comité'
);

-- -----------------------------------------------------------------------------
-- Isolation between Iglesias.
-- -----------------------------------------------------------------------------
SELECT set_config('request.jwt.claim.sub', 'b2000000-0000-0000-0000-000000000091', true);

SELECT throws_ok(
  $$INSERT INTO public.unidades (ong_id, nombre, tipo_unidad_id, unidad_superior_id)
    VALUES ('a1000000-0000-0000-0000-000000000091', 'Intrusa',
            (SELECT id FROM public.tipos_unidad WHERE nombre = 'Ministerio'),
            'a6000000-0000-0000-0000-000000000091')$$,
  '42501',
  NULL,
  'The Administrador of another Iglesia cannot add a Unidad to it'
);

SELECT throws_ok(
  $$INSERT INTO public.unidades (ong_id, nombre, tipo_unidad_id, unidad_superior_id)
    SELECT r.ong_id, 'Colgada de A', t.id, 'a6000000-0000-0000-0000-000000000091'
    FROM public.unidades r
    JOIN public.tipos_unidad t ON t.ong_id = r.ong_id AND t.nombre = 'Ministerio'
    WHERE r.unidad_superior_id IS NULL$$,
  '23503',
  NULL,
  'A Unidad cannot hang from a Unidad of another Iglesia'
);

UPDATE public.unidades SET nombre = 'Cambiado desde B'
WHERE id = 'a6000000-0000-0000-0000-000000000091';

SELECT results_eq(
  $$SELECT DISTINCT ong_id FROM public.tipos_unidad$$,
  $$VALUES ('b1000000-0000-0000-0000-000000000091'::uuid)$$,
  'An Iglesia sees only its own Tipos de unidad'
);

SELECT set_config('request.jwt.claim.sub', 'c2000000-0000-0000-0000-000000000091', true);

SELECT throws_ok(
  $$INSERT INTO public.tipos_unidad (ong_id, nombre, orden)
    VALUES ('c1000000-0000-0000-0000-000000000091', 'Departamento', 1)$$,
  '42501',
  NULL,
  'The Administrador of an ONG cannot build an Organigrama'
);

-- -----------------------------------------------------------------------------
-- Structure rules.
-- -----------------------------------------------------------------------------
SELECT set_config('request.jwt.claim.sub', 'a2000000-0000-0000-0000-000000000091', true);

SELECT is(
  (SELECT nombre FROM public.unidades WHERE id = 'a6000000-0000-0000-0000-000000000091'),
  'Ministerio de Jóvenes',
  'Nobody outside the Iglesia changed its Unidades'
);

SELECT throws_ok(
  $$UPDATE public.unidades SET unidad_superior_id = 'a7000000-0000-0000-0000-000000000091'
    WHERE id = 'a6000000-0000-0000-0000-000000000091'$$,
  '23514',
  NULL,
  'A Unidad cannot end up inside itself'
);

SELECT throws_ok(
  $$UPDATE public.unidades
    SET unidad_superior_id = 'a6000000-0000-0000-0000-000000000091',
        tipo_unidad_id = (SELECT tipo_unidad_id FROM public.unidades
                          WHERE id = 'a6000000-0000-0000-0000-000000000091')
    WHERE ong_id = 'a1000000-0000-0000-0000-000000000091' AND unidad_superior_id IS NULL$$,
  '23514',
  NULL,
  'The root does not move'
);

SELECT throws_ok(
  $$UPDATE public.unidades SET archivada_at = now()
    WHERE ong_id = 'a1000000-0000-0000-0000-000000000091' AND unidad_superior_id IS NULL$$,
  '23514',
  NULL,
  'The root cannot be archived'
);

SELECT throws_ok(
  $$UPDATE public.unidades SET nombre = 'Otro nombre'
    WHERE ong_id = 'a1000000-0000-0000-0000-000000000091' AND unidad_superior_id IS NULL$$,
  '23514',
  NULL,
  'The root keeps the Iglesia''s name: it is renamed only with the Iglesia'
);

UPDATE public.unidades
SET archivada_at = now(), archivada_por = 'a5000000-0000-0000-0000-000000000091'
WHERE id = 'a7000000-0000-0000-0000-000000000091';

SELECT results_eq(
  $$SELECT archivada_at IS NOT NULL, archivada_por FROM public.unidades
    WHERE id = 'a7000000-0000-0000-0000-000000000091'$$,
  $$VALUES (true, 'a2000000-0000-0000-0000-000000000091'::uuid)$$,
  'Archiving records who did it from the session, not from the request'
);

SELECT * FROM finish();
ROLLBACK;
