-- Tesorería relates a contribution report to its Persona when reviewing it, by
-- the cédula written in the report.
BEGIN;

SELECT plan(16);

INSERT INTO public.ongs (id, nombre) VALUES
  ('a1000000-0000-0000-0000-000000000230', 'Iglesia A aportes'),
  ('b1000000-0000-0000-0000-000000000230', 'Iglesia B aportes');

-- a2: Tesorero of A · a3: Secretario of A · b2: Tesorero of B
INSERT INTO auth.users (id, email) VALUES
  ('a2000000-0000-0000-0000-000000000230', 'aportes-a-tesorero@example.test'),
  ('a3000000-0000-0000-0000-000000000230', 'aportes-a-secretario@example.test'),
  ('b2000000-0000-0000-0000-000000000230', 'aportes-b-tesorero@example.test');
UPDATE public.usuarios_perfiles
SET aprobado = true,
  ong_id = 'a1000000-0000-0000-0000-000000000230'
WHERE id = 'a2000000-0000-0000-0000-000000000230';
UPDATE public.usuario_roles SET rol = 'tesorero'
WHERE usuario_id = 'a2000000-0000-0000-0000-000000000230';
UPDATE public.usuarios_perfiles
SET aprobado = true,
  ong_id = 'a1000000-0000-0000-0000-000000000230'
WHERE id = 'a3000000-0000-0000-0000-000000000230';
UPDATE public.usuario_roles SET rol = 'secretario'
WHERE usuario_id = 'a3000000-0000-0000-0000-000000000230';
UPDATE public.usuarios_perfiles
SET aprobado = true,
  ong_id = 'b1000000-0000-0000-0000-000000000230'
WHERE id = 'b2000000-0000-0000-0000-000000000230';
UPDATE public.usuario_roles SET rol = 'tesorero'
WHERE usuario_id = 'b2000000-0000-0000-0000-000000000230';

INSERT INTO public.beneficiarios (id, ong_id, nombre, apellido, cedula) VALUES
  ('persona-a-230', 'a1000000-0000-0000-0000-000000000230', 'Ana', 'Rojas', 'V-12.345.678'),
  ('persona-b-230', 'b1000000-0000-0000-0000-000000000230', 'Berta', 'Silva', 'V-12345678');

-- The answer of the form, without what is new in every report.
CREATE FUNCTION pg_temp.reportar(p_cedula TEXT, p_miembro TEXT DEFAULT NULL, p_anonimo BOOLEAN DEFAULT false)
RETURNS JSONB LANGUAGE sql AS $$
  SELECT to_jsonb(r) - 'id' - 'created_at' - 'cedula_aportante'
  FROM public.registrar_reporte_aporte(
    p_ong_id => 'a1000000-0000-0000-0000-000000000230',
    p_miembro_id => p_miembro,
    p_es_anonimo => p_anonimo,
    p_nombre_aportante => 'Quien aporta',
    p_cedula_aportante => p_cedula,
    p_monto_original => 10, p_monto_usd => 10, p_moneda => 'USD',
    p_codigo_confirmacion => 'APO-230'
  ) r;
$$;

-- -----------------------------------------------------------------------------
-- The public form
-- -----------------------------------------------------------------------------
SET LOCAL ROLE anon;

SELECT is(
  public.buscar_miembro_para_aporte('a1000000-0000-0000-0000-000000000230', c),
  '{"encontrado": false}'::jsonb,
  'The earlier versions of the form ask for the name'
) FROM unnest(ARRAY['V12345678', 'V99999999']) AS c;

SELECT is(
  pg_temp.reportar('V-12345678'),
  pg_temp.reportar('V-99999999'),
  'The public form registers the report without a Persona'
);
SELECT is(
  pg_temp.reportar('V-99999999', 'persona-a-230'),
  pg_temp.reportar('V-99999999', 'nadie'),
  'The report does not take a Persona from the request'
);
SELECT throws_ok(
  $$INSERT INTO public.reportes_aportes (
      ong_id, miembro_id, codigo_confirmacion, categoria_aporte, moneda,
      monto_original, monto_usd, medio_pago, fecha_pago)
    VALUES ('a1000000-0000-0000-0000-000000000230', 'persona-a-230', 'APO-230', 'diezmo',
      'USD', 10, 10, 'pago_movil', '2026-12-30')$$,
  '42501',
  NULL,
  'A report is inserted without a Persona'
);
SELECT throws_ok(
  $$SELECT * FROM public.personas_de_aportes()$$,
  '42501',
  NULL,
  'Relating the reports to their Personas takes a session'
);

RESET ROLE;
DELETE FROM public.reportes_aportes WHERE codigo_confirmacion = 'APO-230';
SELECT pg_temp.reportar('V-12345678');
SELECT pg_temp.reportar('V-99999999');
SELECT pg_temp.reportar('V-12345678', NULL, true);

-- -----------------------------------------------------------------------------
-- Who relates the report to its Persona
-- -----------------------------------------------------------------------------
SET LOCAL ROLE authenticated;

SELECT set_config('request.jwt.claim.sub', 'a3000000-0000-0000-0000-000000000230', true);
SELECT is_empty(
  $$SELECT * FROM public.personas_de_aportes()$$,
  'A Secretario, who does not review the reports, relates none'
);

