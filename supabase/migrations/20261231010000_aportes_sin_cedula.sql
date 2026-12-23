-- =============================================================================
-- A Pastor reads the contributions without the cédula written in them
-- =============================================================================
-- As fichas_limitadas does with the Personas: RLS filters rows, so the Pastor of
-- an Iglesia reads two views instead of the tables, with the same columns:
-- - aportes_sin_cedula, for reportes_aportes: every report, with its name, its
--   amount and its state.
-- - ingresos_sin_cedula, for donaciones: every income.
-- The Persona that Tesorería related to a report comes only when she is in the
-- Alcance of the Pastor. Otherwise both have the name written in the report.
--
-- Whoever also has a role of finance reads the tables, as before. An ONG does
-- not change.
-- =============================================================================

SET lock_timeout = '5s';
SET statement_timeout = '30s';

-- The other roles of reportes_aportes_finance_read. The same list as
-- FINANCE_VIEW_ROLES in the app, without pastor and with super_admin.
CREATE FUNCTION public.lee_aportes_sin_cedula()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT public.es_iglesia(public.get_user_ong_id())
    AND public.has_role('pastor')
    AND NOT public.has_any_role(ARRAY[
      'administrador', 'admin_iglesia', 'tesorero', 'auditor_iglesia', 'director', 'auditor', 'super_admin'
    ]);
$$;

COMMENT ON FUNCTION public.lee_aportes_sin_cedula() IS
  'If the current Usuario reads the contributions of their Iglesia only as Pastor.';

-- SECURITY DEFINER: their reader reads no row of the tables. The Usuario and the
-- Iglesia come from the session.
CREATE FUNCTION public.leer_aportes_sin_cedula()
RETURNS SETOF public.reportes_aportes
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT v.*
  FROM public.reportes_aportes r
  CROSS JOIN LATERAL jsonb_populate_record(r, jsonb_build_object(
    'cedula_aportante', NULL,
    'miembro_id', CASE WHEN r.miembro_id IN (SELECT public.personas_en_alcance('pastor')) THEN r.miembro_id END
  )) v
  WHERE r.ong_id = public.get_user_ong_id()
    AND (SELECT public.lee_aportes_sin_cedula());
$$;

-- An income without a report is as Tesorería wrote it. That of a report has the
-- name that aprobar_reporte_aporte() gives without a Persona.
CREATE FUNCTION public.leer_ingresos_sin_cedula()
RETURNS SETOF public.donaciones
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT v.*
  FROM public.donaciones d
  LEFT JOIN public.reportes_aportes r ON r.id = d.reporte_origen_id
  CROSS JOIN LATERAL jsonb_populate_record(d, CASE
    WHEN r.id IS NULL OR d.miembro_id IN (SELECT public.personas_en_alcance('pastor')) THEN '{}'::jsonb
    ELSE jsonb_build_object(
      'miembro_id', NULL,
      'donante', CASE
        WHEN r.es_anonimo THEN 'Aporte Anónimo / Visitante'
        ELSE COALESCE(NULLIF(btrim(r.nombre_aportante), ''), 'Visitante')
      END
    )
  END) v
  WHERE d.ong_id = public.get_user_ong_id()
    AND (SELECT public.lee_aportes_sin_cedula());
$$;

CREATE VIEW public.aportes_sin_cedula
WITH (security_invoker = true) AS
SELECT * FROM public.leer_aportes_sin_cedula();

CREATE VIEW public.ingresos_sin_cedula
WITH (security_invoker = true) AS
SELECT * FROM public.leer_ingresos_sin_cedula();

COMMENT ON VIEW public.aportes_sin_cedula IS
  'reportes_aportes for the Pastor of an Iglesia: without cédula, and with the Personas of their Alcance.';
COMMENT ON VIEW public.ingresos_sin_cedula IS
  'donaciones for the Pastor of an Iglesia: with the Personas of their Alcance.';

REVOKE ALL ON FUNCTION public.lee_aportes_sin_cedula() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.leer_aportes_sin_cedula() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.leer_ingresos_sin_cedula() FROM PUBLIC, anon;
REVOKE ALL ON public.aportes_sin_cedula, public.ingresos_sin_cedula FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lee_aportes_sin_cedula() TO authenticated;
GRANT EXECUTE ON FUNCTION public.leer_aportes_sin_cedula() TO authenticated;
GRANT EXECUTE ON FUNCTION public.leer_ingresos_sin_cedula() TO authenticated;
GRANT SELECT ON public.aportes_sin_cedula, public.ingresos_sin_cedula TO authenticated;

-- -----------------------------------------------------------------------------
-- The tables
-- -----------------------------------------------------------------------------
-- As in 20261207010000, with pastor only outside an Iglesia.
ALTER POLICY "reportes_aportes_finance_read" ON public.reportes_aportes
  USING (
    public.is_super_admin()
    OR (
      ong_id = public.get_user_ong_id()
      AND (
        public.has_any_role(ARRAY[
          'administrador', 'admin_iglesia', 'tesorero', 'auditor_iglesia', 'director', 'auditor'
        ])
        OR (public.has_role('pastor') AND NOT public.es_iglesia(ong_id))
      )
    )
  );

