-- The incomes that Tesorería registers wait for their approval with everything
-- written in them, and the income has it once approved.
BEGIN;

SELECT plan(28);

INSERT INTO public.ongs (id, nombre, tipo_organizacion) VALUES
  ('a1000000-0000-0000-0000-000000000171', 'Iglesia Internos', 'ekklesia'),
  ('b1000000-0000-0000-0000-000000000171', 'Otra Iglesia Internos', 'ekklesia');

INSERT INTO public.beneficiarios (id, ong_id, nombre, apellido, cedula, created_at) VALUES
  ('sin-cedula', 'a1000000-0000-0000-0000-000000000171', 'Sara', 'Paz', NULL, '2026-01-01'),
  ('repetida', 'a1000000-0000-0000-0000-000000000171', 'Rita', 'Paz', 'V-7000001', '2026-01-01'),
  ('repetida-nueva', 'a1000000-0000-0000-0000-000000000171', 'Raúl', 'Real', 'V-7000001', '2026-02-01'),
  ('ajena', 'b1000000-0000-0000-0000-000000000171', 'Ada', 'Otra', NULL, '2026-01-01');
INSERT INTO public.cuentas_receptoras_iglesia (id, ong_id, tipo, banco, rif_cedula, titular) VALUES
  ('c1000000-0000-0000-0000-000000000171', 'b1000000-0000-0000-0000-000000000171', 'transferencia', 'B', 'J-0', 'T');

CREATE TEMP TABLE quien (n SERIAL, rol TEXT, ong CHAR DEFAULT 'a', aprobado BOOLEAN DEFAULT true, id UUID) ON COMMIT DROP;
INSERT INTO quien (rol) VALUES ('tesorero'), ('admin_iglesia'), ('auditor_iglesia'), ('pastor'), ('secretario');
INSERT INTO quien (rol, ong, aprobado) VALUES ('tesorero', 'b', true), ('tesorero', 'a', false);
UPDATE quien SET id = ('e1000000-0000-0000-0171-' || lpad(n::text, 12, '0'))::uuid;
GRANT SELECT ON quien TO authenticated;
INSERT INTO auth.users (id, email) SELECT id, 'internos171-' || n || '@example.test' FROM quien;
UPDATE public.usuarios_perfiles p
SET ong_id = (q.ong || '1000000-0000-0000-0000-000000000171')::uuid, rol = q.rol::public.user_role, aprobado = true
FROM quien q WHERE p.id = q.id;
UPDATE public.usuarios_perfiles p SET aprobado = false FROM quien q WHERE p.id = q.id AND NOT q.aprobado;
CREATE FUNCTION pg_temp.entra(p_rol TEXT, p_ong CHAR DEFAULT 'a', p_aprobado BOOLEAN DEFAULT true)
RETURNS TEXT LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claim.sub',
    (SELECT id::text FROM quien WHERE rol = p_rol AND ong = p_ong AND aprobado = p_aprobado), true);
$$;

-- What the page sends for a cash count.
CREATE FUNCTION pg_temp.arqueo(
  p_miembro TEXT, p_moneda TEXT DEFAULT 'USD', p_monto NUMERIC DEFAULT 10, p_tasa NUMERIC DEFAULT NULL,
  p_cuenta UUID DEFAULT NULL
) RETURNS UUID LANGUAGE sql AS $$
  SELECT (public.registrar_aporte_interno(
    p_nombre_aportante => 'Conteo', p_miembro_id => p_miembro, p_categoria_aporte => 'ofrenda',
    p_moneda => p_moneda, p_monto_original => p_monto, p_tasa => p_tasa, p_medio_pago => 'efectivo',
    p_fecha_pago => '2026-12-20', p_actividad_o_responsable => 'Culto', p_cuenta_receptora_id => p_cuenta,
    p_descripcion => 'OFRENDA — Registro Interno (Culto) | Responsable: Ana | Conteo adicional: Luis, Marta'
      || ' | Lote: ACTA-1 | Arqueo EUR [2 billetes]: 2x€ 50,00 (€ 100,00)'
  )).id;