SELECT set_config('request.jwt.claim.sub', 'b2000000-0000-0000-0000-000000000230', true);
SELECT is_empty(
  $$SELECT * FROM public.personas_de_aportes('a1000000-0000-0000-0000-000000000230')$$,
  'A Tesorero relates none of another Iglesia'
);

SELECT set_config('request.jwt.claim.sub', 'a2000000-0000-0000-0000-000000000230', true);
SELECT results_eq(
  $$SELECT r.cedula_aportante, p.miembro_id
    FROM public.personas_de_aportes('a1000000-0000-0000-0000-000000000230') p
    JOIN public.reportes_aportes r ON r.id = p.reporte_id$$,
  $$VALUES ('V-12345678', 'persona-a-230')$$,
  'The Tesorero relates the report to the Persona of their Iglesia with that cédula'
);

-- -----------------------------------------------------------------------------
-- Approval
-- -----------------------------------------------------------------------------
SELECT lives_ok(
  $$SELECT public.aprobar_reporte_aporte(id) FROM public.reportes_aportes
    WHERE ong_id = 'a1000000-0000-0000-0000-000000000230'$$,
  'The Tesorero approves the three reports'
);
SELECT results_eq(
  $$SELECT miembro_id, donante FROM public.donaciones
    WHERE ong_id = 'a1000000-0000-0000-0000-000000000230' ORDER BY donante$$,
  $$VALUES ('persona-a-230', 'Ana Rojas'), (NULL, 'Aporte Anónimo / Visitante'), (NULL, 'Quien aporta')$$,
  'The income has the Persona of the cédula, or the name written in the report'
);
SELECT is(
  (SELECT COUNT(*)::int FROM public.reportes_aportes
   WHERE estado = 'aprobado' AND miembro_id = 'persona-a-230'),
  1,
  'The approved report keeps its Persona'
);

RESET ROLE;

-- -----------------------------------------------------------------------------
-- Which cédulas are the same
-- -----------------------------------------------------------------------------
INSERT INTO public.beneficiarios (id, ong_id, nombre, apellido, cedula)
SELECT v.id, 'a1000000-0000-0000-0000-000000000230', 'Persona', v.id, v.cedula
FROM (VALUES
  ('sin-letra', '20000001'),
  ('minuscula', 'v-20.000.002'),
  ('otra-letra', 'E-20000003'),
  ('doble-1', '20000004'),
  ('doble-2', '20.000.004'),
  ('con-letra', 'V-20000005'),
  ('misma-sin-letra', '20000005')
) AS v (id, cedula);
SELECT pg_temp.reportar('V-2000000' || n) FROM generate_series(1, 5) AS n;

-- An anonymous report that keeps a cédula.
INSERT INTO public.reportes_aportes (
  ong_id, es_anonimo, cedula_aportante, codigo_confirmacion, categoria_aporte, moneda,
  monto_original, monto_usd, medio_pago, fecha_pago
) VALUES (
  'a1000000-0000-0000-0000-000000000230', true, 'V-20000001', 'APO-230-ANONIMO', 'diezmo', 'USD',
  10, 10, 'pago_movil', '2026-12-30'
);

SET LOCAL ROLE authenticated;
SELECT results_eq(
  $$SELECT r.cedula_aportante, p.miembro_id
    FROM public.personas_de_aportes('a1000000-0000-0000-0000-000000000230') p
    JOIN public.reportes_aportes r ON r.id = p.reporte_id
    ORDER BY 1$$,
  $$VALUES ('V-20000001', 'sin-letra'), ('V-20000002', 'minuscula'), ('V-20000005', 'con-letra')$$,
  'A cédula without a letter is compared by its digits, another letter or two Personas relate none'
);
SELECT public.aprobar_reporte_aporte(id) FROM public.reportes_aportes WHERE estado = 'pendiente';
SELECT results_eq(
  $$SELECT r.cedula_aportante, d.miembro_id
    FROM public.donaciones d JOIN public.reportes_aportes r ON r.id = d.reporte_origen_id
    WHERE r.cedula_aportante LIKE 'V-2%'
    ORDER BY r.cedula_aportante, r.es_anonimo$$,
  $$VALUES ('V-20000001', 'sin-letra'), ('V-20000001', NULL), ('V-20000002', 'minuscula'),
    ('V-20000003', NULL), ('V-20000004', NULL), ('V-20000005', 'con-letra')$$,
  'The approval records the same Persona, and none in an anonymous report'
);

RESET ROLE;
SELECT is(
  (SELECT COUNT(*)::int FROM pg_proc p, unnest(ARRAY['anon', 'authenticated']) AS rol
   WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'crear_reporte_aporte'
     AND has_function_privilege(rol, p.oid, 'EXECUTE')),
  0,
  'The app has one way to register a report'
);
SELECT is(
  (SELECT COUNT(*)::int FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'registrar_reporte_aporte'
     AND has_function_privilege('anon', p.oid, 'EXECUTE')),
  1,
  'And the public form may use it'
);

SELECT * FROM finish();
ROLLBACK;
