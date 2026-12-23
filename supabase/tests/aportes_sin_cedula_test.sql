-- A Pastor reads the contributions of the Iglesia without the cédula written in
-- them, and with their Persona only in the Alcance of that role.
BEGIN;

SELECT plan(29);

INSERT INTO public.ongs (id, nombre, tipo_organizacion) VALUES
  ('a1000000-0000-0000-0000-000000000057', 'Iglesia Aportes', 'ekklesia'),
  ('b1000000-0000-0000-0000-000000000057', 'Otra Iglesia Aportes', 'ekklesia'),
  ('c1000000-0000-0000-0000-000000000057', 'ONG Aportes', 'ong');

INSERT INTO public.beneficiarios (id, nombre, apellido, ong_id, cedula) VALUES
  ('guia', 'Guía', 'Paz', 'a1000000-0000-0000-0000-000000000057', 'V-5000001'),
  ('fuera', 'Fermín', 'Real', 'a1000000-0000-0000-0000-000000000057', 'V-5000002');

-- guia leads Jóvenes; fuera has no Cargo.
INSERT INTO public.unidades (id, ong_id, nombre, tipo_unidad_id, unidad_superior_id)
SELECT 'd1000000-0000-0000-0000-000000000057', u.ong_id, 'Jóvenes', t.id, u.id
FROM public.unidades u JOIN public.tipos_unidad t ON t.ong_id = u.ong_id AND t.nombre = 'Ministerio'
WHERE u.ong_id = 'a1000000-0000-0000-0000-000000000057' AND u.unidad_superior_id IS NULL;
INSERT INTO public.asignaciones_cargo (ong_id, persona_id, unidad_id, cargo_id)
SELECT c.ong_id, 'guia', 'd1000000-0000-0000-0000-000000000057', c.id
FROM public.cargos c WHERE c.ong_id = 'a1000000-0000-0000-0000-000000000057' AND c.nombre = 'Líder';

CREATE TEMP TABLE quien (n SERIAL, nombre TEXT, ong CHAR, roles TEXT[], aportes INT, ingresos INT, vistas INT, id UUID) ON COMMIT DROP;
INSERT INTO quien (nombre, ong, roles, aportes, ingresos, vistas) VALUES
  ('Tesorero', 'a', '{tesorero}', 5, 5, 0),
  ('Pastor', 'a', '{pastor}', 0, 0, 5),
  ('Pastor y Tesorero', 'a', '{pastor,tesorero}', 5, 5, 0),
  ('Pastor y Secretario', 'a', '{pastor,secretario}', 0, 0, 5),
  -- A Coordinador, a role of an ONG, reads the incomes in the table.
  ('Pastor y Coordinador', 'a', '{pastor,coordinador}', 0, 5, 5),
  ('Auditor', 'a', '{auditor_iglesia}', 5, 5, 0),
  ('Líder', 'a', '{lider_ministerio}', 0, 0, 0),
  ('Pastor de otra Iglesia', 'b', '{pastor}', 0, 0, 1),
  ('Pastor de una ONG', 'c', '{pastor}', 1, 1, 0);
UPDATE quien SET id = ('e1000000-0000-0000-0057-' || lpad(n::text, 12, '0'))::uuid;
GRANT SELECT ON quien TO authenticated;
INSERT INTO auth.users (id, email) SELECT id, 'aportes57-' || n || '@example.test' FROM quien;
UPDATE public.usuarios_perfiles p
SET ong_id = (q.ong || '1000000-0000-0000-0000-000000000057')::uuid, aprobado = true
FROM quien q WHERE p.id = q.id;
UPDATE public.usuarios_perfiles SET persona_id = 'guia' WHERE id = (SELECT id FROM quien WHERE nombre = 'Pastor');
DELETE FROM public.usuario_roles r USING quien q WHERE r.usuario_id = q.id;
INSERT INTO public.usuario_roles (usuario_id, rol, ong_id)
SELECT q.id, r.rol::public.user_role, p.ong_id
FROM quien q JOIN public.usuarios_perfiles p ON p.id = q.id CROSS JOIN LATERAL unnest(q.roles) AS r (rol)
ON CONFLICT (usuario_id, rol) DO UPDATE SET ong_id = EXCLUDED.ong_id;
CREATE FUNCTION pg_temp.entra(p_nombre TEXT) RETURNS TEXT LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claim.sub', (SELECT id::text FROM quien WHERE nombre = p_nombre), true);
$$;

INSERT INTO public.reportes_aportes (
  ong_id, es_anonimo, nombre_aportante, cedula_aportante, codigo_confirmacion, categoria_aporte, moneda,
  monto_original, monto_usd, medio_pago, fecha_pago
)
SELECT (v.ong || '1000000-0000-0000-0000-000000000057')::uuid, v.anonimo, v.nombre, v.cedula, v.codigo,
       'diezmo', 'USD', 10, 10, 'pago_movil', CURRENT_DATE
FROM (VALUES
  ('a', false, 'Quien aporta', 'V-5000001', 'DENTRO'),
  ('a', false, 'Quien aporta', 'V-5000002', 'FUERA'),
  ('a', false, 'Quien aporta', 'V-5999999', 'NADIE'),
  ('a', false, NULL, 'V-5000002', 'FUERA-SIN-NOMBRE'),
  ('a', false, NULL, 'V-5999999', 'NADIE-SIN-NOMBRE'),
  ('b', false, 'Otra', 'V-5000003', 'AJENO'),
  ('c', false, 'De la ONG', 'V-5000004', 'ONG')
) AS v (ong, anonimo, nombre, cedula, codigo);

