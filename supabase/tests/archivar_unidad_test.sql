-- Archivar Unidad (#97): the Administrador and the Secretario archive a Unidad
-- without active sub-Unidades; its active Cargos end today, by whoever
-- archives it. The root is never archived, nothing is deleted, and an archived
-- Unidad admits no new Cargos nor sub-Unidades.
BEGIN;

SELECT plan(23);

SELECT has_function('public', 'archivar_unidad', ARRAY['uuid'], 'archivar_unidad exists');
SELECT has_trigger('public', 'unidades', 'trg_unidades_alta_en_orden',
  'Adding a Unidad waits for any other change of the Iglesia''s Organigrama');
SELECT has_trigger('public', 'asignaciones_cargo', 'trg_asignaciones_cargo_en_orden',
  'Giving a Cargo waits for any other change of the Iglesia''s Organigrama');

INSERT INTO public.ongs (id, nombre, tipo_organizacion) VALUES
  ('c1000000-0000-0000-0000-000000000097', 'Iglesia Archivar', 'ekklesia'),
  ('c2000000-0000-0000-0000-000000000097', 'Otra Iglesia Archivar', 'ekklesia');

CREATE TEMP TABLE ids ON COMMIT DROP AS
SELECT
  (SELECT id FROM public.unidades
   WHERE ong_id = 'c1000000-0000-0000-0000-000000000097' AND unidad_superior_id IS NULL) AS raiz,
  (SELECT id FROM public.unidades
   WHERE ong_id = 'c2000000-0000-0000-0000-000000000097' AND unidad_superior_id IS NULL) AS otra_raiz,
  (SELECT id FROM public.tipos_unidad
   WHERE ong_id = 'c1000000-0000-0000-0000-000000000097' AND nombre = 'Ministerio') AS ministerio,
  (SELECT id FROM public.tipos_unidad
   WHERE ong_id = 'c2000000-0000-0000-0000-000000000097' AND nombre = 'Ministerio') AS otro_ministerio,
  (SELECT id FROM public.cargos
   WHERE ong_id = 'c1000000-0000-0000-0000-000000000097' AND nombre = 'Líder') AS lider,
  (SELECT id FROM public.cargos
   WHERE ong_id = 'c1000000-0000-0000-0000-000000000097' AND nombre = 'Miembro') AS miembro;
GRANT SELECT ON ids TO authenticated;

-- raíz ─┬─ Jóvenes (d1) ── Adolescentes (d2)
--       ├─ Coro (d3): Ana Líder, Luis Miembro
--       ├─ Diáconos (d4) ── Pro-Templo (d5, archivada)
--       └─ Alabanza (d6)
INSERT INTO public.unidades (id, ong_id, nombre, tipo_unidad_id, unidad_superior_id)
SELECT v.id, 'c1000000-0000-0000-0000-000000000097', v.nombre, ministerio, raiz
FROM ids CROSS JOIN (VALUES
  ('d1000000-0000-0000-0000-000000000097'::uuid, 'Jóvenes'),
  ('d3000000-0000-0000-0000-000000000097'::uuid, 'Coro'),
  ('d4000000-0000-0000-0000-000000000097'::uuid, 'Diáconos'),
  ('d6000000-0000-0000-0000-000000000097'::uuid, 'Alabanza')
) AS v (id, nombre);
INSERT INTO public.unidades (id, ong_id, nombre, tipo_unidad_id, unidad_superior_id)
SELECT v.id, 'c1000000-0000-0000-0000-000000000097', v.nombre, ministerio, v.superior
FROM ids CROSS JOIN (VALUES
  ('d2000000-0000-0000-0000-000000000097'::uuid, 'Adolescentes', 'd1000000-0000-0000-0000-000000000097'::uuid),
  ('d5000000-0000-0000-0000-000000000097'::uuid, 'Pro-Templo', 'd4000000-0000-0000-0000-000000000097'::uuid)
) AS v (id, nombre, superior);
UPDATE public.unidades SET archivada_at = now() WHERE id = 'd5000000-0000-0000-0000-000000000097';
INSERT INTO public.unidades (id, ong_id, nombre, tipo_unidad_id, unidad_superior_id)
SELECT 'd9000000-0000-0000-0000-000000000097', 'c2000000-0000-0000-0000-000000000097', 'Ajena',
       otro_ministerio, otra_raiz
FROM ids;

INSERT INTO public.beneficiarios (id, nombre, apellido, ong_id, condicion) VALUES
  ('p97-ana', 'Ana', 'Pérez', 'c1000000-0000-0000-0000-000000000097', 'miembro_formal'),
  ('p97-luis', 'Luis', 'Gómez', 'c1000000-0000-0000-0000-000000000097', 'congregante');

INSERT INTO public.asignaciones_cargo (ong_id, persona_id, unidad_id, cargo_id)
SELECT 'c1000000-0000-0000-0000-000000000097', v.persona, v.unidad, v.cargo
FROM ids CROSS JOIN LATERAL (VALUES
  ('p97-ana', 'd3000000-0000-0000-0000-000000000097'::uuid, ids.lider),
  ('p97-luis', 'd3000000-0000-0000-0000-000000000097'::uuid, ids.miembro),
  ('p97-ana', 'd1000000-0000-0000-0000-000000000097'::uuid, ids.miembro)
) AS v (persona, unidad, cargo);

-- e2 Administrador · e3 Secretario · e4 Pastor
INSERT INTO auth.users (id, email) VALUES
  ('e2000000-0000-0000-0000-000000000097', 'archivar-admin@example.test'),
  ('e3000000-0000-0000-0000-000000000097', 'archivar-secretario@example.test'),
  ('e4000000-0000-0000-0000-000000000097', 'archivar-pastor@example.test');

CREATE TEMP TABLE quien AS SELECT * FROM (VALUES
  ('e2000000-0000-0000-0000-000000000097'::uuid, 'admin_iglesia'),
  ('e3000000-0000-0000-0000-000000000097', 'secretario'),
  ('e4000000-0000-0000-0000-000000000097', 'pastor')
) AS v (id, rol);
UPDATE public.usuarios_perfiles p
SET ong_id = 'c1000000-0000-0000-0000-000000000097', aprobado = true
FROM quien v WHERE p.id = v.id;
UPDATE public.usuario_roles ur SET rol = v.rol::public.user_role
FROM quien v WHERE ur.usuario_id = v.id;

-- ── The Secretario archives Coro ─────────────────────────────────────────
SELECT set_config('request.jwt.claim.sub', 'e3000000-0000-0000-0000-000000000097', true);
SET LOCAL ROLE authenticated;

SELECT ok(
  (SELECT archivada_at IS NOT NULL
   FROM public.archivar_unidad('d3000000-0000-0000-0000-000000000097')),
  'The Secretario archives Coro, and gets it back archived'
);
SELECT results_eq(
  $$SELECT archivada_por FROM public.unidades WHERE id = 'd3000000-0000-0000-0000-000000000097'$$,
  $$VALUES ('e3000000-0000-0000-0000-000000000097'::uuid)$$,
  'It keeps who archived it'
);
SELECT results_eq(
  $$SELECT persona_id, hasta, terminado_por FROM public.asignaciones_cargo
    WHERE unidad_id = 'd3000000-0000-0000-0000-000000000097' ORDER BY persona_id$$,
  $$VALUES ('p97-ana'::text, public.hoy_en_la_iglesia(), 'e3000000-0000-0000-0000-000000000097'::uuid),
           ('p97-luis', public.hoy_en_la_iglesia(), 'e3000000-0000-0000-0000-000000000097'::uuid)$$,
  'Its active Cargos ended today, by whoever archived it, and none was deleted'
);
SELECT is(
  (SELECT count(*)::int FROM public.asignaciones_cargo
   WHERE persona_id = 'p97-ana' AND hasta IS NULL),
  1,
  'The Cargos of the Persona in other Unidades stay'
);
-- The setup already took the lock of the Iglesia, so holding it proves
-- nothing here: the race itself was checked with two sessions.
SELECT ok(
  pg_get_functiondef('public.unidades_archivar()'::regprocedure)
    LIKE '%pg_advisory_xact_lock(hashtextextended(''organigrama:''%',
  'Archiving takes the lock of the Iglesia'
);

SELECT throws_ok(
  $$SELECT public.archivar_unidad('d1000000-0000-0000-0000-000000000097')$$,
  '23514',
  'No se puede archivar «Jóvenes» mientras tenga sub-Unidades activas: archívalas o muévelas primero.',
  'A Unidad with active sub-Unidades is not archived'
);
SELECT throws_ok(
  $$UPDATE public.unidades SET archivada_at = now() WHERE id = 'd1000000-0000-0000-0000-000000000097'$$,
  '23514',
  'No se puede archivar «Jóvenes» mientras tenga sub-Unidades activas: archívalas o muévelas primero.',
  'nor by updating it directly'
);
SELECT throws_ok(
  $$SELECT public.archivar_unidad((SELECT raiz FROM ids))$$,
  '23514',
  'La raíz del Organigrama no se archiva.',
  'The root is not archived'
);
SELECT throws_ok(
  $$SELECT public.archivar_unidad('d3000000-0000-0000-0000-000000000097')$$,
  '23514',
  'Esa Unidad ya está archivada.',
  'An archived Unidad is not archived again'
);
SELECT ok(
  (SELECT archivada_at IS NOT NULL
   FROM public.archivar_unidad('d4000000-0000-0000-0000-000000000097')),
  'A Unidad whose sub-Unidades are all archived is archived'
);

SELECT throws_ok(
  $$SELECT public.asignar_cargo('p97-luis', 'd3000000-0000-0000-0000-000000000097', (SELECT miembro FROM ids))$$,
  '23514',
  'Una Unidad archivada no admite Cargos nuevos.',
  'The archived Unidad admits no new Cargos'
);
SELECT throws_ok(
  $$INSERT INTO public.unidades (ong_id, nombre, tipo_unidad_id, unidad_superior_id)
    SELECT 'c1000000-0000-0000-0000-000000000097', 'Coro infantil', ministerio,
           'd3000000-0000-0000-0000-000000000097' FROM ids$$,
  '23514',
  'Una Unidad archivada no admite sub-Unidades nuevas.',
  'nor new sub-Unidades'
);
SELECT throws_ok(
  $$UPDATE public.unidades SET archivada_at = NULL WHERE id = 'd5000000-0000-0000-0000-000000000097'$$,
  '23514',
  'Una Unidad archivada sigue archivada: no se reactiva ni cambia la fecha de su archivo.',
  'An archived Unidad is not made active again, so nothing active hangs below an archived one'
);
SELECT throws_ok(
  $$UPDATE public.unidades SET archivada_at = now() - interval '1 day'
    WHERE id = 'd3000000-0000-0000-0000-000000000097'$$,
  '23514',
  'Una Unidad archivada sigue archivada: no se reactiva ni cambia la fecha de su archivo.',
  'nor dated again'
);
SELECT throws_ok(
  $$SELECT public.archivar_unidad('d9000000-0000-0000-0000-000000000097')$$,
  'P0002',
  'No encontramos esa Unidad en el Organigrama de tu Iglesia.',
  'A Unidad of another Iglesia is not found'
);

-- ── The Pastor does not archive ──────────────────────────────────────────
SELECT set_config('request.jwt.claim.sub', 'e4000000-0000-0000-0000-000000000097', true);
SELECT throws_ok(
  $$SELECT public.archivar_unidad('d6000000-0000-0000-0000-000000000097')$$,
  '42501',
  'Solo el Administrador o el Secretario archivan Unidades.',
  'The Pastor does not archive'
);
UPDATE public.unidades SET archivada_at = now() WHERE id = 'd6000000-0000-0000-0000-000000000097';
SELECT is(
  (SELECT archivada_at FROM public.unidades WHERE id = 'd6000000-0000-0000-0000-000000000097'),
  NULL,
  'nor by updating it directly'
);

-- ── The Administrador archives, and still gives Cargos ───────────────────
SELECT set_config('request.jwt.claim.sub', 'e2000000-0000-0000-0000-000000000097', true);
SELECT ok(
  (SELECT archivada_at IS NOT NULL
   FROM public.archivar_unidad('d6000000-0000-0000-0000-000000000097')),
  'The Administrador archives Alabanza'
);
SELECT is(
  (SELECT cargo_id FROM public.asignar_cargo(
     'p97-ana', 'd1000000-0000-0000-0000-000000000097', (SELECT lider FROM ids))),
  (SELECT lider FROM ids),
  'Giving a Cargo that replaces another, with the lock of the Iglesia taken first, still works'
);
SELECT results_eq(
  $$SELECT cargo_id, hasta IS NULL FROM public.asignaciones_cargo
    WHERE persona_id = 'p97-ana' AND unidad_id = 'd1000000-0000-0000-0000-000000000097'
    ORDER BY hasta NULLS LAST$$,
  $$SELECT miembro, false FROM ids UNION ALL SELECT lider, true FROM ids$$,
  'and the Cargo it replaced ended'
);

SELECT * FROM finish();
ROLLBACK;
