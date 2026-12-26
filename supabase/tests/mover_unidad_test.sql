-- Mover Unidad (#94): the Administrador and the Secretario move a Unidad below
-- another one and its whole branch moves with it. The root does not move, and
-- no Unidad lands inside its own branch, below an archived Unidad or in
-- another Iglesia. One move at a time per Iglesia.
BEGIN;

SELECT plan(14);

SELECT has_function('public', 'mover_unidad', ARRAY['uuid', 'uuid'], 'mover_unidad exists');

INSERT INTO public.ongs (id, nombre, tipo_organizacion) VALUES
  ('c1000000-0000-0000-0000-000000000094', 'Iglesia Mover', 'ekklesia'),
  ('c2000000-0000-0000-0000-000000000094', 'Otra Iglesia Mover', 'ekklesia');

CREATE TEMP TABLE ids ON COMMIT DROP AS
SELECT
  (SELECT id FROM public.unidades
   WHERE ong_id = 'c1000000-0000-0000-0000-000000000094' AND unidad_superior_id IS NULL) AS raiz,
  (SELECT id FROM public.unidades
   WHERE ong_id = 'c2000000-0000-0000-0000-000000000094' AND unidad_superior_id IS NULL) AS otra_raiz,
  (SELECT id FROM public.tipos_unidad
   WHERE ong_id = 'c1000000-0000-0000-0000-000000000094' AND nombre = 'Ministerio') AS ministerio,
  (SELECT id FROM public.tipos_unidad
   WHERE ong_id = 'c2000000-0000-0000-0000-000000000094' AND nombre = 'Ministerio') AS otro_ministerio;
GRANT SELECT ON ids TO authenticated;

-- raíz ─┬─ Jóvenes (m1) ── Adolescentes (m2) ── Células (m3)
--       ├─ Alabanza (m4)
--       └─ Pro-Templo (m5, archivada)
INSERT INTO public.unidades (id, ong_id, nombre, tipo_unidad_id, unidad_superior_id)
SELECT 'd1000000-0000-0000-0000-000000000094', 'c1000000-0000-0000-0000-000000000094', 'Jóvenes', ministerio, raiz FROM ids;
INSERT INTO public.unidades (id, ong_id, nombre, tipo_unidad_id, unidad_superior_id)
SELECT 'd2000000-0000-0000-0000-000000000094', 'c1000000-0000-0000-0000-000000000094', 'Adolescentes', ministerio,
       'd1000000-0000-0000-0000-000000000094' FROM ids;
INSERT INTO public.unidades (id, ong_id, nombre, tipo_unidad_id, unidad_superior_id)
SELECT 'd3000000-0000-0000-0000-000000000094', 'c1000000-0000-0000-0000-000000000094', 'Células', ministerio,
       'd2000000-0000-0000-0000-000000000094' FROM ids;
INSERT INTO public.unidades (id, ong_id, nombre, tipo_unidad_id, unidad_superior_id)
SELECT v.id, 'c1000000-0000-0000-0000-000000000094', v.nombre, ministerio, raiz
FROM ids CROSS JOIN (VALUES
  ('d4000000-0000-0000-0000-000000000094'::uuid, 'Alabanza'),
  ('d5000000-0000-0000-0000-000000000094'::uuid, 'Pro-Templo')
) AS v (id, nombre);
UPDATE public.unidades SET archivada_at = now() WHERE id = 'd5000000-0000-0000-0000-000000000094';
-- A Unidad of the other Iglesia.
INSERT INTO public.unidades (id, ong_id, nombre, tipo_unidad_id, unidad_superior_id)
SELECT 'd9000000-0000-0000-0000-000000000094', 'c2000000-0000-0000-0000-000000000094', 'Ajena', otro_ministerio, otra_raiz
FROM ids;

-- e2 Administrador · e3 Secretario · e4 Pastor
INSERT INTO auth.users (id, email) VALUES
  ('e2000000-0000-0000-0000-000000000094', 'mover-admin@example.test'),
  ('e3000000-0000-0000-0000-000000000094', 'mover-secretario@example.test'),
  ('e4000000-0000-0000-0000-000000000094', 'mover-pastor@example.test');

CREATE TEMP TABLE quien AS SELECT * FROM (VALUES
  ('e2000000-0000-0000-0000-000000000094'::uuid, 'admin_iglesia'),
  ('e3000000-0000-0000-0000-000000000094', 'secretario'),
  ('e4000000-0000-0000-0000-000000000094', 'pastor')
) AS v (id, rol);
UPDATE public.usuarios_perfiles p
SET ong_id = 'c1000000-0000-0000-0000-000000000094', aprobado = true
FROM quien v WHERE p.id = v.id;
UPDATE public.usuario_roles ur SET rol = v.rol::public.user_role
FROM quien v WHERE ur.usuario_id = v.id;

-- ── The Secretario ───────────────────────────────────────────────────────
SELECT set_config('request.jwt.claim.sub', 'e3000000-0000-0000-0000-000000000094', true);
SET LOCAL ROLE authenticated;

SELECT is(
  (SELECT unidad_superior_id FROM public.mover_unidad(
     'd2000000-0000-0000-0000-000000000094', 'd4000000-0000-0000-0000-000000000094')),
  'd4000000-0000-0000-0000-000000000094'::uuid,
  'The Secretario moves Adolescentes below Alabanza, and gets it back as it is now'
);

SELECT results_eq(
  $$SELECT unidad_superior_id FROM public.unidades
    WHERE id = 'd3000000-0000-0000-0000-000000000094'$$,
  $$VALUES ('d2000000-0000-0000-0000-000000000094'::uuid)$$,
  'Its branch moved with it: Células still hangs from Adolescentes'
);

-- Adding the Unidades of the setup already took the lock of the Iglesia
-- (#97), so holding it would prove nothing here.
SELECT ok(
  pg_get_functiondef('public.unidades_movimiento_en_orden()'::regprocedure)
    LIKE '%pg_advisory_xact_lock(hashtextextended(''organigrama:''%',
  'A move takes the lock of the Iglesia'
);

SELECT throws_ok(
  $$SELECT public.mover_unidad('d4000000-0000-0000-0000-000000000094', 'd4000000-0000-0000-0000-000000000094')$$,
  '23514',
  'Una Unidad no puede quedar dentro de sí misma ni de sus sub-unidades.',
  'A Unidad does not move inside itself'
);

SELECT throws_ok(
  $$SELECT public.mover_unidad('d4000000-0000-0000-0000-000000000094', 'd3000000-0000-0000-0000-000000000094')$$,
  '23514',
  'Una Unidad no puede quedar dentro de sí misma ni de sus sub-unidades.',
  'A Unidad does not move inside its own branch'
);

SELECT throws_ok(
  $$SELECT public.mover_unidad('d1000000-0000-0000-0000-000000000094', 'd5000000-0000-0000-0000-000000000094')$$,
  '23514',
  'Una Unidad archivada no admite sub-Unidades nuevas.',
  'A Unidad does not move below an archived one'
);

SELECT throws_ok(
  $$SELECT public.mover_unidad(raiz, 'd1000000-0000-0000-0000-000000000094') FROM ids$$,
  '23514',
  'La raíz de la Iglesia no se mueve.',
  'The root does not move'
);

SELECT throws_ok(
  $$SELECT public.mover_unidad('d1000000-0000-0000-0000-000000000094', 'd9000000-0000-0000-0000-000000000094')$$,
  '23514',
  'Elige una Unidad superior del Organigrama de tu Iglesia.',
  'A Unidad does not move into another Iglesia'
);

SELECT throws_ok(
  $$SELECT public.mover_unidad('d9000000-0000-0000-0000-000000000094', 'd1000000-0000-0000-0000-000000000094')$$,
  'P0002',
  'No encontramos esa Unidad en el Organigrama de tu Iglesia.',
  'A Unidad of another Iglesia is not found'
);

-- ── The Pastor ───────────────────────────────────────────────────────────
SELECT set_config('request.jwt.claim.sub', 'e4000000-0000-0000-0000-000000000094', true);

SELECT throws_ok(
  $$SELECT public.mover_unidad('d1000000-0000-0000-0000-000000000094', 'd4000000-0000-0000-0000-000000000094')$$,
  '42501',
  'Solo el Administrador o el Secretario cambian las Unidades del Organigrama.',
  'A Pastor does not move Unidades'
);

-- ── The Administrador ────────────────────────────────────────────────────
SELECT set_config('request.jwt.claim.sub', 'e2000000-0000-0000-0000-000000000094', true);

SELECT lives_ok(
  $$SELECT public.mover_unidad('d2000000-0000-0000-0000-000000000094', 'd1000000-0000-0000-0000-000000000094')$$,
  'The Administrador moves Adolescentes back below Jóvenes'
);

RESET ROLE;

SELECT results_eq(
  $$SELECT id, unidad_superior_id FROM public.unidades
    WHERE id IN ('d1000000-0000-0000-0000-000000000094', 'd2000000-0000-0000-0000-000000000094',
                 'd3000000-0000-0000-0000-000000000094')
    ORDER BY id$$,
  $$SELECT v.id, v.superior FROM ids CROSS JOIN LATERAL (VALUES
      ('d1000000-0000-0000-0000-000000000094'::uuid, ids.raiz),
      ('d2000000-0000-0000-0000-000000000094'::uuid, 'd1000000-0000-0000-0000-000000000094'::uuid),
      ('d3000000-0000-0000-0000-000000000094'::uuid, 'd2000000-0000-0000-0000-000000000094'::uuid)
    ) AS v (id, superior) ORDER BY v.id$$,
  'Jóvenes, Adolescentes and Células are back where they started'
);

SELECT has_trigger('public', 'unidades', 'trg_unidades_movimiento_en_orden', 'Moves of Unidades wait for each other');

SELECT * FROM finish();
ROLLBACK;
