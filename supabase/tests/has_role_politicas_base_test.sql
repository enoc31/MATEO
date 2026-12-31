-- Políticas a has_role, lote A (base, finanzas e ingresos): a Usuario with
-- several Roles de sistema gets the union of their permissions, and never
-- crosses tenants.
BEGIN;

SELECT plan(23);

-- -----------------------------------------------------------------------------
-- Structure: the batch no longer asks the single role.
-- -----------------------------------------------------------------------------
CREATE TEMP TABLE lote_a (tablename NAME PRIMARY KEY) ON COMMIT DROP;
INSERT INTO lote_a (tablename) VALUES
  ('categorias_gasto'), ('categorias_ingreso'), ('comprobantes_gasto'),
  ('cuentas_receptoras_iglesia'), ('donaciones'), ('invitaciones'), ('ongs'),
  ('partidas_gasto'), ('reportes_aportes'), ('solicitudes_gasto'), ('tasas_bcv'),
  ('usuarios_perfiles');

SELECT is(
  (
    SELECT COUNT(*)::int
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename IN (SELECT tablename FROM lote_a)
      AND COALESCE(qual, '') || COALESCE(with_check, '') LIKE '%get_user_role%'
  ),
  0,
  'No policy of the base, finance and income batch calls get_user_role()'
);

SELECT is(
  (
    SELECT COUNT(*)::int
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN ('aprobar_reporte_aporte', 'rechazar_reporte_aporte', 'check_requisition_rules')
      AND p.prosrc ~ '(get_user_role|up\.rol)'
  ),
  0,
  'The report functions and the requisition validator check no longer read the single role'
);

-- Checked per expression. The exact AND/OR shape of each policy was verified
-- against the previous definitions when this batch was written.
SELECT is(
  (
    SELECT COUNT(*)::int
    FROM pg_policies p
    CROSS JOIN LATERAL (VALUES (p.qual), (p.with_check)) AS e(expr)
    WHERE p.schemaname = 'public'
      AND p.tablename IN (SELECT tablename FROM lote_a)
      AND e.expr ~ 'has_(any_)?role'
      AND e.expr NOT LIKE '%get_user_ong_id()%'
  ),
  0,
  'Every policy expression of the batch that checks a role also checks the Usuario''s tenant'
);

-- -----------------------------------------------------------------------------
-- Fixtures
-- -----------------------------------------------------------------------------
INSERT INTO public.ongs (id, nombre) VALUES
  ('a1000000-0000-0000-0000-000000000086', 'Iglesia A has_role'),
  ('b1000000-0000-0000-0000-000000000086', 'Iglesia B has_role');

-- a2: Secretario + Tesorero of A · a3: Secretario of A
-- a4: Tesorero + Administrador of A · b2: Tesorero of B · d2: super_admin
INSERT INTO auth.users (id, email) VALUES
  ('a2000000-0000-0000-0000-000000000086', 'has-role-a-dual@example.test'),
  ('a3000000-0000-0000-0000-000000000086', 'has-role-a-secretario@example.test'),
  ('a4000000-0000-0000-0000-000000000086', 'has-role-a-admin@example.test'),
  ('b2000000-0000-0000-0000-000000000086', 'has-role-b@example.test'),
  ('d2000000-0000-0000-0000-000000000086', 'has-role-super@example.test');

UPDATE public.usuarios_perfiles
SET ong_id = 'a1000000-0000-0000-0000-000000000086', aprobado = true
WHERE id IN ('a2000000-0000-0000-0000-000000000086', 'a3000000-0000-0000-0000-000000000086');
UPDATE public.usuario_roles SET rol = 'secretario'
WHERE usuario_id IN ('a2000000-0000-0000-0000-000000000086', 'a3000000-0000-0000-0000-000000000086');
UPDATE public.usuarios_perfiles
SET ong_id = 'a1000000-0000-0000-0000-000000000086', aprobado = true
WHERE id = 'a4000000-0000-0000-0000-000000000086';
UPDATE public.usuario_roles SET rol = 'tesorero'
WHERE usuario_id = 'a4000000-0000-0000-0000-000000000086';
UPDATE public.usuarios_perfiles
SET ong_id = 'b1000000-0000-0000-0000-000000000086', aprobado = true,
    nombre_completo = 'Tesorero B'
