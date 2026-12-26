-- «Pendiente de revisar» (#104): who reads the list and who resolves it, never
-- across tenants, and which Pastores and Líderes de ministerio are on it.
BEGIN;

SELECT plan(25);

INSERT INTO public.ongs (id, nombre, tipo_organizacion) VALUES
  ('c1000000-0000-0000-0000-000000000104', 'Iglesia Pendientes', 'ekklesia'),
  ('c2000000-0000-0000-0000-000000000104', 'Otra Iglesia Pendientes', 'ekklesia'),
  ('c3000000-0000-0000-0000-000000000104', 'ONG Pendientes', 'ong');

INSERT INTO public.beneficiarios (id, nombre, apellido, ong_id, condicion)
SELECT 'p104-' || v.id, v.nombre, 'Prueba', v.ong_id::uuid, 'congregante'
FROM (VALUES
  ('lidera', 'Lidia', 'c1000000-0000-0000-0000-000000000104'),
  ('diacono', 'Dario', 'c1000000-0000-0000-0000-000000000104'),
  ('termino', 'Tito', 'c1000000-0000-0000-0000-000000000104'),
  ('caso', 'Carla', 'c1000000-0000-0000-0000-000000000104'),
  ('ajeno', 'Ajena', 'c2000000-0000-0000-0000-000000000104')
) AS v (id, nombre, ong_id);

INSERT INTO public.asignaciones_cargo (ong_id, persona_id, unidad_id, cargo_id)
SELECT 'c1000000-0000-0000-0000-000000000104', 'p104-' || v.persona, u.id, c.id
FROM (VALUES ('lidera', 'Líder'), ('diacono', 'Diácono'), ('termino', 'Líder')) AS v (persona, cargo)
JOIN public.unidades u
  ON u.ong_id = 'c1000000-0000-0000-0000-000000000104' AND u.unidad_superior_id IS NULL
JOIN public.cargos c
  ON c.ong_id = u.ong_id AND c.nombre = v.cargo;
UPDATE public.asignaciones_cargo SET hasta = public.hoy_en_la_iglesia()
WHERE persona_id = 'p104-termino';

INSERT INTO public.pendientes_revision (id, ong_id, persona_id, motivo, datos_anteriores) VALUES
  ('b1000000-0000-0000-0000-000000000104', 'c1000000-0000-0000-0000-000000000104', 'p104-caso',
   'confirmar_condicion', '{"estado": "Activo"}'),
  ('b2000000-0000-0000-0000-000000000104', 'c1000000-0000-0000-0000-000000000104', 'p104-caso',
   'asignar_cargo', '{"estado": "Activo", "cargo_eclesiastico": "MAESTRO"}'),
  ('b3000000-0000-0000-0000-000000000104', 'c2000000-0000-0000-0000-000000000104', 'p104-ajeno',
   'confirmar_condicion', '{"estado": "Activo"}');

CREATE TEMP TABLE quien ON COMMIT DROP AS
SELECT v.nombre, ('e' || v.n || '000000-0000-0000-0000-000000000104')::uuid AS id,
       v.ong_id::uuid AS ong_id, v.roles, 'p104-' || v.persona AS persona_id, v.aprobado
FROM (VALUES
  ('Administrador', '1', 'c1000000-0000-0000-0000-000000000104', ARRAY['admin_iglesia'], NULL, true),
  ('Secretario', '2', 'c1000000-0000-0000-0000-000000000104', ARRAY['tesorero', 'secretario'], NULL, true),
  ('Tesorero', '3', 'c1000000-0000-0000-0000-000000000104', ARRAY['tesorero'], NULL, true),
  ('Auditor', '4', 'c1000000-0000-0000-0000-000000000104', ARRAY['auditor_iglesia'], NULL, true),
  ('Pastor sin Persona', '5', 'c1000000-0000-0000-0000-000000000104', ARRAY['pastor'], NULL, true),
  ('Líder que lidera', '6', 'c1000000-0000-0000-0000-000000000104', ARRAY['lider_ministerio'], 'lidera', true),
  ('Líder solo Diácono', '7', 'c1000000-0000-0000-0000-000000000104', ARRAY['lider_ministerio'], 'diacono', true),
  ('Tesorero y Líder que terminó', '8', 'c1000000-0000-0000-0000-000000000104', ARRAY['tesorero', 'lider_ministerio'], 'termino', true),
  ('Líder sin aprobar', '9', 'c1000000-0000-0000-0000-000000000104', ARRAY['lider_ministerio'], NULL, false),
  ('Administrador ajeno', 'a', 'c2000000-0000-0000-0000-000000000104', ARRAY['admin_iglesia'], NULL, true),
  ('Líder ajeno', 'b', 'c2000000-0000-0000-0000-000000000104', ARRAY['lider_ministerio'], NULL, true),
  ('Administrador de ONG', 'c', 'c3000000-0000-0000-0000-000000000104', ARRAY['administrador'], NULL, true)
) AS v (nombre, n, ong_id, roles, persona, aprobado);
GRANT SELECT ON quien TO authenticated;

INSERT INTO auth.users (id, email)
SELECT id, 'pendientes-' || left(id::text, 2) || '@example.test' FROM quien;
UPDATE public.usuarios_perfiles p
SET ong_id = q.ong_id, aprobado = q.aprobado, nombre_completo = q.nombre
FROM quien q WHERE p.id = q.id;
UPDATE public.usuario_roles ur SET rol = q.roles[1]::public.user_role
FROM quien q WHERE ur.usuario_id = q.id;
UPDATE public.usuarios_perfiles p SET persona_id = q.persona_id FROM quien q WHERE p.id = q.id;
INSERT INTO public.usuario_roles (usuario_id, rol, ong_id)
SELECT q.id, r.rol::public.user_role, q.ong_id FROM quien q CROSS JOIN LATERAL unnest(q.roles) AS r (rol)
ON CONFLICT (usuario_id, rol) DO NOTHING;

CREATE FUNCTION pg_temp.entra(p_nombre TEXT) RETURNS VOID LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claim.sub', (SELECT id::text FROM quien WHERE nombre = p_nombre), true);
$$;

-- Each of these roles is refused everything.
CREATE FUNCTION pg_temp.rechazados() RETURNS SETOF TEXT LANGUAGE plpgsql AS $$
DECLARE
  v_nombre TEXT;
BEGIN
  FOREACH v_nombre IN ARRAY ARRAY[
    'Tesorero', 'Auditor', 'Pastor sin Persona', 'Líder que lidera', 'Administrador de ONG'
  ] LOOP
    PERFORM pg_temp.entra(v_nombre);
    RETURN NEXT is((SELECT count(*)::int FROM public.pendientes_revision), 0,
      v_nombre || ' reads no case');
    RETURN NEXT is((SELECT count(*)::int FROM public.lideres_sin_alcance()), 0,
      v_nombre || ' reads no Líder without Alcance');
    RETURN NEXT throws_ok(
      $q$SELECT public.marcar_pendientes_revisados('[{"id": "b1000000-0000-0000-0000-000000000104", "datos": {"estado": "Activo"}}]')$q$,
      '42501', NULL, v_nombre || ' resolves no case');
  END LOOP;
END;
$$;

SET LOCAL ROLE authenticated;

-- ── Who is on top of the list ─────────────────────────────────────────────
SELECT pg_temp.entra('Secretario');
SELECT results_eq(
  $$SELECT nombre, roles, persona_id, persona_nombre FROM public.lideres_sin_alcance() ORDER BY nombre COLLATE "C"$$,
  $$VALUES
    ('Líder solo Diácono'::text, ARRAY['lider_ministerio'], 'p104-diacono'::text, 'Dario Prueba'::text),
    ('Pastor sin Persona', ARRAY['pastor'], NULL, NULL),
    ('Tesorero y Líder que terminó', ARRAY['lider_ministerio'], 'p104-termino', 'Tito Prueba')$$,
  'Those without a Persona or an active Cargo de liderazgo; not who leads, waits for approval or is of another Iglesia'
);

-- ── Who reads and who resolves: 5 refused × 3 ─────────────────────────────
SELECT pg_temp.rechazados();

SELECT pg_temp.entra('Administrador ajeno');
SELECT results_eq(
  $$SELECT (SELECT string_agg(persona_id, ',') FROM public.pendientes_revision),
           (SELECT string_agg(nombre, ',') FROM public.lideres_sin_alcance())$$,
  $$VALUES ('p104-ajeno'::text, 'Líder ajeno'::text)$$,
  'The Administrador of another Iglesia reads only what is theirs'
);
SELECT throws_ok(
  $$SELECT public.marcar_pendientes_revisados('[
      {"id": "b3000000-0000-0000-0000-000000000104", "datos": {"estado": "Activo"}},
      {"id": "b1000000-0000-0000-0000-000000000104", "datos": {"estado": "Activo"}}]')$$,
  'P0002', NULL,
  'and resolves nothing when one of the cases is of another Iglesia'
);

-- ── Resolving ─────────────────────────────────────────────────────────────
SELECT pg_temp.entra('Secretario');
SELECT throws_ok(
  $$UPDATE public.pendientes_revision SET revisado_at = now()$$,
  '42501', NULL,
  'A case is resolved only with the command, which keeps who did it'
);
SELECT lives_ok(
  $$SELECT public.marcar_pendientes_revisados('[{"id": "b1000000-0000-0000-0000-000000000104", "datos": {"estado": "Activo"}}]')$$,
  'The Secretario, one of several roles, resolves a case'
);
SELECT pg_temp.entra('Administrador');
SELECT throws_ok(
  $$SELECT public.marcar_pendientes_revisados('[
      {"id": "b2000000-0000-0000-0000-000000000104", "datos": {"estado": "Activo", "cargo_eclesiastico": "DIÁCONO"}}]')$$,
  '55000', NULL,
  'A case whose cargo changed since it was read is not closed'
);
SELECT lives_ok(
  $$SELECT public.marcar_pendientes_revisados('[
      {"id": "b1000000-0000-0000-0000-000000000104", "datos": {"estado": "Activo"}},
      {"id": "b2000000-0000-0000-0000-000000000104", "datos": {"estado": "Activo", "cargo_eclesiastico": "MAESTRO"}}]')$$,
  'The Administrador resolves the rest'
);
SELECT results_eq(
  $$SELECT p.motivo, q.nombre FROM public.pendientes_revision p JOIN quien q ON q.id = p.revisado_por
    WHERE p.revisado_at IS NOT NULL ORDER BY p.motivo$$,
  $$VALUES ('asignar_cargo'::text, 'Administrador'::text), ('confirmar_condicion', 'Secretario')$$,
  'Each case keeps who resolved it first'
);

-- ── A Líder leaves the list once they lead ────────────────────────────────
SELECT public.asignar_cargo(
  'p104-diacono',
  (SELECT id FROM public.unidades WHERE unidad_superior_id IS NULL),
  (SELECT id FROM public.cargos WHERE nombre = 'Líder')
);
SELECT public.vincular_usuario_persona(
  (SELECT id FROM quien WHERE nombre = 'Pastor sin Persona'), 'p104-caso');
SELECT results_eq(
  $$SELECT nombre, persona_id FROM public.lideres_sin_alcance() ORDER BY nombre COLLATE "C"$$,
  $$VALUES
    ('Pastor sin Persona'::text, 'p104-caso'::text),
    ('Tesorero y Líder que terminó', 'p104-termino')$$,
  'A Cargo de liderazgo takes them off the list; a Persona alone does not'
);

RESET ROLE;
SELECT ok(
  NOT has_function_privilege('anon', 'public.lideres_sin_alcance()', 'EXECUTE')
    AND NOT has_function_privilege('anon', 'public.marcar_pendientes_revisados(jsonb)', 'EXECUTE'),
  'Without a session there is no list'
);

SELECT * FROM finish();
ROLLBACK;
