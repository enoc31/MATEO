-- Access needs an approved profile: until an Administrador approves it, and
-- again while it is suspended, a Usuario only reads their own profile.
BEGIN;

SELECT plan(35);

INSERT INTO public.ongs (id, nombre, tipo_organizacion) VALUES
  ('a1000000-0000-0000-0000-000000000227', 'Iglesia A aprobación', 'ekklesia'),
  ('b1000000-0000-0000-0000-000000000227', 'ONG B aprobación', 'ong');

-- a1 Administrador of A · a2 Tesorero of A · a3 suspended Administrador of A ·
-- a4 super_admin in A · b1 administrador of B · c1 signs up · e1 super_admin ·
-- e2 suspended super_admin
INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
  ('a1000000-0000-0000-0000-0000000227a1', 'apr-a1@example.test', '{}'),
  ('a1000000-0000-0000-0000-0000000227a2', 'apr-a2@example.test', '{}'),
  ('a1000000-0000-0000-0000-0000000227a3', 'apr-a3@example.test', '{}'),
  ('a1000000-0000-0000-0000-0000000227a4', 'apr-a4@example.test', '{}'),
  ('b1000000-0000-0000-0000-0000000227b1', 'apr-b1@example.test', '{}'),
  ('c1000000-0000-0000-0000-0000000227c1', 'apr-c1@example.test',
   '{"rol": "admin_iglesia", "aprobado": true, "ong_id": "a1000000-0000-0000-0000-000000000227"}'),
  ('e1000000-0000-0000-0000-0000000227e1', 'apr-e1@example.test', '{}'),
  ('e1000000-0000-0000-0000-0000000227e2', 'apr-e2@example.test', '{}');

SELECT ok(
  NOT aprobado AND ong_id IS DISTINCT FROM 'a1000000-0000-0000-0000-000000000227',
  'Whoever signs up waits for approval, and their metadata does not choose the organization'
)
FROM public.usuarios_perfiles WHERE id = 'c1000000-0000-0000-0000-0000000227c1';

CREATE TEMP TABLE quien AS SELECT * FROM (VALUES
  ('a1000000-0000-0000-0000-0000000227a1', 'a1000000-0000-0000-0000-000000000227', 'admin_iglesia', true),
  ('a1000000-0000-0000-0000-0000000227a2', 'a1000000-0000-0000-0000-000000000227', 'tesorero', true),
  ('a1000000-0000-0000-0000-0000000227a3', 'a1000000-0000-0000-0000-000000000227', 'admin_iglesia', false),
  ('a1000000-0000-0000-0000-0000000227a4', 'a1000000-0000-0000-0000-000000000227', 'super_admin', true),
  ('b1000000-0000-0000-0000-0000000227b1', 'b1000000-0000-0000-0000-000000000227', 'administrador', true),
  ('e1000000-0000-0000-0000-0000000227e1', NULL, 'super_admin', true),
  ('e1000000-0000-0000-0000-0000000227e2', NULL, 'super_admin', false)
) AS v (id, ong_id, rol, aprobado);
UPDATE public.usuarios_perfiles p
SET ong_id = v.ong_id::uuid, aprobado = v.aprobado
FROM quien v WHERE p.id = v.id::uuid;
UPDATE public.usuario_roles ur SET rol = v.rol::public.user_role
FROM quien v WHERE ur.usuario_id = v.id::uuid;

INSERT INTO public.donantes (id, nombre, tipo, ong_id) VALUES
  ('a1000000-0000-0000-0000-0000002270d1', 'Donante de A', 'nacional', 'a1000000-0000-0000-0000-000000000227');

SET LOCAL ROLE authenticated;

-- ---------------------------------------------------------------------------
-- Without approval, whatever the role
-- ---------------------------------------------------------------------------
CREATE FUNCTION pg_temp.acceso_de(p_id text) RETURNS text LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claim.sub', p_id, true);
  SELECT concat_ws(' ',
    COALESCE(public.get_user_ong_id()::text, 'sin-ong'),
    public.has_any_role(ARRAY['admin_iglesia', 'super_admin', 'coordinador']),
    public.has_role('admin_iglesia'),
    public.is_super_admin()
  );
$$;

SELECT is(pg_temp.acceso_de(v.id), 'sin-ong f f f', v.caso)
FROM (VALUES
  ('c1000000-0000-0000-0000-0000000227c1', 'Whoever has just signed up has no organization nor role'),
  ('a1000000-0000-0000-0000-0000000227a3', 'Nor has a suspended Administrador'),
  ('e1000000-0000-0000-0000-0000000227e2', 'Nor has a suspended super_admin')
) AS v (id, caso);