WHERE id = 'b2000000-0000-0000-0000-000000000086';
UPDATE public.usuario_roles SET rol = 'tesorero'
WHERE usuario_id = 'b2000000-0000-0000-0000-000000000086';
UPDATE public.usuarios_perfiles
SET ong_id = NULL, aprobado = true
WHERE id = 'd2000000-0000-0000-0000-000000000086';
UPDATE public.usuario_roles SET rol = 'super_admin'
WHERE usuario_id = 'd2000000-0000-0000-0000-000000000086';

-- The second role of each dual Usuario.
INSERT INTO public.usuario_roles (usuario_id, rol, ong_id) VALUES
  ('a2000000-0000-0000-0000-000000000086', 'tesorero', 'a1000000-0000-0000-0000-000000000086'),
  ('a4000000-0000-0000-0000-000000000086', 'admin_iglesia', 'a1000000-0000-0000-0000-000000000086');

INSERT INTO public.donaciones (id, ong_id, donante, monto, fecha) VALUES
  ('a5000000-0000-0000-0000-000000000086', 'a1000000-0000-0000-0000-000000000086', 'Aporte A', 10, '2026-12-01'),
  ('b5000000-0000-0000-0000-000000000086', 'b1000000-0000-0000-0000-000000000086', 'Aporte B', 20, '2026-12-01');

INSERT INTO public.reportes_aportes (
  id, ong_id, codigo_confirmacion, categoria_aporte, moneda, monto_original,
  monto_usd, medio_pago, fecha_pago, es_anonimo
) VALUES
  ('a6000000-0000-0000-0000-000000000086', 'a1000000-0000-0000-0000-000000000086',
   'HR86-A1', 'diezmo', 'USD', 10, 10, 'transferencia', '2026-12-01', true),
  ('a7000000-0000-0000-0000-000000000086', 'a1000000-0000-0000-0000-000000000086',
   'HR86-A2', 'ofrenda', 'USD', 5, 5, 'efectivo', '2026-12-01', true),
  ('b6000000-0000-0000-0000-000000000086', 'b1000000-0000-0000-0000-000000000086',
   'HR86-B1', 'diezmo', 'USD', 20, 20, 'transferencia', '2026-12-01', true);

INSERT INTO public.invitaciones (id, ong_id, email, token) VALUES
  ('a8000000-0000-0000-0000-000000000086', 'a1000000-0000-0000-0000-000000000086',
   'invitado-a@example.test', 'has-role-86-a'),
  ('b8000000-0000-0000-0000-000000000086', 'b1000000-0000-0000-0000-000000000086',
   'invitado-b@example.test', 'has-role-86-b');

INSERT INTO public.beneficiarios (id, ong_id, nombre, apellido) VALUES
  ('a9000000-0000-0000-0000-000000000086', 'a1000000-0000-0000-0000-000000000086', 'Persona', 'A'),
  ('b9000000-0000-0000-0000-000000000086', 'b1000000-0000-0000-0000-000000000086', 'Persona', 'B');

-- Two ONG requisitions of A (s1, s2) on a project line item, requested by a3.
INSERT INTO public.categorias_gasto (id, ong_id, nombre) VALUES
  ('ac000000-0000-0000-0000-000000000086', 'a1000000-0000-0000-0000-000000000086', 'Operación A');
INSERT INTO public.partidas_gasto (id, ong_id, categoria_id, codigo, nombre) VALUES
  ('ad000000-0000-0000-0000-000000000086', 'a1000000-0000-0000-0000-000000000086',
   'ac000000-0000-0000-0000-000000000086', 'HR86', 'Materiales');
INSERT INTO public.proyectos (id, ong_id, nombre) VALUES
  ('ae000000-0000-0000-0000-000000000086', 'a1000000-0000-0000-0000-000000000086', 'Proyecto A');
INSERT INTO public.proyectos_partidas (ong_id, proyecto_id, partida_id) VALUES
  ('a1000000-0000-0000-0000-000000000086', 'ae000000-0000-0000-0000-000000000086',
   'ad000000-0000-0000-0000-000000000086');
