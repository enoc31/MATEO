-- Detalle de Unidad (#93): the Administrador and the Secretario add sub-Unidades,
-- rename Unidades and change their Tipo de unidad. An archived Unidad admits no
-- new sub-Unidades, a Unidad takes only an active Tipo, the root keeps its name
-- and has no Tipo, and every other Rol de sistema changes nothing.
BEGIN;

SELECT plan(24);

INSERT INTO public.ongs (id, nombre, tipo_organizacion) VALUES
  ('c1000000-0000-0000-0000-000000000093', 'Iglesia Detalle', 'ekklesia');

-- Tipos from the template: Ministerio, Consejo, Comité.
CREATE TEMP TABLE ids ON COMMIT DROP AS
SELECT
  (SELECT id FROM public.unidades
   WHERE ong_id = 'c1000000-0000-0000-0000-000000000093' AND unidad_superior_id IS NULL) AS raiz,
  (SELECT id FROM public.tipos_unidad
   WHERE ong_id = 'c1000000-0000-0000-0000-000000000093' AND nombre = 'Ministerio') AS ministerio,
  (SELECT id FROM public.tipos_unidad
   WHERE ong_id = 'c1000000-0000-0000-0000-000000000093' AND nombre = 'Consejo') AS consejo,
  (SELECT id FROM public.tipos_unidad
   WHERE ong_id = 'c1000000-0000-0000-0000-000000000093' AND nombre = 'Comité') AS comite;
GRANT SELECT ON ids TO authenticated;

INSERT INTO public.unidades (id, ong_id, nombre, tipo_unidad_id, unidad_superior_id)
SELECT v.id, 'c1000000-0000-0000-0000-000000000093', v.nombre, v.tipo, ids.raiz
FROM ids
CROSS JOIN LATERAL (VALUES
  ('d1000000-0000-0000-0000-000000000093'::uuid, 'Jóvenes', ids.ministerio),
  ('d2000000-0000-0000-0000-000000000093'::uuid, 'Ancianos', ids.consejo),
  ('d3000000-0000-0000-0000-000000000093'::uuid, 'Pro-Templo', ids.comite),
  ('d4000000-0000-0000-0000-000000000093'::uuid, 'Alabanza', ids.ministerio)
) AS v (id, nombre, tipo);

UPDATE public.unidades SET archivada_at = now()
WHERE id = 'd3000000-0000-0000-0000-000000000093';
-- Ancianos keeps Consejo after the Tipo is deactivated.
UPDATE public.tipos_unidad SET activo = false
WHERE id = (SELECT consejo FROM ids);

-- e2 Administrador · e3 Secretario · e4 Pastor · e5 Líder · e6 Tesorero · e7 Auditor de la Iglesia
INSERT INTO auth.users (id, email) VALUES
  ('e2000000-0000-0000-0000-000000000093', 'detalle-admin@example.test'),
  ('e3000000-0000-0000-0000-000000000093', 'detalle-secretario@example.test'),
  ('e4000000-0000-0000-0000-000000000093', 'detalle-pastor@example.test'),
  ('e5000000-0000-0000-0000-000000000093', 'detalle-lider@example.test'),
  ('e6000000-0000-0000-0000-000000000093', 'detalle-tesorero@example.test'),
  ('e7000000-0000-0000-0000-000000000093', 'detalle-auditor@example.test');

CREATE TEMP TABLE quien AS SELECT * FROM (VALUES
  ('e2000000-0000-0000-0000-000000000093'::uuid, 'admin_iglesia'),
  ('e3000000-0000-0000-0000-000000000093', 'secretario'),
  ('e4000000-0000-0000-0000-000000000093', 'pastor'),
  ('e5000000-0000-0000-0000-000000000093', 'lider_ministerio'),
  ('e6000000-0000-0000-0000-000000000093', 'tesorero'),
  ('e7000000-0000-0000-0000-000000000093', 'auditor_iglesia')
) AS v (id, rol);
UPDATE public.usuarios_perfiles p
SET ong_id = 'c1000000-0000-0000-0000-000000000093', aprobado = true
FROM quien v WHERE p.id = v.id;
UPDATE public.usuario_roles ur SET rol = v.rol::public.user_role
FROM quien v WHERE ur.usuario_id = v.id;

-- ── The Secretario ───────────────────────────────────────────────────────
SELECT set_config('request.jwt.claim.sub', 'e3000000-0000-0000-0000-000000000093', true);
SET LOCAL ROLE authenticated;

SELECT lives_ok(
  $$INSERT INTO public.unidades (ong_id, nombre, tipo_unidad_id, unidad_superior_id)
    SELECT 'c1000000-0000-0000-0000-000000000093', 'Adolescentes', ministerio,
           'd1000000-0000-0000-0000-000000000093'
    FROM ids$$,
  'The Secretario adds a sub-Unidad below a Unidad that is not archived'
);

SELECT throws_ok(
  $$INSERT INTO public.unidades (ong_id, nombre, tipo_unidad_id, unidad_superior_id)
    SELECT 'c1000000-0000-0000-0000-000000000093', 'Obras', comite,
           'd3000000-0000-0000-0000-000000000093'
    FROM ids$$,
  '23514',
  'Una Unidad archivada no admite sub-Unidades nuevas.',
  'An archived Unidad admits no new sub-Unidades'
);

SELECT throws_ok(
  $$UPDATE public.unidades SET unidad_superior_id = 'd3000000-0000-0000-0000-000000000093'
    WHERE id = 'd4000000-0000-0000-0000-000000000093'$$,
  '23514',
  'Una Unidad archivada no admite sub-Unidades nuevas.',
  'No Unidad moves below an archived Unidad either'
);

SELECT throws_ok(
  $$INSERT INTO public.unidades (ong_id, nombre, tipo_unidad_id, unidad_superior_id)
    SELECT 'c1000000-0000-0000-0000-000000000093', 'Consejo nuevo', consejo, raiz
    FROM ids$$,
  '23514',
  'Elige un Tipo de unidad activo.',
  'A new sub-Unidad takes only an active Tipo de unidad'
);

UPDATE public.unidades SET nombre = 'Ministerio Juvenil'
WHERE id = 'd1000000-0000-0000-0000-000000000093';
SELECT is(
  (SELECT nombre FROM public.unidades WHERE id = 'd1000000-0000-0000-0000-000000000093'),
  'Ministerio Juvenil',
  'The Secretario renames a Unidad'
);

UPDATE public.unidades SET tipo_unidad_id = (SELECT comite FROM ids)
WHERE id = 'd1000000-0000-0000-0000-000000000093';
SELECT is(
  (SELECT tipo_unidad_id FROM public.unidades WHERE id = 'd1000000-0000-0000-0000-000000000093'),
  (SELECT comite FROM ids),
  'The Secretario changes the Tipo de unidad of a Unidad'
);

SELECT throws_ok(
  $$UPDATE public.unidades SET tipo_unidad_id = (SELECT consejo FROM ids)
    WHERE id = 'd1000000-0000-0000-0000-000000000093'$$,
  '23514',
  'Elige un Tipo de unidad activo.',
  'A Unidad cannot change to an inactive Tipo de unidad'
);

SELECT lives_ok(
  $$UPDATE public.unidades SET nombre = 'Consejo de Ancianos'
    WHERE id = 'd2000000-0000-0000-0000-000000000093'$$,
  'A Unidad keeps a Tipo that was deactivated when it is renamed'
);

SELECT throws_ok(
  $$UPDATE public.unidades SET tipo_unidad_id = (SELECT ministerio FROM ids)
    WHERE id = (SELECT raiz FROM ids)$$,
  '23514',
  NULL,
  'The root takes no Tipo de unidad'
);

SELECT throws_ok(
  $$UPDATE public.unidades SET nombre = 'Otra Iglesia' WHERE id = (SELECT raiz FROM ids)$$,
  '23514',
  'La raíz lleva el nombre de la Iglesia: cámbialo en el Perfil de la Iglesia.',
  'The root is not renamed'
);

-- ── An archived Unidad is read, never edited (#102) ──────────────────────
SELECT throws_ok(
  format('UPDATE public.unidades SET %s WHERE id = %L', v.cambio,
         'd3000000-0000-0000-0000-000000000093'),
  '23514',
  'Una Unidad archivada no se edita: conserva su nombre, su Tipo y su lugar.',
  'An archived Unidad is not ' || v.que
)
FROM (VALUES
  ('renamed', $$nombre = 'Obras'$$),
  ('retyped', $$tipo_unidad_id = (SELECT ministerio FROM ids)$$),
  ('moved', $$unidad_superior_id = 'd4000000-0000-0000-0000-000000000093'$$)
) AS v (que, cambio);
SELECT throws_ok(
  $$SELECT public.mover_unidad('d3000000-0000-0000-0000-000000000093',
                               'd4000000-0000-0000-0000-000000000093')$$,
  '23514',
  'Una Unidad archivada no se edita: conserva su nombre, su Tipo y su lugar.',
  'nor moved with the command of the app'
);

-- ── The Administrador ────────────────────────────────────────────────────
SELECT set_config('request.jwt.claim.sub', 'e2000000-0000-0000-0000-000000000093', true);

SELECT lives_ok(
  $$INSERT INTO public.unidades (ong_id, nombre, tipo_unidad_id, unidad_superior_id)
    SELECT 'c1000000-0000-0000-0000-000000000093', 'Coro', ministerio,
           'd4000000-0000-0000-0000-000000000093'
    FROM ids$$,
  'The Administrador adds a sub-Unidad'
);

UPDATE public.unidades SET nombre = 'Ministerio de Alabanza', tipo_unidad_id = (SELECT comite FROM ids)
WHERE id = 'd4000000-0000-0000-0000-000000000093';
SELECT results_eq(
  $$SELECT nombre, tipo_unidad_id FROM public.unidades
    WHERE id = 'd4000000-0000-0000-0000-000000000093'$$,
  $$SELECT 'Ministerio de Alabanza'::text, comite FROM ids$$,
  'The Administrador renames a Unidad and changes its Tipo'
);

-- ── Every other Rol de sistema reads the detail and changes nothing ──────
SELECT set_config('request.jwt.claim.sub', 'e4000000-0000-0000-0000-000000000093', true);
SELECT is(
  (SELECT COUNT(*)::int FROM public.unidades WHERE unidad_superior_id = (SELECT raiz FROM ids)),
  4,
  'A Pastor reads the sub-Unidades of the root'
);
UPDATE public.unidades SET nombre = 'Cambio del Pastor', tipo_unidad_id = (SELECT ministerio FROM ids)
WHERE id = 'd4000000-0000-0000-0000-000000000093';
SELECT throws_ok(
  $$INSERT INTO public.unidades (ong_id, nombre, tipo_unidad_id, unidad_superior_id)
    SELECT 'c1000000-0000-0000-0000-000000000093', 'Del Pastor', ministerio, raiz
    FROM ids$$,
  '42501',
  NULL,
  'A Pastor cannot add a sub-Unidad'
);

SELECT set_config('request.jwt.claim.sub', 'e5000000-0000-0000-0000-000000000093', true);
UPDATE public.unidades SET nombre = 'Cambio del Líder'
WHERE id = 'd4000000-0000-0000-0000-000000000093';
SELECT throws_ok(
  $$INSERT INTO public.unidades (ong_id, nombre, tipo_unidad_id, unidad_superior_id)
    SELECT 'c1000000-0000-0000-0000-000000000093', 'Del Líder', ministerio,
           'd4000000-0000-0000-0000-000000000093'
    FROM ids$$,
  '42501',
  NULL,
  'A Líder de ministerio cannot add a sub-Unidad'
);

SELECT set_config('request.jwt.claim.sub', 'e6000000-0000-0000-0000-000000000093', true);
UPDATE public.unidades SET nombre = 'Cambio del Tesorero'
WHERE id = 'd4000000-0000-0000-0000-000000000093';
SELECT throws_ok(
  $$INSERT INTO public.unidades (ong_id, nombre, tipo_unidad_id, unidad_superior_id)
    SELECT 'c1000000-0000-0000-0000-000000000093', 'Del Tesorero', ministerio, raiz
    FROM ids$$,
  '42501',
  NULL,
  'A Tesorero cannot add a sub-Unidad'
);

SELECT set_config('request.jwt.claim.sub', 'e7000000-0000-0000-0000-000000000093', true);
UPDATE public.unidades SET tipo_unidad_id = (SELECT ministerio FROM ids)
WHERE id = 'd4000000-0000-0000-0000-000000000093';
SELECT throws_ok(
  $$INSERT INTO public.unidades (ong_id, nombre, tipo_unidad_id, unidad_superior_id)
    SELECT 'c1000000-0000-0000-0000-000000000093', 'Del Auditor', ministerio, raiz
    FROM ids$$,
  '42501',
  NULL,
  'An Auditor de la Iglesia cannot add a sub-Unidad'
);

RESET ROLE;

SELECT results_eq(
  $$SELECT nombre, tipo_unidad_id FROM public.unidades
    WHERE id = 'd4000000-0000-0000-0000-000000000093'$$,
  $$SELECT 'Ministerio de Alabanza'::text, comite FROM ids$$,
  'Neither the Pastor, the Líder, the Tesorero nor the Auditor renamed it or changed its Tipo'
);

SELECT is(
  (SELECT COUNT(*)::int FROM public.unidades
   WHERE ong_id = 'c1000000-0000-0000-0000-000000000093' AND unidad_superior_id IS NOT NULL),
  6,
  'Only the sub-Unidades of the Administrador and the Secretario were added'
);

SELECT is(
  (SELECT COUNT(*)::int FROM public.unidades
   WHERE unidad_superior_id = 'd3000000-0000-0000-0000-000000000093'),
  0,
  'The archived Unidad still has no sub-Unidades'
);

SELECT * FROM finish();
ROLLBACK;
