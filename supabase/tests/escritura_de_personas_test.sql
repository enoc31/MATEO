-- Who registers, edits and deletes Personas, in an Iglesia and in an ONG.
BEGIN;

SELECT plan(24);

INSERT INTO public.ongs (id, nombre, tipo_organizacion) VALUES
  ('a1000000-0000-0000-0000-000000000271', 'Iglesia A personas', 'ekklesia'),
  ('b1000000-0000-0000-0000-000000000271', 'ONG B personas', 'ong'),
  ('c1000000-0000-0000-0000-000000000271', 'Iglesia C personas', 'ekklesia');

-- One Usuario per role: roles of an Iglesia in A, roles of an ONG in B.
CREATE TEMP TABLE quien ON COMMIT DROP AS
SELECT
  ('a2000000-0000-0000-0000-' || lpad((row_number() OVER ())::text, 12, '0'))::uuid AS id,
  v.rol,
  v.escribe,
  CASE WHEN v.rol IN ('administrador', 'director', 'coordinador', 'auxiliar_campo', 'auditor', 'donante')
    THEN 'b1000000-0000-0000-0000-000000000271'::uuid
    ELSE 'a1000000-0000-0000-0000-000000000271'::uuid
  END AS ong_id
FROM (VALUES
  ('admin_iglesia', true), ('secretario', true), ('tesorero', true), ('pastor', true),
  ('lider_ministerio', false), ('auditor_iglesia', false),
  ('administrador', true), ('director', true), ('coordinador', true), ('auxiliar_campo', true),
  ('auditor', false), ('donante', false)
) AS v (rol, escribe);

INSERT INTO auth.users (id, email) SELECT id, 'personas-' || rol || '@example.test' FROM quien;
UPDATE public.usuarios_perfiles p
SET ong_id = q.ong_id, aprobado = true
FROM quien q WHERE p.id = q.id;
UPDATE public.usuario_roles ur SET rol = q.rol::public.user_role
FROM quien q WHERE ur.usuario_id = q.id;

-- Sin historial, one per role · Clara has a Cargo · Diego had one · Elsa changed
-- her Condición · Fe is of another Iglesia
INSERT INTO public.beneficiarios (id, nombre, apellido, ong_id)
SELECT 'p271-' || rol, 'Persona', rol, ong_id FROM quien
UNION ALL VALUES
  ('p271-clara', 'Clara', 'Paz', 'a1000000-0000-0000-0000-000000000271'::uuid),
  ('p271-diego', 'Diego', 'Paz', 'a1000000-0000-0000-0000-000000000271'),
  ('p271-guia', 'Guía', 'Paz', 'a1000000-0000-0000-0000-000000000271'),
  ('p271-elsa', 'Elsa', 'Paz', 'a1000000-0000-0000-0000-000000000271'),
  ('p271-fe', 'Fe', 'Paz', 'c1000000-0000-0000-0000-000000000271');