INSERT INTO public.solicitudes_gasto (
  id, ong_id, solicitante_id, proyecto_id, partida_id, monto_solicitado, motivo
) VALUES
  ('af100000-0000-0000-0000-000000000086', 'a1000000-0000-0000-0000-000000000086',
   'a3000000-0000-0000-0000-000000000086', 'ae000000-0000-0000-0000-000000000086',
   'ad000000-0000-0000-0000-000000000086', 50, 'Materiales s1'),
  ('af200000-0000-0000-0000-000000000086', 'a1000000-0000-0000-0000-000000000086',
   'a3000000-0000-0000-0000-000000000086', 'ae000000-0000-0000-0000-000000000086',
   'ad000000-0000-0000-0000-000000000086', 60, 'Materiales s2');

SET LOCAL ROLE authenticated;

-- -----------------------------------------------------------------------------
-- A Secretario alone has no finance access.
-- -----------------------------------------------------------------------------
SELECT set_config('request.jwt.claim.sub', 'a3000000-0000-0000-0000-000000000086', true);

SELECT is(
  (SELECT COUNT(*)::int FROM public.donaciones),
  0,
  'A Secretario alone does not see the donations of their Iglesia'
);

SELECT throws_ok(
  $$SELECT public.aprobar_reporte_aporte('a6000000-0000-0000-0000-000000000086')$$,
  'P0001',
  'No autorizado para aprobar reportes de aportes.',
  'A Secretario alone cannot approve a contribution report'
);

-- -----------------------------------------------------------------------------
-- Secretario + Tesorero: the Tesorero's finance permissions are added.
-- -----------------------------------------------------------------------------
SELECT set_config('request.jwt.claim.sub', 'a2000000-0000-0000-0000-000000000086', true);

SELECT results_eq(
  $$SELECT id FROM public.donaciones ORDER BY id$$,
  $$VALUES ('a5000000-0000-0000-0000-000000000086'::uuid)$$,
  'Secretario + Tesorero sees the donations of their Iglesia, and none of another'
);

SELECT lives_ok(
  $$INSERT INTO public.donaciones (ong_id, donante, monto, fecha)
    VALUES ('a1000000-0000-0000-0000-000000000086', 'Ofrenda', 7, '2026-12-02')$$,
  'Secretario + Tesorero records a donation in their Iglesia'
);

SELECT throws_ok(
  $$INSERT INTO public.donaciones (ong_id, donante, monto, fecha)
    VALUES ('b1000000-0000-0000-0000-000000000086', 'Ofrenda', 7, '2026-12-02')$$,
  '42501',
  NULL,
  'Secretario + Tesorero cannot record a donation in another Iglesia'
);

SELECT isnt(
  public.aprobar_reporte_aporte('a6000000-0000-0000-0000-000000000086'),
  NULL,
  'Secretario + Tesorero approves a contribution report of their Iglesia'
);

SELECT lives_ok(
  $$SELECT public.rechazar_reporte_aporte('a7000000-0000-0000-0000-000000000086', 'Duplicado')$$,
  'Secretario + Tesorero rejects a contribution report of their Iglesia'
);

SELECT throws_ok(
  $$SELECT public.aprobar_reporte_aporte('b6000000-0000-0000-0000-000000000086')$$,
  'P0001',
  'No autorizado para modificar reportes de otra organización.',
  'Secretario + Tesorero cannot approve a report of another Iglesia'
);

SELECT results_eq(
  $$SELECT id FROM public.beneficiarios ORDER BY id$$,
  $$VALUES ('a9000000-0000-0000-0000-000000000086'::text)$$,
  'Secretario + Tesorero sees only the Personas of their Iglesia (tenant check only, no role)'
);

SELECT results_eq(
  $$WITH changed AS (
      UPDATE public.solicitudes_gasto
      SET validador_1_id = auth.uid(), estado = 'pendiente_aprobacion_2'
      WHERE id = 'af100000-0000-0000-0000-000000000086' RETURNING 1
    ) SELECT COUNT(*)::int FROM changed$$,
  $$VALUES (1)$$,
  'Secretario + Tesorero approves an ONG requisition as first validator'
);