$$;

-- -----------------------------------------------------------------------------
-- Who registers
-- -----------------------------------------------------------------------------
SET LOCAL ROLE anon;
SELECT throws_ok($$SELECT pg_temp.arqueo(NULL)$$, '42501', NULL, 'Registering an internal income takes a session');
SELECT throws_ok($$SELECT * FROM public.aportes_internos$$, '42501', NULL, 'and so does reading it');

SET LOCAL ROLE authenticated;
CREATE FUNCTION pg_temp.no_registran() RETURNS SETOF TEXT LANGUAGE plpgsql AS $$
DECLARE
  q quien;
BEGIN
  FOR q IN SELECT * FROM quien WHERE rol IN ('auditor_iglesia', 'pastor', 'secretario') OR NOT aprobado ORDER BY n LOOP
    PERFORM pg_temp.entra(q.rol, q.ong, q.aprobado);
    RETURN NEXT throws_ok($q$SELECT pg_temp.arqueo(NULL)$q$, '42501', NULL,
      q.rol || CASE WHEN q.aprobado THEN '' ELSE ' without approval' END || ' does not register');
  END LOOP;
END;
$$;
SELECT pg_temp.no_registran();

SELECT pg_temp.entra('tesorero');
SELECT throws_ok($$SELECT pg_temp.arqueo('ajena')$$, '22023', NULL, 'The Persona is of the same Iglesia');
SELECT throws_ok(
  $$SELECT pg_temp.arqueo(NULL, p_cuenta => 'c1000000-0000-0000-0000-000000000171')$$,
  '22023', NULL, 'and so is the account'
);
SELECT throws_ok(
  format('SELECT pg_temp.arqueo(NULL, %L, %L, %L)', v.moneda, v.monto, v.tasa), '22023', NULL,
  format('%s %s at %s is not an amount', v.monto, v.moneda, v.tasa)
) FROM (VALUES
  ('USD', '0', NULL), ('USD', 'NaN', NULL), ('EUR', '10', NULL), ('COP', '10', '0'), ('VES', '1', '900'), ('GBP', '10', '1')
) AS v (moneda, monto, tasa);

SELECT is_empty(
  $$SELECT 1 FROM public.reportes_aportes UNION ALL SELECT 1 FROM public.aportes_internos$$,
  'What is rejected leaves nothing'
);

-- -----------------------------------------------------------------------------
-- Pending
-- -----------------------------------------------------------------------------
SELECT pg_temp.arqueo('sin-cedula', 'EUR', 100, 1.08);
SELECT pg_temp.arqueo('repetida', 'COP', 50000, 4100);
SELECT pg_temp.arqueo(NULL, 'VES', 1000, 37);
SELECT pg_temp.arqueo(NULL, 'USD', 10, 37);

SELECT results_eq(
  $$SELECT r.miembro_id, r.nombre_aportante, r.monto_usd, r.monto_ves, i.divisa, i.monto_divisa, i.tasa_divisa
    FROM public.reportes_aportes r JOIN public.aportes_internos i ON i.reporte_id = r.id
    WHERE r.estado = 'pendiente' AND r.ong_id = 'a1000000-0000-0000-0000-000000000171'
      AND i.registrado_por = (SELECT id FROM quien WHERE rol = 'tesorero' AND ong = 'a' AND aprobado)
    ORDER BY r.monto_usd, r.moneda$$,
  $$VALUES (NULL, 'Conteo', 10::numeric, 370::numeric, NULL, NULL::numeric, NULL::numeric),
           ('repetida', 'Conteo', 12.20, NULL, 'COP', 50000, 4100),
           (NULL, 'Conteo', 27.03, 1000, NULL, NULL, NULL),
           ('sin-cedula', 'Conteo', 108, NULL, 'EUR', 100, 1.08)$$,
  'They wait with the chosen Persona, the amount counted and who registered them'
);
SELECT is_empty($$SELECT 1 FROM public.donaciones$$, 'and are no income yet');