UPDATE public.beneficiarios SET condicion = 'miembro_formal' WHERE id = 'p271-elsa';
INSERT INTO public.asignaciones_cargo (ong_id, persona_id, unidad_id, cargo_id)
SELECT u.ong_id, p.id, u.id, c.id
FROM public.unidades u
CROSS JOIN (VALUES ('p271-clara'), ('p271-diego')) AS p (id)
CROSS JOIN LATERAL (
  SELECT id FROM public.cargos WHERE ong_id = u.ong_id AND activo ORDER BY es_liderazgo LIMIT 1
) c
WHERE u.ong_id = 'a1000000-0000-0000-0000-000000000271' AND u.unidad_superior_id IS NULL;
UPDATE public.asignaciones_cargo SET hasta = CURRENT_DATE WHERE persona_id = 'p271-diego';
-- The Pastor leads the Iglesia, and the Persona they write about serves there:
-- they read nobody else (#103).
INSERT INTO public.asignaciones_cargo (ong_id, persona_id, unidad_id, cargo_id)
SELECT u.ong_id, v.persona_id, u.id, c.id
FROM (VALUES ('p271-guia', 'Pastor'), ('p271-pastor', 'Miembro')) AS v (persona_id, cargo)
JOIN public.unidades u
  ON u.ong_id = 'a1000000-0000-0000-0000-000000000271' AND u.unidad_superior_id IS NULL
JOIN public.cargos c ON c.ong_id = u.ong_id AND c.nombre = v.cargo;
UPDATE public.usuarios_perfiles SET persona_id = 'p271-guia'
WHERE id = (SELECT id FROM quien WHERE rol = 'pastor');

-- What the current Usuario manages to do, as «register edit delete».
CREATE FUNCTION pg_temp.escribe(p_id uuid, p_rol text, p_ong uuid) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE
  v_alta BOOLEAN := true;
  v_edita INTEGER;
  v_borra INTEGER;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', p_id::text, true);
  BEGIN
    INSERT INTO public.beneficiarios (nombre, apellido, telefono, ong_id) VALUES ('Alta', p_rol, '1', p_ong);
  EXCEPTION WHEN insufficient_privilege THEN
    v_alta := false;
  END;
  UPDATE public.beneficiarios SET telefono = '2' WHERE id = 'p271-' || p_rol;
  GET DIAGNOSTICS v_edita = ROW_COUNT;
  DELETE FROM public.beneficiarios WHERE id = 'p271-' || p_rol;
  GET DIAGNOSTICS v_borra = ROW_COUNT;
  RETURN concat_ws(' ', v_alta, v_edita, v_borra);
END;
$$;
GRANT SELECT ON quien TO authenticated;

SET LOCAL ROLE authenticated;
SELECT is(
  pg_temp.escribe(id, rol, ong_id),
  CASE
    -- Whoever a Pastor reads has a Cargo, so they do not delete her.
    WHEN rol = 'pastor' THEN 't 1 0'
    -- They edit and delete in fichas_limitadas: fichas_limitadas_test.sql.
    WHEN rol = 'tesorero' THEN 't 0 0'
    WHEN escribe THEN 't 1 1'
    -- A Visitante, as registrar_visitante_con_cargo() needs.
    WHEN rol = 'lider_ministerio' THEN 't 0 0'
    ELSE 'f 0 0'
  END,
  'Registers, edits and deletes Personas: ' || rol
) FROM quien;

CREATE FUNCTION pg_temp.entra(p_rol text) RETURNS text LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claim.sub', id::text, true) FROM quien WHERE rol = p_rol;
$$;
CREATE FUNCTION pg_temp.borra(p_personas text[]) RETURNS integer LANGUAGE plpgsql AS $$
DECLARE v_filas INTEGER;
BEGIN
  DELETE FROM public.beneficiarios WHERE id = ANY (p_personas);
  GET DIAGNOSTICS v_filas = ROW_COUNT;
  RETURN v_filas;
END;
$$;

-- ---------------------------------------------------------------------------
-- A Persona with history
-- ---------------------------------------------------------------------------
SELECT is(
  (SELECT pg_temp.borra(ARRAY['p271-clara', 'p271-diego', 'p271-elsa']) FROM pg_temp.entra(rol)),
  0,
  'Does not delete a Persona with a Cargo, a past Cargo or a changed Condición: ' || rol
) FROM (VALUES ('tesorero'), ('pastor'), ('lider_ministerio')) AS v (rol);
RESET ROLE;
SELECT is(
  (SELECT count(*)::int FROM public.asignaciones_cargo WHERE persona_id IN ('p271-clara', 'p271-diego')),
  2,
  'Their Cargos are still there'
);
SET LOCAL ROLE authenticated;
SELECT is((SELECT pg_temp.borra(ARRAY['p271-clara']) FROM pg_temp.entra('secretario')), 1,
  'The Secretario deletes a Persona with a Cargo');
SELECT is((SELECT pg_temp.borra(ARRAY['p271-diego', 'p271-elsa']) FROM pg_temp.entra('admin_iglesia')), 2,
  'The Administrador deletes a Persona with history');
SELECT is(pg_temp.borra(ARRAY['p271-fe']), 0, 'Nobody deletes a Persona of another Iglesia');
SELECT throws_ok(
  $$INSERT INTO public.beneficiarios (nombre, apellido, ong_id)
    VALUES ('Otra', 'Iglesia', 'c1000000-0000-0000-0000-000000000271')$$,
  '42501', NULL, 'Nobody registers a Persona in another Iglesia'
);

-- ---------------------------------------------------------------------------
-- Líder, reading, and the public form
-- ---------------------------------------------------------------------------
SELECT pg_temp.entra('lider_ministerio');
SELECT throws_ok(
  $$INSERT INTO public.beneficiarios (nombre, apellido, condicion, ong_id)
    VALUES ('Alta', 'Miembro', 'miembro_formal', 'a1000000-0000-0000-0000-000000000271')$$,
  '42501', NULL, 'A Líder registers nobody but Visitantes'
);
SELECT pg_temp.entra('auditor_iglesia');
SELECT isnt_empty('SELECT 1 FROM public.fichas_limitadas', 'Whoever does not write still reads');

RESET ROLE;
INSERT INTO public.jornadas (id, nombre, fecha, activa, ong_id) VALUES
  ('j271-activa', 'Activa', CURRENT_DATE, true, 'b1000000-0000-0000-0000-000000000271'),
  ('j271-cerrada', 'Cerrada', CURRENT_DATE, false, 'b1000000-0000-0000-0000-000000000271');
SET LOCAL ROLE authenticated;
SELECT pg_temp.entra('donante');
SELECT lives_ok(
  $$INSERT INTO public.beneficiarios (nombre, apellido, jornada_id, ong_id)
    VALUES ('Alta', 'Pública', 'j271-activa', 'b1000000-0000-0000-0000-000000000271')$$,
  'The public form of an active jornada works with a session open'
);
SELECT throws_ok(
  $$INSERT INTO public.beneficiarios (nombre, apellido, jornada_id, ong_id)
    VALUES ('Alta', 'Pública', 'j271-cerrada', 'b1000000-0000-0000-0000-000000000271')$$,
  '42501', NULL, 'But not that of a closed one'
);

SELECT * FROM finish();
ROLLBACK;
