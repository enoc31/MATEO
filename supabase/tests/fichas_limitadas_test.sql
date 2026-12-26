-- Tesorero and Auditor of an Iglesia: every Persona, without her address nor
-- her health data (story 56 of #83), and what a Tesorero still edits.
BEGIN;

SELECT plan(40);

INSERT INTO public.ongs (id, nombre, tipo_organizacion) VALUES
  ('a1000000-0000-0000-0000-000000000056', 'Iglesia Fichas', 'ekklesia'),
  ('b1000000-0000-0000-0000-000000000056', 'Otra Iglesia Fichas', 'ekklesia'),
  ('c1000000-0000-0000-0000-000000000056', 'ONG Fichas', 'ong');

INSERT INTO public.jornadas (id, nombre, fecha, activa, ong_id) VALUES
  ('j56', 'Actividad', CURRENT_DATE, true, 'a1000000-0000-0000-0000-000000000056');

-- Each datum is in its column and in the META tag that the app keeps in
-- tipo_donacion.
INSERT INTO public.beneficiarios
  (id, nombre, apellido, ong_id, condicion, cedula, telefono, direccion, enfermedad, tipo_donacion, jornada_id)
SELECT v.id, v.id, 'Prueba', v.ong_id::uuid, 'congregante', v.cedula, '0414', 'RESERVADO calle', 'RESERVADO asma',
       ARRAY['Ekklesia', 'META:{"direccion":"RESERVADO calle","enfermedad":"RESERVADO asma","foto_cedula_url":"https://foto.test/antes"}'],
       v.jornada
FROM (VALUES
  ('jefa', 'a1000000-0000-0000-0000-000000000056', 'V-1000001', NULL),
  ('luis', 'a1000000-0000-0000-0000-000000000056', '1000002', 'j56'),
  ('sola', 'a1000000-0000-0000-0000-000000000056', 'V-1000003', NULL),
  ('ajena', 'b1000000-0000-0000-0000-000000000056', 'V-1000004', NULL),
  ('ong', 'c1000000-0000-0000-0000-000000000056', 'V-1000005', NULL)
) AS v (id, ong_id, cedula, jornada);
UPDATE public.beneficiarios SET tipo_donacion = ARRAY['META:{no es json, RESERVADO'] WHERE id = 'sola';

-- jefa leads the root of a Ministerio where nobody else serves.
INSERT INTO public.unidades (id, ong_id, nombre, tipo_unidad_id, unidad_superior_id)
SELECT 'd1000000-0000-0000-0000-000000000056', u.ong_id, 'Jóvenes', t.id, u.id
FROM public.unidades u JOIN public.tipos_unidad t ON t.ong_id = u.ong_id AND t.nombre = 'Ministerio'
WHERE u.ong_id = 'a1000000-0000-0000-0000-000000000056' AND u.unidad_superior_id IS NULL;
INSERT INTO public.asignaciones_cargo (ong_id, persona_id, unidad_id, cargo_id)
SELECT c.ong_id, 'jefa', 'd1000000-0000-0000-0000-000000000056', c.id
FROM public.cargos c WHERE c.ong_id = 'a1000000-0000-0000-0000-000000000056' AND c.nombre = 'Líder';

CREATE TEMP TABLE quien (
  n SERIAL, nombre TEXT, ong CHAR, roles TEXT[], persona TEXT, tabla TEXT, vista TEXT, sensibles TEXT, id UUID
) ON COMMIT DROP;
INSERT INTO quien (nombre, ong, roles, persona, tabla, vista, sensibles) VALUES
  ('Tesorero', 'a', '{tesorero}', NULL, '', 'jefa,luis,sola', ''),
  ('Auditor', 'a', '{auditor_iglesia}', NULL, '', 'jefa,luis,sola', ''),
  ('Auditor con el rol de una ONG', 'a', '{auditor}', NULL, '', 'jefa,luis,sola', ''),
  ('Tesorero y Pastor', 'a', '{tesorero,pastor}', 'jefa', 'jefa', 'jefa,luis,sola', 'jefa'),
  ('Tesorero y Secretario', 'a', '{tesorero,secretario}', NULL, 'jefa,luis,sola', 'jefa,luis,sola', 'jefa,luis,sola'),
  ('Secretario', 'a', '{secretario}', NULL, 'jefa,luis,sola', '', ''),
  ('Líder', 'a', '{lider_ministerio}', NULL, '', '', ''),
  ('Tesorero de otra Iglesia', 'b', '{tesorero}', NULL, '', 'ajena', ''),
  ('Auditor de una ONG', 'c', '{auditor}', NULL, 'ong', '', '');
UPDATE quien SET id = ('e1000000-0000-0000-0056-' || lpad(n::text, 12, '0'))::uuid;
GRANT SELECT ON quien TO authenticated;

INSERT INTO auth.users (id, email) SELECT id, 'fichas-' || n || '@example.test' FROM quien;
UPDATE public.usuarios_perfiles p
SET ong_id = (q.ong || '1000000-0000-0000-0000-000000000056')::uuid, aprobado = true
FROM quien q WHERE p.id = q.id;
UPDATE public.usuarios_perfiles p SET persona_id = q.persona FROM quien q WHERE p.id = q.id;
DELETE FROM public.usuario_roles r USING quien q WHERE r.usuario_id = q.id;
INSERT INTO public.usuario_roles (usuario_id, rol, ong_id)
SELECT q.id, r.rol::public.user_role, p.ong_id
FROM quien q JOIN public.usuarios_perfiles p ON p.id = q.id CROSS JOIN LATERAL unnest(q.roles) AS r (rol)
ON CONFLICT (usuario_id, rol) DO UPDATE SET ong_id = EXCLUDED.ong_id;

CREATE FUNCTION pg_temp.entra(p_nombre TEXT) RETURNS TEXT LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claim.sub', (SELECT id::text FROM quien WHERE nombre = p_nombre), true);
$$;

-- ── Who reads what ────────────────────────────────────────────────────────
SET LOCAL ROLE authenticated;
CREATE FUNCTION pg_temp.lecturas() RETURNS SETOF TEXT LANGUAGE plpgsql AS $$
DECLARE
  q quien;
BEGIN
  FOR q IN SELECT * FROM quien ORDER BY n LOOP
    PERFORM pg_temp.entra(q.nombre);
    RETURN NEXT is(
      (SELECT coalesce(string_agg(id, ',' ORDER BY id), '') FROM public.beneficiarios),
      q.tabla, q.nombre || ': the whole files they read');
    RETURN NEXT is(
      (SELECT coalesce(string_agg(id, ',' ORDER BY id), '') FROM public.fichas_limitadas),
      q.vista, q.nombre || ': the limited files they read');
    -- Any column, the tags included.
    RETURN NEXT is(
      (SELECT coalesce(string_agg(id, ',' ORDER BY id), '') FROM public.fichas_limitadas f
       WHERE to_jsonb(f)::text LIKE '%RESERVADO%' OR f.direccion IS NOT NULL OR f.lee_datos_sensibles),
      q.sensibles, q.nombre || ': whose address and health data they read there');
  END LOOP;
END;
$$;
SELECT pg_temp.lecturas();

-- ── What a Tesorero edits ─────────────────────────────────────────────────
SELECT pg_temp.entra('Tesorero');
SELECT is(
  (SELECT foto_cedula_url FROM public.fichas_limitadas WHERE id = 'luis'), 'https://foto.test/antes',
  'A photo of the cédula that is only in the META tag is still there'
);
WITH editada AS (
  UPDATE public.fichas_limitadas
  SET telefono = '0212', foto_cedula_url = 'https://foto.test/despues' WHERE id = 'luis' RETURNING *
)
SELECT is(
  (SELECT jsonb_build_array(e.telefono, e.cedula, e.tipo_donacion, to_jsonb(e)::text LIKE '%RESERVADO%') FROM editada e),
  '["0212", "1000002", ["Ekklesia"], false]'::jsonb,
  'A Tesorero edits a file, and RETURNING gives the limited one'
);
SELECT throws_ok(
  format('UPDATE public.fichas_limitadas SET %s WHERE id = ''luis''', cambio), '42501', NULL,
  'but not ' || cambio
) FROM unnest(ARRAY[
  $$direccion = 'otra'$$, $$enfermedad = ''$$, $$tipo_donacion = '{}'$$, $$condicion = 'miembro_formal'$$
]) AS cambio;

-- Without WHERE, PostgreSQL does not ask the SELECT policy of the table.
UPDATE public.beneficiarios SET direccion = 'borrada', enfermedad = NULL;
SELECT pg_temp.entra('Auditor');
UPDATE public.fichas_limitadas SET telefono = 'auditor';
DELETE FROM public.fichas_limitadas;

SELECT pg_temp.entra('Tesorero y Pastor');
UPDATE public.fichas_limitadas SET direccion = 'RESERVADO nueva' WHERE id = 'jefa';

RESET ROLE;
SELECT results_eq(
  $$SELECT id, telefono, direccion, enfermedad FROM public.beneficiarios
    WHERE ong_id = 'a1000000-0000-0000-0000-000000000056' ORDER BY id$$,
  $$VALUES ('jefa', '0414', 'RESERVADO nueva', 'RESERVADO asma'),
           ('luis', '0212', 'RESERVADO calle', 'RESERVADO asma'),
           ('sola', '0414', 'RESERVADO calle', 'RESERVADO asma')$$,
  'Only who reads the address changes it, and an edit without it keeps it'
);
SELECT is(
  (SELECT substr(tipo_donacion[2], 6)::jsonb FROM public.beneficiarios WHERE id = 'luis'),
  '{"direccion": "RESERVADO calle", "enfermedad": "RESERVADO asma", "foto_cedula_url": "https://foto.test/despues"}'::jsonb,
  'The META tag follows the new photo and keeps the rest'
);

-- ── Two edits at once ─────────────────────────────────────────────────────
-- The edit has already read the file when this one changes other data in it, as
-- another session would.
CREATE FUNCTION pg_temp.foto_mientras_otro_edita() RETURNS TEXT LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  UPDATE public.beneficiarios
  SET email = 'otro@example.test', direccion = 'RESERVADO otra', enfermedad = 'RESERVADO otra',
      tipo_donacion = ARRAY['META:{"direccion":"RESERVADO otra","foto_cedula_url":"https://foto.test/antes"}']
  WHERE id = 'jefa';
  RETURN 'https://foto.test/despues';
END;
$$;
SET LOCAL ROLE authenticated;
SELECT pg_temp.entra('Tesorero y Pastor');
UPDATE public.fichas_limitadas
SET telefono = '0212', foto_cedula_url = pg_temp.foto_mientras_otro_edita() WHERE id = 'jefa';
RESET ROLE;
SELECT is(
  (SELECT jsonb_build_array(telefono, foto_cedula_url, email, direccion, enfermedad, substr(tipo_donacion[1], 6)::jsonb)
   FROM public.beneficiarios WHERE id = 'jefa'),
  '["0212", "https://foto.test/despues", "otro@example.test", "RESERVADO otra", "RESERVADO otra",
    {"direccion": "RESERVADO otra", "foto_cedula_url": "https://foto.test/despues"}]'::jsonb,
  'An edit writes only what it changes, over what another one has just saved'
);

