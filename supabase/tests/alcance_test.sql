-- Alcance (#102): which Unidades each Rol de sistema of a Usuario acts on. It
-- is read with the union of their roles and written only with the roles that
-- may, each in its own Alcance. RLS decides, also without the commands.
BEGIN;

SELECT plan(49);

INSERT INTO public.ongs (id, nombre, tipo_organizacion) VALUES
  ('c1000000-0000-0000-0000-000000000102', 'Iglesia Alcance', 'ekklesia'),
  ('c2000000-0000-0000-0000-000000000102', 'Otra Iglesia Alcance', 'ekklesia');

CREATE TEMP TABLE ids ON COMMIT DROP AS
SELECT
  (SELECT id FROM public.unidades
   WHERE ong_id = 'c1000000-0000-0000-0000-000000000102' AND unidad_superior_id IS NULL) AS raiz,
  (SELECT id FROM public.unidades
   WHERE ong_id = 'c2000000-0000-0000-0000-000000000102' AND unidad_superior_id IS NULL) AS otra_raiz,
  (SELECT id FROM public.tipos_unidad
   WHERE ong_id = 'c1000000-0000-0000-0000-000000000102' AND nombre = 'Ministerio') AS ministerio,
  (SELECT id FROM public.cargos
   WHERE ong_id = 'c1000000-0000-0000-0000-000000000102' AND nombre = 'Líder') AS lider,
  (SELECT id FROM public.cargos
   WHERE ong_id = 'c1000000-0000-0000-0000-000000000102' AND nombre = 'Diácono') AS diacono,
  (SELECT id FROM public.cargos
   WHERE ong_id = 'c1000000-0000-0000-0000-000000000102' AND nombre = 'Miembro') AS miembro,
  (SELECT id FROM public.cargos
   WHERE ong_id = 'c2000000-0000-0000-0000-000000000102' AND nombre = 'Líder') AS otro_lider,
  'd1000000-0000-0000-0000-000000000102'::uuid AS jovenes,
  'd2000000-0000-0000-0000-000000000102'::uuid AS adolescentes,
  'd3000000-0000-0000-0000-000000000102'::uuid AS discipulado,
  'd4000000-0000-0000-0000-000000000102'::uuid AS campamento,
  'd5000000-0000-0000-0000-000000000102'::uuid AS damas;
GRANT SELECT ON ids TO authenticated;

-- Raíz ─┬─ Jóvenes ─┬─ Adolescentes ── Discipulado
--       │           └─ Campamento (archivada)
--       └─ Damas
INSERT INTO public.unidades (id, ong_id, nombre, tipo_unidad_id, unidad_superior_id)
SELECT v.id, 'c1000000-0000-0000-0000-000000000102', v.nombre, ids.ministerio, v.superior
FROM ids CROSS JOIN LATERAL (VALUES
  (ids.jovenes, 'Jóvenes', ids.raiz),
  (ids.adolescentes, 'Adolescentes', ids.jovenes),
  (ids.discipulado, 'Discipulado', ids.adolescentes),
  (ids.campamento, 'Campamento', ids.jovenes),
  (ids.damas, 'Damas', ids.raiz)
) AS v (id, nombre, superior);

INSERT INTO public.beneficiarios (id, nombre, apellido, ong_id, condicion)
SELECT 'p102-' || v.id, v.id, 'Prueba', v.ong_id::uuid, 'congregante'
FROM (VALUES
  ('jovenes', 'c1000000-0000-0000-0000-000000000102'),
  ('raiz', 'c1000000-0000-0000-0000-000000000102'),
  ('tesorera', 'c1000000-0000-0000-0000-000000000102'),
  ('secretaria', 'c1000000-0000-0000-0000-000000000102'),
  ('damas', 'c1000000-0000-0000-0000-000000000102'),
  ('diacono', 'c1000000-0000-0000-0000-000000000102'),
  ('exlider', 'c1000000-0000-0000-0000-000000000102'),
  ('luis', 'c1000000-0000-0000-0000-000000000102'),
  ('eva', 'c1000000-0000-0000-0000-000000000102'),
  ('sin-cargo', 'c1000000-0000-0000-0000-000000000102'),
  ('ajeno', 'c2000000-0000-0000-0000-000000000102')
) AS v (id, ong_id);

INSERT INTO public.asignaciones_cargo (id, ong_id, persona_id, unidad_id, cargo_id)
SELECT ('a' || v.n || '000000-0000-0000-0000-000000000102')::uuid, v.ong_id::uuid,
       'p102-' || v.persona, v.unidad, v.cargo
FROM ids CROSS JOIN LATERAL (VALUES
  (1, 'c1000000-0000-0000-0000-000000000102', 'jovenes', ids.jovenes, ids.lider),
  (2, 'c1000000-0000-0000-0000-000000000102', 'raiz', ids.raiz, ids.lider),
  (3, 'c1000000-0000-0000-0000-000000000102', 'tesorera', ids.jovenes, ids.lider),
  (4, 'c1000000-0000-0000-0000-000000000102', 'secretaria', ids.jovenes, ids.lider),
  (5, 'c1000000-0000-0000-0000-000000000102', 'damas', ids.damas, ids.lider),
  (6, 'c1000000-0000-0000-0000-000000000102', 'diacono', ids.jovenes, ids.diacono),
  (7, 'c1000000-0000-0000-0000-000000000102', 'exlider', ids.damas, ids.lider),
  (8, 'c1000000-0000-0000-0000-000000000102', 'luis', ids.discipulado, ids.miembro),
  (9, 'c1000000-0000-0000-0000-000000000102', 'eva', ids.damas, ids.miembro),
  (0, 'c2000000-0000-0000-0000-000000000102', 'ajeno', ids.otra_raiz, ids.otro_lider)
) AS v (n, ong_id, persona, unidad, cargo);
-- One that ended by hand, and one that ends as Campamento is archived.
UPDATE public.asignaciones_cargo SET hasta = public.hoy_en_la_iglesia()
WHERE id = 'a7000000-0000-0000-0000-000000000102';
INSERT INTO public.asignaciones_cargo (ong_id, persona_id, unidad_id, cargo_id)
SELECT 'c1000000-0000-0000-0000-000000000102', 'p102-luis', campamento, miembro FROM ids;
UPDATE public.unidades SET archivada_at = now() WHERE id = (SELECT campamento FROM ids);

-- Each Usuario: their roles and their Persona.
CREATE TEMP TABLE quien ON COMMIT DROP AS
SELECT v.nombre, ('e' || v.n || '000000-0000-0000-0000-000000000102')::uuid AS id,
       v.ong_id::uuid AS ong_id, v.roles, 'p102-' || v.persona AS persona_id
FROM (VALUES
  ('Administrador', '1', 'c1000000-0000-0000-0000-000000000102', ARRAY['admin_iglesia'], NULL),
  ('Secretario', '2', 'c1000000-0000-0000-0000-000000000102', ARRAY['secretario'], NULL),
  ('Tesorero', '3', 'c1000000-0000-0000-0000-000000000102', ARRAY['tesorero'], NULL),
  ('Auditor', '4', 'c1000000-0000-0000-0000-000000000102', ARRAY['auditor_iglesia'], NULL),
  ('Líder', '5', 'c1000000-0000-0000-0000-000000000102', ARRAY['lider_ministerio'], 'jovenes'),
  ('Pastor de la raíz', '6', 'c1000000-0000-0000-0000-000000000102', ARRAY['pastor'], 'raiz'),
  ('Tesorero y Líder', '7', 'c1000000-0000-0000-0000-000000000102', ARRAY['tesorero', 'lider_ministerio'], 'tesorera'),
  ('Secretario y Líder', '8', 'c1000000-0000-0000-0000-000000000102', ARRAY['secretario', 'lider_ministerio'], 'secretaria'),
  ('Líder sin Persona', '9', 'c1000000-0000-0000-0000-000000000102', ARRAY['lider_ministerio'], NULL),
  ('Líder solo Diácono', 'a', 'c1000000-0000-0000-0000-000000000102', ARRAY['lider_ministerio'], 'diacono'),
  ('Líder que terminó', 'b', 'c1000000-0000-0000-0000-000000000102', ARRAY['lider_ministerio'], 'exlider'),
  ('Líder de otra Iglesia', 'c', 'c2000000-0000-0000-0000-000000000102', ARRAY['lider_ministerio'], 'ajeno')
) AS v (nombre, n, ong_id, roles, persona);

INSERT INTO auth.users (id, email)
SELECT id, 'alcance-' || left(id::text, 2) || '@example.test' FROM quien;
UPDATE public.usuarios_perfiles p
SET ong_id = q.ong_id, rol = q.roles[1]::public.user_role, aprobado = true
FROM quien q WHERE p.id = q.id;
UPDATE public.usuarios_perfiles p SET persona_id = q.persona_id FROM quien q WHERE p.id = q.id;
INSERT INTO public.usuario_roles (usuario_id, rol, ong_id)
SELECT q.id, r.rol::public.user_role, q.ong_id FROM quien q CROSS JOIN LATERAL unnest(q.roles) AS r (rol)
ON CONFLICT (usuario_id, rol) DO NOTHING;

CREATE FUNCTION pg_temp.entra(p_nombre TEXT) RETURNS VOID LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claim.sub', (SELECT id::text FROM quien WHERE nombre = p_nombre), true);
$$;
CREATE FUNCTION pg_temp.nombres(p_unidades UUID[]) RETURNS TEXT LANGUAGE sql AS $$
  SELECT coalesce(string_agg(
    CASE WHEN u.unidad_superior_id IS NULL THEN 'Raíz' ELSE u.nombre END, ',' ORDER BY u.nombre), '')
  FROM public.unidades u WHERE u.id = ANY (p_unidades);
$$;
GRANT SELECT ON quien TO authenticated;

-- ── The Alcance of each Usuario: 12 × 2 ───────────────────────────────────
CREATE TEMP TABLE esperado (nombre TEXT, lectura TEXT, escritura TEXT) ON COMMIT DROP;
INSERT INTO esperado VALUES
  ('Administrador', 'Adolescentes,Campamento,Damas,Discipulado,Raíz,Jóvenes', 'Adolescentes,Damas,Discipulado,Raíz,Jóvenes'),
  ('Secretario', 'Adolescentes,Campamento,Damas,Discipulado,Raíz,Jóvenes', 'Adolescentes,Damas,Discipulado,Raíz,Jóvenes'),
  ('Tesorero', 'Adolescentes,Campamento,Damas,Discipulado,Raíz,Jóvenes', ''),
  ('Auditor', 'Adolescentes,Campamento,Damas,Discipulado,Raíz,Jóvenes', ''),
  ('Líder', 'Adolescentes,Campamento,Discipulado,Jóvenes', 'Adolescentes,Discipulado,Jóvenes'),
  ('Pastor de la raíz', 'Adolescentes,Campamento,Damas,Discipulado,Raíz,Jóvenes', 'Adolescentes,Damas,Discipulado,Raíz,Jóvenes'),
  -- The union is only for reading: the role that writes keeps its own Alcance.
  ('Tesorero y Líder', 'Adolescentes,Campamento,Damas,Discipulado,Raíz,Jóvenes', 'Adolescentes,Discipulado,Jóvenes'),
  ('Secretario y Líder', 'Adolescentes,Campamento,Damas,Discipulado,Raíz,Jóvenes', 'Adolescentes,Damas,Discipulado,Raíz,Jóvenes'),
  ('Líder sin Persona', '', ''),
  ('Líder solo Diácono', '', ''),
  ('Líder que terminó', '', ''),
  ('Líder de otra Iglesia', 'Raíz', 'Raíz');

CREATE FUNCTION pg_temp.alcances() RETURNS SETOF TEXT LANGUAGE plpgsql AS $$
DECLARE
  e esperado;
BEGIN
  FOR e IN SELECT * FROM esperado LOOP
    PERFORM pg_temp.entra(e.nombre);
    RETURN NEXT is(pg_temp.nombres(ARRAY(SELECT public.alcance_de_lectura())), e.lectura,
      e.nombre || ': what they read');
    RETURN NEXT is(pg_temp.nombres(ARRAY(SELECT public.alcance_de_escritura())), e.escritura,
      e.nombre || ': where they give and end Cargos');
  END LOOP;
END;
$$;
SELECT pg_temp.alcances();

SELECT pg_temp.entra('Secretario y Líder');
SELECT is(
  pg_temp.nombres(ARRAY(SELECT public.alcance_de_rol('lider_ministerio'))),
  'Adolescentes,Campamento,Discipulado,Jóvenes',
  'As Líder, a Secretario acts only below the Unidad they lead'
);
SELECT pg_temp.entra('Líder');
SELECT is(
  pg_temp.nombres(ARRAY(SELECT public.alcance_de_rol('secretario'))),
  '',
  'A role the Usuario does not hold gives no Alcance'
);

-- ── What a Líder reads ────────────────────────────────────────────────────
SET LOCAL ROLE authenticated;
SELECT is(
  (SELECT string_agg(DISTINCT persona_id, ',' ORDER BY persona_id) FROM public.asignaciones_cargo
   WHERE unidad_id <> (SELECT damas FROM ids) AND unidad_id <> (SELECT raiz FROM ids)),
  'p102-diacono,p102-jovenes,p102-luis,p102-secretaria,p102-tesorera',
  'A Líder reads every assignment below the Unidad they lead'
);
SELECT is(
  (SELECT count(*)::int FROM public.asignaciones_cargo
   WHERE unidad_id = (SELECT campamento FROM ids) AND hasta IS NOT NULL),
  1,
  'and the history of its archived sub-Unidad'
);
SELECT is(
  (SELECT string_agg(persona_id, ',' ORDER BY persona_id) FROM public.asignaciones_cargo
   WHERE unidad_id IN ((SELECT damas FROM ids), (SELECT raiz FROM ids))),
  'p102-damas,p102-raiz',
  'Outside, only who leads today: neither the integrantes nor who led before'
);
SELECT is(
  (SELECT count(*)::int FROM public.asignaciones_cargo
   WHERE ong_id = 'c2000000-0000-0000-0000-000000000102'),
  0,
  'and nothing of another Iglesia, not even its leaders'
);

-- ── What a Líder writes with the commands ─────────────────────────────────
SELECT is(
  (SELECT creado_por FROM public.asignar_cargo('p102-eva', (SELECT discipulado FROM ids), (SELECT miembro FROM ids))),
  (SELECT id FROM quien WHERE nombre = 'Líder'),
  'A Líder gives a Cargo below their Unidad, also to someone from outside their Alcance'
);
SELECT is(
  (SELECT cargo_id FROM public.asignar_cargo('p102-luis', (SELECT discipulado FROM ids), (SELECT diacono FROM ids))),
  (SELECT diacono FROM ids),
  'replaces one that is not of leadership'
);
SELECT isnt(
  (SELECT hasta FROM public.terminar_cargo(
    (SELECT id FROM public.asignaciones_cargo WHERE persona_id = 'p102-luis' AND hasta IS NULL))),
  NULL,
  'and ends it'
);

CREATE TEMP TABLE rechazos (que TEXT, orden TEXT, codigo TEXT, mensaje TEXT) ON COMMIT DROP;
INSERT INTO rechazos VALUES
  ('a Cargo outside the Alcance',
   $$SELECT public.asignar_cargo('p102-sin-cargo', (SELECT damas FROM ids), (SELECT miembro FROM ids))$$,
   '42501', 'Esa Unidad está fuera de tu Alcance.'),
  ('a Cargo in an archived Unidad of the Alcance',
   $$SELECT public.asignar_cargo('p102-sin-cargo', (SELECT campamento FROM ids), (SELECT miembro FROM ids))$$,
   '23514', 'Una Unidad archivada no admite Cargos nuevos.'),
  ('a Cargo de liderazgo, even in the Alcance',
   $$SELECT public.asignar_cargo('p102-sin-cargo', (SELECT adolescentes FROM ids), (SELECT lider FROM ids))$$,
   '42501', 'Solo Administración asigna, reemplaza o termina Cargos de liderazgo.'),
  ('replacing a Cargo de liderazgo',
   $$SELECT public.asignar_cargo('p102-tesorera', (SELECT jovenes FROM ids), (SELECT miembro FROM ids))$$,
   '42501', 'Solo Administración asigna, reemplaza o termina Cargos de liderazgo.'),
  ('ending a Cargo de liderazgo',
   $$SELECT public.terminar_cargo('a1000000-0000-0000-0000-000000000102')$$,
   '42501', 'Solo Administración asigna, reemplaza o termina Cargos de liderazgo.'),
  ('ending a Cargo they do not see',
   $$SELECT public.terminar_cargo('a9000000-0000-0000-0000-000000000102')$$,
   'P0002', 'Ese Cargo ya terminó o no es de tu Iglesia.'),
  ('a Visitante with a Cargo outside the Alcance',
   $$SELECT public.registrar_visitante_con_cargo('Rita', 'Fuera', '1999-09-09', (SELECT damas FROM ids), (SELECT miembro FROM ids))$$,
   '42501', 'Esa Unidad está fuera de tu Alcance.'),
  -- The same, straight through the API.
  ('inserting a Cargo outside the Alcance',
   $$INSERT INTO public.asignaciones_cargo (ong_id, persona_id, unidad_id, cargo_id)
     SELECT 'c1000000-0000-0000-0000-000000000102', 'p102-sin-cargo', damas, miembro FROM ids$$,
   '42501', NULL),
  ('inserting a Cargo de liderazgo in the Alcance',
   $$INSERT INTO public.asignaciones_cargo (ong_id, persona_id, unidad_id, cargo_id)
     SELECT 'c1000000-0000-0000-0000-000000000102', 'p102-sin-cargo', adolescentes, lider FROM ids$$,
   '42501', NULL),
  ('inserting a Cargo as if of another Iglesia',
   $$INSERT INTO public.asignaciones_cargo (ong_id, persona_id, unidad_id, cargo_id)
     SELECT 'c2000000-0000-0000-0000-000000000102', 'p102-sin-cargo', adolescentes, miembro FROM ids$$,
   '42501', NULL);
SELECT throws_ok(orden, codigo, mensaje, 'A Líder is refused ' || que) FROM rechazos;

-- Ending straight through the API: RLS skips what they may not end.
UPDATE public.asignaciones_cargo SET hasta = public.hoy_en_la_iglesia() WHERE hasta IS NULL;
RESET ROLE;
SELECT is(
  (SELECT string_agg(persona_id, ',' ORDER BY persona_id) FROM public.asignaciones_cargo
   WHERE hasta IS NULL AND ong_id = 'c1000000-0000-0000-0000-000000000102'),
  'p102-damas,p102-eva,p102-jovenes,p102-raiz,p102-secretaria,p102-tesorera',
  'An open UPDATE of a Líder ends only what is not of leadership in their Alcance'
);

-- ── Tesorero and Líder: reads it all, writes only as Líder ────────────────
SELECT pg_temp.entra('Tesorero y Líder');
SET LOCAL ROLE authenticated;
SELECT throws_ok(
  $$SELECT public.terminar_cargo('a9000000-0000-0000-0000-000000000102')$$,
  '42501',
  'Esa Unidad está fuera de tu Alcance.',
  'A Tesorero and Líder sees a Cargo of Damas but does not end it'
);
SELECT pg_temp.entra('Tesorero');
SELECT throws_ok(
  $$SELECT public.asignar_cargo('p102-sin-cargo', (SELECT jovenes FROM ids), (SELECT miembro FROM ids))$$,
  '42501',
  'Tu Rol de sistema no permite asignar ni terminar Cargos.',
  'A Tesorero alone gives no Cargo'
);

-- ── Ready for a directory narrowed to the Alcance (#103) ──────────────────
RESET ROLE;
CREATE POLICY prueba_directorio_por_alcance ON public.beneficiarios AS RESTRICTIVE
FOR SELECT TO authenticated
USING (id IN (SELECT a.persona_id FROM public.asignaciones_cargo a WHERE a.hasta IS NULL));
SELECT pg_temp.entra('Líder');
SET LOCAL ROLE authenticated;
SELECT lives_ok(
  $$SELECT public.asignar_cargo('p102-sin-cargo', (SELECT adolescentes FROM ids), (SELECT miembro FROM ids))$$,
  'A Líder gives a Cargo to a Persona they cannot read yet'
);
SELECT lives_ok(
  $$SELECT public.registrar_visitante_con_cargo('Nora', 'Vega', '2001-05-14', (SELECT adolescentes FROM ids), (SELECT miembro FROM ids))$$,
  'and registers a Visitante, who has no Cargo as she is inserted'
);

-- ── The Alcance goes with the Cargo ───────────────────────────────────────
SELECT pg_temp.entra('Secretario');
SELECT public.terminar_cargo('a1000000-0000-0000-0000-000000000102');
SELECT pg_temp.entra('Líder');
SELECT is(
  (SELECT count(*)::int FROM public.alcance_de_lectura()),
  0,
  'A Líder loses the Alcance as soon as their Cargo de liderazgo ends'
);

SELECT * FROM finish();
ROLLBACK;
