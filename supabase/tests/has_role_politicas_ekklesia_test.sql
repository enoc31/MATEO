-- Políticas a has_role, lote B (gastos y contabilidad de Ekklesia): a Usuario
-- with several Roles de sistema gets the union of their permissions, signs with
-- a perfil nobody has signed yet, and never crosses tenants.
BEGIN;

SELECT plan(20);

CREATE TEMP TABLE lote_b (tablename NAME PRIMARY KEY) ON COMMIT DROP;
INSERT INTO lote_b (tablename) VALUES
  ('anticipos_aplicaciones'), ('anticipos_ekklesia'), ('asientos_contables'),
  ('asientos_lineas'), ('cuentas_pago_ekklesia'), ('documentos_gasto'),
  ('firmas_gasto'), ('gastos_ekklesia'), ('ordenes_pago_ekklesia'),
  ('pagos_aplicaciones'), ('pagos_ekklesia'), ('partidas_ekklesia'),
  ('plan_cuentas_ekklesia'), ('politica_firmas_ekklesia'), ('presupuestos_ekklesia'),
  ('solicitudes_gasto_ekklesia'), ('terceros_ekklesia'), ('tipos_gasto_ekklesia');

-- -----------------------------------------------------------------------------
-- Structure: the batch no longer asks the single role.
-- -----------------------------------------------------------------------------
SELECT is(
  (
    SELECT COUNT(*)::int
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename IN (SELECT tablename FROM lote_b)
      AND COALESCE(qual, '') || COALESCE(with_check, '') LIKE '%get_user_role%'
  ),
  0,
  'No policy of Ekklesia expenses and accounting calls get_user_role()'
);

SELECT is(
  (
    SELECT COUNT(*)::int
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND (p.proname LIKE '%\_ekklesia' OR p.proname LIKE '%\_v2' OR p.proname LIKE 'seed\_%')
      AND p.prosrc LIKE '%get_user_role%'
  ),
  0,
  'No Ekklesia expense or accounting command function calls get_user_role()'
);