-- ── What finance does with Personas ───────────────────────────────────────
INSERT INTO public.reportes_aportes (
  id, ong_id, nombre_aportante, cedula_aportante, codigo_confirmacion, categoria_aporte, moneda,
  monto_original, monto_usd, medio_pago, fecha_pago
) VALUES (
  'f1000000-0000-0000-0000-000000000056', 'a1000000-0000-0000-0000-000000000056', 'Luis', 'V-1000002',
  'APO-56', 'diezmo', 'USD', 10, 10, 'pago_movil', CURRENT_DATE
);
SET LOCAL ROLE authenticated;
SELECT pg_temp.entra('Tesorero');
SELECT results_eq(
  'SELECT miembro_id FROM public.personas_de_aportes()', $$VALUES ('luis')$$,
  'A Tesorero of an Iglesia relates a report to its Persona'
);
-- The approval reads the table as its owner: the Personas must not count twice.
SELECT public.aprobar_reporte_aporte('f1000000-0000-0000-0000-000000000056');
SELECT results_eq(
  'SELECT miembro_id FROM public.donaciones', $$VALUES ('luis')$$, 'and the approval records her'
);

-- ── What a Tesorero deletes ───────────────────────────────────────────────
DELETE FROM public.fichas_limitadas;
RESET ROLE;
SELECT is(
  (SELECT string_agg(id, ',') FROM public.beneficiarios WHERE ong_id = 'a1000000-0000-0000-0000-000000000056'),
  'jefa',
  'A Tesorero deletes Personas of their Iglesia, but not one with a Cargo'
);

SELECT ok(
  NOT has_table_privilege('anon', 'public.fichas_limitadas', 'SELECT'),
  'Without a session nobody reads them'
);

SELECT * FROM finish();
ROLLBACK;