SELECT throws_ok(
  format('UPDATE public.usuarios_perfiles SET aprobado = true WHERE id = %L', set_config('request.jwt.claim.sub', v.id, true)),
  '42501', NULL, v.caso
)
FROM (VALUES
  ('c1000000-0000-0000-0000-0000000227c1', 'Whoever has just signed up does not approve themself'),
  ('a1000000-0000-0000-0000-0000000227a3', 'A suspended Administrador does not approve themself'),
  ('e1000000-0000-0000-0000-0000000227e2', 'A suspended super_admin does not approve themself')
) AS v (id, caso);

SELECT set_config('request.jwt.claim.sub', 'a1000000-0000-0000-0000-0000000227a3', true);
SELECT results_eq(
  $$SELECT id, aprobado FROM public.usuarios_perfiles$$,
  $$VALUES ('a1000000-0000-0000-0000-0000000227a3'::uuid, false)$$,
  'A suspended Usuario reads their own profile, and no other'
);
SELECT throws_ok(
  $$UPDATE public.usuarios_perfiles SET nombre_completo = 'Otro nombre' WHERE id = auth.uid()$$,
  '42501', NULL, 'A suspended Usuario does not edit their own profile'
);
SELECT is_empty('SELECT 1 FROM public.donantes', 'A suspended Usuario reads no data');
SELECT is_empty(
  $$UPDATE public.usuarios_perfiles SET aprobado = false
    WHERE id = 'a1000000-0000-0000-0000-0000000227a2' RETURNING id$$,
  'A suspended Administrador does not change other Usuarios'
);
SELECT throws_ok(
  $$INSERT INTO public.donantes (nombre, tipo, ong_id)
    VALUES ('Otro', 'nacional', 'a1000000-0000-0000-0000-000000000227')$$,
  '42501', NULL, 'A suspended Usuario writes no data'
);
SELECT throws_ok(orden, codigo, NULL, 'A suspended Administrador cannot run: ' || orden)
FROM (VALUES
  ($$SELECT public.cambiar_roles_usuario('a1000000-0000-0000-0000-0000000227a2', ARRAY['pastor']::public.user_role[])$$, '42501'),
  ($$SELECT public.cambiar_rol_usuario_ong('a1000000-0000-0000-0000-0000000227a2', 'auditor')$$, '42501'),
  ($$SELECT public.vincular_usuario_persona('a1000000-0000-0000-0000-0000000227a3', 'nadie')$$, '42501'),
  ($$SELECT public.aprobar_reporte_aporte('a1000000-0000-0000-0000-000000000227')$$, 'P0001'),
  ($$SELECT public.restore_default_undg_catalog()$$, '42501'),
  ($$SELECT public.seed_new_ong('a1000000-0000-0000-0000-000000000227')$$, '42501')
) AS v (orden, codigo);

SELECT set_config('request.jwt.claim.sub', 'e1000000-0000-0000-0000-0000000227e2', true);
SELECT throws_ok(
  $$SELECT public.fijar_acceso_usuario('e1000000-0000-0000-0000-0000000227e2', ARRAY['super_admin']::public.user_role[])$$,
  '42501', NULL, 'A suspended super_admin does not use the command of the platform'
);

-- ---------------------------------------------------------------------------
-- Approve and suspend
-- ---------------------------------------------------------------------------
SELECT set_config('request.jwt.claim.sub', 'a1000000-0000-0000-0000-0000000227a2', true);
SELECT is_empty(
  $$UPDATE public.usuarios_perfiles SET aprobado = true
    WHERE id = 'a1000000-0000-0000-0000-0000000227a3' RETURNING id$$,
  'Only an Administrador approves'
);
SELECT isnt_empty(
  $$UPDATE public.usuarios_perfiles SET nombre_completo = 'Tesorera' WHERE id = auth.uid() RETURNING id$$,
  'An approved Usuario still edits their own profile'
);

SELECT set_config('request.jwt.claim.sub', 'a1000000-0000-0000-0000-0000000227a1', true);
SELECT isnt_empty(
  $$UPDATE public.usuarios_perfiles SET aprobado = false
    WHERE id = 'a1000000-0000-0000-0000-0000000227a2' RETURNING id$$,
  'The Administrador suspends a Usuario of their Iglesia'
);
SELECT isnt_empty(
  $$UPDATE public.usuarios_perfiles SET aprobado = true
    WHERE id = 'a1000000-0000-0000-0000-0000000227a3' RETURNING id$$,
  'The Administrador approves a Usuario of their Iglesia'
);
SELECT throws_ok(
  $$UPDATE public.usuarios_perfiles SET aprobado = false
    WHERE id = 'a1000000-0000-0000-0000-0000000227a4'$$,
  '42501', NULL, 'The Administrador does not suspend a super_admin'
);
SELECT is(
  pg_temp.acceso_de('a1000000-0000-0000-0000-0000000227a2'), 'sin-ong f f f',
  'Suspending takes the access away at once'
);
SELECT is(
  pg_temp.acceso_de('a1000000-0000-0000-0000-0000000227a3'),
  'a1000000-0000-0000-0000-000000000227 t t f',
  'Approving gives back the same role in the same Iglesia'
);

