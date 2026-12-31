-- Registrar Visitante nuevo con Cargo (#98): the Administrador and the
-- Secretario register a Persona who is not in the Iglesia yet, as Visitante,
-- and give her a Cargo in one step. If the Cargo is refused, no Persona stays.
BEGIN;

SELECT plan(19);

SELECT has_function('public', 'registrar_visitante_con_cargo',
  ARRAY['text', 'text', 'date', 'uuid', 'uuid'], 'registrar_visitante_con_cargo exists');

INSERT INTO public.ongs (id, nombre, tipo_organizacion) VALUES
  ('c1000000-0000-0000-0000-000000000098', 'Iglesia Visitantes', 'ekklesia'),
  ('c2000000-0000-0000-0000-000000000098', 'Otra Iglesia Visitantes', 'ekklesia');

INSERT INTO public.cargos (id, ong_id, nombre, orden, activo) VALUES
  ('e9000000-0000-0000-0000-000000000098', 'c1000000-0000-0000-0000-000000000098', 'Ujier', 8, false);

CREATE TEMP TABLE ids ON COMMIT DROP AS
SELECT
  (SELECT id FROM public.unidades
   WHERE ong_id = 'c1000000-0000-0000-0000-000000000098' AND unidad_superior_id IS NULL) AS raiz,
  (SELECT id FROM public.unidades
   WHERE ong_id = 'c2000000-0000-0000-0000-000000000098' AND unidad_superior_id IS NULL) AS otra_raiz,
  (SELECT id FROM public.tipos_unidad
   WHERE ong_id = 'c1000000-0000-0000-0000-000000000098' AND nombre = 'Ministerio') AS ministerio,
  (SELECT id FROM public.cargos
   WHERE ong_id = 'c1000000-0000-0000-0000-000000000098' AND nombre = 'Líder') AS lider,
  (SELECT id FROM public.cargos
   WHERE ong_id = 'c1000000-0000-0000-0000-000000000098' AND nombre = 'Miembro') AS miembro;
GRANT SELECT ON ids TO authenticated;

-- raíz ─┬─ Jóvenes (d1)
--       └─ Pro-Templo (d2, archivada)
INSERT INTO public.unidades (id, ong_id, nombre, tipo_unidad_id, unidad_superior_id)
SELECT v.id, 'c1000000-0000-0000-0000-000000000098', v.nombre, ministerio, raiz
FROM ids CROSS JOIN (VALUES
  ('d1000000-0000-0000-0000-000000000098'::uuid, 'Jóvenes'),
  ('d2000000-0000-0000-0000-000000000098'::uuid, 'Pro-Templo')
) AS v (id, nombre);
UPDATE public.unidades SET archivada_at = now() WHERE id = 'd2000000-0000-0000-0000-000000000098';

-- e2 Administrador · e3 Secretario · e4 Pastor
INSERT INTO auth.users (id, email) VALUES
  ('e2000000-0000-0000-0000-000000000098', 'visitantes-admin@example.test'),
  ('e3000000-0000-0000-0000-000000000098', 'visitantes-secretario@example.test'),
  ('e4000000-0000-0000-0000-000000000098', 'visitantes-pastor@example.test');

CREATE TEMP TABLE quien AS SELECT * FROM (VALUES
  ('e2000000-0000-0000-0000-000000000098'::uuid, 'admin_iglesia'),
  ('e3000000-0000-0000-0000-000000000098', 'secretario'),
  ('e4000000-0000-0000-0000-000000000098', 'pastor')
) AS v (id, rol);
UPDATE public.usuarios_perfiles p
SET ong_id = 'c1000000-0000-0000-0000-000000000098', aprobado = true
FROM quien v WHERE p.id = v.id;
UPDATE public.usuario_roles ur SET rol = v.rol::public.user_role
FROM quien v WHERE ur.usuario_id = v.id;

CREATE TEMP TABLE nueva (LIKE public.asignaciones_cargo) ON COMMIT DROP;
GRANT ALL ON nueva TO authenticated;

-- ── The Secretario registers Nora as Visitante, Miembro of Jóvenes ───────
SELECT set_config('request.jwt.claim.sub', 'e3000000-0000-0000-0000-000000000098', true);
SET LOCAL ROLE authenticated;

INSERT INTO nueva
SELECT * FROM public.registrar_visitante_con_cargo(
  E'\t Nora ' || chr(160), 'Vega', '2001-05-14', 'd1000000-0000-0000-0000-000000000098', (SELECT miembro FROM ids));

SELECT results_eq(
  $$SELECT b.nombre, b.apellido, b.fecha_nacimiento, b.condicion::text, b.ong_id
    FROM public.beneficiarios b JOIN nueva n ON n.persona_id = b.id$$,
  $$VALUES ('Nora'::text, 'Vega'::text, '2001-05-14'::date, 'visitante'::text,
            'c1000000-0000-0000-0000-000000000098'::uuid)$$,
  'Nora is a Persona of the Iglesia, as Visitante, with her name trimmed of any blank'
);
SELECT results_eq(
  $$SELECT h.condicion::text, h.autor FROM public.condicion_historial h
    JOIN nueva n ON n.persona_id = h.persona_id$$,
  $$VALUES ('visitante'::text, 'e3000000-0000-0000-0000-000000000098'::uuid)$$,
  'Her Condición history starts as Visitante, by the Secretario'
);
SELECT results_eq(
  $$SELECT a.unidad_id, a.cargo_id, a.desde, a.hasta, a.creado_por
    FROM public.asignaciones_cargo a JOIN nueva n ON n.id = a.id$$,
  $$SELECT 'd1000000-0000-0000-0000-000000000098'::uuid, miembro, public.hoy_en_la_iglesia(),
           NULL::date, 'e3000000-0000-0000-0000-000000000098'::uuid FROM ids$$,
  'She is Miembro of Jóvenes from today, given by the Secretario'
);
SELECT is(
  (SELECT cargo_id FROM public.registrar_visitante_con_cargo(
     'Iván', 'Soto', '1990-01-02', 'd1000000-0000-0000-0000-000000000098', (SELECT lider FROM ids))),
  (SELECT lider FROM ids),
  'A Cargo de liderazgo goes to a new Visitante too: the form warns, the base allows it'
);

-- ── Nothing stays when the Cargo is refused ──────────────────────────────
SELECT throws_ok(
  $$SELECT public.registrar_visitante_con_cargo(
      'Rita', 'Archivada', '1999-09-09', 'd2000000-0000-0000-0000-000000000098', (SELECT miembro FROM ids))$$,
  '23514',
  'Una Unidad archivada no admite Cargos nuevos.',
  'An archived Unidad takes no new Visitante with a Cargo'
);
SELECT throws_ok(
  $$SELECT public.registrar_visitante_con_cargo(
      'Rita', 'Ujier', '1999-09-09', 'd1000000-0000-0000-0000-000000000098',
      'e9000000-0000-0000-0000-000000000098')$$,
  '23514',
  'Elige un Cargo activo del catálogo.',
  'nor a Cargo out of the catalog'
);
SELECT throws_ok(
  $$SELECT public.registrar_visitante_con_cargo(
      'Rita', 'Ajena', '1999-09-09', (SELECT otra_raiz FROM ids), (SELECT miembro FROM ids))$$,
  '42501',
  NULL,
  'nor a Unidad of another Iglesia'
);
SELECT is(
  (SELECT count(*)::int FROM public.beneficiarios WHERE nombre = 'Rita'),
  0,
  'No Rita stays registered: each refusal of the Cargo took the new Persona back'
);
SELECT is(
  (SELECT count(*)::int FROM public.condicion_historial h
   WHERE NOT EXISTS (SELECT 1 FROM public.beneficiarios b WHERE b.id = h.persona_id)),
  0,
  'nor any Condición of hers'
);

SELECT throws_ok(
  $$SELECT public.registrar_visitante_con_cargo(
      '   ', 'Vega', '2001-05-14', 'd1000000-0000-0000-0000-000000000098', (SELECT miembro FROM ids))$$,
  '23514',
  'Escribe el nombre y el apellido del Visitante.',
  'A name is required'
);
SELECT throws_ok(
  $$SELECT public.registrar_visitante_con_cargo(
      'Nora', NULL, '2001-05-14', 'd1000000-0000-0000-0000-000000000098', (SELECT miembro FROM ids))$$,
  '23514',
  'Escribe el nombre y el apellido del Visitante.',
  'and a last name'
);
SELECT throws_ok(
  $$SELECT public.registrar_visitante_con_cargo(
      'Nora', 'Vega', NULL, 'd1000000-0000-0000-0000-000000000098', (SELECT miembro FROM ids))$$,
  '23514',
  'Escribe la fecha de nacimiento del Visitante.',
  'and a birth date'
);
SELECT throws_ok(
  $$SELECT public.registrar_visitante_con_cargo(
      'Nora', 'Vega', public.hoy_en_la_iglesia() + 1, 'd1000000-0000-0000-0000-000000000098',
      (SELECT miembro FROM ids))$$,
  '23514',
  'La fecha de nacimiento no puede ser futura.',
  'that is not in the future'
);

-- ── The Administrador too; not a Pastor without Alcance (#102) ─────────────────────
SELECT set_config('request.jwt.claim.sub', 'e2000000-0000-0000-0000-000000000098', true);
SELECT is(
  (SELECT unidad_id FROM public.registrar_visitante_con_cargo(
     'Elsa', 'Mora', '1985-03-03', (SELECT raiz FROM ids), (SELECT miembro FROM ids))),
  (SELECT raiz FROM ids),
  'The Administrador registers a Visitante with a Cargo'
);

SELECT set_config('request.jwt.claim.sub', 'e4000000-0000-0000-0000-000000000098', true);
SELECT throws_ok(
  $$SELECT public.registrar_visitante_con_cargo(
      'Rita', 'Pastoral', '1999-09-09', 'd1000000-0000-0000-0000-000000000098', (SELECT miembro FROM ids))$$,
  '42501',
  'Esa Unidad está fuera de tu Alcance.',
  'A Pastor without Alcance does not'
);
SELECT is(
  (SELECT count(*)::int FROM public.beneficiarios WHERE nombre = 'Rita'),
  0,
  'and nothing of it stays'
);

RESET ROLE;
SELECT ok(
  NOT has_function_privilege('anon',
    'public.registrar_visitante_con_cargo(text, text, date, uuid, uuid)', 'EXECUTE'),
  'Nobody outside the app calls it'
);
SELECT is(
  (SELECT count(*)::int FROM public.beneficiarios
   WHERE ong_id = 'c1000000-0000-0000-0000-000000000098'),
  3,
  'Three Visitantes were registered in all: Nora, Iván and Elsa'
);

SELECT * FROM finish();
ROLLBACK;