-- -----------------------------------------------------------------------------
-- Who reads the detail
-- -----------------------------------------------------------------------------
CREATE FUNCTION pg_temp.lecturas() RETURNS SETOF TEXT LANGUAGE plpgsql AS $$
DECLARE
  q RECORD;
BEGIN
  FOR q IN SELECT * FROM (VALUES ('auditor_iglesia', 'a', 4), ('pastor', 'a', 0), ('secretario', 'a', 0), ('tesorero', 'b', 0))
    AS v (rol, ong, filas) LOOP
    PERFORM pg_temp.entra(q.rol, q.ong);
    RETURN NEXT is((SELECT count(*)::int FROM public.aportes_internos), q.filas, q.rol || ' ' || q.ong || ' reads ' || q.filas);
  END LOOP;
END;
$$;
SELECT pg_temp.lecturas();
SELECT pg_temp.entra('pastor');
SELECT is(
  (SELECT count(*)::int FROM public.leer_aportes_sin_cedula() a
   WHERE to_jsonb(a)::text !~ 'Ana|Luis|Marta|sin-cedula|repetida'),
  4, 'A Pastor reads the pending reports without it'
);
SELECT pg_temp.entra('tesorero');
SELECT throws_ok(
  $$UPDATE public.aportes_internos SET descripcion = 'otra'$$, '42501', NULL, 'Nobody changes what was registered'
);

-- -----------------------------------------------------------------------------
-- Approved
-- -----------------------------------------------------------------------------
-- An older report, and one of the public form, have no detail.
SELECT public.registrar_reporte_aporte(
  p_ong_id => 'a1000000-0000-0000-0000-000000000171', p_nombre_aportante => 'Público', p_moneda => 'USD',
  p_monto_original => 5, p_monto_usd => 5, p_tasa_bcv => 40, p_codigo_confirmacion => 'APO-171');

SELECT pg_temp.entra('admin_iglesia');
-- A rate in VES does not change an amount in another currency.
SELECT lives_ok($$SELECT public.aprobar_reporte_aporte(id, COALESCE(tasa_bcv, 99)) FROM public.reportes_aportes$$, 'They are approved');
SELECT results_eq(
  $$SELECT miembro_id, donante, moneda, monto_original, tasa_bcv, monto, monto_usd, monto_ves,
      descripcion LIKE '%| Responsable: Ana | Conteo adicional: Luis, Marta | Lote: ACTA-1 | Arqueo EUR [2 billetes]: 2x€ 50,00 (€ 100,00)'
    FROM public.donaciones ORDER BY monto_usd$$,
  $$VALUES (NULL, 'Público', 'USD', 5::numeric, 40::numeric, 5::numeric, 5::numeric, NULL::numeric, false),
           (NULL, 'Conteo', 'USD', 10, 37, 10, 10, 370, true),
           ('repetida', 'Rita Paz', 'COP', 50000, 4100, 12.20, 12.20, NULL, true),
           (NULL, 'Conteo', 'VES', 1000, 37, 27.03, 27.03, 1000, true),
           ('sin-cedula', 'Sara Paz', 'EUR', 100, 1.08, 108, 108, NULL, true)$$,
  'The income has the Persona, the amount and the whole count'
);
SELECT is(
  (SELECT descripcion FROM public.donaciones WHERE donante = 'Público'), 'DIEZMO (APO-171)',
  'A report without detail has the same description as before'
);
SELECT throws_ok(
  $$SELECT public.aprobar_reporte_aporte(id) FROM public.reportes_aportes$$, 'P0001', NULL, 'An approved one is not approved again'
);
SELECT is((SELECT count(*)::int FROM public.donaciones), 5, 'and there is one income for each');

SELECT * FROM finish();
ROLLBACK;