SELECT is(
  (SELECT COUNT(*)::int FROM public.invitaciones),
  0,
  'Neither Secretario nor Tesorero administers invitations'
);

SELECT results_eq(
  $$WITH changed AS (
      UPDATE public.usuarios_perfiles SET nombre_completo = 'Dual A'
      WHERE id = auth.uid() RETURNING 1
    ) SELECT COUNT(*)::int FROM changed$$,
  $$VALUES (1)$$,
  'A Usuario still edits their own profile'
);

-- -----------------------------------------------------------------------------
-- Tesorero + Administrador: the people administration is added.
-- -----------------------------------------------------------------------------
SELECT set_config('request.jwt.claim.sub', 'a4000000-0000-0000-0000-000000000086', true);

SELECT results_eq(
  $$SELECT id FROM public.invitaciones ORDER BY id$$,
  $$VALUES ('a8000000-0000-0000-0000-000000000086'::uuid)$$,
  'Tesorero + Administrador reads the invitations of their Iglesia, and none of another'
);

SELECT results_eq(
  $$WITH changed AS (
      UPDATE public.usuarios_perfiles SET nombre_completo = 'Secretario A'
      WHERE id = 'a3000000-0000-0000-0000-000000000086' RETURNING 1
    ) SELECT COUNT(*)::int FROM changed$$,
  $$VALUES (1)$$,
  'Tesorero + Administrador edits another Usuario of their Iglesia'
);

SELECT results_eq(
  $$WITH changed AS (
      UPDATE public.usuarios_perfiles SET nombre_completo = 'Intruso'
      WHERE id = 'b2000000-0000-0000-0000-000000000086' RETURNING 1
    ) SELECT COUNT(*)::int FROM changed$$,
  $$VALUES (0)$$,
  'Tesorero + Administrador cannot edit a Usuario of another Iglesia'
);

-- The second approval re-checks the first validator (a2), whose role rows
-- a4 cannot read: the check must not depend on the caller's visibility.
SELECT results_eq(
  $$WITH changed AS (
      UPDATE public.solicitudes_gasto
      SET validador_2_id = auth.uid(), estado = 'aprobada_ejecucion'
      WHERE id = 'af100000-0000-0000-0000-000000000086' RETURNING 1
    ) SELECT COUNT(*)::int FROM changed$$,
  $$VALUES (1)$$,
  'A second validator approves after a first validator who holds the role as a second role'
);

SELECT throws_ok(
  $$UPDATE public.solicitudes_gasto
    SET validador_1_id = 'a3000000-0000-0000-0000-000000000086'
    WHERE id = 'af200000-0000-0000-0000-000000000086'$$,
  'P0001',
  'El primer validador debe tener rol Administrador, Director, Tesorero o Pastor.',
  'A Secretario alone cannot be a requisition validator'
);

SELECT throws_ok(
  $$UPDATE public.solicitudes_gasto
    SET validador_1_id = 'b2000000-0000-0000-0000-000000000086'
    WHERE id = 'af200000-0000-0000-0000-000000000086'$$,
  'P0001',
  'El primer validador debe tener rol Administrador, Director, Tesorero o Pastor.',
  'A Tesorero of another Iglesia cannot be a requisition validator'
);

-- -----------------------------------------------------------------------------
-- The super admin keeps working across tenants. (Rejecting, because approving
-- records a donation whose created_by must belong to the Iglesia.)
-- -----------------------------------------------------------------------------
SELECT set_config('request.jwt.claim.sub', 'd2000000-0000-0000-0000-000000000086', true);

SELECT lives_ok(
  $$SELECT public.rechazar_reporte_aporte('b6000000-0000-0000-0000-000000000086', 'Duplicado')$$,
  'The super admin rejects a contribution report of any Iglesia'
);

RESET ROLE;

SELECT results_eq(
  $$SELECT nombre_completo FROM public.usuarios_perfiles
    WHERE id = 'b2000000-0000-0000-0000-000000000086'$$,
  $$VALUES ('Tesorero B'::text)$$,
  'The Usuario of another Iglesia was left untouched'
);

SELECT * FROM finish();
ROLLBACK;
