-- Condición de membresía (#95): the CHECK on the motivo, the history of every
-- change, and who may change it: the Administrador and the Secretario only,
-- never across tenants. The transition from the mixed state and the copy of
-- cargo_eclesiastico (#105) are tested in tests/local-postgres.
BEGIN;

SELECT plan(34);

SELECT has_column('public', 'beneficiarios', 'condicion', 'Every Persona has a Condición');
SELECT hasnt_column('public', 'beneficiarios', 'cargo_eclesiastico', 'The old cargo is gone (#105)');

SELECT is(
  (SELECT COUNT(*)::int FROM pg_proc
   WHERE pronamespace = 'public'::regnamespace AND prosrc LIKE '%cargo_eclesiastico%'),
  0,
  'No function still reads or writes the old cargo'
);

SELECT is(
  (SELECT COUNT(*)::int FROM pg_class
   WHERE oid IN ('public.condicion_historial'::regclass, 'public.pendientes_revision'::regclass)
     AND relrowsecurity),
  2,
  'Row level security is enabled on the history and on «Pendiente de revisar»'
);

SELECT is(
  (
    SELECT COUNT(*)::int
    FROM pg_policies p
    CROSS JOIN LATERAL (VALUES (p.qual), (p.with_check)) AS e(expr)
    WHERE p.schemaname = 'public'
      AND p.tablename IN ('condicion_historial', 'pendientes_revision')
      AND e.expr IS NOT NULL
      AND e.expr NOT LIKE '%(ong_id = get_user_ong_id())%'
  ),
  0,
  'Every policy on the history and the review list ties the row to the Usuario''s tenant'
);

-- -----------------------------------------------------------------------------
-- Iglesias A and B, ONG C.
-- -----------------------------------------------------------------------------
INSERT INTO public.ongs (id, nombre, tipo_organizacion) VALUES
  ('a1000000-0000-0000-0000-000000000095', 'Iglesia A condición', 'ekklesia'),
  ('b1000000-0000-0000-0000-000000000095', 'Iglesia B condición', 'ekklesia'),
  ('c1000000-0000-0000-0000-000000000095', 'ONG C condición', 'ong');

SELECT throws_ok(
  $$INSERT INTO public.beneficiarios (id, nombre, apellido, ong_id, condicion)
    VALUES ('p95-x1', 'Sin', 'Motivo', 'a1000000-0000-0000-0000-000000000095', 'inactivo')$$,
  '23514',
  NULL,
  'Inactivo needs a motivo'
);

SELECT throws_ok(
  $$INSERT INTO public.beneficiarios (id, nombre, apellido, ong_id, condicion, motivo_inactividad)
    VALUES ('p95-x2', 'Con', 'Motivo', 'a1000000-0000-0000-0000-000000000095', 'congregante', 'otro')$$,
  '23514',
  NULL,
  'Only Inactivo takes a motivo'
);

-- -----------------------------------------------------------------------------
-- Personas of A in every Condición, one of B, and what the transition left to
-- review in A.
-- -----------------------------------------------------------------------------
INSERT INTO public.beneficiarios (id, nombre, apellido, ong_id, condicion, motivo_inactividad) VALUES
  ('p95-a1', 'Ana', 'Visita', 'a1000000-0000-0000-0000-000000000095', 'visitante', NULL),
  ('p95-a2', 'Beto', 'Inactivo', 'a1000000-0000-0000-0000-000000000095', 'inactivo', 'otro'),
  ('p95-a3', 'Carla', 'Bautizada', 'a1000000-0000-0000-0000-000000000095', 'congregante', NULL),
  ('p95-a4', 'Dario', 'Activo', 'a1000000-0000-0000-0000-000000000095', 'congregante', NULL),
  ('p95-a5', 'Elena', 'Lider', 'a1000000-0000-0000-0000-000000000095', 'congregante', NULL),
  ('p95-b1', 'Hugo', 'DeB', 'b1000000-0000-0000-0000-000000000095', 'congregante', NULL);
INSERT INTO public.pendientes_revision (ong_id, persona_id, motivo) VALUES
  ('a1000000-0000-0000-0000-000000000095', 'p95-a2', 'confirmar_motivo_inactividad'),
  ('a1000000-0000-0000-0000-000000000095', 'p95-a3', 'confirmar_condicion'),
  ('b1000000-0000-0000-0000-000000000095', 'p95-b1', 'confirmar_condicion');

INSERT INTO public.beneficiarios (id, nombre, apellido, ong_id) VALUES
  ('p95-a8', 'Ines', 'Nueva', 'a1000000-0000-0000-0000-000000000095'),
  ('p95-c1', 'Juan', 'DeLaOng', 'c1000000-0000-0000-0000-000000000095');

SELECT results_eq(
  $$SELECT persona_id, condicion::text FROM public.condicion_historial
    WHERE persona_id IN ('p95-a8', 'p95-c1')$$,
  $$VALUES ('p95-a8'::text, 'visitante'::text)$$,
  'A new Persona of an Iglesia starts its history as Visitante; an ONG''s rows have none'
);

-- The public registration form (anon) keeps adding Visitantes.
INSERT INTO public.jornadas (id, nombre, activa, ong_id)
VALUES ('j95-a', 'Jornada A', true, 'a1000000-0000-0000-0000-000000000095');
SET LOCAL ROLE anon;

SELECT lives_ok(
  $$INSERT INTO public.beneficiarios (id, nombre, apellido, ong_id, jornada_id)
    VALUES ('p95-a12', 'Olga', 'Registro', 'a1000000-0000-0000-0000-000000000095', 'j95-a')$$,
  'The public registration form registers a Visitante'
);

SELECT throws_ok(
  $$INSERT INTO public.beneficiarios (id, nombre, apellido, ong_id, jornada_id, condicion)
    VALUES ('p95-a13', 'Pia', 'Registro', 'a1000000-0000-0000-0000-000000000095', 'j95-a', 'miembro_formal')$$,
  '42501',
  NULL,
  'The public registration form cannot give another Condición'
);

RESET ROLE;

SELECT results_eq(
  $$SELECT condicion::text, autor FROM public.condicion_historial WHERE persona_id = 'p95-a12'$$,
  $$VALUES ('visitante'::text, NULL::uuid)$$,
  'A public registration starts its history as Visitante, without an author'
);

-- -----------------------------------------------------------------------------
-- Usuarios: a2 Administrador A · a3 Pastor A · a4 Secretario A · a5 Líder A
-- b2 Administrador B · c2 Administrador de la ONG C
-- -----------------------------------------------------------------------------
INSERT INTO auth.users (id, email) VALUES
  ('a2000000-0000-0000-0000-000000000095', 'condicion-a-admin@example.test'),
  ('a3000000-0000-0000-0000-000000000095', 'condicion-a-pastor@example.test'),
  ('a4000000-0000-0000-0000-000000000095', 'condicion-a-secretario@example.test'),
  ('a5000000-0000-0000-0000-000000000095', 'condicion-a-lider@example.test'),
  ('b2000000-0000-0000-0000-000000000095', 'condicion-b-admin@example.test'),
  ('c2000000-0000-0000-0000-000000000095', 'condicion-c-admin@example.test');

UPDATE public.usuarios_perfiles p
SET ong_id = v.ong_id, rol = v.rol::public.user_role, aprobado = true
FROM (VALUES
  ('a2000000-0000-0000-0000-000000000095'::uuid, 'a1000000-0000-0000-0000-000000000095'::uuid, 'admin_iglesia'),
  ('a3000000-0000-0000-0000-000000000095', 'a1000000-0000-0000-0000-000000000095', 'pastor'),
  ('a4000000-0000-0000-0000-000000000095', 'a1000000-0000-0000-0000-000000000095', 'secretario'),
  ('a5000000-0000-0000-0000-000000000095', 'a1000000-0000-0000-0000-000000000095', 'lider_ministerio'),
  ('b2000000-0000-0000-0000-000000000095', 'b1000000-0000-0000-0000-000000000095', 'admin_iglesia'),
  ('c2000000-0000-0000-0000-000000000095', 'c1000000-0000-0000-0000-000000000095', 'administrador')
) AS v(id, ong_id, rol)
WHERE p.id = v.id;

SET LOCAL ROLE authenticated;

-- The Administrador and the Secretario change the Condición.
SELECT set_config('request.jwt.claim.sub', 'a2000000-0000-0000-0000-000000000095', true);

SELECT lives_ok(
  $$SELECT public.cambiar_condicion('p95-a1', 'miembro_formal')$$,
  'The Administrador makes a Visitante a Miembro formal'
);

SELECT results_eq(
  $$SELECT condicion::text, autor FROM public.condicion_historial
    WHERE persona_id = 'p95-a1' AND autor IS NOT NULL$$,
  $$VALUES ('miembro_formal'::text, 'a2000000-0000-0000-0000-000000000095'::uuid)$$,
  'The change is in the history with its author'
);

SELECT lives_ok(
  $$SELECT public.cambiar_condicion('p95-a1', 'miembro_formal')$$,
  'Giving the same Condición again is accepted'
);

SELECT is(
  (SELECT COUNT(*)::int FROM public.condicion_historial WHERE persona_id = 'p95-a1'),
  2,
  '…and adds nothing to the history'
);

SELECT lives_ok(
  $$INSERT INTO public.beneficiarios (id, nombre, apellido, ong_id, condicion)
    VALUES ('p95-a9', 'Karla', 'Formal', 'a1000000-0000-0000-0000-000000000095', 'miembro_formal')$$,
  'The Administrador registers a Persona with the Condición they choose'
);

SELECT throws_ok(
  $$INSERT INTO public.condicion_historial (ong_id, persona_id, condicion)
    VALUES ('a1000000-0000-0000-0000-000000000095', 'p95-a2', 'congregante')$$,
  '42501',
  NULL,
  'Nobody writes the history by hand'
);

SELECT set_config('request.jwt.claim.sub', 'a4000000-0000-0000-0000-000000000095', true);

SELECT throws_ok(
  $$SELECT public.cambiar_condicion('p95-a3', 'inactivo')$$,
  '23514',
  NULL,
  'Inactivo asks for its motivo'
);

SELECT lives_ok(
  $$SELECT public.cambiar_condicion('p95-a3', 'inactivo', 'trasladado')$$,
  'The Secretario marks a Persona Inactiva because she moved'
);

SELECT results_eq(
  $$SELECT
      (SELECT COUNT(*)::int FROM public.pendientes_revision),
      (SELECT COUNT(DISTINCT ong_id)::int FROM public.condicion_historial)$$,
  $$VALUES (2, 1)$$,
  'The Secretario reads the review list and the history of their Iglesia only'
);

-- A Pastor sees the Condición of who serves in their Alcance (#103: Dario leads
-- the Iglesia, Elena serves there) but never changes it.
RESET ROLE;
INSERT INTO public.asignaciones_cargo (ong_id, persona_id, unidad_id, cargo_id)
SELECT u.ong_id, v.persona_id, u.id, c.id
FROM (VALUES ('p95-a4', 'Pastor'), ('p95-a5', 'Miembro')) AS v (persona_id, cargo)
JOIN public.unidades u
  ON u.ong_id = 'a1000000-0000-0000-0000-000000000095' AND u.unidad_superior_id IS NULL
JOIN public.cargos c ON c.ong_id = u.ong_id AND c.nombre = v.cargo;
UPDATE public.usuarios_perfiles SET persona_id = 'p95-a4'
WHERE id = 'a3000000-0000-0000-0000-000000000095';
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'a3000000-0000-0000-0000-000000000095', true);

SELECT is(
  (SELECT condicion::text FROM public.beneficiarios WHERE id = 'p95-a5'),
  'congregante',
  'A Pastor sees the Condición'
);

SELECT throws_ok(
  $$SELECT public.cambiar_condicion('p95-a5', 'miembro_formal')$$,
  '42501',
  NULL,
  'A Pastor cannot change a Condición'
);

SELECT throws_ok(
  $$UPDATE public.beneficiarios SET condicion = 'miembro_formal' WHERE id = 'p95-a5'$$,
  '42501',
  NULL,
  'A Pastor cannot change a Condición by editing the Persona either'
);

SELECT lives_ok(
  $$UPDATE public.beneficiarios SET telefono = '0414-0000000' WHERE id = 'p95-a5'$$,
  'A Pastor still edits the rest of a Persona'
);

SELECT results_eq(
  $$SELECT
      (SELECT COUNT(*)::int FROM public.condicion_historial),
      (SELECT COUNT(*)::int FROM public.pendientes_revision)$$,
  $$VALUES (0, 0)$$,
  'A Pastor reads neither the history nor the review list'
);

SELECT set_config('request.jwt.claim.sub', 'a5000000-0000-0000-0000-000000000095', true);

SELECT lives_ok(
  $$INSERT INTO public.beneficiarios (id, nombre, apellido, ong_id)
    VALUES ('p95-a10', 'Luis', 'Visitante', 'a1000000-0000-0000-0000-000000000095')$$,
  'A Líder de ministerio registers a Visitante'
);

SELECT throws_ok(
  $$INSERT INTO public.beneficiarios (id, nombre, apellido, ong_id, condicion)
    VALUES ('p95-a11', 'Mia', 'Congregante', 'a1000000-0000-0000-0000-000000000095', 'congregante')$$,
  '42501',
  NULL,
  'A Líder de ministerio cannot register anything but a Visitante'
);

-- Isolation.
SELECT set_config('request.jwt.claim.sub', 'b2000000-0000-0000-0000-000000000095', true);

SELECT throws_ok(
  $$SELECT public.cambiar_condicion('p95-a5', 'miembro_formal')$$,
  'P0002',
  NULL,
  'The Administrador of another Iglesia cannot change it'
);

SELECT is(
  (SELECT COUNT(*)::int FROM public.condicion_historial WHERE persona_id LIKE 'p95-a%'),
  0,
  'The Administrador of another Iglesia reads none of its history'
);

SELECT is(
  (SELECT array_agg(id) FROM public.v_miembros_ekklesia),
  ARRAY['p95-b1'],
  'The view of members, recreated in #105, still shows each Usuario their Iglesia only'
);

SELECT set_config('request.jwt.claim.sub', 'c2000000-0000-0000-0000-000000000095', true);

SELECT throws_ok(
  $$SELECT public.cambiar_condicion('p95-c1', 'miembro_formal')$$,
  '42501',
  NULL,
  'An ONG has no Condición de membresía'
);

SELECT is(
  (SELECT COUNT(*)::int FROM public.v_miembros_ekklesia),
  0,
  'An ONG has no members in the view'
);

RESET ROLE;

SELECT results_eq(
  $$SELECT persona_id, condicion::text, autor FROM public.condicion_historial
    WHERE persona_id IN ('p95-a9', 'p95-a10') ORDER BY persona_id$$,
  $$VALUES
    ('p95-a10'::text, 'visitante'::text, 'a5000000-0000-0000-0000-000000000095'::uuid),
    ('p95-a9', 'miembro_formal', 'a2000000-0000-0000-0000-000000000095')$$,
  'Registering a Persona records who gave the first Condición'
);

SELECT is(
  (SELECT condicion::text FROM public.beneficiarios WHERE id = 'p95-a5'),
  'congregante',
  'Nobody without the right role changed the Condición'
);

SELECT * FROM finish();
ROLLBACK;
