-- Cargos (#96): the catalog of an Iglesia and who serves where. One active
-- Cargo per Persona and Unidad, replaced atomically; never for an Inactiva
-- Persona or an archived Unidad; ended with its date and author; and every
-- Cargo of a Persona ends when they become Inactiva.
BEGIN;

SELECT plan(44);

INSERT INTO public.ongs (id, nombre, tipo_organizacion) VALUES
  ('c1000000-0000-0000-0000-000000000096', 'Iglesia Cargos', 'ekklesia'),
  ('c2000000-0000-0000-0000-000000000096', 'Otra Iglesia Cargos', 'ekklesia'),
  ('c3000000-0000-0000-0000-000000000096', 'ONG Cargos', 'ong');

-- ── The template ──────────────────────────────────────────────────────────
SELECT is(
  (SELECT string_agg(nombre, ',' ORDER BY orden) FROM public.cargos
   WHERE ong_id = 'c1000000-0000-0000-0000-000000000096' AND es_liderazgo),
  'Pastor,Copastor,Líder,Colíder',
  'A new Iglesia gets the Cargos of leadership of the template'
);
SELECT is(
  (SELECT string_agg(nombre, ',' ORDER BY orden) FROM public.cargos
   WHERE ong_id = 'c1000000-0000-0000-0000-000000000096' AND NOT es_liderazgo),
  'Anciano,Diácono,Miembro',
  'and the other Cargos of the template'
);
SELECT is(
  (SELECT count(*)::int FROM public.cargos WHERE ong_id = 'c3000000-0000-0000-0000-000000000096'),
  0,
  'An ONG gets no Cargos'
);

INSERT INTO public.cargos (id, ong_id, nombre, orden, activo) VALUES
  ('e9000000-0000-0000-0000-000000000096', 'c1000000-0000-0000-0000-000000000096', 'Ujier', 8, false);

CREATE TEMP TABLE ids ON COMMIT DROP AS
SELECT
  (SELECT id FROM public.unidades
   WHERE ong_id = 'c1000000-0000-0000-0000-000000000096' AND unidad_superior_id IS NULL) AS raiz,
  (SELECT id FROM public.unidades
   WHERE ong_id = 'c2000000-0000-0000-0000-000000000096' AND unidad_superior_id IS NULL) AS otra_raiz,
  (SELECT id FROM public.tipos_unidad
   WHERE ong_id = 'c1000000-0000-0000-0000-000000000096' AND nombre = 'Ministerio') AS ministerio,
  (SELECT id FROM public.cargos
   WHERE ong_id = 'c1000000-0000-0000-0000-000000000096' AND nombre = 'Líder') AS lider,
  (SELECT id FROM public.cargos
   WHERE ong_id = 'c1000000-0000-0000-0000-000000000096' AND nombre = 'Miembro') AS miembro,
  (SELECT id FROM public.cargos
   WHERE ong_id = 'c1000000-0000-0000-0000-000000000096' AND nombre = 'Diácono') AS diacono;
GRANT SELECT ON ids TO authenticated;

-- raíz ─┬─ Jóvenes (m1)
--       └─ Pro-Templo (m2, archivada)
INSERT INTO public.unidades (id, ong_id, nombre, tipo_unidad_id, unidad_superior_id)
SELECT v.id, 'c1000000-0000-0000-0000-000000000096', v.nombre, ministerio, raiz
FROM ids CROSS JOIN (VALUES
  ('d1000000-0000-0000-0000-000000000096'::uuid, 'Jóvenes'),
  ('d2000000-0000-0000-0000-000000000096'::uuid, 'Pro-Templo')
) AS v (id, nombre);
UPDATE public.unidades SET archivada_at = now() WHERE id = 'd2000000-0000-0000-0000-000000000096';

INSERT INTO public.beneficiarios (id, nombre, apellido, ong_id, condicion, motivo_inactividad) VALUES
  ('p96-ana', 'Ana', 'Pérez', 'c1000000-0000-0000-0000-000000000096', 'miembro_formal', NULL),
  ('p96-luis', 'Luis', 'Gómez', 'c1000000-0000-0000-0000-000000000096', 'congregante', NULL),
  ('p96-rosa', 'Rosa', 'Pérez', 'c1000000-0000-0000-0000-000000000096', 'inactivo', 'otro'),
  ('p96-ajena', 'Eva', 'Pérez', 'c2000000-0000-0000-0000-000000000096', 'congregante', NULL);

-- e2 Administrador · e3 Secretario · e4 Pastor · e5 Tesorero · e6 Administrador of the other Iglesia
-- e7 Auditor · e8 Líder de ministerio
INSERT INTO auth.users (id, email) VALUES
  ('e7000000-0000-0000-0000-000000000096', 'cargos-auditor@example.test'),
  ('e8000000-0000-0000-0000-000000000096', 'cargos-lider@example.test'),
  ('e2000000-0000-0000-0000-000000000096', 'cargos-admin@example.test'),
  ('e3000000-0000-0000-0000-000000000096', 'cargos-secretario@example.test'),
  ('e4000000-0000-0000-0000-000000000096', 'cargos-pastor@example.test'),
  ('e5000000-0000-0000-0000-000000000096', 'cargos-tesorero@example.test'),
  ('e6000000-0000-0000-0000-000000000096', 'cargos-otra@example.test');

CREATE TEMP TABLE quien AS SELECT * FROM (VALUES
  ('e2000000-0000-0000-0000-000000000096'::uuid, 'c1000000-0000-0000-0000-000000000096'::uuid, 'admin_iglesia'),
  ('e3000000-0000-0000-0000-000000000096', 'c1000000-0000-0000-0000-000000000096', 'secretario'),
  ('e4000000-0000-0000-0000-000000000096', 'c1000000-0000-0000-0000-000000000096', 'pastor'),
  ('e5000000-0000-0000-0000-000000000096', 'c1000000-0000-0000-0000-000000000096', 'tesorero'),
  ('e6000000-0000-0000-0000-000000000096', 'c2000000-0000-0000-0000-000000000096', 'admin_iglesia'),
  ('e7000000-0000-0000-0000-000000000096', 'c1000000-0000-0000-0000-000000000096', 'auditor_iglesia'),
  ('e8000000-0000-0000-0000-000000000096', 'c1000000-0000-0000-0000-000000000096', 'lider_ministerio')
) AS v (id, ong_id, rol);
UPDATE public.usuarios_perfiles p
SET ong_id = v.ong_id, aprobado = true
FROM quien v WHERE p.id = v.id;
UPDATE public.usuario_roles ur SET rol = v.rol::public.user_role
FROM quien v WHERE ur.usuario_id = v.id;

CREATE TEMP TABLE primera (LIKE public.asignaciones_cargo) ON COMMIT DROP;
CREATE TEMP TABLE terminada (LIKE public.asignaciones_cargo) ON COMMIT DROP;
GRANT ALL ON primera, terminada TO authenticated;

-- ── The Secretario assigns ────────────────────────────────────────────────
SELECT set_config('request.jwt.claim.sub', 'e3000000-0000-0000-0000-000000000096', true);
SET LOCAL ROLE authenticated;

INSERT INTO primera
SELECT * FROM public.asignar_cargo('p96-ana', 'd1000000-0000-0000-0000-000000000096', (SELECT lider FROM ids));

SELECT ok(
  (SELECT cargo_id = (SELECT lider FROM ids) AND desde = public.hoy_en_la_iglesia() AND hasta IS NULL
          AND creado_por = 'e3000000-0000-0000-0000-000000000096' FROM primera),
  'The Secretario gives Ana the Cargo of Líder in Jóvenes, from today and by them'
);
SELECT is(
  (SELECT id FROM public.asignar_cargo('p96-ana', 'd1000000-0000-0000-0000-000000000096', (SELECT lider FROM ids))),
  (SELECT id FROM primera),
  'The same Cargo again changes nothing'
);

SELECT isnt(
  (SELECT id FROM public.asignar_cargo('p96-ana', 'd1000000-0000-0000-0000-000000000096', (SELECT miembro FROM ids))),
  (SELECT id FROM primera),
  'Another Cargo in the same Unidad starts a new assignment'
);
SELECT ok(
  (SELECT hasta = public.hoy_en_la_iglesia() AND terminado_por = 'e3000000-0000-0000-0000-000000000096'
   FROM public.asignaciones_cargo WHERE id = (SELECT id FROM primera)),
  'and the Cargo it replaces ends today, by whoever replaced it'
);
SELECT is(
  (SELECT count(*)::int FROM public.asignaciones_cargo
   WHERE persona_id = 'p96-ana' AND unidad_id = 'd1000000-0000-0000-0000-000000000096' AND hasta IS NULL),
  1,
  'A Persona keeps one active Cargo per Unidad'
);

SELECT lives_ok(
  $$SELECT public.asignar_cargo('p96-ana', (SELECT raiz FROM ids), (SELECT lider FROM ids))$$,
  'A Persona may have Cargos in several Unidades'
);
SELECT lives_ok(
  $$SELECT public.asignar_cargo('p96-luis', (SELECT raiz FROM ids), (SELECT lider FROM ids))$$,
  'A Unidad may have several leaders at once'
);

SELECT throws_ok(
  $$SELECT public.asignar_cargo('p96-rosa', 'd1000000-0000-0000-0000-000000000096', (SELECT miembro FROM ids))$$,
  '23514',
  'Una Persona Inactiva no recibe Cargos nuevos.',
  'An Inactiva Persona takes no new Cargo'
);
SELECT throws_ok(
  $$SELECT public.asignar_cargo('p96-luis', 'd2000000-0000-0000-0000-000000000096', (SELECT miembro FROM ids))$$,
  '23514',
  'Una Unidad archivada no admite Cargos nuevos.',
  'An archived Unidad takes no new Cargo'
);
SELECT throws_ok(
  $$SELECT public.asignar_cargo('p96-luis', (SELECT raiz FROM ids), 'e9000000-0000-0000-0000-000000000096')$$,
  '23514',
  'Elige un Cargo activo del catálogo.',
  'A deactivated Cargo is not given, and the Cargo it would replace stays'
);
SELECT is(
  (SELECT cargo_id FROM public.asignaciones_cargo
   WHERE persona_id = 'p96-luis' AND unidad_id = (SELECT raiz FROM ids) AND hasta IS NULL),
  (SELECT lider FROM ids),
  'A failed replacement leaves the current Cargo active'
);
SELECT throws_ok(
  $$SELECT public.asignar_cargo('p96-ajena', 'd1000000-0000-0000-0000-000000000096', (SELECT miembro FROM ids))$$,
  'P0002',
  'No encontramos a esa Persona en tu Iglesia.',
  'A Persona of another Iglesia takes no Cargo here'
);
SELECT throws_ok(
  $$SELECT public.asignar_cargo('p96-luis', (SELECT otra_raiz FROM ids), (SELECT miembro FROM ids))$$,
  '42501',
  NULL,
  'A Unidad of another Iglesia takes no Cargo from here'
);

-- ── Ending a Cargo ────────────────────────────────────────────────────────
INSERT INTO terminada
SELECT * FROM public.terminar_cargo(
  (SELECT id FROM public.asignaciones_cargo
   WHERE persona_id = 'p96-luis' AND unidad_id = (SELECT raiz FROM ids) AND hasta IS NULL)
);
SELECT ok(
  (SELECT hasta = public.hoy_en_la_iglesia() AND terminado_por = 'e3000000-0000-0000-0000-000000000096' FROM terminada),
  'Ending a Cargo keeps today and whoever ended it'
);
SELECT throws_ok(
  format('SELECT public.terminar_cargo(%L)', (SELECT id FROM terminada)),
  'P0002',
  'Ese Cargo ya terminó o no es de tu Iglesia.',
  'An ended Cargo does not end again'
);
SELECT throws_ok(
  format(
    'UPDATE public.asignaciones_cargo SET cargo_id = %L WHERE id = %L',
    (SELECT diacono FROM ids),
    (SELECT id FROM public.asignaciones_cargo WHERE persona_id = 'p96-ana' AND unidad_id = (SELECT raiz FROM ids) AND hasta IS NULL)
  ),
  '23514',
  'Un Cargo asignado no cambia: se termina y se asigna otro.',
  'An assignment is not edited: it ends and another one starts'
);
SELECT throws_ok(
  $$DELETE FROM public.asignaciones_cargo WHERE persona_id = 'p96-ana'$$,
  '42501',
  NULL,
  'Assignments are never deleted'
);
RESET ROLE;
SELECT throws_ok(
  $$INSERT INTO public.asignaciones_cargo (ong_id, persona_id, unidad_id, cargo_id)
    SELECT 'c1000000-0000-0000-0000-000000000096', 'p96-ana', raiz, diacono FROM ids$$,
  '23505',
  NULL,
  'The base itself keeps one active Cargo per Persona and Unidad'
);

-- ── Who reads and who writes ──────────────────────────────────────────────
SELECT set_config('request.jwt.claim.sub', 'e4000000-0000-0000-0000-000000000096', true);
SET LOCAL ROLE authenticated;
SELECT throws_ok(
  $$SELECT public.asignar_cargo('p96-luis', 'd1000000-0000-0000-0000-000000000096', (SELECT miembro FROM ids))$$,
  '42501',
  'Esa Unidad está fuera de tu Alcance.',
  'A Pastor without Alcance assigns no Cargo (#102: alcance_test)'
);
SELECT throws_ok(
  format('SELECT public.terminar_cargo(%L)', (SELECT id FROM primera)),
  'P0002',
  'Ese Cargo ya terminó o no es de tu Iglesia.',
  'nor ends one'
);
SELECT throws_ok(
  $$INSERT INTO public.asignaciones_cargo (ong_id, persona_id, unidad_id, cargo_id)
    SELECT 'c1000000-0000-0000-0000-000000000096', 'p96-luis', 'd1000000-0000-0000-0000-000000000096', miembro FROM ids$$,
  '42501',
  NULL,
  'RLS refuses a direct assignment from a Pastor'
);
UPDATE public.asignaciones_cargo SET hasta = public.hoy_en_la_iglesia() WHERE persona_id = 'p96-ana';
RESET ROLE;
SELECT is(
  (SELECT count(*)::int FROM public.asignaciones_cargo WHERE persona_id = 'p96-ana' AND hasta IS NULL),
  2,
  'RLS lets a Pastor end no Cargo directly'
);
SET LOCAL ROLE authenticated;
SELECT is(
  (SELECT string_agg(c.nombre, ',' ORDER BY c.nombre, a.persona_id) FROM public.asignaciones_cargo a
   JOIN public.cargos c ON c.id = a.cargo_id),
  'Líder',
  'A Pastor without Alcance reads only who leads today'
);
SELECT is(
  (SELECT count(*)::int FROM public.cargos),
  8,
  'Any Usuario of the Iglesia reads its catalog'
);
SELECT throws_ok(
  $$INSERT INTO public.cargos (ong_id, nombre, orden)
    VALUES ('c1000000-0000-0000-0000-000000000096', 'Tesorero de Unidad', 9)$$,
  '42501',
  NULL,
  'A Pastor does not add Cargos to the catalog'
);
UPDATE public.cargos SET activo = false WHERE nombre = 'Miembro';
SELECT is(
  (SELECT activo FROM public.cargos WHERE nombre = 'Miembro'),
  true,
  'nor changes them'
);

SELECT set_config('request.jwt.claim.sub', 'e8000000-0000-0000-0000-000000000096', true);
SELECT is(
  (SELECT count(*)::int FROM public.asignaciones_cargo),
  1,
  'and so does a Líder de ministerio without Alcance'
);

SELECT set_config('request.jwt.claim.sub', 'e7000000-0000-0000-0000-000000000096', true);
SELECT is(
  (SELECT count(*)::int FROM public.asignaciones_cargo),
  4,
  'The Auditor reads every assignment of the Iglesia'
);

SELECT set_config('request.jwt.claim.sub', 'e2000000-0000-0000-0000-000000000096', true);
SELECT is(
  (SELECT count(*)::int FROM public.asignaciones_cargo),
  4,
  'The Administrador reads every assignment of the Iglesia'
);

SELECT set_config('request.jwt.claim.sub', 'e3000000-0000-0000-0000-000000000096', true);
SELECT is(
  (SELECT count(*)::int FROM public.asignaciones_cargo),
  4,
  'The Secretario reads every assignment of the Iglesia'
);
SELECT lives_ok(
  $$INSERT INTO public.cargos (ong_id, nombre, orden)
    VALUES ('c1000000-0000-0000-0000-000000000096', 'Tesorero de Unidad', 9)$$,
  'The Secretario adds a Cargo to the catalog'
);

SELECT set_config('request.jwt.claim.sub', 'e5000000-0000-0000-0000-000000000096', true);
SELECT is(
  (SELECT count(*)::int FROM public.asignaciones_cargo),
  4,
  'The Tesorero reads every assignment of the Iglesia'
);

SELECT set_config('request.jwt.claim.sub', 'e6000000-0000-0000-0000-000000000096', true);
SELECT is(
  (SELECT count(*)::int FROM public.asignaciones_cargo),
  0,
  'An Administrador of another Iglesia reads none of them'
);
SELECT is(
  (SELECT count(*)::int FROM public.buscar_personas_iglesia('Pérez')),
  1,
  'The search never crosses into another Iglesia'
);

-- ── The search ────────────────────────────────────────────────────────────
SELECT set_config('request.jwt.claim.sub', 'e4000000-0000-0000-0000-000000000096', true);
SELECT results_eq(
  $$SELECT * FROM public.buscar_personas_iglesia('pérez')$$,
  $$VALUES ('p96-ana'::text, 'Ana Pérez'::text, 'miembro_formal'::public.condicion_membresia)$$,
  'The search of the whole Iglesia gives only id, name and Condición, and no Inactivas'
);
SELECT is(
  (SELECT string_agg(id, ',' ORDER BY id) FROM public.buscar_personas_iglesia('PEREZ')),
  'p96-ana',
  'Case and accents do not matter in the search'
);
SELECT is(
  (SELECT count(*)::int FROM public.buscar_personas_iglesia('%%')),
  0,
  'A wildcard is searched as text'
);
SELECT is(
  (SELECT count(*)::int FROM public.buscar_personas_iglesia('P')),
  0,
  'The search waits for two letters'
);

-- ── Inactiva ──────────────────────────────────────────────────────────────
SELECT set_config('request.jwt.claim.sub', 'e2000000-0000-0000-0000-000000000096', true);
SELECT public.cambiar_condicion('p96-ana', 'inactivo', 'trasladado');
RESET ROLE;
SELECT is(
  (SELECT count(*)::int FROM public.asignaciones_cargo WHERE persona_id = 'p96-ana' AND hasta IS NULL),
  0,
  'A Persona who becomes Inactiva leaves all their Cargos'
);
SELECT is(
  (SELECT count(*)::int FROM public.asignaciones_cargo
   WHERE persona_id = 'p96-ana' AND hasta = public.hoy_en_la_iglesia()
     AND terminado_por = 'e2000000-0000-0000-0000-000000000096'),
  2,
  'today, with whoever changed the Condición as their author'
);
SELECT is(
  (SELECT count(*)::int FROM public.buscar_personas_iglesia('pérez')),
  0,
  'and no longer shows up in the search'
);

SELECT * FROM finish();
ROLLBACK;
