-- The Persona of a contribution report: the public form neither asks for her
-- nor receives her, and Tesorería finds her by the cédula written in the report.
BEGIN;

SELECT plan(15);

INSERT INTO public.ongs (id, nombre) VALUES
  ('a1000000-0000-0000-0000-000000000230', 'Iglesia A aportes'),
  ('b1000000-0000-0000-0000-000000000230', 'Iglesia B aportes');

-- a2: Tesorero of A · a3: Secretario of A · b2: Tesorero of B
INSERT INTO auth.users (id, email) VALUES
  ('a2000000-0000-0000-0000-000000000230', 'aportes-a-tesorero@example.test'),
  ('a3000000-0000-0000-0000-000000000230', 'aportes-a-secretario@example.test'),
  ('b2000000-0000-0000-0000-000000000230', 'aportes-b-tesorero@example.test');
UPDATE public.usuarios_perfiles SET aprobado = true, rol = 'tesorero',
  ong_id = 'a1000000-0000-0000-0000-000000000230'
WHERE id = 'a2000000-0000-0000-0000-000000000230';
UPDATE public.usuarios_perfiles SET aprobado = true, rol = 'secretario',
  ong_id = 'a1000000-0000-0000-0000-000000000230'
WHERE id = 'a3000000-0000-0000-0000-000000000230';
UPDATE public.usuarios_perfiles SET aprobado = true, rol = 'tesorero',
  ong_id = 'b1000000-0000-0000-0000-000000000230'
WHERE id = 'b2000000-0000-0000-0000-000000000230';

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
  'The lookup answers the same for ' || c
) FROM unnest(ARRAY['V12345678', 'V99999999']) AS c;

SELECT is(
  pg_temp.reportar('V-12345678'),
  pg_temp.reportar('V-99999999'),
  'A report gets the same answer with the cédula of a Persona and with another'
);
SELECT is(
  pg_temp.reportar('V-99999999', 'persona-a-230'),
  pg_temp.reportar('V-99999999', 'nadie'),
  'The Persona that a request names changes nothing'
);
SELECT is(
  pg_temp.reportar('V-12345678') ->> 'miembro_id',
  NULL,
  'The answer has no Persona'
);
SELECT throws_ok(
  $$INSERT INTO public.reportes_aportes (
      ong_id, miembro_id, codigo_confirmacion, categoria_aporte, moneda,
      monto_original, monto_usd, medio_pago, fecha_pago)
    VALUES ('a1000000-0000-0000-0000-000000000230', 'persona-a-230', 'APO-230', 'diezmo',
      'USD', 10, 10, 'pago_movil', '2026-12-30')$$,
  '42501',
  NULL,
  'A report cannot be inserted with a Persona'
);
SELECT throws_ok(
  $$SELECT * FROM public.personas_de_aportes()$$,
  '42501',
  NULL,
  'Without a session nobody asks for the Personas of the reports'
);

RESET ROLE;
DELETE FROM public.reportes_aportes WHERE codigo_confirmacion = 'APO-230';
SELECT pg_temp.reportar('V-12345678');
SELECT pg_temp.reportar('V-99999999');
SELECT pg_temp.reportar('V-12345678', NULL, true);

-- -----------------------------------------------------------------------------
-- Who finds the Persona
-- -----------------------------------------------------------------------------
SET LOCAL ROLE authenticated;

SELECT set_config('request.jwt.claim.sub', 'a3000000-0000-0000-0000-000000000230', true);
SELECT is_empty(
  $$SELECT * FROM public.personas_de_aportes()$$,
  'A Secretario does not read the reports, so they get none of their Personas'
);

SELECT set_config('request.jwt.claim.sub', 'b2000000-0000-0000-0000-000000000230', true);
SELECT is_empty(
  $$SELECT * FROM public.personas_de_aportes('a1000000-0000-0000-0000-000000000230')$$,
  'A Tesorero gets nothing of another Iglesia'
);

SELECT set_config('request.jwt.claim.sub', 'a2000000-0000-0000-0000-000000000230', true);
SELECT results_eq(
  $$SELECT r.cedula_aportante, p.miembro_id
    FROM public.personas_de_aportes('a1000000-0000-0000-0000-000000000230') p
    JOIN public.reportes_aportes r ON r.id = p.reporte_id$$,
  $$VALUES ('V-12345678', 'persona-a-230')$$,
  'The Tesorero gets the Persona of their Iglesia with that cédula, and none for the anonymous report'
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
