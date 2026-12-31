-- Catálogos del Organigrama (#100): the Administrador and the Secretario keep
-- the Tipos de unidad and the Cargos. What is in use (by any Unidad, archived or
-- not, or any assignment, active or ended) is not deleted: it is renamed or
-- deactivated. A catalog is ordered as a whole. The other Roles and the other
-- Iglesias change nothing, and deleting an Iglesia still deletes her catalogs.
BEGIN;

SELECT plan(33);

SELECT has_function('public', 'ordenar_catalogo', ARRAY['text', 'uuid[]', 'bigint[]'],
  'ordenar_catalogo exists');
SELECT has_trigger('public', 'tipos_unidad', 'trg_tipos_unidad_en_uso',
  'A Tipo de unidad in use is not deleted');
SELECT has_trigger('public', 'cargos', 'trg_cargos_en_uso', 'A Cargo in use is not deleted');

INSERT INTO public.ongs (id, nombre, tipo_organizacion) VALUES
  ('c1000000-0000-0000-0000-000000000100', 'Iglesia Catálogos', 'ekklesia'),
  ('c2000000-0000-0000-0000-000000000100', 'Otra Iglesia Catálogos', 'ekklesia'),
  ('c3000000-0000-0000-0000-000000000100', 'Iglesia que se cierra', 'ekklesia');

CREATE TEMP TABLE ids ON COMMIT DROP AS
SELECT
  (SELECT id FROM public.unidades
   WHERE ong_id = 'c1000000-0000-0000-0000-000000000100' AND unidad_superior_id IS NULL) AS raiz,
  (SELECT id FROM public.tipos_unidad
   WHERE ong_id = 'c1000000-0000-0000-0000-000000000100' AND nombre = 'Ministerio') AS ministerio,
  (SELECT id FROM public.tipos_unidad
   WHERE ong_id = 'c1000000-0000-0000-0000-000000000100' AND nombre = 'Consejo') AS consejo,
  (SELECT id FROM public.tipos_unidad
   WHERE ong_id = 'c1000000-0000-0000-0000-000000000100' AND nombre = 'Comité') AS comite,
  (SELECT id FROM public.cargos
   WHERE ong_id = 'c1000000-0000-0000-0000-000000000100' AND nombre = 'Líder') AS lider,
  (SELECT id FROM public.cargos
   WHERE ong_id = 'c1000000-0000-0000-0000-000000000100' AND nombre = 'Anciano') AS anciano,
  (SELECT id FROM public.cargos
   WHERE ong_id = 'c1000000-0000-0000-0000-000000000100' AND nombre = 'Diácono') AS diacono,
  (SELECT id FROM public.cargos
   WHERE ong_id = 'c1000000-0000-0000-0000-000000000100' AND nombre = 'Copastor') AS copastor,
  (SELECT id FROM public.cargos
   WHERE ong_id = 'c2000000-0000-0000-0000-000000000100' AND nombre = 'Miembro') AS otro_miembro;
GRANT SELECT ON ids TO authenticated;

-- raíz ─┬─ Jóvenes (Ministerio): Ana Líder
--       └─ Pro-Templo (Consejo, archivada): Luis was its Anciano, and no longer is
INSERT INTO public.unidades (id, ong_id, nombre, tipo_unidad_id, unidad_superior_id)
SELECT v.id, 'c1000000-0000-0000-0000-000000000100', v.nombre, v.tipo, raiz
FROM ids CROSS JOIN LATERAL (VALUES
  ('d1000000-0000-0000-0000-000000000100'::uuid, 'Jóvenes', ministerio),
  ('d2000000-0000-0000-0000-000000000100'::uuid, 'Pro-Templo', consejo)
) AS v (id, nombre, tipo);

INSERT INTO public.beneficiarios (id, nombre, apellido, ong_id, condicion) VALUES
  ('p100-ana', 'Ana', 'Pérez', 'c1000000-0000-0000-0000-000000000100', 'miembro_formal'),
  ('p100-luis', 'Luis', 'Mora', 'c1000000-0000-0000-0000-000000000100', 'congregante'),
  ('p100-eva', 'Eva', 'Ríos', 'c3000000-0000-0000-0000-000000000100', 'congregante');

INSERT INTO public.asignaciones_cargo (ong_id, persona_id, unidad_id, cargo_id, desde)
SELECT 'c1000000-0000-0000-0000-000000000100', v.persona, v.unidad, v.cargo, '2025-01-05'
FROM ids CROSS JOIN LATERAL (VALUES
  ('p100-ana', 'd1000000-0000-0000-0000-000000000100'::uuid, lider),
  ('p100-luis', 'd2000000-0000-0000-0000-000000000100'::uuid, anciano)
) AS v (persona, unidad, cargo);
UPDATE public.asignaciones_cargo SET hasta = '2026-02-01' WHERE persona_id = 'p100-luis';
UPDATE public.unidades SET archivada_at = now() WHERE id = 'd2000000-0000-0000-0000-000000000100';

-- An Iglesia that will be deleted, with her catalogs in use.
INSERT INTO public.unidades (id, ong_id, nombre, tipo_unidad_id, unidad_superior_id)
SELECT 'd3000000-0000-0000-0000-000000000100', o.id, 'Coro', t.id, r.id
FROM public.ongs o
JOIN public.tipos_unidad t ON t.ong_id = o.id AND t.nombre = 'Ministerio'
JOIN public.unidades r ON r.ong_id = o.id AND r.unidad_superior_id IS NULL
WHERE o.id = 'c3000000-0000-0000-0000-000000000100';
INSERT INTO public.asignaciones_cargo (ong_id, persona_id, unidad_id, cargo_id, desde)
SELECT 'c3000000-0000-0000-0000-000000000100', 'p100-eva', 'd3000000-0000-0000-0000-000000000100', c.id,
       '2025-01-05'
FROM public.cargos c
WHERE c.ong_id = 'c3000000-0000-0000-0000-000000000100' AND c.nombre = 'Líder';

-- e1 Secretario · e2 Pastor · e3 Tesorero · e4 Administrador of the other Iglesia · e5 Administrador
INSERT INTO auth.users (id, email) VALUES
  ('e5000000-0000-0000-0000-000000000100', 'catalogos-admin@example.test'),
  ('e1000000-0000-0000-0000-000000000100', 'catalogos-secretario@example.test'),
  ('e2000000-0000-0000-0000-000000000100', 'catalogos-pastor@example.test'),
  ('e3000000-0000-0000-0000-000000000100', 'catalogos-tesorero@example.test'),
  ('e4000000-0000-0000-0000-000000000100', 'catalogos-otra-admin@example.test');

CREATE TEMP TABLE quien AS SELECT * FROM (VALUES
  ('e1000000-0000-0000-0000-000000000100'::uuid, 'secretario', 'c1000000-0000-0000-0000-000000000100'),
  ('e2000000-0000-0000-0000-000000000100', 'pastor', 'c1000000-0000-0000-0000-000000000100'),
  ('e3000000-0000-0000-0000-000000000100', 'tesorero', 'c1000000-0000-0000-0000-000000000100'),
  ('e4000000-0000-0000-0000-000000000100', 'admin_iglesia', 'c2000000-0000-0000-0000-000000000100'),
  ('e5000000-0000-0000-0000-000000000100', 'admin_iglesia', 'c1000000-0000-0000-0000-000000000100')
) AS v (id, rol, ong);
UPDATE public.usuarios_perfiles p
SET ong_id = v.ong::uuid, aprobado = true
FROM quien v WHERE p.id = v.id;
UPDATE public.usuario_roles ur SET rol = v.rol::public.user_role
FROM quien v WHERE ur.usuario_id = v.id;

-- ── The Pastor and the Tesorero change no catalog ────────────────────────
SELECT set_config('request.jwt.claim.sub', 'e2000000-0000-0000-0000-000000000100', true);
SET LOCAL ROLE authenticated;

SELECT throws_ok(
  $$INSERT INTO public.tipos_unidad (ong_id, nombre)
    VALUES ('c1000000-0000-0000-0000-000000000100', 'Célula')$$,
  '42501', NULL,
  'The Pastor creates no Tipo de unidad'
);
UPDATE public.cargos SET nombre = 'Obispo' WHERE id = (SELECT copastor FROM ids);
DELETE FROM public.cargos WHERE id = (SELECT diacono FROM ids);
SELECT results_eq(
  $$SELECT nombre FROM public.cargos WHERE id IN ((SELECT copastor FROM ids), (SELECT diacono FROM ids))
    ORDER BY orden$$,
  $$VALUES ('Copastor'), ('Diácono')$$,
  'The Pastor renames no Cargo and deletes none'
);
SELECT throws_ok(
  $$SELECT public.ordenar_catalogo('cargos',
      ARRAY(SELECT id FROM public.cargos WHERE ong_id = 'c1000000-0000-0000-0000-000000000100'),
      ARRAY[]::bigint[])$$,
  '42501', 'Solo el Administrador o el Secretario ordenan los catálogos.',
  'The Pastor orders no catalog'
);

SELECT set_config('request.jwt.claim.sub', 'e3000000-0000-0000-0000-000000000100', true);
DELETE FROM public.tipos_unidad WHERE id = (SELECT comite FROM ids);
SELECT ok(
  EXISTS (SELECT 1 FROM public.tipos_unidad WHERE id = (SELECT comite FROM ids)),
  'The Tesorero deletes no Tipo de unidad'
);

-- ── The Administrador of another Iglesia changes nothing here ────────────
SELECT set_config('request.jwt.claim.sub', 'e4000000-0000-0000-0000-000000000100', true);
DELETE FROM public.cargos WHERE id = (SELECT diacono FROM ids);
UPDATE public.tipos_unidad SET activo = false WHERE id = (SELECT comite FROM ids);
RESET ROLE;
SELECT results_eq(
  $$SELECT (SELECT count(*) FROM public.cargos WHERE id = (SELECT diacono FROM ids)),
           (SELECT activo FROM public.tipos_unidad WHERE id = (SELECT comite FROM ids))$$,
  $$VALUES (1::bigint, true)$$,
  'Another Iglesia''s Administrador neither deletes nor deactivates in this one'
);
SELECT set_config('request.jwt.claim.sub', 'e4000000-0000-0000-0000-000000000100', true);
SET LOCAL ROLE authenticated;
SELECT throws_ok(
  $$SELECT public.ordenar_catalogo('cargos',
      ARRAY(SELECT c.id FROM public.cargos c WHERE c.ong_id = 'c2000000-0000-0000-0000-000000000100'
            UNION ALL SELECT diacono FROM ids),
      ARRAY(SELECT c.orden FROM public.cargos c WHERE c.ong_id = 'c2000000-0000-0000-0000-000000000100'
            UNION ALL SELECT 6::bigint))$$,
  '23514', 'El catálogo cambió mientras lo ordenabas. Recarga la página e inténtalo de nuevo.',
  'nor orders it with a Cargo of this Iglesia'
);

-- ── The Secretario: what is in use is not deleted ────────────────────────
SELECT set_config('request.jwt.claim.sub', 'e1000000-0000-0000-0000-000000000100', true);

SELECT throws_ok(
  $$DELETE FROM public.tipos_unidad WHERE id = (SELECT ministerio FROM ids)$$,
  '23514',
  'El Tipo de unidad «Ministerio» está en uso: no se puede borrar. Puedes renombrarlo o desactivarlo.',
  'A Tipo de unidad of an active Unidad is not deleted'
);
SELECT throws_ok(
  $$DELETE FROM public.tipos_unidad WHERE id = (SELECT consejo FROM ids)$$,
  '23514',
  'El Tipo de unidad «Consejo» está en uso: no se puede borrar. Puedes renombrarlo o desactivarlo.',
  'nor one only an archived Unidad has'
);
SELECT throws_ok(
  $$DELETE FROM public.cargos WHERE id = (SELECT lider FROM ids)$$,
  '23514',
  'El Cargo «Líder» está en uso: no se puede borrar. Puedes renombrarlo o desactivarlo.',
  'A Cargo someone has is not deleted'
);
SELECT throws_ok(
  $$DELETE FROM public.cargos WHERE id = (SELECT anciano FROM ids)$$,
  '23514',
  'El Cargo «Anciano» está en uso: no se puede borrar. Puedes renombrarlo o desactivarlo.',
  'nor one that only an ended assignment had: the history keeps it'
);
SELECT results_eq(
  $$SELECT persona_id, hasta IS NULL FROM public.asignaciones_cargo
    WHERE ong_id = 'c1000000-0000-0000-0000-000000000100' ORDER BY persona_id$$,
  $$VALUES ('p100-ana', true), ('p100-luis', false)$$,
  'and every assignment is still there'
);

-- Two elements do not share a name, whatever its case or accents.
SELECT throws_ok(
  $$INSERT INTO public.tipos_unidad (ong_id, nombre) VALUES ('c1000000-0000-0000-0000-000000000100', ' consejo ')$$,
  '23505', NULL,
  'A Tipo de unidad «consejo» is refused next to «Consejo»'
);
SELECT throws_ok(
  $$INSERT INTO public.cargos (ong_id, nombre) VALUES ('c1000000-0000-0000-0000-000000000100', 'LIDER')$$,
  '23505', NULL,
  'and a Cargo «LIDER» next to «Líder»'
);

-- What was never used is deleted.
DELETE FROM public.tipos_unidad WHERE id = (SELECT comite FROM ids);
DELETE FROM public.cargos WHERE id = (SELECT diacono FROM ids);
SELECT results_eq(
  $$SELECT (SELECT count(*) FROM public.tipos_unidad WHERE id = (SELECT comite FROM ids)),
           (SELECT count(*) FROM public.cargos WHERE id = (SELECT diacono FROM ids))$$,
  $$VALUES (0::bigint, 0::bigint)$$,
  'The Secretario deletes a Tipo de unidad and a Cargo nobody ever used'
);

-- What is in use is renamed or deactivated instead, and still shows where it is used.
UPDATE public.tipos_unidad SET nombre = 'Ministerio general', activo = false
WHERE id = (SELECT ministerio FROM ids);
UPDATE public.cargos SET activo = false WHERE id = (SELECT lider FROM ids);
SELECT results_eq(
  $$SELECT t.nombre, t.activo, c.activo
    FROM public.unidades u
    JOIN public.tipos_unidad t ON t.id = u.tipo_unidad_id
    JOIN public.asignaciones_cargo a ON a.unidad_id = u.id AND a.hasta IS NULL
    JOIN public.cargos c ON c.id = a.cargo_id
    WHERE u.id = 'd1000000-0000-0000-0000-000000000100'$$,
  $$VALUES ('Ministerio general', false, false)$$,
  'A Tipo and a Cargo in use are renamed or deactivated, and Jóvenes and Ana keep them'
);
SELECT throws_ok(
  $$INSERT INTO public.unidades (ong_id, nombre, tipo_unidad_id, unidad_superior_id)
    SELECT 'c1000000-0000-0000-0000-000000000100', 'Adolescentes', ministerio, raiz FROM ids$$,
  '23514', 'Elige un Tipo de unidad activo.',
  'but a deactivated Tipo is not given to a new Unidad'
);

-- ── Ordering a catalog ──────────────────────────────────────────────────
SELECT lives_ok(
  $$SELECT public.ordenar_catalogo('cargos',
      ARRAY(SELECT id FROM public.cargos WHERE ong_id = 'c1000000-0000-0000-0000-000000000100'
            ORDER BY orden DESC),
      ARRAY(SELECT orden FROM public.cargos WHERE ong_id = 'c1000000-0000-0000-0000-000000000100'
            ORDER BY orden DESC))$$,
  'The Secretario orders the Cargos as a whole'
);
SELECT results_eq(
  $$SELECT nombre, orden FROM public.cargos
    WHERE ong_id = 'c1000000-0000-0000-0000-000000000100' ORDER BY orden$$,
  $$VALUES ('Miembro', 1::bigint), ('Anciano', 2::bigint), ('Colíder', 3::bigint),
           ('Líder', 4::bigint), ('Copastor', 5::bigint), ('Pastor', 6::bigint)$$,
  'in the order given'
);
-- Another screen read the Cargos before: it moves Anciano above Colíder.
SELECT throws_ok(
  $$SELECT public.ordenar_catalogo('cargos',
      ARRAY(SELECT id FROM public.cargos WHERE ong_id = 'c1000000-0000-0000-0000-000000000100'
            ORDER BY array_position(ARRAY['Pastor', 'Copastor', 'Líder', 'Anciano', 'Colíder', 'Miembro'], nombre)),
      ARRAY[1, 2, 3, 5, 4, 7]::bigint[])$$,
  '23514', 'El catálogo cambió mientras lo ordenabas. Recarga la página e inténtalo de nuevo.',
  'An order from a screen that did not see the last one is refused, so it undoes nothing'
);
SELECT lives_ok(
  $$SELECT public.ordenar_catalogo('tipos_unidad',
      ARRAY[(SELECT consejo FROM ids), (SELECT ministerio FROM ids)], ARRAY[2, 1]::bigint[])$$,
  'and the Tipos de unidad'
);
SELECT results_eq(
  $$SELECT nombre FROM public.tipos_unidad
    WHERE ong_id = 'c1000000-0000-0000-0000-000000000100' ORDER BY orden$$,
  $$VALUES ('Consejo'), ('Ministerio general')$$,
  'in the order given, too'
);
SELECT throws_ok(
  $$SELECT public.ordenar_catalogo('tipos_unidad', ARRAY[(SELECT consejo FROM ids)], ARRAY[1]::bigint[])$$,
  '23514', 'El catálogo cambió mientras lo ordenabas. Recarga la página e inténtalo de nuevo.',
  'An order missing a Tipo is refused'
);
SELECT throws_ok(
  $$SELECT public.ordenar_catalogo('tipos_unidad',
      ARRAY[(SELECT consejo FROM ids), (SELECT consejo FROM ids), (SELECT ministerio FROM ids)],
      ARRAY[1, 1, 2]::bigint[])$$,
  '23514', 'El catálogo cambió mientras lo ordenabas. Recarga la página e inténtalo de nuevo.',
  'and one with a Tipo twice'
);
SELECT throws_ok(
  $$SELECT public.ordenar_catalogo('cargos',
      ARRAY(SELECT id FROM public.cargos WHERE ong_id = 'c1000000-0000-0000-0000-000000000100'
            ORDER BY orden) || (SELECT otro_miembro FROM ids),
      ARRAY(SELECT orden FROM public.cargos WHERE ong_id = 'c1000000-0000-0000-0000-000000000100'
            ORDER BY orden) || 7::bigint)$$,
  '23514', 'El catálogo cambió mientras lo ordenabas. Recarga la página e inténtalo de nuevo.',
  'and one with a Cargo of another Iglesia'
);
SELECT throws_ok(
  $$SELECT public.ordenar_catalogo('unidades', ARRAY[]::uuid[], ARRAY[]::bigint[])$$,
  '22023', 'No existe el catálogo «unidades».',
  'Only the two catalogs are ordered'
);
SELECT results_eq(
  $$SELECT nombre FROM public.cargos
    WHERE ong_id = 'c1000000-0000-0000-0000-000000000100' ORDER BY orden LIMIT 1$$,
  $$VALUES ('Miembro')$$,
  'A refused order changes nothing'
);

-- ── The Administrador keeps them too ────────────────────────────────────
SELECT set_config('request.jwt.claim.sub', 'e5000000-0000-0000-0000-000000000100', true);
INSERT INTO public.cargos (ong_id, nombre, orden) VALUES ('c1000000-0000-0000-0000-000000000100', 'Ujier', 9);
DELETE FROM public.cargos WHERE ong_id = 'c1000000-0000-0000-0000-000000000100' AND nombre = 'Ujier';
SELECT is(
  (SELECT count(*) FROM public.cargos WHERE ong_id = 'c1000000-0000-0000-0000-000000000100' AND nombre = 'Ujier'),
  0::bigint,
  'The Administrador creates a Cargo and deletes it, never used'
);

-- ── Renaming the Iglesia brings back no template Tipo ───────────────────
RESET ROLE;
UPDATE public.ongs SET nombre = 'Iglesia Catálogos Renombrada'
WHERE id = 'c1000000-0000-0000-0000-000000000100';
SELECT results_eq(
  $$SELECT nombre FROM public.tipos_unidad
    WHERE ong_id = 'c1000000-0000-0000-0000-000000000100' ORDER BY orden$$,
  $$VALUES ('Consejo'), ('Ministerio general')$$,
  'Renaming the Iglesia brings back neither the deleted Comité nor the renamed Ministerio'
);

-- ── Deleting an Iglesia still deletes her catalogs ──────────────────────
SELECT lives_ok(
  $$DELETE FROM public.ongs WHERE id = 'c3000000-0000-0000-0000-000000000100'$$,
  'An Iglesia whose catalogs are in use can still be deleted'
);
SELECT results_eq(
  $$SELECT (SELECT count(*) FROM public.tipos_unidad WHERE ong_id = 'c3000000-0000-0000-0000-000000000100'),
           (SELECT count(*) FROM public.cargos WHERE ong_id = 'c3000000-0000-0000-0000-000000000100')$$,
  $$VALUES (0::bigint, 0::bigint)$$,
  'and her catalogs go with her'
);

SELECT * FROM finish();
ROLLBACK;