SELECT set_config('request.jwt.claim.sub', 'b1000000-0000-0000-0000-0000000227b1', true);
SELECT is_empty(
  $$UPDATE public.usuarios_perfiles SET aprobado = true
    WHERE id = 'a1000000-0000-0000-0000-0000000227a2' RETURNING id$$,
  'An Administrador does not approve in another organization'
);

SELECT set_config('request.jwt.claim.sub', 'e1000000-0000-0000-0000-0000000227e1', true);
SELECT isnt_empty(
  $$UPDATE public.usuarios_perfiles SET aprobado = true
    WHERE id = 'e1000000-0000-0000-0000-0000000227e2' RETURNING id$$,
  'The platform approves anyone'
);

SELECT throws_ok(
  format('UPDATE public.usuarios_perfiles SET aprobado = false WHERE id = %L', set_config('request.jwt.claim.sub', v.id, true)),
  '42501', 'Nadie aprueba ni suspende su propio acceso.', v.caso
)
FROM (VALUES
  ('a1000000-0000-0000-0000-0000000227a1', 'An Administrador does not suspend themself'),
  ('e1000000-0000-0000-0000-0000000227e1', 'Nor does a super_admin')
) AS v (id, caso);

-- ---------------------------------------------------------------------------
-- The Alcance (ADR 0005) also needs approval
-- ---------------------------------------------------------------------------
RESET ROLE;
INSERT INTO auth.users (id, email) VALUES
  ('a1000000-0000-0000-0000-0000000227a5', 'apr-a5@example.test');
INSERT INTO public.beneficiarios (id, nombre, apellido, ong_id) VALUES
  ('p227-lider', 'Lía', 'Paz', 'a1000000-0000-0000-0000-000000000227');
UPDATE public.usuarios_perfiles
SET ong_id = 'a1000000-0000-0000-0000-000000000227'
WHERE id = 'a1000000-0000-0000-0000-0000000227a5';
UPDATE public.usuario_roles SET rol = 'lider_ministerio'
WHERE usuario_id = 'a1000000-0000-0000-0000-0000000227a5';
UPDATE public.usuarios_perfiles SET persona_id = 'p227-lider', aprobado = true
WHERE id = 'a1000000-0000-0000-0000-0000000227a5';
INSERT INTO public.asignaciones_cargo (ong_id, persona_id, unidad_id, cargo_id)
SELECT u.ong_id, 'p227-lider', u.id, c.id
FROM public.unidades u
JOIN public.cargos c ON c.ong_id = u.ong_id AND c.nombre = 'Líder'
WHERE u.ong_id = 'a1000000-0000-0000-0000-000000000227' AND u.unidad_superior_id IS NULL;

CREATE FUNCTION pg_temp.alcance_de(p_id text) RETURNS text LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claim.sub', p_id, true);
  SELECT concat_ws(' ',
    EXISTS (SELECT public.unidades_lideradas()),
    EXISTS (SELECT public.alcance_de_lectura()),
    EXISTS (SELECT public.alcance_de_escritura())
  );
$$;
SET LOCAL ROLE authenticated;
SELECT is(pg_temp.alcance_de('a1000000-0000-0000-0000-0000000227a5'), 't t t',
  'An approved Líder has the Alcance of the Unidad they lead');
SELECT is(pg_temp.alcance_de('a1000000-0000-0000-0000-0000000227a1'), 'f t t',
  'An approved Administrador has the whole Iglesia');
RESET ROLE;
UPDATE public.usuarios_perfiles SET aprobado = false
WHERE id IN ('a1000000-0000-0000-0000-0000000227a5', 'a1000000-0000-0000-0000-0000000227a1');
SET LOCAL ROLE authenticated;
SELECT is(pg_temp.alcance_de(v.id), 'f f f', 'Suspended, there is no Alcance: ' || v.rol)
FROM (VALUES
  ('a1000000-0000-0000-0000-0000000227a5', 'Líder'),
  ('a1000000-0000-0000-0000-0000000227a1', 'Administrador')
) AS v (id, rol);

-- ---------------------------------------------------------------------------
-- The edge functions: the service role
-- ---------------------------------------------------------------------------
RESET ROLE;
SET LOCAL ROLE service_role;
SELECT isnt_empty(
  $$UPDATE public.usuarios_perfiles SET ong_id = 'a1000000-0000-0000-0000-000000000227', aprobado = true
    WHERE id = 'c1000000-0000-0000-0000-0000000227c1' RETURNING id$$,
  'The server creates approved accounts in the organization of the invitation'
);

SELECT * FROM finish();
ROLLBACK;
