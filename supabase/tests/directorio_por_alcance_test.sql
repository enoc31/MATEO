-- Who reads which Personas (#103), by Rol de sistema and Alcance, and what a
-- Líder de ministerio gets instead of the whole file.
BEGIN;

SELECT plan(50);

INSERT INTO public.ongs (id, nombre, tipo_organizacion) VALUES
  ('a1000000-0000-0000-0000-000000000103', 'Iglesia Directorio', 'ekklesia'),
  ('b1000000-0000-0000-0000-000000000103', 'Otra Iglesia Directorio', 'ekklesia'),
  ('c1000000-0000-0000-0000-000000000103', 'ONG Directorio', 'ong');

CREATE TEMP TABLE ids ON COMMIT DROP AS
SELECT
  (SELECT id FROM public.unidades
   WHERE ong_id = 'a1000000-0000-0000-0000-000000000103' AND unidad_superior_id IS NULL) AS raiz,
  (SELECT id FROM public.unidades
   WHERE ong_id = 'b1000000-0000-0000-0000-000000000103' AND unidad_superior_id IS NULL) AS otra_raiz,
  (SELECT id FROM public.cargos
   WHERE ong_id = 'a1000000-0000-0000-0000-000000000103' AND nombre = 'Líder') AS lider,
  (SELECT id FROM public.cargos
   WHERE ong_id = 'a1000000-0000-0000-0000-000000000103' AND nombre = 'Miembro') AS miembro,
  (SELECT id FROM public.cargos
   WHERE ong_id = 'b1000000-0000-0000-0000-000000000103' AND nombre = 'Líder') AS otro_lider,
  'd1000000-0000-0000-0000-000000000103'::uuid AS jovenes,
  'd2000000-0000-0000-0000-000000000103'::uuid AS adolescentes,
  'd3000000-0000-0000-0000-000000000103'::uuid AS damas;
GRANT SELECT ON ids TO authenticated;

-- Raíz ─┬─ Jóvenes ── Adolescentes
--       └─ Damas
INSERT INTO public.unidades (id, ong_id, nombre, tipo_unidad_id, unidad_superior_id)
SELECT v.id, 'a1000000-0000-0000-0000-000000000103', v.nombre, t.id, v.superior
FROM ids
CROSS JOIN LATERAL (VALUES
  (ids.jovenes, 'Jóvenes', ids.raiz),
  (ids.adolescentes, 'Adolescentes', ids.jovenes),
  (ids.damas, 'Damas', ids.raiz)
) AS v (id, nombre, superior)
JOIN public.tipos_unidad t
  ON t.ong_id = 'a1000000-0000-0000-0000-000000000103' AND t.nombre = 'Ministerio';

INSERT INTO public.jornadas (id, nombre, fecha, activa, ong_id) VALUES
  ('j103-mixta', 'Mixta', CURRENT_DATE, true, 'a1000000-0000-0000-0000-000000000103'),
  ('j103-jovenes', 'Jóvenes', CURRENT_DATE, true, 'a1000000-0000-0000-0000-000000000103'),
  ('j103-ong', 'De la ONG', CURRENT_DATE, true, 'c1000000-0000-0000-0000-000000000103');

INSERT INTO public.beneficiarios
  (id, nombre, apellido, ong_id, condicion, cedula, direccion, enfermedad, telefono, foto_url, jornada_id)
SELECT v.id, v.id, 'Prueba', v.ong_id::uuid, 'congregante', 'V-' || v.id, 'Calle ' || v.id,
       'Asma', '0414', 'https://foto.test/' || v.id, v.jornada
FROM (VALUES
  ('jefa', 'a1000000-0000-0000-0000-000000000103', NULL),
  ('luis', 'a1000000-0000-0000-0000-000000000103', 'j103-jovenes'),
  ('salio', 'a1000000-0000-0000-0000-000000000103', NULL),
  ('dama', 'a1000000-0000-0000-0000-000000000103', 'j103-mixta'),
  ('eva', 'a1000000-0000-0000-0000-000000000103', NULL),
  ('sola', 'a1000000-0000-0000-0000-000000000103', NULL),
  ('ajena', 'b1000000-0000-0000-0000-000000000103', NULL),
  ('ong', 'c1000000-0000-0000-0000-000000000103', 'j103-ong')
) AS v (id, ong_id, jornada);

-- jefa leads Jóvenes · luis serves in Adolescentes · salio did · dama leads
-- Damas, where eva serves · sola has no Cargo
INSERT INTO public.asignaciones_cargo (ong_id, persona_id, unidad_id, cargo_id)
SELECT v.ong_id::uuid, v.persona, v.unidad, v.cargo
FROM ids CROSS JOIN LATERAL (VALUES
  ('a1000000-0000-0000-0000-000000000103', 'jefa', ids.jovenes, ids.lider),
  ('a1000000-0000-0000-0000-000000000103', 'luis', ids.adolescentes, ids.miembro),
  ('a1000000-0000-0000-0000-000000000103', 'salio', ids.adolescentes, ids.miembro),
  ('a1000000-0000-0000-0000-000000000103', 'dama', ids.damas, ids.lider),
  ('a1000000-0000-0000-0000-000000000103', 'eva', ids.damas, ids.miembro),
  ('b1000000-0000-0000-0000-000000000103', 'ajena', ids.otra_raiz, ids.otro_lider)
) AS v (ong_id, persona, unidad, cargo);
UPDATE public.asignaciones_cargo SET hasta = public.hoy_en_la_iglesia() WHERE persona_id = 'salio';

-- ── Who reads what: the whole files, and the basic cards ──────────────────
-- Tesorero and Auditor read the limited files: fichas_limitadas_test.sql.
CREATE TEMP TABLE quien (
  n SERIAL, nombre TEXT, ong CHAR, roles TEXT[], persona TEXT, fichas TEXT, tarjetas TEXT
) ON COMMIT DROP;
INSERT INTO quien (nombre, ong, roles, persona, fichas, tarjetas) VALUES
  ('Administrador', 'a', '{admin_iglesia}', NULL, 'dama,eva,jefa,luis,salio,sola', ''),
  ('Secretario', 'a', '{secretario}', NULL, 'dama,eva,jefa,luis,salio,sola', ''),
  ('Tesorero', 'a', '{tesorero}', NULL, '', ''),
  ('Auditor', 'a', '{auditor_iglesia}', NULL, '', ''),
  ('Rol de ONG en una Iglesia', 'a', '{coordinador}', NULL, 'dama,eva,jefa,luis,salio,sola', ''),
  ('Pastor', 'a', '{pastor}', 'jefa', 'jefa,luis', ''),
  ('Líder', 'a', '{lider_ministerio}', 'jefa', '', 'jefa,luis'),
  ('Líder de Damas', 'a', '{lider_ministerio}', 'dama', '', 'dama,eva'),
  ('Pastor sin Alcance', 'a', '{pastor}', NULL, '', ''),
  ('Líder sin Alcance', 'a', '{lider_ministerio}', 'luis', '', ''),
  ('Sin rol', 'a', '{}', NULL, '', ''),
  ('Pastor de otra Iglesia', 'b', '{pastor}', 'ajena', 'ajena', ''),
  ('Líder de otra Iglesia', 'b', '{lider_ministerio}', 'ajena', '', 'ajena'),
  ('Donante de una ONG', 'c', '{donante}', NULL, 'ong', ''),
  ('Coordinador de una ONG', 'c', '{coordinador}', NULL, 'ong', '');
ALTER TABLE quien ADD COLUMN id UUID;
UPDATE quien SET id = ('e1000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid;
GRANT SELECT ON quien TO authenticated;

INSERT INTO auth.users (id, email) SELECT id, 'directorio-' || n || '@example.test' FROM quien;
UPDATE public.usuarios_perfiles p
SET ong_id = (q.ong || '1000000-0000-0000-0000-000000000103')::uuid, aprobado = true
FROM quien q WHERE p.id = q.id;
DELETE FROM public.usuario_roles r USING quien q WHERE r.usuario_id = q.id;
INSERT INTO public.usuario_roles (usuario_id, rol, ong_id)
SELECT q.id, r.rol::public.user_role, p.ong_id
FROM quien q JOIN public.usuarios_perfiles p ON p.id = q.id CROSS JOIN LATERAL unnest(q.roles) AS r (rol)
ON CONFLICT (usuario_id, rol) DO UPDATE SET ong_id = EXCLUDED.ong_id;

CREATE FUNCTION pg_temp.entra(p_nombre TEXT) RETURNS TEXT LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claim.sub', (SELECT id::text FROM quien WHERE nombre = p_nombre), true);
$$;

-- One Usuario per Persona: each one is linked while it is their turn.
CREATE FUNCTION pg_temp.vincula(p_nombre TEXT) RETURNS VOID LANGUAGE sql SECURITY DEFINER AS $$
  UPDATE public.usuarios_perfiles SET persona_id = NULL WHERE id IN (SELECT id FROM quien);
  UPDATE public.usuarios_perfiles p SET persona_id = q.persona
  FROM quien q WHERE q.nombre = p_nombre AND p.id = q.id;
$$;

SET LOCAL ROLE authenticated;
CREATE FUNCTION pg_temp.lecturas() RETURNS SETOF TEXT LANGUAGE plpgsql AS $$
DECLARE
  q quien;
BEGIN
  FOR q IN SELECT * FROM quien ORDER BY n LOOP
    PERFORM pg_temp.vincula(q.nombre), pg_temp.entra(q.nombre);
    RETURN NEXT is(
      (SELECT coalesce(string_agg(id, ',' ORDER BY id), '') FROM public.beneficiarios),
      q.fichas, q.nombre || ': the whole files they read');
    RETURN NEXT is(
      (SELECT coalesce(string_agg(id, ',' ORDER BY id), '') FROM public.tarjetas_de_personas()),
      q.tarjetas, q.nombre || ': the basic cards they read');
  END LOOP;
END;
$$;
SELECT pg_temp.lecturas();

-- ── A Líder and the sensitive data ────────────────────────────────────────
SELECT pg_temp.vincula('Líder'), pg_temp.entra('Líder');
SELECT is(
  (SELECT to_jsonb(t) FROM public.tarjetas_de_personas() t WHERE id = 'luis'),
  '{"id": "luis", "nombre": "luis", "apellido": "Prueba", "foto_url": "https://foto.test/luis",
    "telefono": "0414", "email": null, "condicion": "congregante"}'::jsonb,
  'The basic card has these fields and no other'
);
SELECT is(
  (SELECT count(*)::int FROM public.v_miembros_ekklesia)
  + (SELECT count(b.id)::int FROM public.asignaciones_cargo a
     LEFT JOIN public.beneficiarios b ON b.id = a.persona_id),
  0,
  'Neither the view nor a Cargo leads to the file'
);
SELECT throws_ok(
  $$INSERT INTO public.beneficiarios (nombre, apellido, cedula, ong_id)
    VALUES ('Alta', 'Líder', 'V-1', 'a1000000-0000-0000-0000-000000000103') RETURNING cedula$$,
  '42501', NULL, 'nor does RETURNING'
);
SELECT lives_ok(
  $$SELECT public.registrar_visitante_con_cargo('Nora', 'Vega', '2001-05-14',
      (SELECT adolescentes FROM ids), (SELECT miembro FROM ids))$$,
  'They still register a Visitante with a Cargo'
);
SELECT is(
  (SELECT to_jsonb(b) FROM public.buscar_personas_iglesia('eva') b),
  '{"id": "eva", "nombre": "eva Prueba", "condicion": "congregante"}'::jsonb,
  'and find anyone in the Iglesia, only by name and Condición'
);

-- ── The names in the Organigrama ──────────────────────────────────────────
SELECT is(
  (SELECT string_agg(concat_ws(' ', nombre, condicion), ',' ORDER BY id)
   FROM public.personas_con_cargo() WHERE nombre <> 'Nora Vega'),
  'dama Prueba,jefa Prueba congregante,luis Prueba congregante',
  'Who leads outside the Alcance has a name, without her Condición; eva is not there'
);
SELECT is(
  (SELECT string_agg(id, ',' ORDER BY id) FROM public.personas_con_cargo((SELECT adolescentes FROM ids))
   WHERE nombre <> 'Nora Vega'),
  'luis,salio',
  'The history of a Unidad in the Alcance names who served there before'
);
SELECT is(
  (SELECT string_agg(id, ',') FROM public.personas_con_cargo((SELECT damas FROM ids))),
  'dama',
  'That of one outside, only who leads it today'
);

-- ── What a Pastor writes ──────────────────────────────────────────────────
SELECT pg_temp.vincula('Pastor'), pg_temp.entra('Pastor');
-- Without WHERE nor RETURNING, PostgreSQL does not ask the SELECT policy.
UPDATE public.beneficiarios SET telefono = '0212';
DELETE FROM public.beneficiarios;

-- ── Deleting a jornada: which Personas would be left behind ───────────────
-- luis has a Cargo in the Alcance of the Pastor, who edits him but cannot
-- delete him; dama is outside.
SELECT is(
  public.jornada_con_personas_sin_acceso(v.jornada, v.eliminarlas),
  v.esperado,
  format('%s, %s, deleting its Personas %s', v.quien, v.jornada, v.eliminarlas)
)
FROM (VALUES
  ('Pastor', 'j103-mixta', false, true),
  ('Pastor', 'j103-mixta', true, true),
  ('Pastor', 'j103-jovenes', false, false),
  ('Pastor', 'j103-jovenes', true, true),
  ('Rol de ONG en una Iglesia', 'j103-jovenes', false, false),
  ('Rol de ONG en una Iglesia', 'j103-jovenes', true, true),
  ('Administrador', 'j103-mixta', true, false),
  ('Coordinador de una ONG', 'j103-ong', false, false),
  ('Coordinador de una ONG', 'j103-ong', true, false)
) AS v (quien, jornada, eliminarlas, esperado)
CROSS JOIN LATERAL (SELECT pg_temp.entra(v.quien)) AS sesion (id)
WHERE sesion.id IS NOT NULL;
RESET ROLE;
SELECT is(
  (SELECT string_agg(id, ',' ORDER BY id) FROM public.beneficiarios
   WHERE telefono = '0212' AND ong_id = 'a1000000-0000-0000-0000-000000000103' AND nombre <> 'Nora'),
  'jefa,luis',
  'An open UPDATE of a Pastor changes only the Personas of their Alcance'
);
SELECT is(
  (SELECT count(*)::int FROM public.beneficiarios WHERE id IN ('sola', 'eva', 'dama', 'salio')),
  4,
  'and an open DELETE leaves the others'
);

-- ── The Alcance goes with the Cargo ───────────────────────────────────────
UPDATE public.asignaciones_cargo SET hasta = public.hoy_en_la_iglesia()
WHERE persona_id = 'jefa' AND hasta IS NULL;
SET LOCAL ROLE authenticated;
SELECT pg_temp.entra('Pastor');
SELECT is((SELECT count(*)::int FROM public.beneficiarios), 0,
  'A Pastor whose Cargo de liderazgo ends reads nobody');
SELECT * FROM finish();
ROLLBACK;