SET LOCAL ROLE authenticated;
SELECT pg_temp.entra('Pastor');
SELECT is(
  (SELECT count(*)::int FROM public.aportes_sin_cedula
   WHERE estado = 'pendiente' AND monto_usd = 10 AND cedula_aportante IS NULL AND miembro_id IS NULL),
  5,
  'A Pastor reads the pending reports, without cédula nor Persona'
);
SELECT is_empty(
  'SELECT * FROM public.personas_de_aportes()', 'and does not relate them'
);

SELECT pg_temp.entra('Tesorero');
SELECT public.aprobar_reporte_aporte(id) FROM public.reportes_aportes;
SELECT is(
  (SELECT string_agg(donante, ',' ORDER BY donante) FROM public.donaciones),
  'Fermín Real,Fermín Real,Guía Paz,Quien aporta,Visitante',
  'The Tesorero sees whose contribution each one is'
);

-- ── What a Pastor reads once they are approved ────────────────────────────
SELECT pg_temp.entra('Pastor');
-- The rows of a Persona outside the Alcance and those of nobody are the same.
SELECT results_eq(
  $$SELECT a.codigo_confirmacion, a.nombre_aportante, a.miembro_id, i.miembro_id, i.donante
    FROM public.aportes_sin_cedula a JOIN public.ingresos_sin_cedula i ON i.reporte_origen_id = a.id
    WHERE a.estado = 'aprobado' ORDER BY 1$$,
  $$VALUES ('DENTRO', 'Quien aporta', 'guia', 'guia', 'Guía Paz'),
           ('FUERA', 'Quien aporta', NULL, NULL, 'Quien aporta'),
           ('FUERA-SIN-NOMBRE', NULL, NULL, NULL, 'Visitante'),
           ('NADIE', 'Quien aporta', NULL, NULL, 'Quien aporta'),
           ('NADIE-SIN-NOMBRE', NULL, NULL, NULL, 'Visitante')$$,
  'An approved contribution has its Persona in the Alcance, and outside the name written in it'
);
SELECT is_empty(
  $$SELECT 1 FROM public.aportes_sin_cedula a, public.ingresos_sin_cedula i
    WHERE to_jsonb(a)::text || to_jsonb(i)::text ~ '5000001|5000002|5999999|Fermín|fuera'$$,
  'No other column has them'
);

-- An income that Tesorería registers has the name that Tesorería wrote.
RESET ROLE;
INSERT INTO public.donaciones (ong_id, donante, monto, monto_usd, fecha, miembro_id) VALUES
  ('a1000000-0000-0000-0000-000000000057', 'Fermín Real', 5, 5, CURRENT_DATE, 'fuera');
SET LOCAL ROLE authenticated;
SELECT results_eq(
  'SELECT donante, miembro_id FROM public.ingresos_sin_cedula WHERE reporte_origen_id IS NULL',
  $$VALUES ('Fermín Real', 'fuera')$$, 'An income without a report does not change'
);
SELECT is(
  (public.get_dashboard_metrics() ->> 'totalInflows')::numeric, 55::numeric,
  'The dashboard of a Pastor still adds every income'
);
SELECT pg_temp.entra('Pastor y Tesorero');
SELECT is(
  (public.get_dashboard_metrics() ->> 'totalInflows')::numeric, 55::numeric,
  'and that of a Pastor who is also Tesorero adds each one once'
);
RESET ROLE;
DELETE FROM public.donaciones WHERE reporte_origen_id IS NULL;
INSERT INTO public.donaciones (ong_id, donante, monto, monto_usd, fecha) VALUES
  ('b1000000-0000-0000-0000-000000000057', 'Otra', 5, 5, CURRENT_DATE),
  ('c1000000-0000-0000-0000-000000000057', 'De la ONG', 5, 5, CURRENT_DATE);
SET LOCAL ROLE authenticated;

-- ── Who reads the tables and who the views ────────────────────────────────
CREATE FUNCTION pg_temp.lecturas() RETURNS SETOF TEXT LANGUAGE plpgsql AS $$
DECLARE
  q quien;
BEGIN
  FOR q IN SELECT * FROM quien ORDER BY n LOOP
    PERFORM pg_temp.entra(q.nombre);
    RETURN NEXT results_eq(
      $q$SELECT (SELECT count(cedula_aportante)::int FROM public.reportes_aportes),
                (SELECT count(*)::int FROM public.donaciones)$q$,
      format('VALUES (%s, %s)', q.aportes, q.ingresos), q.nombre || ': the reports with cédula, and the incomes');
    RETURN NEXT results_eq(
      $q$SELECT (SELECT count(*)::int FROM public.aportes_sin_cedula),
                (SELECT count(*)::int FROM public.ingresos_sin_cedula)$q$,
      format('VALUES (%s, %s)', q.vistas, q.vistas), q.nombre || ': those without it');
  END LOOP;
END;
$$;
SELECT pg_temp.lecturas();

RESET ROLE;
SELECT is(
  (SELECT count(*)::int FROM unnest(ARRAY['aportes_sin_cedula', 'ingresos_sin_cedula']) AS v (vista)
   WHERE has_table_privilege('anon', 'public.' || v.vista, 'SELECT')),
  0, 'Without a session nobody reads them'
);
SET LOCAL ROLE anon;
SELECT throws_ok('SELECT * FROM public.leer_ingresos_sin_cedula()', '42501', NULL, 'nor calls their functions');
SELECT throws_ok('SELECT * FROM public.leer_aportes_sin_cedula()', '42501', NULL, 'nor calls their functions');

SELECT * FROM finish();
ROLLBACK;