ALTER POLICY "Lectura de donaciones por ong y rol" ON public.donaciones
  USING (
    ong_id = public.get_user_ong_id()
    AND (
      public.has_any_role(ARRAY[
        'administrador', 'auditor', 'director', 'coordinador', 'donante',
        'super_admin', 'admin_iglesia', 'tesorero', 'auditor_iglesia'
      ])
      OR (public.has_role('pastor') AND NOT public.es_iglesia(ong_id))
    )
  );

-- -----------------------------------------------------------------------------
-- The dashboard adds the incomes as its caller
-- -----------------------------------------------------------------------------
-- As in 20260101000000, with the incomes that a Pastor reads.
CREATE OR REPLACE FUNCTION public.get_dashboard_metrics()
RETURNS json
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_ong_id UUID;
  v_total_inflows NUMERIC := 0;
  v_reconciled_inflows NUMERIC := 0;
  v_unreconciled_inflows NUMERIC := 0;
  v_total_outflows NUMERIC := 0;
  v_expenses_by_category JSON := '{}'::json;
  v_project_execution JSON := '[]'::json;
BEGIN
  SELECT up.ong_id
  INTO v_ong_id
  FROM public.usuarios_perfiles up
  WHERE up.id = auth.uid()
  LIMIT 1;

  IF v_ong_id IS NULL THEN
    RETURN json_build_object(
      'totalInflows', 0,
      'reconciledInflows', 0,
      'unreconciledInflows', 0,
      'totalOutflows', 0,
      'expensesByCategory', '{}'::json,
      'projectExecution', '[]'::json
    );
  END IF;

  -- 1. Inflows from donations (multi-currency USD with fallback to legacy monto)
  SELECT
    COALESCE(SUM(COALESCE(d.monto_usd, d.monto)), 0),
    COALESCE(SUM(CASE WHEN d.transaccion_id IS NOT NULL THEN COALESCE(d.monto_usd, d.monto) ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN d.transaccion_id IS NULL THEN COALESCE(d.monto_usd, d.monto) ELSE 0 END), 0)
  INTO v_total_inflows, v_reconciled_inflows, v_unreconciled_inflows
  FROM (
    SELECT t.monto_usd, t.monto, t.transaccion_id, t.ong_id
    FROM public.donaciones t
    WHERE NOT (SELECT public.lee_aportes_sin_cedula())
    UNION ALL
    SELECT i.monto_usd, i.monto, i.transaccion_id, i.ong_id
    FROM public.ingresos_sin_cedula i
  ) d
  WHERE d.ong_id = v_ong_id;

  -- 2. Approved outflows
  SELECT COALESCE(SUM(cg.monto), 0)
  INTO v_total_outflows
  FROM public.comprobantes_gasto cg
  WHERE cg.estado = 'aprobado'::public.expense_status
    AND cg.ong_id = v_ong_id;

  -- 3. Outflows grouped by category_id
  SELECT COALESCE(json_object_agg(COALESCE(cat.categoria_key, 'otros'), cat.total_monto), '{}'::json)
  INTO v_expenses_by_category
  FROM (
    SELECT
      pg.categoria_id::text AS categoria_key,
      SUM(cg.monto) AS total_monto
    FROM public.comprobantes_gasto cg
    LEFT JOIN public.partidas_gasto pg ON cg.partida_id = pg.id
    WHERE cg.estado = 'aprobado'::public.expense_status
      AND cg.ong_id = v_ong_id
    GROUP BY pg.categoria_id
  ) cat;

  -- 4. Project execution (Expand/Contract compatible keys: Presupuesto/Ejecutado/id + presupuestado/ejecutado)
  SELECT COALESCE(
    json_agg(
      json_build_object(
        'id', p.id,
        'nombre', p.nombre,
        'Presupuesto', COALESCE(b.asignado, 0),
        'Ejecutado', COALESCE(exec_tot.ejecutado, b.ejecutado, 0),
        'presupuestado', COALESCE(b.asignado, 0),
        'ejecutado', COALESCE(exec_tot.ejecutado, b.ejecutado, 0)
      )
    ),
    '[]'::json
  )
  INTO v_project_execution
  FROM public.proyectos p
  LEFT JOIN (
    SELECT
      pr.proyecto_id,
      SUM(pr.monto_asignado) AS asignado,
      SUM(pr.monto_ejecutado) AS ejecutado
    FROM public.presupuestos pr
    WHERE pr.ong_id = v_ong_id
    GROUP BY pr.proyecto_id
  ) b ON b.proyecto_id = p.id
  LEFT JOIN (
    SELECT
      cg.proyecto_id,
      SUM(cg.monto) AS ejecutado
    FROM public.comprobantes_gasto cg
    WHERE cg.estado = 'aprobado'::public.expense_status
      AND cg.ong_id = v_ong_id
    GROUP BY cg.proyecto_id
  ) exec_tot ON exec_tot.proyecto_id = p.id
  WHERE p.ong_id = v_ong_id
    AND (p.activo = TRUE OR COALESCE(b.asignado, 0) > 0);

  RETURN json_build_object(
    'totalInflows', v_total_inflows,
    'reconciledInflows', v_reconciled_inflows,
    'unreconciledInflows', v_unreconciled_inflows,
    'totalOutflows', v_total_outflows,
    'expensesByCategory', v_expenses_by_category,
    'projectExecution', v_project_execution
  );
END;
$$;

RESET lock_timeout;
RESET statement_timeout;