SELECT is(
  (
    SELECT COUNT(*)::int
    FROM pg_policies p
    CROSS JOIN LATERAL (VALUES (p.qual), (p.with_check)) AS e(expr)
    WHERE p.schemaname = 'public'
      AND p.tablename IN (SELECT tablename FROM lote_b)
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
  ('a1000000-0000-0000-0000-000000000111', 'Iglesia A gastos'),
  ('b1000000-0000-0000-0000-000000000111', 'Iglesia B gastos');

-- a2: Pastor + Tesorero of A · a3: Pastor of A · a5: Tesorero of A
-- a7: Líder de ministerio of A · a8: Líder de ministerio + Tesorero of A
-- b2: Tesorero of B · d2: super_admin
INSERT INTO auth.users (id, email) VALUES
  ('a2000000-0000-0000-0000-000000000111', 'gastos-a-dual@example.test'),
  ('a3000000-0000-0000-0000-000000000111', 'gastos-a-pastor@example.test'),
  ('a5000000-0000-0000-0000-000000000111', 'gastos-a-tesorero@example.test'),
  ('a7000000-0000-0000-0000-000000000111', 'gastos-a-lider@example.test'),
  ('a8000000-0000-0000-0000-000000000111', 'gastos-a-lider-tesorero@example.test'),
  ('b2000000-0000-0000-0000-000000000111', 'gastos-b-tesorero@example.test'),
  ('d2000000-0000-0000-0000-000000000111', 'gastos-super@example.test');

UPDATE public.usuarios_perfiles
SET ong_id = 'a1000000-0000-0000-0000-000000000111', aprobado = true
WHERE id IN ('a2000000-0000-0000-0000-000000000111', 'a3000000-0000-0000-0000-000000000111');
UPDATE public.usuario_roles SET rol = 'pastor'
WHERE usuario_id IN ('a2000000-0000-0000-0000-000000000111', 'a3000000-0000-0000-0000-000000000111');
UPDATE public.usuarios_perfiles
SET ong_id = 'a1000000-0000-0000-0000-000000000111', aprobado = true
WHERE id = 'a5000000-0000-0000-0000-000000000111';
UPDATE public.usuario_roles SET rol = 'tesorero'
WHERE usuario_id = 'a5000000-0000-0000-0000-000000000111';
UPDATE public.usuarios_perfiles
SET ong_id = 'a1000000-0000-0000-0000-000000000111', aprobado = true
WHERE id IN ('a7000000-0000-0000-0000-000000000111', 'a8000000-0000-0000-0000-000000000111');
UPDATE public.usuario_roles SET rol = 'lider_ministerio'
WHERE usuario_id IN ('a7000000-0000-0000-0000-000000000111', 'a8000000-0000-0000-0000-000000000111');
UPDATE public.usuarios_perfiles
SET ong_id = 'b1000000-0000-0000-0000-000000000111', aprobado = true
WHERE id = 'b2000000-0000-0000-0000-000000000111';
UPDATE public.usuario_roles SET rol = 'tesorero'
WHERE usuario_id = 'b2000000-0000-0000-0000-000000000111';
UPDATE public.usuarios_perfiles
SET ong_id = NULL, aprobado = true
WHERE id = 'd2000000-0000-0000-0000-000000000111';
UPDATE public.usuario_roles SET rol = 'super_admin'
WHERE usuario_id = 'd2000000-0000-0000-0000-000000000111';

-- Second roles.
INSERT INTO public.usuario_roles (usuario_id, rol, ong_id) VALUES
  ('a2000000-0000-0000-0000-000000000111', 'tesorero', 'a1000000-0000-0000-0000-000000000111'),
  ('a8000000-0000-0000-0000-000000000111', 'tesorero', 'a1000000-0000-0000-0000-000000000111');

-- Catalogs, as server code without a session.
SELECT public.seed_catalogos_ekklesia_v2('a1000000-0000-0000-0000-000000000111');
SELECT public.seed_catalogos_ekklesia_v2('b1000000-0000-0000-0000-000000000111');

INSERT INTO public.terceros_ekklesia (id, ong_id, nombre, rif_cedula) VALUES
  ('a6000000-0000-0000-0000-000000000111', 'a1000000-0000-0000-0000-000000000111', 'Audio A', 'J-11100001-1'),
  ('b6000000-0000-0000-0000-000000000111', 'b1000000-0000-0000-0000-000000000111', 'Audio B', 'J-11100002-2');

INSERT INTO public.presupuestos_ekklesia (ong_id, partida_id, tipo_periodo, periodo, ministerio_o_fondo, monto_asignado)
SELECT pe.ong_id, pe.id, 'mensual', '2026-12', '', 5000.00
FROM public.partidas_ekklesia pe
WHERE pe.ong_id IN ('a1000000-0000-0000-0000-000000000111', 'b1000000-0000-0000-0000-000000000111');

INSERT INTO public.politica_firmas_ekklesia (ong_id, activa, par_perfiles, modo, monto_minimo_usd)
VALUES ('a1000000-0000-0000-0000-000000000111', TRUE, 'tesorero_pastor', 'exigir', 0.00);

-- Registers a direct expense of 200 USD in the caller's Iglesia.
CREATE FUNCTION pg_temp.registrar_gasto_directo(p_ong UUID, p_tercero UUID, p_descripcion TEXT, p_doc TEXT)
RETURNS JSONB
LANGUAGE sql
AS $$
  SELECT public.registrar_gasto_directo_v2(
    p_fecha_gasto => DATE '2026-12-05',
    p_descripcion => p_descripcion,
    p_tipo_gasto_id => (
      SELECT id FROM public.tipos_gasto_ekklesia
      WHERE ong_id = p_ong AND nombre = 'Alabanza, sonido y multimedia'
    ),
    p_tercero_id => p_tercero,
    p_moneda_original => 'USD',
    p_monto_original => 200.00,
    p_doc_tipo => 'factura',
    p_doc_numero => p_doc,
    p_doc_fecha => DATE '2026-12-05',
    p_doc_archivo_url => 'https://storage.local/' || p_doc || '.pdf'
  );
$$;

-- Registers a cash expense through the first expense flow
-- (registrar_gasto_ekklesia, still used by /api/expenses/ekklesia) and returns
-- its state.
CREATE FUNCTION pg_temp.registrar_gasto_primer_flujo(p_descripcion TEXT)
RETURNS TEXT
LANGUAGE sql
AS $$
  SELECT public.registrar_gasto_ekklesia(
    p_fecha_gasto => DATE '2026-12-05',
    p_descripcion => p_descripcion,
    p_cuenta_gasto_id => (
      SELECT id FROM public.plan_cuentas_ekklesia
      WHERE ong_id = 'a1000000-0000-0000-0000-000000000111' AND codigo = '5.2.02'
    ),
    p_cuenta_contrapartida_id => (
      SELECT id FROM public.plan_cuentas_ekklesia
      WHERE ong_id = 'a1000000-0000-0000-0000-000000000111' AND codigo = '1.1.01'
    ),
    p_modalidad_pago => 'contado',
    p_moneda_original => 'USD',
    p_monto_original => 40.00,
    p_autorizar_sobregiro => TRUE,
    p_justificacion_sobregiro => 'Prueba sin presupuesto'
  )->'gasto'->>'estado';
$$;

-- The B Tesorero registers an expense (no signature policy in B: the OP is issued).
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'b2000000-0000-0000-0000-000000000111', true);
SELECT pg_temp.registrar_gasto_directo(
  'b1000000-0000-0000-0000-000000000111', 'b6000000-0000-0000-0000-000000000111',
  'HR111 gasto B', 'HR111-B1'
);

-- -----------------------------------------------------------------------------
-- A Pastor alone cannot register expenses or suppliers.
-- -----------------------------------------------------------------------------
SELECT set_config('request.jwt.claim.sub', 'a3000000-0000-0000-0000-000000000111', true);

SELECT throws_ok(
  $$SELECT pg_temp.registrar_gasto_directo(
      'a1000000-0000-0000-0000-000000000111', 'a6000000-0000-0000-0000-000000000111',
      'HR111 pastor', 'HR111-P1')$$,
  '42501',
  'Solo el Administrador o Tesorero puede registrar gastos directos.',
  'A Pastor alone cannot register a direct expense'
);

SELECT throws_ok(
  $$INSERT INTO public.terceros_ekklesia (ong_id, nombre, rif_cedula)
    VALUES ('a1000000-0000-0000-0000-000000000111', 'Proveedor pastor', 'J-11100003-3')$$,
  '42501',
  NULL,
  'A Pastor alone cannot add a supplier'
);

-- -----------------------------------------------------------------------------
-- Pastor + Tesorero: the Tesorero's permissions are added.
-- -----------------------------------------------------------------------------
SELECT set_config('request.jwt.claim.sub', 'a2000000-0000-0000-0000-000000000111', true);

SELECT lives_ok(
  $$INSERT INTO public.terceros_ekklesia (ong_id, nombre, rif_cedula)
    VALUES ('a1000000-0000-0000-0000-000000000111', 'Proveedor dual', 'J-11100004-4')$$,
  'Pastor + Tesorero adds a supplier in their Iglesia'
);

SELECT throws_ok(
  $$INSERT INTO public.terceros_ekklesia (ong_id, nombre, rif_cedula)
    VALUES ('b1000000-0000-0000-0000-000000000111', 'Proveedor intruso', 'J-11100005-5')$$,
  '42501',
  NULL,
  'Pastor + Tesorero cannot add a supplier in another Iglesia'
);

SELECT lives_ok(
  $$SELECT pg_temp.registrar_gasto_directo(
      'a1000000-0000-0000-0000-000000000111', 'a6000000-0000-0000-0000-000000000111',
      'HR111 gasto dual', 'HR111-A1')$$,
  'Pastor + Tesorero registers a direct expense'
);

SELECT results_eq(
  $$SELECT f.perfil_firmante, f.firmante_id
    FROM public.firmas_gasto f
    JOIN public.gastos_ekklesia g ON g.id = f.entidad_id
    WHERE g.descripcion = 'HR111 gasto dual'
    ORDER BY f.orden_firma$$,
  $$VALUES ('tesorero'::text, 'a2000000-0000-0000-0000-000000000111'::uuid)$$,
  'Registering signs first with the Tesorero perfil'
);

SELECT throws_ok(
  $$SELECT public.firmar_gasto_v2(
      'gasto_directo',
      (SELECT id FROM public.gastos_ekklesia WHERE descripcion = 'HR111 gasto dual'))$$,
  '23514',
  'El mismo usuario no puede firmar dos veces el mismo gasto.',
  'Holding both perfiles of the pair does not let one Usuario sign twice'
);

SELECT results_eq(
  $$SELECT ong_id FROM public.terceros_ekklesia GROUP BY ong_id$$,
  $$VALUES ('a1000000-0000-0000-0000-000000000111'::uuid)$$,
  'Pastor + Tesorero sees the suppliers of their Iglesia only'
);

SELECT is(
  (SELECT COUNT(*)::int FROM public.gastos_ekklesia
   WHERE ong_id = 'b1000000-0000-0000-0000-000000000111'),
  0,
  'Pastor + Tesorero sees no expense of another Iglesia'
);

-- -----------------------------------------------------------------------------
-- Second signatures
-- -----------------------------------------------------------------------------
SELECT set_config('request.jwt.claim.sub', 'a3000000-0000-0000-0000-000000000111', true);

SELECT lives_ok(
  $$SELECT public.firmar_gasto_v2(
      'gasto_directo',
      (SELECT id FROM public.gastos_ekklesia WHERE descripcion = 'HR111 gasto dual'))$$,
  'A Pastor gives the second signature'
);

SELECT set_config('request.jwt.claim.sub', 'a5000000-0000-0000-0000-000000000111', true);
SELECT pg_temp.registrar_gasto_directo(
  'a1000000-0000-0000-0000-000000000111', 'a6000000-0000-0000-0000-000000000111',
  'HR111 gasto tesorero', 'HR111-A2'
);

SELECT set_config('request.jwt.claim.sub', 'a2000000-0000-0000-0000-000000000111', true);

SELECT lives_ok(
  $$SELECT public.firmar_gasto_v2(
      'gasto_directo',
      (SELECT id FROM public.gastos_ekklesia WHERE descripcion = 'HR111 gasto tesorero'))$$,
  'Pastor + Tesorero gives the second signature after another Tesorero'
);

SELECT results_eq(
  $$SELECT f.perfil_firmante, f.firmante_id
    FROM public.firmas_gasto f
    JOIN public.gastos_ekklesia g ON g.id = f.entidad_id
    WHERE g.descripcion IN ('HR111 gasto dual', 'HR111 gasto tesorero')
    ORDER BY g.descripcion, f.orden_firma$$,
  $$VALUES
    ('tesorero'::text, 'a2000000-0000-0000-0000-000000000111'::uuid),
    ('pastor'::text, 'a3000000-0000-0000-0000-000000000111'::uuid),
    ('tesorero'::text, 'a5000000-0000-0000-0000-000000000111'::uuid),
    ('pastor'::text, 'a2000000-0000-0000-0000-000000000111'::uuid)$$,
  'Each signature uses a perfil nobody had signed yet'
);

SELECT is(
  (SELECT estado FROM public.gastos_ekklesia WHERE descripcion = 'HR111 gasto dual'),
  'pendiente_pago',
  'Two signatures from different Usuarios issue the payment order'
);

-- -----------------------------------------------------------------------------
-- First expense flow: a Líder de ministerio's expense waits for approval
-- unless the Usuario also holds a broader role.
-- -----------------------------------------------------------------------------
SELECT set_config('request.jwt.claim.sub', 'a7000000-0000-0000-0000-000000000111', true);

SELECT is(
  pg_temp.registrar_gasto_primer_flujo('HR111 gasto líder'),
  'pendiente_aprobacion',
  'A Líder de ministerio alone registers an expense pending approval'
);

SELECT set_config('request.jwt.claim.sub', 'a8000000-0000-0000-0000-000000000111', true);

SELECT is(
  pg_temp.registrar_gasto_primer_flujo('HR111 gasto líder tesorero'),
  'contabilizado',
  'Líder de ministerio + Tesorero registers and posts the expense as Tesorero'
);

-- -----------------------------------------------------------------------------
-- The super admin keeps resolving the tenant from the document.
-- -----------------------------------------------------------------------------
SELECT set_config('request.jwt.claim.sub', 'd2000000-0000-0000-0000-000000000111', true);

SELECT lives_ok(
  $$SELECT public.editar_datos_no_contables_gasto_v2(
      (SELECT orden_pago_id FROM public.gastos_ekklesia WHERE descripcion = 'HR111 gasto B'),
      'HR111 gasto B corregido')$$,
  'The super admin edits a payment order of any Iglesia'
);

RESET ROLE;

SELECT is(
  (SELECT op.descripcion FROM public.ordenes_pago_ekklesia op
   JOIN public.gastos_ekklesia g ON g.orden_pago_id = op.id
   WHERE g.ong_id = 'b1000000-0000-0000-0000-000000000111'),
  'HR111 gasto B corregido',
  'The edit landed on the other Iglesia''s payment order'
);

SELECT * FROM finish();
ROLLBACK;
