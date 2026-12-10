-- =============================================================================
-- Políticas a has_role, lote B de 2: gastos y contabilidad de Ekklesia (#111)
-- =============================================================================
-- Every policy and command function of Ekklesia expenses, accounting and
-- budgets that asked the single role through get_user_role() now asks the role
-- table through has_role() / has_any_role(). With one role per Usuario the
-- behaviour is identical; with several, an action is allowed when at least one
-- of the Usuario's roles allows it (ADR 0005). Lote A is #86.
--
-- Policies: ALTER POLICY keeps each policy's name, command and target roles.
-- Their expressions are the previous ones as Postgres prints them, with only
-- the role check swapped:
--   get_user_role() = ANY (ARRAY[…])  →  has_any_role(ARRAY[…])
--   get_user_role() = 'pastor'        →  has_role('pastor')
--
-- Functions: the bodies are the previous ones with only these changes:
-- - `v_role NOT IN (…, 'super_admin')` becomes
--   `NOT (is_super_admin() OR has_any_role(…))`. The super admin keeps
--   resolving the tenant from the document, as before.
-- - registrar_gasto_ekklesia takes the Líder de ministerio path only when the
--   Usuario holds no broader role (Administrador or Tesorero).
-- - The perfil firmante (admin, tesorero, pastor; column perfil_firmante)
--   comes from all of the Usuario's roles: they sign with the first perfil of
--   the pair that nobody has signed yet, in the order admin, tesorero, pastor.
--   The same Usuario still cannot sign a document twice.
-- - Error messages and entry descriptions that 20261122000200 stored
--   double-encoded ("anulaciÃ³n") are written in plain UTF-8 again.
--
-- Not in this batch:
-- - is_super_admin() still reads the single role until the contract step (#89).
-- - Pastor and Líder de ministerio keep Iglesia-wide or own-record access;
--   their Alcance arrives with #102.
-- =============================================================================

SET lock_timeout = '5s';
SET statement_timeout = '30s';

-- -----------------------------------------------------------------------------
-- Signer perfiles of the current Usuario
-- -----------------------------------------------------------------------------
-- The signer perfiles (admin, tesorero, pastor) the current Usuario holds,
-- from all of their roles, in a fixed preference order.
CREATE OR REPLACE FUNCTION public._ekklesia_perfiles_usuario()
RETURNS TEXT[]
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT ARRAY(
    SELECT perfil
    FROM (
      SELECT public._ekklesia_canonical_perfil(r.rol) AS perfil
      FROM unnest(ARRAY['super_admin', 'admin_iglesia', 'administrador', 'tesorero', 'pastor']) AS r(rol)
      WHERE CASE WHEN r.rol = 'super_admin' THEN public.is_super_admin() ELSE public.has_role(r.rol) END
    ) held
    GROUP BY perfil
    ORDER BY array_position(ARRAY['admin', 'tesorero', 'pastor'], perfil)
  );
$$;

-- The perfil the current Usuario signs with under a signer pair: the first one
-- they hold that the pair accepts and that is not already signed. NULL when
-- there is none.
CREATE OR REPLACE FUNCTION public._ekklesia_perfil_firmante(
  p_par TEXT,
  p_ya_firmados TEXT[] DEFAULT ARRAY[]::TEXT[]
)
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT t.perfil
  FROM unnest(public._ekklesia_perfiles_usuario()) WITH ORDINALITY AS t(perfil, orden)
  WHERE public._ekklesia_perfil_in_par(t.perfil, p_par)
    AND NOT (t.perfil = ANY (COALESCE(p_ya_firmados, ARRAY[]::TEXT[])))
  ORDER BY t.orden
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public._ekklesia_perfiles_usuario() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public._ekklesia_perfiles_usuario() TO authenticated;
REVOKE ALL ON FUNCTION public._ekklesia_perfil_firmante(TEXT, TEXT[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public._ekklesia_perfil_firmante(TEXT, TEXT[]) TO authenticated;

-- =============================================================================
-- Policies
-- =============================================================================

-- -----------------------------------------------------------------------------
-- anticipos_aplicaciones
-- -----------------------------------------------------------------------------

ALTER POLICY "anticipos_aplicaciones_insert" ON public.anticipos_aplicaciones
  WITH CHECK (
    (public.is_super_admin() OR ((ong_id = public.get_user_ong_id()) AND (public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero']))))
  );

ALTER POLICY "anticipos_aplicaciones_select" ON public.anticipos_aplicaciones
  USING (
    (public.is_super_admin() OR ((ong_id = public.get_user_ong_id()) AND (public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero', 'pastor', 'auditor_iglesia', 'auditor']))))
  );


-- -----------------------------------------------------------------------------
-- anticipos_ekklesia
-- -----------------------------------------------------------------------------

ALTER POLICY "anticipos_ekklesia_select" ON public.anticipos_ekklesia
  USING (
    (public.is_super_admin() OR ((ong_id = public.get_user_ong_id()) AND (public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero', 'pastor', 'auditor_iglesia', 'auditor']))))
  );

ALTER POLICY "anticipos_ekklesia_write" ON public.anticipos_ekklesia
  USING (
    (public.is_super_admin() OR ((ong_id = public.get_user_ong_id()) AND (public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero']))))
  )
  WITH CHECK (
    (public.is_super_admin() OR ((ong_id = public.get_user_ong_id()) AND (public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero']))))
  );


-- -----------------------------------------------------------------------------
-- asientos_contables
-- -----------------------------------------------------------------------------

ALTER POLICY "asientos_contables_insert" ON public.asientos_contables
  WITH CHECK (
    (public.is_super_admin() OR ((ong_id = public.get_user_ong_id()) AND (public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero']))))
  );

ALTER POLICY "asientos_contables_pastor_firma_insert" ON public.asientos_contables
  WITH CHECK (
    ((ong_id = public.get_user_ong_id()) AND (public.has_role('pastor')) AND (EXISTS ( SELECT 1
       FROM public.politica_firmas_ekklesia pf
      WHERE ((pf.ong_id = asientos_contables.ong_id) AND (pf.activa = true) AND (pf.par_perfiles = ANY (ARRAY['admin_pastor', 'tesorero_pastor']))))))
  );

ALTER POLICY "asientos_contables_select" ON public.asientos_contables
  USING (
    (public.is_super_admin() OR ((ong_id = public.get_user_ong_id()) AND (public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero', 'pastor', 'auditor_iglesia', 'auditor']))))
  );

ALTER POLICY "asientos_contables_update" ON public.asientos_contables
  USING (
    (public.is_super_admin() OR ((ong_id = public.get_user_ong_id()) AND (public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero']))))
  )
  WITH CHECK (
    (public.is_super_admin() OR ((ong_id = public.get_user_ong_id()) AND (public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero']))))
  );


-- -----------------------------------------------------------------------------
-- asientos_lineas
-- -----------------------------------------------------------------------------

ALTER POLICY "asientos_lineas_insert" ON public.asientos_lineas
  WITH CHECK (
    (public.is_super_admin() OR ((ong_id = public.get_user_ong_id()) AND (public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero']))))
  );

ALTER POLICY "asientos_lineas_pastor_firma_insert" ON public.asientos_lineas
  WITH CHECK (
    ((ong_id = public.get_user_ong_id()) AND (public.has_role('pastor')) AND (EXISTS ( SELECT 1
       FROM public.politica_firmas_ekklesia pf
      WHERE ((pf.ong_id = asientos_lineas.ong_id) AND (pf.activa = true) AND (pf.par_perfiles = ANY (ARRAY['admin_pastor', 'tesorero_pastor']))))))
  );

ALTER POLICY "asientos_lineas_select" ON public.asientos_lineas
  USING (
    (public.is_super_admin() OR ((ong_id = public.get_user_ong_id()) AND (public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero', 'pastor', 'auditor_iglesia', 'auditor']))))
  );


-- -----------------------------------------------------------------------------
-- cuentas_pago_ekklesia
-- -----------------------------------------------------------------------------

ALTER POLICY "cuentas_pago_ekklesia_select" ON public.cuentas_pago_ekklesia
  USING (
    (public.is_super_admin() OR ((ong_id = public.get_user_ong_id()) AND (public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero', 'pastor', 'auditor_iglesia', 'auditor']))))
  );

ALTER POLICY "cuentas_pago_ekklesia_write" ON public.cuentas_pago_ekklesia
  USING (
    (public.is_super_admin() OR ((ong_id = public.get_user_ong_id()) AND (public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero']))))
  )
  WITH CHECK (
    (public.is_super_admin() OR ((ong_id = public.get_user_ong_id()) AND (public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero']))))
  );


-- -----------------------------------------------------------------------------
-- documentos_gasto
-- -----------------------------------------------------------------------------

ALTER POLICY "documentos_gasto_insert" ON public.documentos_gasto
  WITH CHECK (
    (public.is_super_admin() OR ((ong_id = public.get_user_ong_id()) AND (public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero', 'lider_ministerio']))))
  );

ALTER POLICY "documentos_gasto_select" ON public.documentos_gasto
  USING (
    (public.is_super_admin() OR ((ong_id = public.get_user_ong_id()) AND ((public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero', 'pastor', 'auditor_iglesia', 'auditor'])) OR ((public.has_role('lider_ministerio')) AND (subido_por = auth.uid())))))
  );

ALTER POLICY "documentos_gasto_update" ON public.documentos_gasto
  USING (
    (public.is_super_admin() OR ((ong_id = public.get_user_ong_id()) AND (public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero']))))
  )
  WITH CHECK (
    (public.is_super_admin() OR ((ong_id = public.get_user_ong_id()) AND (public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero']))))
  );


-- -----------------------------------------------------------------------------
-- firmas_gasto
-- -----------------------------------------------------------------------------

ALTER POLICY "firmas_gasto_insert" ON public.firmas_gasto
  WITH CHECK (
    (public.is_super_admin() OR ((ong_id = public.get_user_ong_id()) AND (public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero', 'pastor']))))
  );

ALTER POLICY "firmas_gasto_select" ON public.firmas_gasto
  USING (
    (public.is_super_admin() OR ((ong_id = public.get_user_ong_id()) AND (public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero', 'pastor', 'auditor_iglesia', 'auditor']))))
  );


-- -----------------------------------------------------------------------------
-- gastos_ekklesia
-- -----------------------------------------------------------------------------

ALTER POLICY "gastos_ekklesia_insert" ON public.gastos_ekklesia
  WITH CHECK (
    (public.is_super_admin() OR ((ong_id = public.get_user_ong_id()) AND ((public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero'])) OR ((public.has_role('lider_ministerio')) AND (estado = 'pendiente_aprobacion') AND (registrado_por = auth.uid())))))
  );

ALTER POLICY "gastos_ekklesia_pastor_firma_update" ON public.gastos_ekklesia
  USING (
    ((ong_id = public.get_user_ong_id()) AND (public.has_role('pastor')) AND (EXISTS ( SELECT 1
       FROM public.politica_firmas_ekklesia pf
      WHERE ((pf.ong_id = gastos_ekklesia.ong_id) AND (pf.activa = true) AND (pf.par_perfiles = ANY (ARRAY['admin_pastor', 'tesorero_pastor']))))))
  )
  WITH CHECK (
    ((ong_id = public.get_user_ong_id()) AND (public.has_role('pastor')) AND (EXISTS ( SELECT 1
       FROM public.politica_firmas_ekklesia pf
      WHERE ((pf.ong_id = gastos_ekklesia.ong_id) AND (pf.activa = true) AND (pf.par_perfiles = ANY (ARRAY['admin_pastor', 'tesorero_pastor']))))))
  );

ALTER POLICY "gastos_ekklesia_select" ON public.gastos_ekklesia
  USING (
    (public.is_super_admin() OR ((ong_id = public.get_user_ong_id()) AND ((public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero', 'pastor', 'auditor_iglesia', 'auditor'])) OR ((public.has_role('lider_ministerio')) AND (registrado_por = auth.uid())))))
  );

ALTER POLICY "gastos_ekklesia_update" ON public.gastos_ekklesia
  USING (
    (public.is_super_admin() OR ((ong_id = public.get_user_ong_id()) AND (public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero']))))
  )
  WITH CHECK (
    (public.is_super_admin() OR ((ong_id = public.get_user_ong_id()) AND (public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero']))))
  );


-- -----------------------------------------------------------------------------
-- ordenes_pago_ekklesia
-- -----------------------------------------------------------------------------

ALTER POLICY "ordenes_pago_ekklesia_insert" ON public.ordenes_pago_ekklesia
  WITH CHECK (
    (public.is_super_admin() OR ((ong_id = public.get_user_ong_id()) AND ((public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero'])) OR ((public.has_role('pastor')) AND (EXISTS ( SELECT 1
       FROM public.politica_firmas_ekklesia pf
      WHERE ((pf.ong_id = ordenes_pago_ekklesia.ong_id) AND (pf.activa = true) AND (pf.par_perfiles = ANY (ARRAY['admin_pastor', 'tesorero_pastor'])))))))))
  );

ALTER POLICY "ordenes_pago_ekklesia_select" ON public.ordenes_pago_ekklesia
  USING (
    (public.is_super_admin() OR ((ong_id = public.get_user_ong_id()) AND ((public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero', 'pastor', 'auditor_iglesia', 'auditor'])) OR ((public.has_role('lider_ministerio')) AND (EXISTS ( SELECT 1
       FROM public.solicitudes_gasto_ekklesia s
      WHERE ((s.id = ordenes_pago_ekklesia.solicitud_id) AND (s.solicitante_id = auth.uid()))))))))
  );

ALTER POLICY "ordenes_pago_ekklesia_update" ON public.ordenes_pago_ekklesia
  USING (
    (public.is_super_admin() OR ((ong_id = public.get_user_ong_id()) AND ((public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero'])) OR ((public.has_role('pastor')) AND (EXISTS ( SELECT 1
       FROM public.politica_firmas_ekklesia pf
      WHERE ((pf.ong_id = ordenes_pago_ekklesia.ong_id) AND (pf.activa = true) AND (pf.par_perfiles = ANY (ARRAY['admin_pastor', 'tesorero_pastor'])))))))))
  )
  WITH CHECK (
    (public.is_super_admin() OR ((ong_id = public.get_user_ong_id()) AND ((public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero'])) OR ((public.has_role('pastor')) AND (EXISTS ( SELECT 1
       FROM public.politica_firmas_ekklesia pf
      WHERE ((pf.ong_id = ordenes_pago_ekklesia.ong_id) AND (pf.activa = true) AND (pf.par_perfiles = ANY (ARRAY['admin_pastor', 'tesorero_pastor'])))))))))
  );


-- -----------------------------------------------------------------------------
-- pagos_aplicaciones
-- -----------------------------------------------------------------------------

ALTER POLICY "pagos_aplicaciones_insert" ON public.pagos_aplicaciones
  WITH CHECK (
    (public.is_super_admin() OR ((ong_id = public.get_user_ong_id()) AND (public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero']))))
  );

ALTER POLICY "pagos_aplicaciones_select" ON public.pagos_aplicaciones
  USING (
    (public.is_super_admin() OR ((ong_id = public.get_user_ong_id()) AND (public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero', 'pastor', 'auditor_iglesia', 'auditor']))))
  );


-- -----------------------------------------------------------------------------
-- pagos_ekklesia
-- -----------------------------------------------------------------------------

ALTER POLICY "pagos_ekklesia_select" ON public.pagos_ekklesia
  USING (
    (public.is_super_admin() OR ((ong_id = public.get_user_ong_id()) AND (public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero', 'pastor', 'auditor_iglesia', 'auditor']))))
  );

ALTER POLICY "pagos_ekklesia_write" ON public.pagos_ekklesia
  USING (
    (public.is_super_admin() OR ((ong_id = public.get_user_ong_id()) AND (public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero']))))
  )
  WITH CHECK (
    (public.is_super_admin() OR ((ong_id = public.get_user_ong_id()) AND (public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero']))))
  );


-- -----------------------------------------------------------------------------
-- partidas_ekklesia
-- -----------------------------------------------------------------------------

ALTER POLICY "partidas_ekklesia_select" ON public.partidas_ekklesia
  USING (
    (public.is_super_admin() OR ((ong_id = public.get_user_ong_id()) AND (public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero', 'lider_ministerio', 'pastor', 'auditor_iglesia', 'auditor']))))
  );

ALTER POLICY "partidas_ekklesia_write" ON public.partidas_ekklesia
  USING (
    (public.is_super_admin() OR ((ong_id = public.get_user_ong_id()) AND (public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero']))))
  )
  WITH CHECK (
    (public.is_super_admin() OR ((ong_id = public.get_user_ong_id()) AND (public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero']))))
  );


-- -----------------------------------------------------------------------------
-- plan_cuentas_ekklesia
-- -----------------------------------------------------------------------------

ALTER POLICY "plan_cuentas_ekklesia_delete" ON public.plan_cuentas_ekklesia
  USING (
    (public.is_super_admin() OR ((ong_id = public.get_user_ong_id()) AND (public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero']))))
  );

ALTER POLICY "plan_cuentas_ekklesia_insert" ON public.plan_cuentas_ekklesia
  WITH CHECK (
    (public.is_super_admin() OR ((ong_id = public.get_user_ong_id()) AND (public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero']))))
  );

ALTER POLICY "plan_cuentas_ekklesia_select" ON public.plan_cuentas_ekklesia
  USING (
    (public.is_super_admin() OR ((ong_id = public.get_user_ong_id()) AND (public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero', 'lider_ministerio', 'pastor', 'auditor_iglesia', 'auditor']))))
  );

ALTER POLICY "plan_cuentas_ekklesia_update" ON public.plan_cuentas_ekklesia
  USING (
    (public.is_super_admin() OR ((ong_id = public.get_user_ong_id()) AND (public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero']))))
  )
  WITH CHECK (
    (public.is_super_admin() OR ((ong_id = public.get_user_ong_id()) AND (public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero']))))
  );


-- -----------------------------------------------------------------------------
-- politica_firmas_ekklesia
-- -----------------------------------------------------------------------------

ALTER POLICY "politica_firmas_ekklesia_select" ON public.politica_firmas_ekklesia
  USING (
    (public.is_super_admin() OR ((ong_id = public.get_user_ong_id()) AND (public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero', 'lider_ministerio', 'pastor', 'auditor_iglesia', 'auditor']))))
  );

ALTER POLICY "politica_firmas_ekklesia_write" ON public.politica_firmas_ekklesia
  USING (
    (public.is_super_admin() OR ((ong_id = public.get_user_ong_id()) AND (public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero']))))
  )
  WITH CHECK (
    (public.is_super_admin() OR ((ong_id = public.get_user_ong_id()) AND (public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero']))))
  );


-- -----------------------------------------------------------------------------
-- presupuestos_ekklesia
-- -----------------------------------------------------------------------------

ALTER POLICY "presupuestos_ekklesia_delete" ON public.presupuestos_ekklesia
  USING (
    (public.is_super_admin() OR ((ong_id = public.get_user_ong_id()) AND (public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero']))))
  );

ALTER POLICY "presupuestos_ekklesia_insert" ON public.presupuestos_ekklesia
  WITH CHECK (
    (public.is_super_admin() OR ((ong_id = public.get_user_ong_id()) AND (public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero']))))
  );

ALTER POLICY "presupuestos_ekklesia_pastor_firma_update" ON public.presupuestos_ekklesia
  USING (
    ((ong_id = public.get_user_ong_id()) AND (public.has_role('pastor')) AND (EXISTS ( SELECT 1
       FROM public.politica_firmas_ekklesia pf
      WHERE ((pf.ong_id = presupuestos_ekklesia.ong_id) AND (pf.activa = true) AND (pf.par_perfiles = ANY (ARRAY['admin_pastor', 'tesorero_pastor']))))))
  )
  WITH CHECK (
    ((ong_id = public.get_user_ong_id()) AND (public.has_role('pastor')) AND (EXISTS ( SELECT 1
       FROM public.politica_firmas_ekklesia pf
      WHERE ((pf.ong_id = presupuestos_ekklesia.ong_id) AND (pf.activa = true) AND (pf.par_perfiles = ANY (ARRAY['admin_pastor', 'tesorero_pastor']))))))
  );

ALTER POLICY "presupuestos_ekklesia_select" ON public.presupuestos_ekklesia
  USING (
    (public.is_super_admin() OR ((ong_id = public.get_user_ong_id()) AND (public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero', 'lider_ministerio', 'pastor', 'auditor_iglesia', 'auditor']))))
  );

ALTER POLICY "presupuestos_ekklesia_update" ON public.presupuestos_ekklesia
  USING (
    (public.is_super_admin() OR ((ong_id = public.get_user_ong_id()) AND (public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero']))))
  )
  WITH CHECK (
    (public.is_super_admin() OR ((ong_id = public.get_user_ong_id()) AND (public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero']))))
  );


-- -----------------------------------------------------------------------------
-- solicitudes_gasto_ekklesia
-- -----------------------------------------------------------------------------

ALTER POLICY "solicitudes_gasto_ekklesia_insert" ON public.solicitudes_gasto_ekklesia
  WITH CHECK (
    (public.is_super_admin() OR ((ong_id = public.get_user_ong_id()) AND ((public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero'])) OR ((public.has_role('lider_ministerio')) AND (solicitante_id = auth.uid()) AND (estado = 'solicitada')))))
  );

ALTER POLICY "solicitudes_gasto_ekklesia_select" ON public.solicitudes_gasto_ekklesia
  USING (
    (public.is_super_admin() OR ((ong_id = public.get_user_ong_id()) AND ((public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero', 'pastor', 'auditor_iglesia', 'auditor'])) OR ((public.has_role('lider_ministerio')) AND (solicitante_id = auth.uid())))))
  );

ALTER POLICY "solicitudes_gasto_ekklesia_update" ON public.solicitudes_gasto_ekklesia
  USING (
    (public.is_super_admin() OR ((ong_id = public.get_user_ong_id()) AND ((public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero'])) OR ((public.has_role('pastor')) AND (EXISTS ( SELECT 1
       FROM public.politica_firmas_ekklesia pf
      WHERE ((pf.ong_id = solicitudes_gasto_ekklesia.ong_id) AND (pf.activa = true) AND (pf.par_perfiles = ANY (ARRAY['admin_pastor', 'tesorero_pastor'])))))))))
  )
  WITH CHECK (
    (public.is_super_admin() OR ((ong_id = public.get_user_ong_id()) AND ((public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero'])) OR ((public.has_role('pastor')) AND (EXISTS ( SELECT 1
       FROM public.politica_firmas_ekklesia pf
      WHERE ((pf.ong_id = solicitudes_gasto_ekklesia.ong_id) AND (pf.activa = true) AND (pf.par_perfiles = ANY (ARRAY['admin_pastor', 'tesorero_pastor'])))))))))
  );


-- -----------------------------------------------------------------------------
-- terceros_ekklesia
-- -----------------------------------------------------------------------------

ALTER POLICY "terceros_ekklesia_delete" ON public.terceros_ekklesia
  USING (
    (public.is_super_admin() OR ((ong_id = public.get_user_ong_id()) AND (public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero']))))
  );

ALTER POLICY "terceros_ekklesia_insert" ON public.terceros_ekklesia
  WITH CHECK (
    (public.is_super_admin() OR ((ong_id = public.get_user_ong_id()) AND (public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero', 'lider_ministerio']))))
  );

ALTER POLICY "terceros_ekklesia_select" ON public.terceros_ekklesia
  USING (
    (public.is_super_admin() OR ((ong_id = public.get_user_ong_id()) AND (public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero', 'lider_ministerio', 'pastor', 'auditor_iglesia', 'auditor']))))
  );

ALTER POLICY "terceros_ekklesia_update_delete" ON public.terceros_ekklesia
  USING (
    (public.is_super_admin() OR ((ong_id = public.get_user_ong_id()) AND (public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero']))))
  )
  WITH CHECK (
    (public.is_super_admin() OR ((ong_id = public.get_user_ong_id()) AND (public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero']))))
  );


-- -----------------------------------------------------------------------------
-- tipos_gasto_ekklesia
-- -----------------------------------------------------------------------------

ALTER POLICY "tipos_gasto_ekklesia_select" ON public.tipos_gasto_ekklesia
  USING (
    (public.is_super_admin() OR ((ong_id = public.get_user_ong_id()) AND (public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero', 'lider_ministerio', 'pastor', 'auditor_iglesia', 'auditor']))))
  );

ALTER POLICY "tipos_gasto_ekklesia_write" ON public.tipos_gasto_ekklesia
  USING (
    (public.is_super_admin() OR ((ong_id = public.get_user_ong_id()) AND (public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero']))))
  )
  WITH CHECK (
    (public.is_super_admin() OR ((ong_id = public.get_user_ong_id()) AND (public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero']))))
  );

-- =============================================================================
-- Command functions
-- =============================================================================
-- CREATE OR REPLACE keeps each function's grants.

CREATE OR REPLACE FUNCTION public.anular_gasto_ekklesia(p_gasto_id uuid, p_motivo text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_user_id UUID := auth.uid();
  v_ong_id UUID := public.get_user_ong_id();
  v_gasto public.gastos_ekklesia%ROWTYPE;
  v_rev_gasto_id UUID := NULL;
  v_rev_pago_id UUID := NULL;
BEGIN
  IF v_ong_id IS NULL AND public.is_super_admin() THEN
    SELECT ong_id INTO v_ong_id FROM public.gastos_ekklesia WHERE id = p_gasto_id;
  END IF;
  IF v_user_id IS NULL OR v_ong_id IS NULL
     OR NOT (public.is_super_admin() OR public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero'])) THEN
    RAISE EXCEPTION 'Solo el Tesorero o Administrador de Iglesia puede anular gastos contabilizados.' USING ERRCODE = '42501';
  END IF;
  IF NULLIF(BTRIM(COALESCE(p_motivo, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Debe indicar un motivo de anulación.' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_gasto FROM public.gastos_ekklesia WHERE id = p_gasto_id AND ong_id = v_ong_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Gasto no encontrado.' USING ERRCODE = '23514'; END IF;
  IF v_gasto.estado NOT IN ('contabilizado', 'pendiente_pago', 'pagado') THEN
    RAISE EXCEPTION 'No se puede anular un gasto en estado %.', v_gasto.estado USING ERRCODE = '23514';
  END IF;
  IF v_gasto.asiento_pago_id IS NOT NULL THEN
    v_rev_pago_id := public._ekklesia_reversar_asiento(v_ong_id, v_gasto.asiento_pago_id, v_gasto.id, p_motivo, v_user_id);
  END IF;
  IF v_gasto.asiento_gasto_id IS NOT NULL THEN
    v_rev_gasto_id := public._ekklesia_reversar_asiento(v_ong_id, v_gasto.asiento_gasto_id, v_gasto.id, p_motivo, v_user_id);
  END IF;
  IF v_gasto.presupuesto_id IS NOT NULL THEN
    PERFORM 1 FROM public.presupuestos_ekklesia WHERE id = v_gasto.presupuesto_id AND ong_id = v_ong_id FOR UPDATE;
    UPDATE public.presupuestos_ekklesia SET monto_ejecutado = GREATEST(0.00, monto_ejecutado - v_gasto.monto_usd)
    WHERE id = v_gasto.presupuesto_id AND ong_id = v_ong_id;
  END IF;
  UPDATE public.gastos_ekklesia
  SET estado = 'anulado', motivo_anulacion = BTRIM(p_motivo), anulado_por = v_user_id, anulado_at = TIMEZONE('utc'::text, NOW())
  WHERE id = v_gasto.id AND ong_id = v_ong_id RETURNING * INTO v_gasto;
  RETURN jsonb_build_object('gasto', to_jsonb(v_gasto), 'asiento_reversa_gasto_id', v_rev_gasto_id, 'asiento_reversa_pago_id', v_rev_pago_id);
END;
$function$;

CREATE OR REPLACE FUNCTION public.aplicar_anticipo_v2(p_anticipo_id uuid, p_fecha date, p_aplicaciones jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_user_id UUID := auth.uid();
  v_ong_id UUID := public.get_user_ong_id();
  v_anticipo public.anticipos_ekklesia%ROWTYPE;
  v_saldo_disp NUMERIC(15, 2);
  v_total_aplicar NUMERIC(15, 2) := 0.00;
  v_item JSONB;
  v_op_id UUID;
  v_monto_app NUMERIC(15, 2);
  v_op public.ordenes_pago_ekklesia%ROWTYPE;
  v_cuenta_cxp_id UUID;
  v_cuenta_anticipo_id UUID;
  v_asiento public.asientos_contables%ROWTYPE;
  v_app_id UUID;
  v_nuevo_pagado NUMERIC(15, 2);
  v_nuevo_estado_op TEXT;
  v_cambio_partida BOOLEAN := FALSE;
  v_apps_out JSONB := '[]'::jsonb;
  v_seen_ops UUID[] := ARRAY[]::UUID[];
BEGIN
  IF v_ong_id IS NULL AND public.is_super_admin() THEN
    SELECT ong_id INTO v_ong_id FROM public.anticipos_ekklesia WHERE id = p_anticipo_id;
  END IF;
  IF v_user_id IS NULL OR v_ong_id IS NULL
     OR NOT (public.is_super_admin() OR public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero'])) THEN
    RAISE EXCEPTION 'Solo el Tesorero o Administrador puede aplicar anticipos.' USING ERRCODE = '42501';
  END IF;
  IF p_fecha IS NULL THEN
    RAISE EXCEPTION 'La fecha de aplicación es obligatoria.' USING ERRCODE = '22023';
  END IF;
  IF p_aplicaciones IS NULL OR jsonb_typeof(p_aplicaciones) <> 'array' OR jsonb_array_length(p_aplicaciones) = 0 THEN
    RAISE EXCEPTION 'Debe indicar al menos una OP para aplicar el anticipo.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_anticipo FROM public.anticipos_ekklesia WHERE id = p_anticipo_id AND ong_id = v_ong_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Anticipo no encontrado.' USING ERRCODE = '23514'; END IF;
  IF v_anticipo.estado <> 'activo' THEN
    RAISE EXCEPTION 'El anticipo % no está activo (estado: %).', v_anticipo.codigo, v_anticipo.estado USING ERRCODE = '23514';
  END IF;

  v_saldo_disp := v_anticipo.monto_usd - v_anticipo.monto_aplicado_usd - v_anticipo.monto_devuelto_usd;

  SELECT id INTO v_cuenta_cxp_id FROM public.plan_cuentas_ekklesia WHERE ong_id = v_ong_id AND codigo = '2.1.01' AND activa = TRUE;
  SELECT id INTO v_cuenta_anticipo_id FROM public.plan_cuentas_ekklesia WHERE ong_id = v_ong_id AND codigo = '1.1.06' AND activa = TRUE;
  IF v_cuenta_cxp_id IS NULL OR v_cuenta_anticipo_id IS NULL THEN
    RAISE EXCEPTION 'Cuentas contables 2.1.01 o 1.1.06 no encontradas.' USING ERRCODE = '23514';
  END IF;

  FOR v_item IN
    SELECT value FROM jsonb_array_elements(p_aplicaciones)
    ORDER BY (value->>'orden_pago_id')::UUID ASC
  LOOP
    v_op_id := (v_item->>'orden_pago_id')::UUID;
    v_monto_app := ROUND(((v_item->>'monto_aplicado_usd')::NUMERIC), 2);

    IF v_op_id = ANY(v_seen_ops) THEN
      RAISE EXCEPTION 'Orden de pago duplicada en aplicaciones.' USING ERRCODE = '22023';
    END IF;
    v_seen_ops := array_append(v_seen_ops, v_op_id);
    IF v_monto_app IS NULL OR v_monto_app <= 0 THEN
      RAISE EXCEPTION 'El monto aplicado debe ser mayor a cero.' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_op FROM public.ordenes_pago_ekklesia WHERE id = v_op_id AND ong_id = v_ong_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Orden de pago no encontrada.' USING ERRCODE = '23514'; END IF;
    IF v_op.estado NOT IN ('emitida', 'parcialmente_pagada') THEN
      RAISE EXCEPTION 'La OP % no admite aplicaciones en estado %.', v_op.numero_op, v_op.estado USING ERRCODE = '23514';
    END IF;
    IF v_op.tercero_id <> v_anticipo.tercero_id THEN
      RAISE EXCEPTION 'La OP % pertenece a otro proveedor/beneficiario distinto al anticipo.', v_op.numero_op USING ERRCODE = '23514';
    END IF;
    IF v_monto_app > (v_op.monto_usd - v_op.monto_pagado_usd) THEN
      RAISE EXCEPTION 'El monto aplicado excede el saldo pendiente de la OP %.', v_op.numero_op USING ERRCODE = '23514';
    END IF;
    v_total_aplicar := v_total_aplicar + v_monto_app;
  END LOOP;

  IF v_total_aplicar > v_saldo_disp THEN
    RAISE EXCEPTION 'El total a aplicar (%) excede el saldo disponible del anticipo (%).', v_total_aplicar, v_saldo_disp USING ERRCODE = '23514';
  END IF;

  FOR v_item IN
    SELECT value FROM jsonb_array_elements(p_aplicaciones)
    ORDER BY (value->>'orden_pago_id')::UUID ASC
  LOOP
    v_op_id := (v_item->>'orden_pago_id')::UUID;
    v_monto_app := ROUND(((v_item->>'monto_aplicado_usd')::NUMERIC), 2);
    SELECT * INTO v_op FROM public.ordenes_pago_ekklesia WHERE id = v_op_id AND ong_id = v_ong_id;

    IF v_op.partida_id <> v_anticipo.partida_id THEN
      v_cambio_partida := TRUE;
    END IF;

    -- Release anticipo's commitment from anticipo.presupuesto_id
    IF v_anticipo.presupuesto_id IS NOT NULL THEN
      PERFORM 1 FROM public.presupuestos_ekklesia WHERE id = v_anticipo.presupuesto_id AND ong_id = v_ong_id FOR UPDATE;
      UPDATE public.presupuestos_ekklesia
      SET monto_comprometido = GREATEST(0.00, monto_comprometido - v_monto_app)
      WHERE id = v_anticipo.presupuesto_id AND ong_id = v_ong_id;
    END IF;

    -- Move OP's commitment to executed on op.presupuesto_id
    IF v_op.presupuesto_id IS NOT NULL THEN
      PERFORM 1 FROM public.presupuestos_ekklesia WHERE id = v_op.presupuesto_id AND ong_id = v_ong_id FOR UPDATE;
      UPDATE public.presupuestos_ekklesia
      SET monto_comprometido = GREATEST(0.00, monto_comprometido - v_monto_app),
          monto_ejecutado = monto_ejecutado + v_monto_app
      WHERE id = v_op.presupuesto_id AND ong_id = v_ong_id;
    END IF;

    v_app_id := gen_random_uuid();

    INSERT INTO public.asientos_contables (
      ong_id, numero_asiento, fecha, descripcion, tipo, origen_tipo, origen_id, estado, creado_por
    ) VALUES (
      v_ong_id, public._ekklesia_next_asiento_numero(v_ong_id), p_fecha,
      'Aplicación ' || v_anticipo.codigo || ' a ' || v_op.numero_op,
      'aplicacion_anticipo', 'anticipo_aplicacion', v_app_id, 'contabilizado', v_user_id
    ) RETURNING * INTO v_asiento;

    INSERT INTO public.asientos_lineas (asiento_id, ong_id, cuenta_id, descripcion, debe, haber) VALUES
      (v_asiento.id, v_ong_id, v_cuenta_cxp_id, 'Cancelación CxP con anticipo ' || v_anticipo.codigo, v_monto_app, 0.00),
      (v_asiento.id, v_ong_id, v_cuenta_anticipo_id, 'Aplicación anticipo ' || v_anticipo.codigo, 0.00, v_monto_app);

    INSERT INTO public.anticipos_aplicaciones (id, ong_id, anticipo_id, orden_pago_id, monto_aplicado_usd, asiento_aplicacion_id, aplicado_por)
    VALUES (v_app_id, v_ong_id, v_anticipo.id, v_op.id, v_monto_app, v_asiento.id, v_user_id);

    v_nuevo_pagado := v_op.monto_pagado_usd + v_monto_app;
    v_nuevo_estado_op := CASE WHEN v_nuevo_pagado >= v_op.monto_usd THEN 'pagada' ELSE 'parcialmente_pagada' END;

    UPDATE public.ordenes_pago_ekklesia
    SET monto_pagado_usd = v_nuevo_pagado, estado = v_nuevo_estado_op
    WHERE id = v_op.id AND ong_id = v_ong_id;

    UPDATE public.gastos_ekklesia
    SET monto_pagado_usd = v_nuevo_pagado,
        estado = CASE WHEN v_nuevo_estado_op = 'pagada' THEN 'pagado' ELSE 'parcialmente_pagado' END
    WHERE orden_pago_id = v_op.id AND ong_id = v_ong_id;

    v_apps_out := v_apps_out || jsonb_build_object(
      'aplicacion_id', v_app_id,
      'orden_pago_id', v_op.id,
      'monto_aplicado_usd', v_monto_app,
      'asiento_id', v_asiento.id
    );
  END LOOP;

  UPDATE public.anticipos_ekklesia
  SET monto_aplicado_usd = monto_aplicado_usd + v_total_aplicar,
      estado = CASE
        WHEN (monto_aplicado_usd + v_total_aplicar + monto_devuelto_usd) >= monto_usd THEN 'aplicado_total'
        ELSE 'activo'
      END
  WHERE id = v_anticipo.id AND ong_id = v_ong_id
  RETURNING * INTO v_anticipo;

  RETURN jsonb_build_object(
    'anticipo', to_jsonb(v_anticipo),
    'aplicaciones', v_apps_out,
    'cambio_partida', v_cambio_partida
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.aprobar_gasto_ekklesia(p_gasto_id uuid, p_autorizar_sobregiro boolean DEFAULT false, p_justificacion_sobregiro text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_user_id UUID := auth.uid();
  v_ong_id UUID := public.get_user_ong_id();
  v_gasto public.gastos_ekklesia%ROWTYPE;
  v_presupuesto public.presupuestos_ekklesia%ROWTYPE;
  v_presupuesto_found BOOLEAN := FALSE;
  v_en_sobregiro BOOLEAN := FALSE;
  v_justificacion TEXT := NULLIF(BTRIM(COALESCE(p_justificacion_sobregiro, '')), '');
  v_asiento public.asientos_contables%ROWTYPE;
  v_estado TEXT;
  v_periodo_mes TEXT;
  v_periodo_anio TEXT;
BEGIN
  IF v_ong_id IS NULL AND public.is_super_admin() THEN
    SELECT ong_id INTO v_ong_id FROM public.gastos_ekklesia WHERE id = p_gasto_id;
  END IF;
  IF v_user_id IS NULL OR v_ong_id IS NULL
     OR NOT (public.is_super_admin() OR public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero'])) THEN
    RAISE EXCEPTION 'Solo el Tesorero o Administrador de Iglesia puede aprobar gastos.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_gasto FROM public.gastos_ekklesia WHERE id = p_gasto_id AND ong_id = v_ong_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Gasto no encontrado.' USING ERRCODE = '23514'; END IF;
  IF v_gasto.estado <> 'pendiente_aprobacion' THEN
    RAISE EXCEPTION 'Solo se pueden aprobar gastos en estado pendiente_aprobacion (estado actual: %).', v_gasto.estado USING ERRCODE = '23514';
  END IF;

  v_periodo_mes := TO_CHAR(v_gasto.fecha_gasto, 'YYYY-MM');
  v_periodo_anio := TO_CHAR(v_gasto.fecha_gasto, 'YYYY');

  SELECT * INTO v_presupuesto FROM public.presupuestos_ekklesia
  WHERE ong_id = v_ong_id AND cuenta_gasto_id = v_gasto.cuenta_gasto_id
    AND ((tipo_periodo = 'mensual' AND periodo = v_periodo_mes AND ministerio_o_fondo IN (v_gasto.ministerio_o_fondo, ''))
      OR (tipo_periodo = 'anual' AND periodo = v_periodo_anio AND ministerio_o_fondo IN (v_gasto.ministerio_o_fondo, '')))
  ORDER BY CASE WHEN tipo_periodo = 'mensual' THEN 0 ELSE 1 END, CASE WHEN ministerio_o_fondo = v_gasto.ministerio_o_fondo THEN 0 ELSE 1 END
  LIMIT 1 FOR UPDATE;

  v_presupuesto_found := FOUND;
  IF NOT v_presupuesto_found OR (v_presupuesto.monto_asignado - v_presupuesto.monto_ejecutado) < v_gasto.monto_usd THEN
    IF NOT COALESCE(p_autorizar_sobregiro, FALSE) OR v_justificacion IS NULL THEN
      RAISE EXCEPTION 'Sobregiro presupuestario detectado. Requiere autorización explícita y justificación obligatoria.' USING ERRCODE = '23514';
    END IF;
    v_en_sobregiro := TRUE;
  ELSE
    v_en_sobregiro := FALSE;
    v_justificacion := NULL;
  END IF;

  IF v_presupuesto_found THEN
    UPDATE public.presupuestos_ekklesia SET monto_ejecutado = monto_ejecutado + v_gasto.monto_usd
    WHERE id = v_presupuesto.id AND ong_id = v_ong_id;
  END IF;

  INSERT INTO public.asientos_contables (ong_id, numero_asiento, fecha, descripcion, tipo, origen_tipo, origen_id, estado, creado_por)
  VALUES (v_ong_id, public._ekklesia_next_asiento_numero(v_ong_id), v_gasto.fecha_gasto, COALESCE(v_gasto.codigo, 'GAS') || ' — ' || v_gasto.descripcion, 'gasto', 'gasto_ekklesia', v_gasto.id, 'contabilizado', v_user_id)
  RETURNING * INTO v_asiento;

  INSERT INTO public.asientos_lineas (asiento_id, ong_id, cuenta_id, descripcion, debe, haber) VALUES
    (v_asiento.id, v_ong_id, v_gasto.cuenta_gasto_id, v_gasto.descripcion, v_gasto.monto_usd, 0.00),
    (v_asiento.id, v_ong_id, v_gasto.cuenta_contrapartida_id, v_gasto.descripcion, 0.00, v_gasto.monto_usd);

  v_estado := CASE WHEN v_gasto.modalidad_pago = 'contado' THEN 'contabilizado' ELSE 'pendiente_pago' END;

  UPDATE public.gastos_ekklesia
  SET estado = v_estado, en_sobregiro = v_en_sobregiro, justificacion_sobregiro = v_justificacion,
      presupuesto_id = CASE WHEN v_presupuesto_found THEN v_presupuesto.id ELSE NULL END,
      asiento_gasto_id = v_asiento.id, aprobado_por = v_user_id, aprobado_at = TIMEZONE('utc'::text, NOW())
  WHERE id = v_gasto.id AND ong_id = v_ong_id RETURNING * INTO v_gasto;

  RETURN jsonb_build_object('gasto', to_jsonb(v_gasto), 'asiento', to_jsonb(v_asiento));
END;
$function$;

CREATE OR REPLACE FUNCTION public.corregir_gasto_v2(p_orden_pago_id uuid, p_motivo text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_user_id UUID := auth.uid();
  v_ong_id UUID := public.get_user_ong_id();
  v_op public.ordenes_pago_ekklesia%ROWTYPE;
  v_doc public.documentos_gasto%ROWTYPE;
  v_rev_id UUID := NULL;
BEGIN
  IF v_ong_id IS NULL AND public.is_super_admin() THEN
    SELECT ong_id INTO v_ong_id FROM public.ordenes_pago_ekklesia WHERE id = p_orden_pago_id;
  END IF;
  IF v_user_id IS NULL OR v_ong_id IS NULL
     OR NOT (public.is_super_admin() OR public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero'])) THEN
    RAISE EXCEPTION 'Solo el Tesorero o Administrador puede corregir gastos.' USING ERRCODE = '42501';
  END IF;
  IF NULLIF(BTRIM(COALESCE(p_motivo, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Debe indicar un motivo para corregir/anular la OP.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_op FROM public.ordenes_pago_ekklesia WHERE id = p_orden_pago_id AND ong_id = v_ong_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Orden de pago no encontrada.' USING ERRCODE = '23514'; END IF;
  IF v_op.estado = 'anulada' THEN
    RAISE EXCEPTION 'La OP % ya está anulada.', v_op.numero_op USING ERRCODE = '23514';
  END IF;

  IF v_op.monto_pagado_usd > 0 OR EXISTS (
    SELECT 1 FROM public.pagos_aplicaciones pa
    JOIN public.pagos_ekklesia p ON p.id = pa.pago_id
    WHERE pa.orden_pago_id = v_op.id AND p.estado = 'ejecutado'
  ) THEN
    RAISE EXCEPTION 'La OP % tiene pagos activos. Debe reversar los pagos en Tesorería antes de corregir.', v_op.numero_op
      USING ERRCODE = '23514';
  END IF;

  IF v_op.asiento_compromiso_id IS NOT NULL THEN
    v_rev_id := public._ekklesia_reversar_asiento_v2(
      v_ong_id, v_op.asiento_compromiso_id, 'orden_pago_ekklesia', v_op.id, p_motivo, v_user_id
    );
  END IF;

  IF v_op.presupuesto_id IS NOT NULL THEN
    PERFORM 1 FROM public.presupuestos_ekklesia WHERE id = v_op.presupuesto_id AND ong_id = v_ong_id FOR UPDATE;
    UPDATE public.presupuestos_ekklesia
    SET monto_comprometido = GREATEST(0.00, monto_comprometido - v_op.monto_usd)
    WHERE id = v_op.presupuesto_id AND ong_id = v_ong_id;
  END IF;

  UPDATE public.ordenes_pago_ekklesia
  SET estado = 'anulada',
      anulada_por = v_user_id,
      anulada_at = TIMEZONE('utc'::text, NOW()),
      motivo_anulacion = BTRIM(p_motivo)
  WHERE id = v_op.id AND ong_id = v_ong_id
  RETURNING * INTO v_op;

  UPDATE public.gastos_ekklesia
  SET estado = 'anulado',
      anulado_por = v_user_id,
      anulado_at = TIMEZONE('utc'::text, NOW()),
      motivo_anulacion = BTRIM(p_motivo)
  WHERE orden_pago_id = v_op.id AND ong_id = v_ong_id;

  SELECT * INTO v_doc FROM public.documentos_gasto WHERE id = v_op.documento_id;

  RETURN jsonb_build_object(
    'orden_pago_anulada', to_jsonb(v_op),
    'asiento_reversa_id', v_rev_id,
    'datos_precargados', jsonb_build_object(
      'fecha_gasto', v_op.fecha_gasto,
      'descripcion', v_op.descripcion,
      'tipo_gasto_id', v_op.tipo_gasto_id,
      'partida_id', v_op.partida_id,
      'tercero_id', v_op.tercero_id,
      'ministerio_o_fondo', v_op.ministerio_o_fondo,
      'moneda_original', v_op.moneda_original,
      'monto_original', v_op.monto_original,
      'tasa_bcv', v_op.tasa_bcv,
      'doc_tipo', v_doc.tipo,
      'doc_numero', v_doc.numero,
      'doc_fecha', v_doc.fecha,
      'doc_archivo_url', v_doc.archivo_url
    )
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.crear_anticipo_v2(p_fecha date, p_descripcion text, p_tercero_id uuid, p_partida_id uuid, p_cuenta_pago_id uuid, p_moneda_original text, p_monto_original numeric, p_tasa_bcv numeric DEFAULT NULL::numeric, p_ministerio_o_fondo text DEFAULT ''::text, p_referencia_bancaria text DEFAULT NULL::text, p_comprobante_caja text DEFAULT NULL::text, p_autorizar_sobregiro boolean DEFAULT false, p_justificacion_sobregiro text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_user_id UUID := auth.uid();
  v_ong_id UUID := public.get_user_ong_id();
  v_tercero public.terceros_ekklesia%ROWTYPE;
  v_partida public.partidas_ekklesia%ROWTYPE;
  v_cuenta_pago public.cuentas_pago_ekklesia%ROWTYPE;
  v_cuenta_anticipo_id UUID;
  v_ref TEXT := NULLIF(BTRIM(COALESCE(p_referencia_bancaria, '')), '');
  v_comp TEXT := NULLIF(BTRIM(COALESCE(p_comprobante_caja, '')), '');
  v_monto_usd NUMERIC(15, 2);
  v_presupuesto_id UUID;
  v_en_sobregiro BOOLEAN := FALSE;
  v_just_sobregiro TEXT;
  v_anticipo_id UUID := gen_random_uuid();
  v_codigo TEXT;
  v_asiento public.asientos_contables%ROWTYPE;
  v_anticipo public.anticipos_ekklesia%ROWTYPE;
BEGIN
  IF v_ong_id IS NULL AND public.is_super_admin() THEN
    SELECT ong_id INTO v_ong_id FROM public.partidas_ekklesia WHERE id = p_partida_id;
  END IF;
  IF v_user_id IS NULL OR v_ong_id IS NULL
     OR NOT (public.is_super_admin() OR public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero'])) THEN
    RAISE EXCEPTION 'Solo el Tesorero o Administrador puede crear anticipos.' USING ERRCODE = '42501';
  END IF;
  IF p_fecha IS NULL OR NULLIF(BTRIM(COALESCE(p_descripcion, '')), '') IS NULL THEN
    RAISE EXCEPTION 'La fecha y descripción del anticipo son obligatorias.' USING ERRCODE = '22023';
  END IF;
  IF p_moneda_original NOT IN ('USD', 'VES') OR p_monto_original IS NULL OR p_monto_original <= 0 THEN
    RAISE EXCEPTION 'Moneda o monto inválidos.' USING ERRCODE = '22023';
  END IF;
  IF p_moneda_original = 'VES' THEN
    IF p_tasa_bcv IS NULL OR p_tasa_bcv <= 0 THEN
      RAISE EXCEPTION 'Debe indicar una tasa BCV válida (> 0) para anticipos en VES.' USING ERRCODE = '22023';
    END IF;
    v_monto_usd := ROUND((p_monto_original / p_tasa_bcv)::NUMERIC, 2);
  ELSE
    v_monto_usd := ROUND(p_monto_original::NUMERIC, 2);
  END IF;

  SELECT * INTO v_tercero FROM public.terceros_ekklesia WHERE id = p_tercero_id AND ong_id = v_ong_id AND activo = TRUE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Proveedor o beneficiario inválido o inactivo.' USING ERRCODE = '23514'; END IF;

  SELECT * INTO v_partida FROM public.partidas_ekklesia WHERE id = p_partida_id AND ong_id = v_ong_id AND activa = TRUE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Partida presupuestaria inválida o inactiva.' USING ERRCODE = '23514'; END IF;

  SELECT * INTO v_cuenta_pago FROM public.cuentas_pago_ekklesia WHERE id = p_cuenta_pago_id AND ong_id = v_ong_id AND activa = TRUE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Cuenta de pago inválida o inactiva.' USING ERRCODE = '23514'; END IF;

  IF v_cuenta_pago.tipo = 'banco' AND v_ref IS NULL THEN
    RAISE EXCEPTION 'La referencia bancaria es obligatoria para anticipos por banco.' USING ERRCODE = '22023';
  END IF;
  IF v_cuenta_pago.tipo = 'caja' AND v_comp IS NULL THEN
    RAISE EXCEPTION 'El comprobante de caja es obligatorio para anticipos desde caja.' USING ERRCODE = '22023';
  END IF;

  SELECT id INTO v_cuenta_anticipo_id FROM public.plan_cuentas_ekklesia
  WHERE ong_id = v_ong_id AND codigo = '1.1.06' AND activa = TRUE;
  IF v_cuenta_anticipo_id IS NULL THEN
    RAISE EXCEPTION 'Cuenta 1.1.06 (Anticipos) no encontrada.' USING ERRCODE = '23514';
  END IF;

  SELECT out_presupuesto_id, out_en_sobregiro, out_justificacion
  INTO v_presupuesto_id, v_en_sobregiro, v_just_sobregiro
  FROM public._ekklesia_comprometer_presupuesto_v2(
    v_ong_id, v_partida.id, p_fecha, p_ministerio_o_fondo,
    v_monto_usd, p_autorizar_sobregiro, p_justificacion_sobregiro
  );

  v_codigo := public._ekklesia_next_anticipo_codigo(v_ong_id, p_fecha);

  INSERT INTO public.asientos_contables (
    ong_id, numero_asiento, fecha, descripcion, tipo, origen_tipo, origen_id, estado, creado_por
  ) VALUES (
    v_ong_id, public._ekklesia_next_asiento_numero(v_ong_id), p_fecha,
    v_codigo || ' — ' || BTRIM(p_descripcion), 'anticipo', 'anticipo_ekklesia', v_anticipo_id, 'contabilizado', v_user_id
  ) RETURNING * INTO v_asiento;

  INSERT INTO public.asientos_lineas (asiento_id, ong_id, cuenta_id, descripcion, debe, haber) VALUES
    (v_asiento.id, v_ong_id, v_cuenta_anticipo_id, BTRIM(p_descripcion), v_monto_usd, 0.00),
    (v_asiento.id, v_ong_id, v_cuenta_pago.cuenta_contable_id, BTRIM(p_descripcion), 0.00, v_monto_usd);

  INSERT INTO public.anticipos_ekklesia (
    id, ong_id, codigo, fecha, descripcion, tercero_id, partida_id, presupuesto_id,
    cuenta_pago_id, moneda_original, monto_original, tasa_bcv, monto_usd,
    referencia_bancaria, comprobante_caja, asiento_anticipo_id, estado,
    en_sobregiro, justificacion_sobregiro, creado_por
  ) VALUES (
    v_anticipo_id, v_ong_id, v_codigo, p_fecha, BTRIM(p_descripcion), v_tercero.id, v_partida.id, v_presupuesto_id,
    v_cuenta_pago.id, p_moneda_original, p_monto_original, p_tasa_bcv, v_monto_usd,
    v_ref, v_comp, v_asiento.id, 'activo',
    v_en_sobregiro, v_just_sobregiro, v_user_id
  ) RETURNING * INTO v_anticipo;

  RETURN jsonb_build_object(
    'anticipo', to_jsonb(v_anticipo),
    'asiento_anticipo', to_jsonb(v_asiento),
    'en_sobregiro', v_en_sobregiro
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.devolver_anticipo_v2(p_anticipo_id uuid, p_fecha date, p_cuenta_pago_id uuid, p_referencia_bancaria text DEFAULT NULL::text, p_comprobante_caja text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_user_id UUID := auth.uid();
  v_ong_id UUID := public.get_user_ong_id();
  v_anticipo public.anticipos_ekklesia%ROWTYPE;
  v_cuenta_pago public.cuentas_pago_ekklesia%ROWTYPE;
  v_cuenta_anticipo_id UUID;
  v_ref TEXT := NULLIF(BTRIM(COALESCE(p_referencia_bancaria, '')), '');
  v_comp TEXT := NULLIF(BTRIM(COALESCE(p_comprobante_caja, '')), '');
  v_saldo NUMERIC(15, 2);
  v_asiento public.asientos_contables%ROWTYPE;
BEGIN
  IF v_ong_id IS NULL AND public.is_super_admin() THEN
    SELECT ong_id INTO v_ong_id FROM public.anticipos_ekklesia WHERE id = p_anticipo_id;
  END IF;
  -- ONLY administrador / admin_iglesia / super_admin (rejects tesorero)
  IF v_user_id IS NULL OR v_ong_id IS NULL
     OR NOT (public.is_super_admin() OR public.has_any_role(ARRAY['admin_iglesia', 'administrador'])) THEN
    RAISE EXCEPTION 'Solo el Administrador puede registrar la devolución de un anticipo.' USING ERRCODE = '42501';
  END IF;
  IF p_fecha IS NULL THEN
    RAISE EXCEPTION 'La fecha de devolución es obligatoria.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_anticipo FROM public.anticipos_ekklesia WHERE id = p_anticipo_id AND ong_id = v_ong_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Anticipo no encontrado.' USING ERRCODE = '23514'; END IF;
  IF v_anticipo.estado <> 'activo' THEN
    RAISE EXCEPTION 'Solo se pueden devolver anticipos activos.' USING ERRCODE = '23514';
  END IF;

  v_saldo := v_anticipo.monto_usd - v_anticipo.monto_aplicado_usd - v_anticipo.monto_devuelto_usd;
  IF v_saldo <= 0 THEN
    RAISE EXCEPTION 'El anticipo no tiene saldo disponible por devolver.' USING ERRCODE = '23514';
  END IF;

  SELECT * INTO v_cuenta_pago FROM public.cuentas_pago_ekklesia WHERE id = p_cuenta_pago_id AND ong_id = v_ong_id AND activa = TRUE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Cuenta de pago inválida o inactiva.' USING ERRCODE = '23514'; END IF;

  IF v_cuenta_pago.tipo = 'banco' AND v_ref IS NULL THEN
    RAISE EXCEPTION 'La referencia bancaria de entrada es obligatoria.' USING ERRCODE = '22023';
  END IF;
  IF v_cuenta_pago.tipo = 'caja' AND v_comp IS NULL THEN
    RAISE EXCEPTION 'El comprobante de caja es obligatorio.' USING ERRCODE = '22023';
  END IF;

  SELECT id INTO v_cuenta_anticipo_id FROM public.plan_cuentas_ekklesia WHERE ong_id = v_ong_id AND codigo = '1.1.06' AND activa = TRUE;
  IF v_cuenta_anticipo_id IS NULL THEN
    RAISE EXCEPTION 'Cuenta 1.1.06 (Anticipos) no encontrada.' USING ERRCODE = '23514';
  END IF;

  IF v_anticipo.presupuesto_id IS NOT NULL THEN
    PERFORM 1 FROM public.presupuestos_ekklesia WHERE id = v_anticipo.presupuesto_id AND ong_id = v_ong_id FOR UPDATE;
    UPDATE public.presupuestos_ekklesia
    SET monto_comprometido = GREATEST(0.00, monto_comprometido - v_saldo)
    WHERE id = v_anticipo.presupuesto_id AND ong_id = v_ong_id;
  END IF;

  INSERT INTO public.asientos_contables (
    ong_id, numero_asiento, fecha, descripcion, tipo, origen_tipo, origen_id, estado, creado_por
  ) VALUES (
    v_ong_id, public._ekklesia_next_asiento_numero(v_ong_id), p_fecha,
    'Devolución ' || v_anticipo.codigo, 'devolucion_anticipo', 'anticipo_ekklesia', v_anticipo.id, 'contabilizado', v_user_id
  ) RETURNING * INTO v_asiento;

  INSERT INTO public.asientos_lineas (asiento_id, ong_id, cuenta_id, descripcion, debe, haber) VALUES
    (v_asiento.id, v_ong_id, v_cuenta_pago.cuenta_contable_id, 'Ingreso devolución ' || v_anticipo.codigo, v_saldo, 0.00),
    (v_asiento.id, v_ong_id, v_cuenta_anticipo_id, 'Cancelación anticipo ' || v_anticipo.codigo, 0.00, v_saldo);

  UPDATE public.anticipos_ekklesia
  SET monto_devuelto_usd = monto_devuelto_usd + v_saldo,
      estado = 'devuelto',
      asiento_devolucion_id = v_asiento.id,
      cuenta_devolucion_id = v_cuenta_pago.id,
      referencia_devolucion = v_ref,
      comprobante_devolucion = v_comp,
      devuelto_por = v_user_id,
      devuelto_at = TIMEZONE('utc'::text, NOW())
  WHERE id = v_anticipo.id AND ong_id = v_ong_id
  RETURNING * INTO v_anticipo;

  RETURN jsonb_build_object(
    'anticipo', to_jsonb(v_anticipo),
    'asiento_devolucion', to_jsonb(v_asiento),
    'monto_devuelto_usd', v_saldo
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.editar_datos_no_contables_gasto_v2(p_orden_pago_id uuid, p_descripcion text DEFAULT NULL::text, p_doc_archivo_url text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_user_id UUID := auth.uid();
  v_ong_id UUID := public.get_user_ong_id();
  v_op public.ordenes_pago_ekklesia%ROWTYPE;
  v_doc public.documentos_gasto%ROWTYPE;
  v_desc TEXT := NULLIF(BTRIM(COALESCE(p_descripcion, '')), '');
  v_url TEXT := NULLIF(BTRIM(COALESCE(p_doc_archivo_url, '')), '');
BEGIN
  IF v_ong_id IS NULL AND public.is_super_admin() THEN
    SELECT ong_id INTO v_ong_id FROM public.ordenes_pago_ekklesia WHERE id = p_orden_pago_id;
  END IF;
  IF v_user_id IS NULL OR v_ong_id IS NULL
     OR NOT (public.is_super_admin() OR public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero'])) THEN
    RAISE EXCEPTION 'Solo el Tesorero o Administrador puede editar datos no contables.' USING ERRCODE = '42501';
  END IF;
  IF v_desc IS NULL AND v_url IS NULL THEN
    RAISE EXCEPTION 'Debe indicar al menos una nueva descripción o un nuevo archivo adjunto.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_op FROM public.ordenes_pago_ekklesia WHERE id = p_orden_pago_id AND ong_id = v_ong_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Orden de pago no encontrada.' USING ERRCODE = '23514'; END IF;
  IF v_op.estado = 'anulada' THEN
    RAISE EXCEPTION 'No se puede editar una orden de pago anulada.' USING ERRCODE = '23514';
  END IF;

  IF v_desc IS NOT NULL THEN
    UPDATE public.ordenes_pago_ekklesia SET descripcion = v_desc WHERE id = v_op.id RETURNING * INTO v_op;
    UPDATE public.gastos_ekklesia SET descripcion = v_desc WHERE orden_pago_id = v_op.id AND ong_id = v_ong_id;
  END IF;

  IF v_url IS NOT NULL THEN
    UPDATE public.documentos_gasto SET archivo_url = v_url WHERE id = v_op.documento_id AND ong_id = v_ong_id RETURNING * INTO v_doc;
    UPDATE public.gastos_ekklesia SET comprobante_url = v_url WHERE orden_pago_id = v_op.id AND ong_id = v_ong_id;
  ELSE
    SELECT * INTO v_doc FROM public.documentos_gasto WHERE id = v_op.documento_id;
  END IF;

  RETURN jsonb_build_object('orden_pago', to_jsonb(v_op), 'documento', to_jsonb(v_doc));
END;
$function$;

CREATE OR REPLACE FUNCTION public.ejecutar_pago_op_v2(p_fecha_pago date, p_cuenta_pago_id uuid, p_aplicaciones jsonb, p_tasa_bcv_pago numeric DEFAULT NULL::numeric, p_referencia_bancaria text DEFAULT NULL::text, p_comprobante_caja text DEFAULT NULL::text, p_monto_pagado_moneda numeric DEFAULT NULL::numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_user_id UUID := auth.uid();
  v_ong_id UUID := public.get_user_ong_id();
  v_cuenta_pago public.cuentas_pago_ekklesia%ROWTYPE;
  v_ref TEXT := NULLIF(BTRIM(COALESCE(p_referencia_bancaria, '')), '');
  v_comp TEXT := NULLIF(BTRIM(COALESCE(p_comprobante_caja, '')), '');
  v_item JSONB;
  v_op_id UUID;
  v_monto_app NUMERIC(15, 2);
  v_op public.ordenes_pago_ekklesia%ROWTYPE;
  v_tercero_id UUID := NULL;
  v_total_aplicado_usd NUMERIC(15, 2) := 0.00;
  v_total_ves_equiv NUMERIC(15, 2) := 0.00;
  v_has_ves_op BOOLEAN := FALSE;
  v_monto_pagado_moneda NUMERIC(15, 2);
  v_monto_pagado_usd NUMERIC(15, 2);
  v_diff NUMERIC(15, 2);
  v_cuenta_cxp_id UUID;
  v_cuenta_fx_id UUID;
  v_pago_id UUID := gen_random_uuid();
  v_pago_codigo TEXT;
  v_asiento public.asientos_contables%ROWTYPE;
  v_pago public.pagos_ekklesia%ROWTYPE;
  v_nuevo_pagado NUMERIC(15, 2);
  v_nuevo_estado_op TEXT;
  v_apps_out JSONB := '[]'::jsonb;
  v_seen_ops UUID[] := ARRAY[]::UUID[];
BEGIN
  IF v_ong_id IS NULL AND public.is_super_admin() THEN
    SELECT ong_id INTO v_ong_id FROM public.cuentas_pago_ekklesia WHERE id = p_cuenta_pago_id;
  END IF;

  IF v_user_id IS NULL OR v_ong_id IS NULL
     OR NOT (public.is_super_admin() OR public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero'])) THEN
    RAISE EXCEPTION 'Solo el Tesorero o Administrador puede ejecutar pagos.' USING ERRCODE = '42501';
  END IF;

  IF p_fecha_pago IS NULL THEN
    RAISE EXCEPTION 'La fecha de pago es obligatoria.' USING ERRCODE = '22023';
  END IF;

  IF p_aplicaciones IS NULL OR jsonb_typeof(p_aplicaciones) <> 'array' OR jsonb_array_length(p_aplicaciones) = 0 THEN
    RAISE EXCEPTION 'Debe indicar al menos una orden de pago a cancelar.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_cuenta_pago FROM public.cuentas_pago_ekklesia
  WHERE id = p_cuenta_pago_id AND ong_id = v_ong_id AND activa = TRUE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Cuenta de pago inválida o inactiva.' USING ERRCODE = '23514';
  END IF;

  IF v_cuenta_pago.tipo = 'banco' THEN
    IF v_ref IS NULL THEN
      RAISE EXCEPTION 'La referencia bancaria es obligatoria para pagos por banco.' USING ERRCODE = '22023';
    END IF;
    v_comp := NULL;
  ELSE
    IF v_comp IS NULL THEN
      RAISE EXCEPTION 'El número de comprobante de caja es obligatorio para pagos en efectivo/caja.' USING ERRCODE = '22023';
    END IF;
    v_ref := NULL;
  END IF;

  SELECT id INTO v_cuenta_cxp_id FROM public.plan_cuentas_ekklesia
  WHERE ong_id = v_ong_id AND codigo = '2.1.01' AND activa = TRUE;
  IF v_cuenta_cxp_id IS NULL THEN
    RAISE EXCEPTION 'Cuenta 2.1.01 (Cuentas por Pagar) no encontrada.' USING ERRCODE = '23514';
  END IF;

  -- First pass: validate & lock OPs in deterministic order
  FOR v_item IN
    SELECT value FROM jsonb_array_elements(p_aplicaciones)
    ORDER BY (value->>'orden_pago_id')::UUID ASC
  LOOP
    v_op_id := (v_item->>'orden_pago_id')::UUID;
    v_monto_app := ROUND(((v_item->>'monto_aplicado_usd')::NUMERIC), 2);

    IF v_op_id = ANY(v_seen_ops) THEN
      RAISE EXCEPTION 'Orden de pago duplicada en aplicaciones: %.', v_op_id USING ERRCODE = '22023';
    END IF;
    v_seen_ops := array_append(v_seen_ops, v_op_id);

    IF v_monto_app IS NULL OR v_monto_app <= 0 THEN
      RAISE EXCEPTION 'El monto aplicado por OP debe ser mayor a cero.' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_op FROM public.ordenes_pago_ekklesia
    WHERE id = v_op_id AND ong_id = v_ong_id
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Orden de pago % no encontrada.', v_op_id USING ERRCODE = '23514';
    END IF;
    IF v_op.estado NOT IN ('emitida', 'parcialmente_pagada') THEN
      RAISE EXCEPTION 'La OP % no admite pagos en estado %.', v_op.numero_op, v_op.estado USING ERRCODE = '23514';
    END IF;

    IF v_tercero_id IS NULL THEN
      v_tercero_id := v_op.tercero_id;
    ELSIF v_tercero_id <> v_op.tercero_id THEN
      RAISE EXCEPTION 'Todas las órdenes de pago de un mismo pago deben pertenecer al mismo proveedor/beneficiario.' USING ERRCODE = '23514';
    END IF;

    IF v_monto_app > (v_op.monto_usd - v_op.monto_pagado_usd) THEN
      RAISE EXCEPTION 'El monto aplicado (%) excede el saldo pendiente (%) de la OP %.',
        v_monto_app, (v_op.monto_usd - v_op.monto_pagado_usd), v_op.numero_op
        USING ERRCODE = '23514';
    END IF;

    v_total_aplicado_usd := v_total_aplicado_usd + v_monto_app;
    IF v_op.moneda_original = 'VES' THEN
      v_has_ves_op := TRUE;
      v_total_ves_equiv := v_total_ves_equiv + ROUND(((v_monto_app / v_op.monto_usd) * v_op.monto_original)::NUMERIC, 2);
    END IF;
  END LOOP;

  -- Currency & exchange rate calculation
  IF v_cuenta_pago.moneda = 'VES' THEN
    IF p_tasa_bcv_pago IS NULL OR p_tasa_bcv_pago <= 0 THEN
      RAISE EXCEPTION 'Debe indicar una tasa BCV de pago válida (> 0) para cuentas en VES.' USING ERRCODE = '22023';
    END IF;
    IF p_monto_pagado_moneda IS NOT NULL AND p_monto_pagado_moneda > 0 THEN
      v_monto_pagado_moneda := ROUND(p_monto_pagado_moneda::NUMERIC, 2);
    ELSIF v_has_ves_op AND v_total_ves_equiv > 0 THEN
      v_monto_pagado_moneda := v_total_ves_equiv;
    ELSE
      v_monto_pagado_moneda := ROUND((v_total_aplicado_usd * p_tasa_bcv_pago)::NUMERIC, 2);
    END IF;
    v_monto_pagado_usd := ROUND((v_monto_pagado_moneda / p_tasa_bcv_pago)::NUMERIC, 2);
  ELSE
    v_monto_pagado_moneda := COALESCE(NULLIF(ROUND(p_monto_pagado_moneda::NUMERIC, 2), 0), v_total_aplicado_usd);
    v_monto_pagado_usd := v_monto_pagado_moneda;
  END IF;

  IF v_monto_pagado_usd <= 0 THEN
    RAISE EXCEPTION 'El monto equivalente pagado en USD debe ser mayor a cero.' USING ERRCODE = '22023';
  END IF;

  v_diff := v_monto_pagado_usd - v_total_aplicado_usd;
  v_pago_codigo := public._ekklesia_next_pago_codigo(v_ong_id, p_fecha_pago);

  -- Create accounting entry for payment
  INSERT INTO public.asientos_contables (
    ong_id, numero_asiento, fecha, descripcion, tipo, origen_tipo, origen_id, estado, creado_por
  ) VALUES (
    v_ong_id, public._ekklesia_next_asiento_numero(v_ong_id), p_fecha_pago,
    'Pago ' || v_pago_codigo || ' (' || v_cuenta_pago.nombre || ')',
    'pago_cxp', 'pago_ekklesia', v_pago_id, 'contabilizado', v_user_id
  ) RETURNING * INTO v_asiento;

  IF v_diff = 0 THEN
    INSERT INTO public.asientos_lineas (asiento_id, ong_id, cuenta_id, descripcion, debe, haber) VALUES
      (v_asiento.id, v_ong_id, v_cuenta_cxp_id, 'Cancelación CxP ' || v_pago_codigo, v_total_aplicado_usd, 0.00),
      (v_asiento.id, v_ong_id, v_cuenta_pago.cuenta_contable_id, 'Desembolso ' || v_pago_codigo, 0.00, v_monto_pagado_usd);
  ELSIF v_diff < 0 THEN
    SELECT id INTO v_cuenta_fx_id FROM public.plan_cuentas_ekklesia WHERE ong_id = v_ong_id AND codigo = '4.1.07' AND activa = TRUE;
    IF v_cuenta_fx_id IS NULL THEN
      RAISE EXCEPTION 'Cuenta 4.1.07 (Ganancia por Diferencial Cambiario) no encontrada.' USING ERRCODE = '23514';
    END IF;
    INSERT INTO public.asientos_lineas (asiento_id, ong_id, cuenta_id, descripcion, debe, haber) VALUES
      (v_asiento.id, v_ong_id, v_cuenta_cxp_id, 'Cancelación CxP ' || v_pago_codigo, v_total_aplicado_usd, 0.00),
      (v_asiento.id, v_ong_id, v_cuenta_pago.cuenta_contable_id, 'Desembolso ' || v_pago_codigo, 0.00, v_monto_pagado_usd),
      (v_asiento.id, v_ong_id, v_cuenta_fx_id, 'Ganancia por diferencial cambiario', 0.00, ABS(v_diff));
  ELSE
    SELECT id INTO v_cuenta_fx_id FROM public.plan_cuentas_ekklesia WHERE ong_id = v_ong_id AND codigo = '5.5.05' AND activa = TRUE;
    IF v_cuenta_fx_id IS NULL THEN
      RAISE EXCEPTION 'Cuenta 5.5.05 (Pérdida por Diferencial Cambiario) no encontrada.' USING ERRCODE = '23514';
    END IF;
    INSERT INTO public.asientos_lineas (asiento_id, ong_id, cuenta_id, descripcion, debe, haber) VALUES
      (v_asiento.id, v_ong_id, v_cuenta_cxp_id, 'Cancelación CxP ' || v_pago_codigo, v_total_aplicado_usd, 0.00),
      (v_asiento.id, v_ong_id, v_cuenta_fx_id, 'Pérdida por diferencial cambiario', v_diff, 0.00),
      (v_asiento.id, v_ong_id, v_cuenta_pago.cuenta_contable_id, 'Desembolso ' || v_pago_codigo, 0.00, v_monto_pagado_usd);
  END IF;

  INSERT INTO public.pagos_ekklesia (
    id, ong_id, codigo, fecha_pago, tercero_id, cuenta_pago_id, moneda_pago,
    monto_pagado_moneda, tasa_bcv_pago, monto_pagado_usd, diferencial_cambiario_usd,
    referencia_bancaria, comprobante_caja, estado, asiento_pago_id, ejecutado_por
  ) VALUES (
    v_pago_id, v_ong_id, v_pago_codigo, p_fecha_pago, v_tercero_id, v_cuenta_pago.id, v_cuenta_pago.moneda,
    v_monto_pagado_moneda, p_tasa_bcv_pago, v_monto_pagado_usd, v_diff,
    v_ref, v_comp, 'ejecutado', v_asiento.id, v_user_id
  ) RETURNING * INTO v_pago;

  -- Second pass: apply to each OP and move budget comprometido -> ejecutado
  FOR v_item IN
    SELECT value FROM jsonb_array_elements(p_aplicaciones)
    ORDER BY (value->>'orden_pago_id')::UUID ASC
  LOOP
    v_op_id := (v_item->>'orden_pago_id')::UUID;
    v_monto_app := ROUND(((v_item->>'monto_aplicado_usd')::NUMERIC), 2);

    SELECT * INTO v_op FROM public.ordenes_pago_ekklesia WHERE id = v_op_id AND ong_id = v_ong_id;
    v_nuevo_pagado := v_op.monto_pagado_usd + v_monto_app;
    v_nuevo_estado_op := CASE WHEN v_nuevo_pagado >= v_op.monto_usd THEN 'pagada' ELSE 'parcialmente_pagada' END;

    INSERT INTO public.pagos_aplicaciones (ong_id, pago_id, orden_pago_id, monto_aplicado_usd)
    VALUES (v_ong_id, v_pago.id, v_op.id, v_monto_app);

    UPDATE public.ordenes_pago_ekklesia
    SET monto_pagado_usd = v_nuevo_pagado, estado = v_nuevo_estado_op
    WHERE id = v_op.id AND ong_id = v_ong_id;

    IF v_op.presupuesto_id IS NOT NULL THEN
      PERFORM 1 FROM public.presupuestos_ekklesia WHERE id = v_op.presupuesto_id AND ong_id = v_ong_id FOR UPDATE;
      UPDATE public.presupuestos_ekklesia
      SET monto_comprometido = GREATEST(0.00, monto_comprometido - v_monto_app),
          monto_ejecutado = monto_ejecutado + v_monto_app
      WHERE id = v_op.presupuesto_id AND ong_id = v_ong_id;
    END IF;

    UPDATE public.gastos_ekklesia
    SET monto_pagado_usd = v_nuevo_pagado,
        estado = CASE WHEN v_nuevo_estado_op = 'pagada' THEN 'pagado' ELSE 'parcialmente_pagado' END,
        asiento_pago_id = v_asiento.id
    WHERE orden_pago_id = v_op.id AND ong_id = v_ong_id;

    v_apps_out := v_apps_out || jsonb_build_object(
      'orden_pago_id', v_op.id,
      'numero_op', v_op.numero_op,
      'monto_aplicado_usd', v_monto_app,
      'estado_op', v_nuevo_estado_op
    );
  END LOOP;

  RETURN jsonb_build_object(
    'pago', to_jsonb(v_pago),
    'asiento_pago', to_jsonb(v_asiento),
    'aplicaciones', v_apps_out,
    'diferencial_cambiario_usd', v_diff
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.emitir_op_solicitud_v2(p_solicitud_id uuid, p_autorizar_sobregiro boolean DEFAULT false, p_justificacion_sobregiro text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_user_id UUID := auth.uid();
  v_ong_id UUID := public.get_user_ong_id();
  v_perfil TEXT;
  v_sol public.solicitudes_gasto_ekklesia%ROWTYPE;
  v_tipo public.tipos_gasto_ekklesia%ROWTYPE;
  v_cuenta_cxp_id UUID;
  v_politica public.politica_firmas_ekklesia%ROWTYPE;
  v_politica_aplica BOOLEAN := FALSE;
  v_presupuesto_id UUID;
  v_en_sobregiro BOOLEAN := FALSE;
  v_just_sobregiro TEXT;
  v_numero_op TEXT;
  v_op public.ordenes_pago_ekklesia%ROWTYPE;
  v_asiento public.asientos_contables%ROWTYPE;
  v_sin_segunda_firma BOOLEAN := FALSE;
  v_firmas_reg INTEGER := 0;
BEGIN
  IF v_ong_id IS NULL AND public.is_super_admin() THEN
    SELECT ong_id INTO v_ong_id FROM public.solicitudes_gasto_ekklesia WHERE id = p_solicitud_id;
  END IF;
  IF v_user_id IS NULL OR v_ong_id IS NULL
     OR NOT (public.is_super_admin() OR public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero'])) THEN
    RAISE EXCEPTION 'Solo el Administrador o Tesorero puede emitir órdenes de pago.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_sol FROM public.solicitudes_gasto_ekklesia
  WHERE id = p_solicitud_id AND ong_id = v_ong_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Solicitud no encontrada.' USING ERRCODE = '23514'; END IF;
  IF v_sol.estado <> 'solicitada' THEN
    RAISE EXCEPTION 'Solo se pueden procesar solicitudes en estado solicitada (actual: %).', v_sol.estado USING ERRCODE = '23514';
  END IF;

  SELECT * INTO v_politica FROM public.politica_firmas_ekklesia WHERE ong_id = v_ong_id;
  IF FOUND AND v_politica.activa = TRUE AND v_sol.monto_usd >= v_politica.monto_minimo_usd THEN
    v_politica_aplica := TRUE;
  END IF;

  IF v_politica_aplica AND v_politica.modo = 'exigir' THEN
    UPDATE public.solicitudes_gasto_ekklesia
    SET estado = 'pendiente_firmas'
    WHERE id = v_sol.id AND ong_id = v_ong_id
    RETURNING * INTO v_sol;

    v_perfil := public._ekklesia_perfil_firmante(v_politica.par_perfiles);
    IF v_perfil IS NOT NULL AND public._ekklesia_perfil_in_par(v_perfil, v_politica.par_perfiles) THEN
      INSERT INTO public.firmas_gasto (ong_id, entidad_tipo, entidad_id, firmante_id, perfil_firmante, orden_firma)
      VALUES (v_ong_id, 'solicitud', v_sol.id, v_user_id, v_perfil, 1);
      v_firmas_reg := 1;
    END IF;

    RETURN jsonb_build_object(
      'solicitud', to_jsonb(v_sol),
      'orden_pago', NULL,
      'requiere_firmas', TRUE,
      'correo_requerido', TRUE,
      'tipo_correo', 'solicitud_firma',
      'firmas_registradas', v_firmas_reg
    );
  END IF;

  SELECT * INTO v_tipo FROM public.tipos_gasto_ekklesia WHERE id = v_sol.tipo_gasto_id AND ong_id = v_ong_id;
  SELECT id INTO v_cuenta_cxp_id FROM public.plan_cuentas_ekklesia WHERE ong_id = v_ong_id AND codigo = '2.1.01' AND activa = TRUE;
  IF v_cuenta_cxp_id IS NULL THEN
    RAISE EXCEPTION 'Cuenta 2.1.01 (Cuentas por Pagar) no encontrada.' USING ERRCODE = '23514';
  END IF;

  SELECT out_presupuesto_id, out_en_sobregiro, out_justificacion
  INTO v_presupuesto_id, v_en_sobregiro, v_just_sobregiro
  FROM public._ekklesia_comprometer_presupuesto_v2(
    v_ong_id, v_sol.partida_id, v_sol.fecha_gasto, v_sol.ministerio_o_fondo,
    v_sol.monto_usd, p_autorizar_sobregiro, p_justificacion_sobregiro
  );

  v_sin_segunda_firma := (v_politica_aplica AND v_politica.modo = 'advertir');
  v_numero_op := public._ekklesia_next_op_numero(v_ong_id, v_sol.fecha_gasto);

  INSERT INTO public.ordenes_pago_ekklesia (
    ong_id, numero_op, fecha_emision, fecha_gasto, descripcion,
    tipo_gasto_id, cuenta_gasto_id, cuenta_cxp_id, partida_id, tercero_id,
    documento_id, solicitud_id, ministerio_o_fondo, moneda_original, monto_original,
    tasa_bcv, monto_usd, estado, sin_segunda_firma, presupuesto_id,
    en_sobregiro, justificacion_sobregiro, emitida_por
  ) VALUES (
    v_ong_id, v_numero_op, CURRENT_DATE, v_sol.fecha_gasto, v_sol.descripcion,
    v_sol.tipo_gasto_id, v_tipo.cuenta_gasto_id, v_cuenta_cxp_id, v_sol.partida_id, v_sol.tercero_id,
    v_sol.documento_id, v_sol.id, v_sol.ministerio_o_fondo, v_sol.moneda_original, v_sol.monto_original,
    v_sol.tasa_bcv, v_sol.monto_usd, 'emitida', v_sin_segunda_firma, v_presupuesto_id,
    v_en_sobregiro, v_just_sobregiro, v_user_id
  ) RETURNING * INTO v_op;

  INSERT INTO public.asientos_contables (
    ong_id, numero_asiento, fecha, descripcion, tipo, origen_tipo, origen_id, estado, creado_por
  ) VALUES (
    v_ong_id, public._ekklesia_next_asiento_numero(v_ong_id), v_sol.fecha_gasto,
    v_numero_op || ' — ' || v_sol.descripcion, 'gasto', 'orden_pago_ekklesia', v_op.id, 'contabilizado', v_user_id
  ) RETURNING * INTO v_asiento;

  INSERT INTO public.asientos_lineas (asiento_id, ong_id, cuenta_id, descripcion, debe, haber) VALUES
    (v_asiento.id, v_ong_id, v_tipo.cuenta_gasto_id, v_sol.descripcion, v_sol.monto_usd, 0.00),
    (v_asiento.id, v_ong_id, v_cuenta_cxp_id, v_sol.descripcion, 0.00, v_sol.monto_usd);

  UPDATE public.ordenes_pago_ekklesia SET asiento_compromiso_id = v_asiento.id WHERE id = v_op.id RETURNING * INTO v_op;

  UPDATE public.solicitudes_gasto_ekklesia
  SET estado = 'aprobada', aprobado_por = v_user_id, aprobado_at = TIMEZONE('utc'::text, NOW()), orden_pago_id = v_op.id
  WHERE id = v_sol.id AND ong_id = v_ong_id RETURNING * INTO v_sol;

  v_perfil := public._ekklesia_perfil_firmante(v_politica.par_perfiles);
  IF v_sin_segunda_firma AND v_perfil IS NOT NULL AND public._ekklesia_perfil_in_par(v_perfil, v_politica.par_perfiles) THEN
    INSERT INTO public.firmas_gasto (ong_id, entidad_tipo, entidad_id, orden_pago_id, firmante_id, perfil_firmante, orden_firma)
    VALUES (v_ong_id, 'orden_pago', v_op.id, v_op.id, v_user_id, v_perfil, 1);
    v_firmas_reg := 1;
  END IF;

  RETURN jsonb_build_object(
    'solicitud', to_jsonb(v_sol),
    'orden_pago', to_jsonb(v_op),
    'asiento_compromiso', to_jsonb(v_asiento),
    'requiere_firmas', v_sin_segunda_firma,
    'correo_requerido', v_sin_segunda_firma,
    'tipo_correo', CASE WHEN v_sin_segunda_firma THEN 'sin_segunda_firma' ELSE NULL END,
    'firmas_registradas', v_firmas_reg
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.firmar_gasto_v2(p_entidad_tipo text, p_entidad_id uuid, p_autorizar_sobregiro boolean DEFAULT false, p_justificacion_sobregiro text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_user_id UUID := auth.uid();
  v_ong_id UUID := public.get_user_ong_id();
  v_perfiles TEXT[] := public._ekklesia_perfiles_usuario();
  v_perfil TEXT;
  v_politica public.politica_firmas_ekklesia%ROWTYPE;
  v_existing_count BIGINT;
  v_next_orden BIGINT;
  v_firma public.firmas_gasto%ROWTYPE;
  v_gasto public.gastos_ekklesia%ROWTYPE;
  v_sol public.solicitudes_gasto_ekklesia%ROWTYPE;
  v_op public.ordenes_pago_ekklesia%ROWTYPE;
  v_tipo public.tipos_gasto_ekklesia%ROWTYPE;
  v_cuenta_cxp_id UUID;
  v_presupuesto_id UUID;
  v_en_sobregiro BOOLEAN := FALSE;
  v_just_sobregiro TEXT;
  v_numero_op TEXT;
  v_asiento public.asientos_contables%ROWTYPE;
BEGIN
  IF p_entidad_tipo NOT IN ('gasto_directo', 'solicitud', 'orden_pago') THEN
    RAISE EXCEPTION 'Tipo de entidad inválido para firma.' USING ERRCODE = '22023';
  END IF;

  IF v_ong_id IS NULL AND public.is_super_admin() THEN
    IF p_entidad_tipo = 'gasto_directo' THEN
      SELECT ong_id INTO v_ong_id FROM public.gastos_ekklesia WHERE id = p_entidad_id;
    ELSIF p_entidad_tipo = 'solicitud' THEN
      SELECT ong_id INTO v_ong_id FROM public.solicitudes_gasto_ekklesia WHERE id = p_entidad_id;
    ELSE
      SELECT ong_id INTO v_ong_id FROM public.ordenes_pago_ekklesia WHERE id = p_entidad_id;
    END IF;
  END IF;

  IF v_user_id IS NULL OR v_ong_id IS NULL OR cardinality(v_perfiles) = 0 THEN
    RAISE EXCEPTION 'No autorizado para firmar documentos de gasto.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_politica FROM public.politica_firmas_ekklesia WHERE ong_id = v_ong_id;
  IF NOT FOUND OR NOT v_politica.activa THEN
    RAISE EXCEPTION 'La política de doble firma no está activa para esta iglesia.' USING ERRCODE = '23514';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM unnest(v_perfiles) AS p(perfil)
    WHERE public._ekklesia_perfil_in_par(p.perfil, v_politica.par_perfiles)
  ) THEN
    RAISE EXCEPTION 'Su perfil (%) no pertenece al par de firmantes configurado (%).',
      array_to_string(v_perfiles, ', '), v_politica.par_perfiles USING ERRCODE = '42501';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.firmas_gasto
    WHERE ong_id = v_ong_id AND entidad_tipo = p_entidad_tipo AND entidad_id = p_entidad_id AND firmante_id = v_user_id
  ) THEN
    RAISE EXCEPTION 'El mismo usuario no puede firmar dos veces el mismo gasto.' USING ERRCODE = '23514';
  END IF;

  -- With several roles, the Usuario signs with the first perfil of the pair
  -- that nobody has signed yet (see _ekklesia_perfil_firmante).
  v_perfil := public._ekklesia_perfil_firmante(
    v_politica.par_perfiles,
    ARRAY(
      SELECT perfil_firmante FROM public.firmas_gasto
      WHERE ong_id = v_ong_id AND entidad_tipo = p_entidad_tipo AND entidad_id = p_entidad_id
    )
  );
  IF v_perfil IS NULL THEN
    RAISE EXCEPTION 'Ya existe una firma registrada para el perfil %.',
      array_to_string(ARRAY(
        SELECT p.perfil FROM unnest(v_perfiles) AS p(perfil)
        WHERE public._ekklesia_perfil_in_par(p.perfil, v_politica.par_perfiles)
      ), ', ') USING ERRCODE = '23514';
  END IF;

  SELECT COUNT(*) INTO v_existing_count
  FROM public.firmas_gasto
  WHERE ong_id = v_ong_id AND entidad_tipo = p_entidad_tipo AND entidad_id = p_entidad_id;

  IF v_existing_count >= 2 THEN
    RAISE EXCEPTION 'Las dos firmas requeridas ya están completas.' USING ERRCODE = '23514';
  END IF;

  v_next_orden := v_existing_count + 1;

  IF p_entidad_tipo = 'orden_pago' THEN
    SELECT * INTO v_op FROM public.ordenes_pago_ekklesia WHERE id = p_entidad_id AND ong_id = v_ong_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Orden de pago no encontrada.' USING ERRCODE = '23514'; END IF;
    IF v_op.estado = 'anulada' THEN RAISE EXCEPTION 'No se puede firmar una OP anulada.' USING ERRCODE = '23514'; END IF;

    INSERT INTO public.firmas_gasto (ong_id, entidad_tipo, entidad_id, orden_pago_id, firmante_id, perfil_firmante, orden_firma)
    VALUES (v_ong_id, 'orden_pago', v_op.id, v_op.id, v_user_id, v_perfil, v_next_orden)
    RETURNING * INTO v_firma;

    IF v_next_orden = 2 THEN
      UPDATE public.ordenes_pago_ekklesia SET sin_segunda_firma = FALSE WHERE id = v_op.id RETURNING * INTO v_op;
    END IF;

    RETURN jsonb_build_object('firma', to_jsonb(v_firma), 'firmas_completas', (v_next_orden = 2), 'orden_pago', to_jsonb(v_op));
  END IF;

  IF p_entidad_tipo = 'gasto_directo' THEN
    SELECT * INTO v_gasto FROM public.gastos_ekklesia WHERE id = p_entidad_id AND ong_id = v_ong_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Gasto directo no encontrado.' USING ERRCODE = '23514'; END IF;
    IF v_gasto.estado <> 'pendiente_firmas' THEN
      RAISE EXCEPTION 'El gasto no se encuentra en estado pendiente_firmas.' USING ERRCODE = '23514';
    END IF;

    INSERT INTO public.firmas_gasto (ong_id, entidad_tipo, entidad_id, firmante_id, perfil_firmante, orden_firma)
    VALUES (v_ong_id, 'gasto_directo', v_gasto.id, v_user_id, v_perfil, v_next_orden)
    RETURNING * INTO v_firma;

    IF v_next_orden = 2 THEN
      SELECT * INTO v_tipo FROM public.tipos_gasto_ekklesia WHERE id = v_gasto.tipo_gasto_id AND ong_id = v_ong_id;
      SELECT id INTO v_cuenta_cxp_id FROM public.plan_cuentas_ekklesia WHERE ong_id = v_ong_id AND codigo = '2.1.01' AND activa = TRUE;

      SELECT out_presupuesto_id, out_en_sobregiro, out_justificacion
      INTO v_presupuesto_id, v_en_sobregiro, v_just_sobregiro
      FROM public._ekklesia_comprometer_presupuesto_v2(
        v_ong_id, v_gasto.partida_id, v_gasto.fecha_gasto, v_gasto.ministerio_o_fondo,
        v_gasto.monto_usd, p_autorizar_sobregiro, p_justificacion_sobregiro
      );

      v_numero_op := public._ekklesia_next_op_numero(v_ong_id, v_gasto.fecha_gasto);

      INSERT INTO public.ordenes_pago_ekklesia (
        ong_id, numero_op, fecha_emision, fecha_gasto, descripcion,
        tipo_gasto_id, cuenta_gasto_id, cuenta_cxp_id, partida_id, tercero_id,
        documento_id, gasto_id, ministerio_o_fondo, moneda_original, monto_original,
        tasa_bcv, monto_usd, estado, sin_segunda_firma, presupuesto_id,
        en_sobregiro, justificacion_sobregiro, emitida_por
      ) VALUES (
        v_ong_id, v_numero_op, CURRENT_DATE, v_gasto.fecha_gasto, v_gasto.descripcion,
        v_gasto.tipo_gasto_id, v_gasto.cuenta_gasto_id, v_cuenta_cxp_id, v_gasto.partida_id, v_gasto.tercero_id,
        v_gasto.documento_id, v_gasto.id, v_gasto.ministerio_o_fondo, v_gasto.moneda_original, v_gasto.monto_original,
        v_gasto.tasa_bcv, v_gasto.monto_usd, 'emitida', FALSE, v_presupuesto_id,
        v_en_sobregiro, v_just_sobregiro, v_user_id
      ) RETURNING * INTO v_op;

      INSERT INTO public.asientos_contables (
        ong_id, numero_asiento, fecha, descripcion, tipo, origen_tipo, origen_id, estado, creado_por
      ) VALUES (
        v_ong_id, public._ekklesia_next_asiento_numero(v_ong_id), v_gasto.fecha_gasto,
        v_numero_op || ' — ' || v_gasto.descripcion, 'gasto', 'orden_pago_ekklesia', v_op.id, 'contabilizado', v_user_id
      ) RETURNING * INTO v_asiento;

      INSERT INTO public.asientos_lineas (asiento_id, ong_id, cuenta_id, descripcion, debe, haber) VALUES
        (v_asiento.id, v_ong_id, v_gasto.cuenta_gasto_id, v_gasto.descripcion, v_gasto.monto_usd, 0.00),
        (v_asiento.id, v_ong_id, v_cuenta_cxp_id, v_gasto.descripcion, 0.00, v_gasto.monto_usd);

      UPDATE public.ordenes_pago_ekklesia SET asiento_compromiso_id = v_asiento.id WHERE id = v_op.id RETURNING * INTO v_op;

      UPDATE public.gastos_ekklesia
      SET estado = 'pendiente_pago', orden_pago_id = v_op.id, asiento_gasto_id = v_asiento.id,
          presupuesto_id = v_presupuesto_id, en_sobregiro = v_en_sobregiro, justificacion_sobregiro = v_just_sobregiro,
          aprobado_por = v_user_id, aprobado_at = TIMEZONE('utc'::text, NOW())
      WHERE id = v_gasto.id;

      RETURN jsonb_build_object('firma', to_jsonb(v_firma), 'firmas_completas', TRUE, 'orden_pago', to_jsonb(v_op));
    END IF;

    RETURN jsonb_build_object('firma', to_jsonb(v_firma), 'firmas_completas', FALSE, 'orden_pago', NULL);
  END IF;

  -- solicitud
  SELECT * INTO v_sol FROM public.solicitudes_gasto_ekklesia WHERE id = p_entidad_id AND ong_id = v_ong_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Solicitud no encontrada.' USING ERRCODE = '23514'; END IF;
  IF v_sol.estado <> 'pendiente_firmas' THEN
    RAISE EXCEPTION 'La solicitud no se encuentra en estado pendiente_firmas.' USING ERRCODE = '23514';
  END IF;

  INSERT INTO public.firmas_gasto (ong_id, entidad_tipo, entidad_id, firmante_id, perfil_firmante, orden_firma)
  VALUES (v_ong_id, 'solicitud', v_sol.id, v_user_id, v_perfil, v_next_orden)
  RETURNING * INTO v_firma;

  IF v_next_orden = 2 THEN
    SELECT * INTO v_tipo FROM public.tipos_gasto_ekklesia WHERE id = v_sol.tipo_gasto_id AND ong_id = v_ong_id;
    SELECT id INTO v_cuenta_cxp_id FROM public.plan_cuentas_ekklesia WHERE ong_id = v_ong_id AND codigo = '2.1.01' AND activa = TRUE;

    SELECT out_presupuesto_id, out_en_sobregiro, out_justificacion
    INTO v_presupuesto_id, v_en_sobregiro, v_just_sobregiro
    FROM public._ekklesia_comprometer_presupuesto_v2(
      v_ong_id, v_sol.partida_id, v_sol.fecha_gasto, v_sol.ministerio_o_fondo,
      v_sol.monto_usd, p_autorizar_sobregiro, p_justificacion_sobregiro
    );

    v_numero_op := public._ekklesia_next_op_numero(v_ong_id, v_sol.fecha_gasto);

    INSERT INTO public.ordenes_pago_ekklesia (
      ong_id, numero_op, fecha_emision, fecha_gasto, descripcion,
      tipo_gasto_id, cuenta_gasto_id, cuenta_cxp_id, partida_id, tercero_id,
      documento_id, solicitud_id, ministerio_o_fondo, moneda_original, monto_original,
      tasa_bcv, monto_usd, estado, sin_segunda_firma, presupuesto_id,
      en_sobregiro, justificacion_sobregiro, emitida_por
    ) VALUES (
      v_ong_id, v_numero_op, CURRENT_DATE, v_sol.fecha_gasto, v_sol.descripcion,
      v_sol.tipo_gasto_id, v_tipo.cuenta_gasto_id, v_cuenta_cxp_id, v_sol.partida_id, v_sol.tercero_id,
      v_sol.documento_id, v_sol.id, v_sol.ministerio_o_fondo, v_sol.moneda_original, v_sol.monto_original,
      v_sol.tasa_bcv, v_sol.monto_usd, 'emitida', FALSE, v_presupuesto_id,
      v_en_sobregiro, v_just_sobregiro, v_user_id
    ) RETURNING * INTO v_op;

    INSERT INTO public.asientos_contables (
      ong_id, numero_asiento, fecha, descripcion, tipo, origen_tipo, origen_id, estado, creado_por
    ) VALUES (
      v_ong_id, public._ekklesia_next_asiento_numero(v_ong_id), v_sol.fecha_gasto,
      v_numero_op || ' — ' || v_sol.descripcion, 'gasto', 'orden_pago_ekklesia', v_op.id, 'contabilizado', v_user_id
    ) RETURNING * INTO v_asiento;

    INSERT INTO public.asientos_lineas (asiento_id, ong_id, cuenta_id, descripcion, debe, haber) VALUES
      (v_asiento.id, v_ong_id, v_tipo.cuenta_gasto_id, v_sol.descripcion, v_sol.monto_usd, 0.00),
      (v_asiento.id, v_ong_id, v_cuenta_cxp_id, v_sol.descripcion, 0.00, v_sol.monto_usd);

    UPDATE public.ordenes_pago_ekklesia SET asiento_compromiso_id = v_asiento.id WHERE id = v_op.id RETURNING * INTO v_op;

    UPDATE public.solicitudes_gasto_ekklesia
    SET estado = 'aprobada', aprobado_por = v_user_id, aprobado_at = TIMEZONE('utc'::text, NOW()), orden_pago_id = v_op.id
    WHERE id = v_sol.id;

    RETURN jsonb_build_object('firma', to_jsonb(v_firma), 'firmas_completas', TRUE, 'orden_pago', to_jsonb(v_op));
  END IF;

  RETURN jsonb_build_object('firma', to_jsonb(v_firma), 'firmas_completas', FALSE, 'orden_pago', NULL);
END;
$function$;

CREATE OR REPLACE FUNCTION public.pagar_gasto_ekklesia(p_gasto_id uuid, p_cuenta_banco_id uuid, p_fecha_pago date, p_tasa_bcv_pago numeric DEFAULT NULL::numeric, p_referencia_pago text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_user_id UUID := auth.uid();
  v_ong_id UUID := public.get_user_ong_id();
  v_gasto public.gastos_ekklesia%ROWTYPE;
  v_cuenta_banco public.plan_cuentas_ekklesia%ROWTYPE;
  v_tasa_pago NUMERIC(14, 4);
  v_monto_usd_pago NUMERIC(15, 2);
  v_diff NUMERIC(15, 2);
  v_cuenta_fx_id UUID;
  v_asiento_pago public.asientos_contables%ROWTYPE;
BEGIN
  IF v_ong_id IS NULL AND public.is_super_admin() THEN
    SELECT ong_id INTO v_ong_id FROM public.gastos_ekklesia WHERE id = p_gasto_id;
  END IF;
  IF v_user_id IS NULL OR v_ong_id IS NULL
     OR NOT (public.is_super_admin() OR public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero'])) THEN
    RAISE EXCEPTION 'Solo el Tesorero o Administrador de Iglesia puede registrar pagos de cuentas por pagar.' USING ERRCODE = '42501';
  END IF;
  IF p_fecha_pago IS NULL THEN RAISE EXCEPTION 'La fecha de pago es obligatoria.' USING ERRCODE = '22023'; END IF;
  SELECT * INTO v_gasto FROM public.gastos_ekklesia WHERE id = p_gasto_id AND ong_id = v_ong_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Gasto no encontrado.' USING ERRCODE = '23514'; END IF;
  IF v_gasto.modalidad_pago <> 'por_pagar' OR v_gasto.estado <> 'pendiente_pago' THEN
    RAISE EXCEPTION 'El gasto debe ser por pagar y encontrarse en estado pendiente_pago.' USING ERRCODE = '23514';
  END IF;
  SELECT * INTO v_cuenta_banco FROM public.plan_cuentas_ekklesia WHERE id = p_cuenta_banco_id AND ong_id = v_ong_id AND activa = TRUE;
  IF NOT FOUND OR NOT v_cuenta_banco.es_imputable OR v_cuenta_banco.tipo <> 'activo' OR v_cuenta_banco.codigo NOT LIKE '1.1.%' THEN
    RAISE EXCEPTION 'La cuenta de pago debe ser una cuenta imputable activa de Caja/Banco (1.1.x).' USING ERRCODE = '23514';
  END IF;
  IF v_gasto.moneda_original = 'VES' THEN
    v_tasa_pago := COALESCE(p_tasa_bcv_pago, v_gasto.tasa_bcv);
    IF v_tasa_pago IS NULL OR v_tasa_pago <= 0 THEN
      RAISE EXCEPTION 'Debe indicar una tasa BCV de pago válida (> 0) para cuentas por pagar en VES.' USING ERRCODE = '22023';
    END IF;
    v_monto_usd_pago := ROUND((v_gasto.monto_original / v_tasa_pago)::NUMERIC, 2);
  ELSE
    v_monto_usd_pago := v_gasto.monto_usd;
  END IF;
  IF v_monto_usd_pago <= 0 THEN RAISE EXCEPTION 'El monto equivalente de pago en USD debe ser mayor a cero.' USING ERRCODE = '22023'; END IF;

  v_diff := v_monto_usd_pago - v_gasto.monto_usd;

  INSERT INTO public.asientos_contables (ong_id, numero_asiento, fecha, descripcion, tipo, origen_tipo, origen_id, estado, creado_por)
  VALUES (v_ong_id, public._ekklesia_next_asiento_numero(v_ong_id), p_fecha_pago, 'Pago CxP ' || COALESCE(v_gasto.codigo, '') || ' — ' || v_gasto.descripcion, 'pago_cxp', 'gasto_ekklesia', v_gasto.id, 'contabilizado', v_user_id)
  RETURNING * INTO v_asiento_pago;

  IF v_diff = 0 THEN
    INSERT INTO public.asientos_lineas (asiento_id, ong_id, cuenta_id, descripcion, debe, haber) VALUES
      (v_asiento_pago.id, v_ong_id, v_gasto.cuenta_contrapartida_id, 'Cancelación CxP: ' || v_gasto.descripcion, v_gasto.monto_usd, 0.00),
      (v_asiento_pago.id, v_ong_id, p_cuenta_banco_id, 'Desembolso: ' || v_gasto.descripcion, 0.00, v_monto_usd_pago);
  ELSIF v_diff < 0 THEN
    SELECT id INTO v_cuenta_fx_id FROM public.plan_cuentas_ekklesia WHERE ong_id = v_ong_id AND codigo = '4.1.07' AND activa = TRUE;
    IF v_cuenta_fx_id IS NULL THEN RAISE EXCEPTION 'Cuenta 4.1.07 (Ganancia por Diferencial Cambiario) no encontrada en el plan de cuentas.' USING ERRCODE = '23514'; END IF;
    INSERT INTO public.asientos_lineas (asiento_id, ong_id, cuenta_id, descripcion, debe, haber) VALUES
      (v_asiento_pago.id, v_ong_id, v_gasto.cuenta_contrapartida_id, 'Cancelación CxP: ' || v_gasto.descripcion, v_gasto.monto_usd, 0.00),
      (v_asiento_pago.id, v_ong_id, p_cuenta_banco_id, 'Desembolso: ' || v_gasto.descripcion, 0.00, v_monto_usd_pago),
      (v_asiento_pago.id, v_ong_id, v_cuenta_fx_id, 'Ganancia por diferencial cambiario', 0.00, ABS(v_diff));
  ELSE
    SELECT id INTO v_cuenta_fx_id FROM public.plan_cuentas_ekklesia WHERE ong_id = v_ong_id AND codigo = '5.5.05' AND activa = TRUE;
    IF v_cuenta_fx_id IS NULL THEN RAISE EXCEPTION 'Cuenta 5.5.05 (Pérdida por Diferencial Cambiario) no encontrada en el plan de cuentas.' USING ERRCODE = '23514'; END IF;
    INSERT INTO public.asientos_lineas (asiento_id, ong_id, cuenta_id, descripcion, debe, haber) VALUES
      (v_asiento_pago.id, v_ong_id, v_gasto.cuenta_contrapartida_id, 'Cancelación CxP: ' || v_gasto.descripcion, v_gasto.monto_usd, 0.00),
      (v_asiento_pago.id, v_ong_id, v_cuenta_fx_id, 'Pérdida por diferencial cambiario', v_diff, 0.00),
      (v_asiento_pago.id, v_ong_id, p_cuenta_banco_id, 'Desembolso: ' || v_gasto.descripcion, 0.00, v_monto_usd_pago);
  END IF;

  UPDATE public.gastos_ekklesia
  SET estado = 'pagado', asiento_pago_id = v_asiento_pago.id,
      referencia_pago = COALESCE(NULLIF(BTRIM(COALESCE(p_referencia_pago, '')), ''), referencia_pago)
  WHERE id = v_gasto.id AND ong_id = v_ong_id RETURNING * INTO v_gasto;

  RETURN jsonb_build_object('gasto', to_jsonb(v_gasto), 'asiento_pago', to_jsonb(v_asiento_pago), 'monto_usd_pago', v_monto_usd_pago, 'diferencial_cambiario_usd', v_diff);
END;
$function$;

CREATE OR REPLACE FUNCTION public.rechazar_gasto_ekklesia(p_gasto_id uuid, p_motivo text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_user_id UUID := auth.uid();
  v_ong_id UUID := public.get_user_ong_id();
  v_gasto public.gastos_ekklesia%ROWTYPE;
BEGIN
  IF v_ong_id IS NULL AND public.is_super_admin() THEN
    SELECT ong_id INTO v_ong_id FROM public.gastos_ekklesia WHERE id = p_gasto_id;
  END IF;
  IF v_user_id IS NULL OR v_ong_id IS NULL
     OR NOT (public.is_super_admin() OR public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero'])) THEN
    RAISE EXCEPTION 'Solo el Tesorero o Administrador de Iglesia puede rechazar gastos.' USING ERRCODE = '42501';
  END IF;
  IF NULLIF(BTRIM(COALESCE(p_motivo, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Debe indicar un motivo de rechazo.' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_gasto FROM public.gastos_ekklesia WHERE id = p_gasto_id AND ong_id = v_ong_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Gasto no encontrado.' USING ERRCODE = '23514'; END IF;
  IF v_gasto.estado <> 'pendiente_aprobacion' THEN
    RAISE EXCEPTION 'Solo se pueden rechazar gastos en estado pendiente_aprobacion.' USING ERRCODE = '23514';
  END IF;
  UPDATE public.gastos_ekklesia
  SET estado = 'rechazado', motivo_rechazo = BTRIM(p_motivo), aprobado_por = v_user_id, aprobado_at = TIMEZONE('utc'::text, NOW())
  WHERE id = v_gasto.id AND ong_id = v_ong_id RETURNING * INTO v_gasto;
  RETURN jsonb_build_object('gasto', to_jsonb(v_gasto));
END;
$function$;

CREATE OR REPLACE FUNCTION public.rechazar_solicitud_v2(p_solicitud_id uuid, p_motivo text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_user_id UUID := auth.uid();
  v_ong_id UUID := public.get_user_ong_id();
  v_sol public.solicitudes_gasto_ekklesia%ROWTYPE;
BEGIN
  IF v_ong_id IS NULL AND public.is_super_admin() THEN
    SELECT ong_id INTO v_ong_id FROM public.solicitudes_gasto_ekklesia WHERE id = p_solicitud_id;
  END IF;
  IF v_user_id IS NULL OR v_ong_id IS NULL
     OR NOT (public.is_super_admin() OR public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero'])) THEN
    RAISE EXCEPTION 'Solo el Administrador o Tesorero puede rechazar solicitudes.' USING ERRCODE = '42501';
  END IF;
  IF NULLIF(BTRIM(COALESCE(p_motivo, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Debe indicar un motivo de rechazo.' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_sol FROM public.solicitudes_gasto_ekklesia WHERE id = p_solicitud_id AND ong_id = v_ong_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Solicitud no encontrada.' USING ERRCODE = '23514'; END IF;
  IF v_sol.estado NOT IN ('solicitada', 'pendiente_firmas') THEN
    RAISE EXCEPTION 'No se puede rechazar una solicitud en estado %.', v_sol.estado USING ERRCODE = '23514';
  END IF;
  UPDATE public.solicitudes_gasto_ekklesia
  SET estado = 'rechazada', motivo_rechazo = BTRIM(p_motivo), aprobado_por = v_user_id, aprobado_at = TIMEZONE('utc'::text, NOW())
  WHERE id = v_sol.id AND ong_id = v_ong_id RETURNING * INTO v_sol;
  RETURN jsonb_build_object('solicitud', to_jsonb(v_sol));
END;
$function$;

CREATE OR REPLACE FUNCTION public.registrar_gasto_directo_v2(p_fecha_gasto date, p_descripcion text, p_tipo_gasto_id uuid, p_tercero_id uuid, p_moneda_original text, p_monto_original numeric, p_doc_tipo text, p_doc_numero text, p_doc_fecha date, p_doc_archivo_url text, p_partida_id uuid DEFAULT NULL::uuid, p_tasa_bcv numeric DEFAULT NULL::numeric, p_ministerio_o_fondo text DEFAULT ''::text, p_pagar_ahora boolean DEFAULT false, p_cuenta_pago_id uuid DEFAULT NULL::uuid, p_referencia_bancaria text DEFAULT NULL::text, p_comprobante_caja text DEFAULT NULL::text, p_tasa_bcv_pago numeric DEFAULT NULL::numeric, p_fecha_pago date DEFAULT NULL::date, p_autorizar_sobregiro boolean DEFAULT false, p_justificacion_sobregiro text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_user_id UUID := auth.uid();
  v_ong_id UUID := public.get_user_ong_id();
  v_perfil TEXT;
  v_tipo public.tipos_gasto_ekklesia%ROWTYPE;
  v_tercero public.terceros_ekklesia%ROWTYPE;
  v_partida_id UUID;
  v_partida public.partidas_ekklesia%ROWTYPE;
  v_cuenta_cxp_id UUID;
  v_cuenta_pago public.cuentas_pago_ekklesia%ROWTYPE;
  v_monto_usd NUMERIC(15, 2);
  v_doc public.documentos_gasto%ROWTYPE;
  v_gasto_id UUID := gen_random_uuid();
  v_gasto public.gastos_ekklesia%ROWTYPE;
  v_codigo_gasto TEXT;
  v_politica public.politica_firmas_ekklesia%ROWTYPE;
  v_politica_aplica BOOLEAN := FALSE;
  v_presupuesto_id UUID;
  v_en_sobregiro BOOLEAN := FALSE;
  v_just_sobregiro TEXT;
  v_numero_op TEXT;
  v_op public.ordenes_pago_ekklesia%ROWTYPE;
  v_asiento public.asientos_contables%ROWTYPE;
  v_pago_res JSONB := NULL;
  v_sin_segunda_firma BOOLEAN := FALSE;
  v_firmas_reg INTEGER := 0;
BEGIN
  IF v_ong_id IS NULL AND public.is_super_admin() THEN
    SELECT ong_id INTO v_ong_id FROM public.tipos_gasto_ekklesia WHERE id = p_tipo_gasto_id;
  END IF;

  IF v_user_id IS NULL OR v_ong_id IS NULL
     OR NOT (public.is_super_admin() OR public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero'])) THEN
    RAISE EXCEPTION 'Solo el Administrador o Tesorero puede registrar gastos directos.' USING ERRCODE = '42501';
  END IF;

  IF p_fecha_gasto IS NULL OR NULLIF(BTRIM(COALESCE(p_descripcion, '')), '') IS NULL THEN
    RAISE EXCEPTION 'La fecha y descripción del gasto son obligatorias.' USING ERRCODE = '22023';
  END IF;
  IF p_doc_tipo NOT IN ('factura', 'recibo', 'nota_entrega')
     OR NULLIF(BTRIM(COALESCE(p_doc_numero, '')), '') IS NULL
     OR p_doc_fecha IS NULL
     OR NULLIF(BTRIM(COALESCE(p_doc_archivo_url, '')), '') IS NULL THEN
    RAISE EXCEPTION 'El documento soporte (tipo, número, fecha y archivo) es obligatorio.' USING ERRCODE = '22023';
  END IF;
  IF p_moneda_original NOT IN ('USD', 'VES') OR p_monto_original IS NULL OR p_monto_original <= 0 THEN
    RAISE EXCEPTION 'Moneda o monto inválidos.' USING ERRCODE = '22023';
  END IF;

  IF p_moneda_original = 'VES' THEN
    IF p_tasa_bcv IS NULL OR p_tasa_bcv <= 0 THEN
      RAISE EXCEPTION 'Debe indicar una tasa BCV válida (> 0) para montos en VES.' USING ERRCODE = '22023';
    END IF;
    v_monto_usd := ROUND((p_monto_original / p_tasa_bcv)::NUMERIC, 2);
  ELSE
    v_monto_usd := ROUND(p_monto_original::NUMERIC, 2);
  END IF;
  IF v_monto_usd <= 0 THEN
    RAISE EXCEPTION 'El monto equivalente en USD debe ser mayor a cero.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_tipo FROM public.tipos_gasto_ekklesia
  WHERE id = p_tipo_gasto_id AND ong_id = v_ong_id AND activo = TRUE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Tipo de gasto inválido o inactivo.' USING ERRCODE = '23514'; END IF;

  v_partida_id := COALESCE(p_partida_id, v_tipo.partida_default_id);
  SELECT * INTO v_partida FROM public.partidas_ekklesia
  WHERE id = v_partida_id AND ong_id = v_ong_id AND activa = TRUE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Partida presupuestaria inválida o inactiva.' USING ERRCODE = '23514'; END IF;

  SELECT * INTO v_tercero FROM public.terceros_ekklesia
  WHERE id = p_tercero_id AND ong_id = v_ong_id AND activo = TRUE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Proveedor o beneficiario inválido o inactivo.' USING ERRCODE = '23514'; END IF;

  SELECT id INTO v_cuenta_cxp_id FROM public.plan_cuentas_ekklesia
  WHERE ong_id = v_ong_id AND codigo = '2.1.01' AND activa = TRUE;
  IF v_cuenta_cxp_id IS NULL THEN
    RAISE EXCEPTION 'Cuenta 2.1.01 (Cuentas por Pagar) no encontrada.' USING ERRCODE = '23514';
  END IF;

  IF COALESCE(p_pagar_ahora, FALSE) THEN
    IF p_cuenta_pago_id IS NULL THEN
      RAISE EXCEPTION 'Debe seleccionar una cuenta de pago cuando paga en el mismo acto.' USING ERRCODE = '22023';
    END IF;
    SELECT * INTO v_cuenta_pago FROM public.cuentas_pago_ekklesia
    WHERE id = p_cuenta_pago_id AND ong_id = v_ong_id AND activa = TRUE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Cuenta de pago inválida o inactiva.' USING ERRCODE = '23514';
    END IF;
    IF v_cuenta_pago.tipo = 'banco' AND NULLIF(BTRIM(COALESCE(p_referencia_bancaria, '')), '') IS NULL THEN
      RAISE EXCEPTION 'La referencia bancaria es obligatoria para pagos por banco.' USING ERRCODE = '22023';
    END IF;
    IF v_cuenta_pago.tipo = 'caja' AND NULLIF(BTRIM(COALESCE(p_comprobante_caja, '')), '') IS NULL THEN
      RAISE EXCEPTION 'El comprobante de caja es obligatorio para pagos desde caja.' USING ERRCODE = '22023';
    END IF;
  END IF;

  -- Create mandatory supporting document
  INSERT INTO public.documentos_gasto (ong_id, tipo, numero, fecha, archivo_url, subido_por)
  VALUES (v_ong_id, p_doc_tipo, BTRIM(p_doc_numero), p_doc_fecha, BTRIM(p_doc_archivo_url), v_user_id)
  RETURNING * INTO v_doc;

  v_codigo_gasto := public._ekklesia_next_gasto_codigo(v_ong_id, p_fecha_gasto);

  -- Evaluate signature policy
  SELECT * INTO v_politica FROM public.politica_firmas_ekklesia WHERE ong_id = v_ong_id;
  IF FOUND AND v_politica.activa = TRUE AND v_monto_usd >= v_politica.monto_minimo_usd THEN
    v_politica_aplica := TRUE;
  END IF;

  -- CASE A: Policy EXIGIR -> block OP, budget commitment, accounting & immediate payment
  IF v_politica_aplica AND v_politica.modo = 'exigir' THEN
    INSERT INTO public.gastos_ekklesia (
      id, ong_id, codigo, fecha_gasto, descripcion, proveedor, ministerio_o_fondo,
      cuenta_gasto_id, cuenta_contrapartida_id, modalidad_pago,
      moneda_original, monto_original, tasa_bcv, monto_usd,
      comprobante_url, estado, registrado_por,
      tipo_gasto_id, partida_id, tercero_id, documento_id
    ) VALUES (
      v_gasto_id, v_ong_id, v_codigo_gasto, p_fecha_gasto, BTRIM(p_descripcion), v_tercero.nombre,
      COALESCE(BTRIM(p_ministerio_o_fondo), ''), v_tipo.cuenta_gasto_id, v_cuenta_cxp_id, NULL,
      p_moneda_original, p_monto_original, p_tasa_bcv, v_monto_usd,
      v_doc.archivo_url, 'pendiente_firmas', v_user_id,
      v_tipo.id, v_partida.id, v_tercero.id, v_doc.id
    ) RETURNING * INTO v_gasto;

    v_perfil := public._ekklesia_perfil_firmante(v_politica.par_perfiles);
    IF v_perfil IS NOT NULL AND public._ekklesia_perfil_in_par(v_perfil, v_politica.par_perfiles) THEN
      INSERT INTO public.firmas_gasto (ong_id, entidad_tipo, entidad_id, firmante_id, perfil_firmante, orden_firma)
      VALUES (v_ong_id, 'gasto_directo', v_gasto.id, v_user_id, v_perfil, 1);
      v_firmas_reg := 1;
    END IF;

    RETURN jsonb_build_object(
      'gasto', to_jsonb(v_gasto),
      'documento', to_jsonb(v_doc),
      'orden_pago', NULL,
      'pago', NULL,
      'requiere_firmas', TRUE,
      'correo_requerido', TRUE,
      'tipo_correo', 'solicitud_firma',
      'firmas_registradas', v_firmas_reg
    );
  END IF;

  -- CASE B: No policy or modo = 'advertir' -> emit OP, compromise budget, create Debe 5.x / Haber 2.1.01
  SELECT out_presupuesto_id, out_en_sobregiro, out_justificacion
  INTO v_presupuesto_id, v_en_sobregiro, v_just_sobregiro
  FROM public._ekklesia_comprometer_presupuesto_v2(
    v_ong_id, v_partida.id, p_fecha_gasto, p_ministerio_o_fondo,
    v_monto_usd, p_autorizar_sobregiro, p_justificacion_sobregiro
  );

  v_sin_segunda_firma := (v_politica_aplica AND v_politica.modo = 'advertir');
  v_numero_op := public._ekklesia_next_op_numero(v_ong_id, p_fecha_gasto);

  INSERT INTO public.gastos_ekklesia (
    id, ong_id, codigo, fecha_gasto, descripcion, proveedor, ministerio_o_fondo,
    cuenta_gasto_id, cuenta_contrapartida_id, modalidad_pago,
    moneda_original, monto_original, tasa_bcv, monto_usd,
    comprobante_url, estado, en_sobregiro, justificacion_sobregiro,
    presupuesto_id, registrado_por, aprobado_por, aprobado_at,
    tipo_gasto_id, partida_id, tercero_id, documento_id
  ) VALUES (
    v_gasto_id, v_ong_id, v_codigo_gasto, p_fecha_gasto, BTRIM(p_descripcion), v_tercero.nombre,
    COALESCE(BTRIM(p_ministerio_o_fondo), ''), v_tipo.cuenta_gasto_id, v_cuenta_cxp_id, NULL,
    p_moneda_original, p_monto_original, p_tasa_bcv, v_monto_usd,
    v_doc.archivo_url, 'pendiente_pago', v_en_sobregiro, v_just_sobregiro,
    v_presupuesto_id, v_user_id, v_user_id, TIMEZONE('utc'::text, NOW()),
    v_tipo.id, v_partida.id, v_tercero.id, v_doc.id
  ) RETURNING * INTO v_gasto;

  INSERT INTO public.ordenes_pago_ekklesia (
    ong_id, numero_op, fecha_emision, fecha_gasto, descripcion,
    tipo_gasto_id, cuenta_gasto_id, cuenta_cxp_id, partida_id, tercero_id,
    documento_id, gasto_id, ministerio_o_fondo, moneda_original, monto_original,
    tasa_bcv, monto_usd, estado, sin_segunda_firma, presupuesto_id,
    en_sobregiro, justificacion_sobregiro, emitida_por
  ) VALUES (
    v_ong_id, v_numero_op, p_fecha_gasto, p_fecha_gasto, BTRIM(p_descripcion),
    v_tipo.id, v_tipo.cuenta_gasto_id, v_cuenta_cxp_id, v_partida.id, v_tercero.id,
    v_doc.id, v_gasto.id, COALESCE(BTRIM(p_ministerio_o_fondo), ''), p_moneda_original, p_monto_original,
    p_tasa_bcv, v_monto_usd, 'emitida', v_sin_segunda_firma, v_presupuesto_id,
    v_en_sobregiro, v_just_sobregiro, v_user_id
  ) RETURNING * INTO v_op;

  INSERT INTO public.asientos_contables (
    ong_id, numero_asiento, fecha, descripcion, tipo, origen_tipo, origen_id, estado, creado_por
  ) VALUES (
    v_ong_id, public._ekklesia_next_asiento_numero(v_ong_id), p_fecha_gasto,
    v_numero_op || ' — ' || BTRIM(p_descripcion), 'gasto', 'orden_pago_ekklesia', v_op.id, 'contabilizado', v_user_id
  ) RETURNING * INTO v_asiento;

  INSERT INTO public.asientos_lineas (asiento_id, ong_id, cuenta_id, descripcion, debe, haber) VALUES
    (v_asiento.id, v_ong_id, v_tipo.cuenta_gasto_id, BTRIM(p_descripcion), v_monto_usd, 0.00),
    (v_asiento.id, v_ong_id, v_cuenta_cxp_id, BTRIM(p_descripcion), 0.00, v_monto_usd);

  UPDATE public.ordenes_pago_ekklesia
  SET asiento_compromiso_id = v_asiento.id
  WHERE id = v_op.id AND ong_id = v_ong_id
  RETURNING * INTO v_op;

  UPDATE public.gastos_ekklesia
  SET orden_pago_id = v_op.id, asiento_gasto_id = v_asiento.id
  WHERE id = v_gasto.id AND ong_id = v_ong_id
  RETURNING * INTO v_gasto;

  v_perfil := public._ekklesia_perfil_firmante(v_politica.par_perfiles);
  IF v_sin_segunda_firma AND v_perfil IS NOT NULL AND public._ekklesia_perfil_in_par(v_perfil, v_politica.par_perfiles) THEN
    INSERT INTO public.firmas_gasto (ong_id, entidad_tipo, entidad_id, orden_pago_id, firmante_id, perfil_firmante, orden_firma)
    VALUES (v_ong_id, 'orden_pago', v_op.id, v_op.id, v_user_id, v_perfil, 1);
    v_firmas_reg := 1;
  END IF;

  IF COALESCE(p_pagar_ahora, FALSE) THEN
    v_pago_res := public.ejecutar_pago_op_v2(
      p_fecha_pago => COALESCE(p_fecha_pago, p_fecha_gasto),
      p_cuenta_pago_id => p_cuenta_pago_id,
      p_aplicaciones => jsonb_build_array(jsonb_build_object('orden_pago_id', v_op.id, 'monto_aplicado_usd', v_monto_usd)),
      p_tasa_bcv_pago => COALESCE(p_tasa_bcv_pago, p_tasa_bcv),
      p_referencia_bancaria => p_referencia_bancaria,
      p_comprobante_caja => p_comprobante_caja,
      p_monto_pagado_moneda => NULL
    );
    SELECT * INTO v_op FROM public.ordenes_pago_ekklesia WHERE id = v_op.id;
    SELECT * INTO v_gasto FROM public.gastos_ekklesia WHERE id = v_gasto.id;
  END IF;

  RETURN jsonb_build_object(
    'gasto', to_jsonb(v_gasto),
    'documento', to_jsonb(v_doc),
    'orden_pago', to_jsonb(v_op),
    'asiento_compromiso', to_jsonb(v_asiento),
    'pago', v_pago_res,
    'requiere_firmas', v_sin_segunda_firma,
    'correo_requerido', v_sin_segunda_firma,
    'tipo_correo', CASE WHEN v_sin_segunda_firma THEN 'sin_segunda_firma' ELSE NULL END,
    'firmas_registradas', v_firmas_reg
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.registrar_gasto_ekklesia(p_fecha_gasto date, p_descripcion text, p_cuenta_gasto_id uuid, p_cuenta_contrapartida_id uuid, p_modalidad_pago text, p_moneda_original text, p_monto_original numeric, p_tasa_bcv numeric DEFAULT NULL::numeric, p_proveedor text DEFAULT NULL::text, p_ministerio_o_fondo text DEFAULT ''::text, p_referencia_pago text DEFAULT NULL::text, p_comprobante_url text DEFAULT NULL::text, p_autorizar_sobregiro boolean DEFAULT false, p_justificacion_sobregiro text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_user_id UUID := auth.uid();
  v_ong_id UUID := public.get_user_ong_id();
  v_ministerio TEXT := COALESCE(BTRIM(p_ministerio_o_fondo), '');
  v_monto_usd NUMERIC(15, 2);
  v_cuenta_gasto public.plan_cuentas_ekklesia%ROWTYPE;
  v_cuenta_contra public.plan_cuentas_ekklesia%ROWTYPE;
  v_presupuesto public.presupuestos_ekklesia%ROWTYPE;
  v_presupuesto_found BOOLEAN := FALSE;
  v_en_sobregiro BOOLEAN := FALSE;
  v_justificacion TEXT := NULLIF(BTRIM(COALESCE(p_justificacion_sobregiro, '')), '');
  v_gasto_id UUID := gen_random_uuid();
  v_codigo TEXT;
  v_estado TEXT;
  v_asiento_id UUID := NULL;
  v_asiento public.asientos_contables%ROWTYPE;
  v_gasto public.gastos_ekklesia%ROWTYPE;
  v_periodo_mes TEXT;
  v_periodo_anio TEXT;
BEGIN
  IF v_ong_id IS NULL AND public.is_super_admin() THEN
    SELECT ong_id INTO v_ong_id FROM public.plan_cuentas_ekklesia WHERE id = p_cuenta_gasto_id;
  END IF;
  IF v_user_id IS NULL OR v_ong_id IS NULL
     OR NOT (public.is_super_admin() OR public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero', 'lider_ministerio'])) THEN
    RAISE EXCEPTION 'No autorizado para registrar gastos en Ekklesia.' USING ERRCODE = '42501';
  END IF;
  IF p_fecha_gasto IS NULL OR NULLIF(BTRIM(COALESCE(p_descripcion, '')), '') IS NULL THEN
    RAISE EXCEPTION 'La fecha y descripción del gasto son obligatorias.' USING ERRCODE = '22023';
  END IF;
  IF p_modalidad_pago NOT IN ('contado', 'por_pagar') THEN
    RAISE EXCEPTION 'Modalidad de pago inválida. Use contado o por_pagar.' USING ERRCODE = '22023';
  END IF;
  IF p_moneda_original NOT IN ('USD', 'VES') THEN
    RAISE EXCEPTION 'Moneda inválida. Use USD o VES.' USING ERRCODE = '22023';
  END IF;
  IF p_monto_original IS NULL OR p_monto_original <= 0 THEN
    RAISE EXCEPTION 'El monto del gasto debe ser mayor a cero.' USING ERRCODE = '22023';
  END IF;
  IF p_moneda_original = 'VES' THEN
    IF p_tasa_bcv IS NULL OR p_tasa_bcv <= 0 THEN
      RAISE EXCEPTION 'Debe indicar una tasa BCV válida (> 0) para gastos en VES.' USING ERRCODE = '22023';
    END IF;
    v_monto_usd := ROUND((p_monto_original / p_tasa_bcv)::NUMERIC, 2);
  ELSE
    v_monto_usd := ROUND(p_monto_original::NUMERIC, 2);
  END IF;
  IF v_monto_usd <= 0 THEN
    RAISE EXCEPTION 'El monto equivalente en USD debe ser mayor a cero.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_cuenta_gasto FROM public.plan_cuentas_ekklesia WHERE id = p_cuenta_gasto_id AND ong_id = v_ong_id AND activa = TRUE;
  IF NOT FOUND OR v_cuenta_gasto.tipo <> 'gasto' OR NOT v_cuenta_gasto.es_imputable THEN
    RAISE EXCEPTION 'La cuenta de gasto seleccionada no es válida, no es imputable o está inactiva.' USING ERRCODE = '23514';
  END IF;
  SELECT * INTO v_cuenta_contra FROM public.plan_cuentas_ekklesia WHERE id = p_cuenta_contrapartida_id AND ong_id = v_ong_id AND activa = TRUE;
  IF NOT FOUND OR NOT v_cuenta_contra.es_imputable THEN
    RAISE EXCEPTION 'La cuenta contrapartida seleccionada no es válida, no es imputable o está inactiva.' USING ERRCODE = '23514';
  END IF;
  IF p_modalidad_pago = 'contado' AND NOT (v_cuenta_contra.tipo = 'activo' AND v_cuenta_contra.codigo LIKE '1.1.%') THEN
    RAISE EXCEPTION 'Para gastos de contado, la contrapartida debe ser una cuenta de Activo Disponible (1.1.x).' USING ERRCODE = '23514';
  END IF;
  IF p_modalidad_pago = 'por_pagar' AND NOT (v_cuenta_contra.tipo = 'pasivo' AND v_cuenta_contra.codigo LIKE '2.1.%') THEN
    RAISE EXCEPTION 'Para gastos por pagar, la contrapartida debe ser una cuenta de Pasivo Corriente (2.1.x).' USING ERRCODE = '23514';
  END IF;

  v_codigo := public._ekklesia_next_gasto_codigo(v_ong_id, p_fecha_gasto);

  -- Only a Líder de ministerio without a broader role registers a pending expense.
  IF NOT (public.is_super_admin() OR public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero'])) THEN
    INSERT INTO public.gastos_ekklesia (
      id, ong_id, codigo, fecha_gasto, descripcion, proveedor, ministerio_o_fondo,
      cuenta_gasto_id, cuenta_contrapartida_id, modalidad_pago,
      moneda_original, monto_original, tasa_bcv, monto_usd,
      referencia_pago, comprobante_url, estado,
      en_sobregiro, justificacion_sobregiro, presupuesto_id,
      asiento_gasto_id, registrado_por
    ) VALUES (
      v_gasto_id, v_ong_id, v_codigo, p_fecha_gasto, BTRIM(p_descripcion),
      NULLIF(BTRIM(COALESCE(p_proveedor, '')), ''), v_ministerio,
      p_cuenta_gasto_id, p_cuenta_contrapartida_id, p_modalidad_pago,
      p_moneda_original, p_monto_original, p_tasa_bcv, v_monto_usd,
      NULLIF(BTRIM(COALESCE(p_referencia_pago, '')), ''),
      NULLIF(BTRIM(COALESCE(p_comprobante_url, '')), ''),
      'pendiente_aprobacion', FALSE, NULL, NULL, NULL, v_user_id
    ) RETURNING * INTO v_gasto;
    RETURN jsonb_build_object('gasto', to_jsonb(v_gasto), 'asiento', NULL);
  END IF;

  v_periodo_mes := TO_CHAR(p_fecha_gasto, 'YYYY-MM');
  v_periodo_anio := TO_CHAR(p_fecha_gasto, 'YYYY');

  SELECT * INTO v_presupuesto FROM public.presupuestos_ekklesia
  WHERE ong_id = v_ong_id AND cuenta_gasto_id = p_cuenta_gasto_id
    AND ((tipo_periodo = 'mensual' AND periodo = v_periodo_mes AND ministerio_o_fondo IN (v_ministerio, ''))
      OR (tipo_periodo = 'anual' AND periodo = v_periodo_anio AND ministerio_o_fondo IN (v_ministerio, '')))
  ORDER BY CASE WHEN tipo_periodo = 'mensual' THEN 0 ELSE 1 END, CASE WHEN ministerio_o_fondo = v_ministerio THEN 0 ELSE 1 END
  LIMIT 1 FOR UPDATE;

  v_presupuesto_found := FOUND;
  IF NOT v_presupuesto_found OR (v_presupuesto.monto_asignado - v_presupuesto.monto_ejecutado) < v_monto_usd THEN
    IF NOT COALESCE(p_autorizar_sobregiro, FALSE) OR v_justificacion IS NULL THEN
      RAISE EXCEPTION 'Sobregiro presupuestario detectado. Requiere autorización explícita y justificación obligatoria.' USING ERRCODE = '23514';
    END IF;
    v_en_sobregiro := TRUE;
  ELSE
    v_en_sobregiro := FALSE;
    v_justificacion := NULL;
  END IF;

  IF v_presupuesto_found THEN
    UPDATE public.presupuestos_ekklesia SET monto_ejecutado = monto_ejecutado + v_monto_usd
    WHERE id = v_presupuesto.id AND ong_id = v_ong_id;
  END IF;

  INSERT INTO public.asientos_contables (ong_id, numero_asiento, fecha, descripcion, tipo, origen_tipo, origen_id, estado, creado_por)
  VALUES (v_ong_id, public._ekklesia_next_asiento_numero(v_ong_id), p_fecha_gasto, v_codigo || ' — ' || BTRIM(p_descripcion), 'gasto', 'gasto_ekklesia', v_gasto_id, 'contabilizado', v_user_id)
  RETURNING * INTO v_asiento;
  v_asiento_id := v_asiento.id;

  INSERT INTO public.asientos_lineas (asiento_id, ong_id, cuenta_id, descripcion, debe, haber) VALUES
    (v_asiento_id, v_ong_id, p_cuenta_gasto_id, BTRIM(p_descripcion), v_monto_usd, 0.00),
    (v_asiento_id, v_ong_id, p_cuenta_contrapartida_id, BTRIM(p_descripcion), 0.00, v_monto_usd);

  v_estado := CASE WHEN p_modalidad_pago = 'contado' THEN 'contabilizado' ELSE 'pendiente_pago' END;

  INSERT INTO public.gastos_ekklesia (
    id, ong_id, codigo, fecha_gasto, descripcion, proveedor, ministerio_o_fondo,
    cuenta_gasto_id, cuenta_contrapartida_id, modalidad_pago,
    moneda_original, monto_original, tasa_bcv, monto_usd,
    referencia_pago, comprobante_url, estado,
    en_sobregiro, justificacion_sobregiro, presupuesto_id,
    asiento_gasto_id, registrado_por, aprobado_por, aprobado_at
  ) VALUES (
    v_gasto_id, v_ong_id, v_codigo, p_fecha_gasto, BTRIM(p_descripcion),
    NULLIF(BTRIM(COALESCE(p_proveedor, '')), ''), v_ministerio,
    p_cuenta_gasto_id, p_cuenta_contrapartida_id, p_modalidad_pago,
    p_moneda_original, p_monto_original, p_tasa_bcv, v_monto_usd,
    NULLIF(BTRIM(COALESCE(p_referencia_pago, '')), ''),
    NULLIF(BTRIM(COALESCE(p_comprobante_url, '')), ''),
    v_estado, v_en_sobregiro, v_justificacion,
    CASE WHEN v_presupuesto_found THEN v_presupuesto.id ELSE NULL END,
    v_asiento_id, v_user_id, v_user_id, TIMEZONE('utc'::text, NOW())
  ) RETURNING * INTO v_gasto;

  RETURN jsonb_build_object('gasto', to_jsonb(v_gasto), 'asiento', to_jsonb(v_asiento));
END;
$function$;

CREATE OR REPLACE FUNCTION public.reversar_pago_v2(p_pago_id uuid, p_motivo text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_user_id UUID := auth.uid();
  v_ong_id UUID := public.get_user_ong_id();
  v_pago public.pagos_ekklesia%ROWTYPE;
  v_rev_asiento_id UUID;
  v_app RECORD;
  v_op public.ordenes_pago_ekklesia%ROWTYPE;
  v_nuevo_pagado NUMERIC(15, 2);
  v_nuevo_estado_op TEXT;
BEGIN
  IF v_ong_id IS NULL AND public.is_super_admin() THEN
    SELECT ong_id INTO v_ong_id FROM public.pagos_ekklesia WHERE id = p_pago_id;
  END IF;
  IF v_user_id IS NULL OR v_ong_id IS NULL
     OR NOT (public.is_super_admin() OR public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero'])) THEN
    RAISE EXCEPTION 'Solo el Tesorero o Administrador puede reversar pagos.' USING ERRCODE = '42501';
  END IF;
  IF NULLIF(BTRIM(COALESCE(p_motivo, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Debe indicar un motivo obligatorio para reversar el pago.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_pago FROM public.pagos_ekklesia WHERE id = p_pago_id AND ong_id = v_ong_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Pago no encontrado.' USING ERRCODE = '23514'; END IF;
  IF v_pago.estado <> 'ejecutado' THEN
    RAISE EXCEPTION 'Solo se pueden reversar pagos en estado ejecutado.' USING ERRCODE = '23514';
  END IF;

  v_rev_asiento_id := public._ekklesia_reversar_asiento_v2(
    v_ong_id, v_pago.asiento_pago_id, 'pago_ekklesia', v_pago.id, p_motivo, v_user_id
  );

  FOR v_app IN
    SELECT * FROM public.pagos_aplicaciones
    WHERE pago_id = v_pago.id AND ong_id = v_ong_id
    ORDER BY orden_pago_id ASC
  LOOP
    SELECT * INTO v_op FROM public.ordenes_pago_ekklesia WHERE id = v_app.orden_pago_id AND ong_id = v_ong_id FOR UPDATE;
    v_nuevo_pagado := GREATEST(0.00, v_op.monto_pagado_usd - v_app.monto_aplicado_usd);
    v_nuevo_estado_op := CASE WHEN v_nuevo_pagado = 0 THEN 'emitida' ELSE 'parcialmente_pagada' END;

    UPDATE public.ordenes_pago_ekklesia
    SET monto_pagado_usd = v_nuevo_pagado, estado = v_nuevo_estado_op
    WHERE id = v_op.id AND ong_id = v_ong_id;

    IF v_op.presupuesto_id IS NOT NULL THEN
      PERFORM 1 FROM public.presupuestos_ekklesia WHERE id = v_op.presupuesto_id AND ong_id = v_ong_id FOR UPDATE;
      UPDATE public.presupuestos_ekklesia
      SET monto_ejecutado = GREATEST(0.00, monto_ejecutado - v_app.monto_aplicado_usd),
          monto_comprometido = monto_comprometido + v_app.monto_aplicado_usd
      WHERE id = v_op.presupuesto_id AND ong_id = v_ong_id;
    END IF;

    UPDATE public.gastos_ekklesia
    SET monto_pagado_usd = v_nuevo_pagado,
        estado = CASE WHEN v_nuevo_pagado = 0 THEN 'pendiente_pago' ELSE 'parcialmente_pagado' END
    WHERE orden_pago_id = v_op.id AND ong_id = v_ong_id;
  END LOOP;

  UPDATE public.pagos_ekklesia
  SET estado = 'reversado',
      asiento_reversa_id = v_rev_asiento_id,
      reversado_por = v_user_id,
      reversado_at = TIMEZONE('utc'::text, NOW()),
      motivo_reversa = BTRIM(p_motivo)
  WHERE id = v_pago.id AND ong_id = v_ong_id
  RETURNING * INTO v_pago;

  RETURN jsonb_build_object('pago', to_jsonb(v_pago), 'asiento_reversa_id', v_rev_asiento_id);
END;
$function$;

CREATE OR REPLACE FUNCTION public.seed_catalogos_ekklesia_v2(p_ong_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_user_id UUID := auth.uid();
  v_user_ong UUID;
  v_plan_count INTEGER;
  v_partidas_count BIGINT;
  v_tipos_count BIGINT;
  v_cuentas_count BIGINT;
  v_cta_caja_usd UUID;
  v_cta_caja_ves UUID;
  v_cta_caja_chica UUID;
  v_cr RECORD;
  v_pc_id UUID;
  v_pc_codigo TEXT;
  v_nombre TEXT;
BEGIN
  IF p_ong_id IS NULL THEN
    RAISE EXCEPTION 'El identificador de la organización (p_ong_id) es obligatorio.' USING ERRCODE = '22023';
  END IF;

  IF v_user_id IS NOT NULL THEN
    v_user_ong := public.get_user_ong_id();
    IF NOT public.is_super_admin()
       AND NOT (v_user_ong = p_ong_id AND public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero'])) THEN
      RAISE EXCEPTION 'No autorizado para inicializar los catálogos de esta iglesia.' USING ERRCODE = '42501';
    END IF;
  END IF;

  v_plan_count := public.seed_plan_cuentas_ekklesia(p_ong_id);

  -- 1. Seed 5 partidas
  INSERT INTO public.partidas_ekklesia (ong_id, codigo, nombre, descripcion, activa) VALUES
    (p_ong_id, 'PART-01', 'Personal pastoral',         'Sostenimiento pastoral, personal administrativo y honorarios', TRUE),
    (p_ong_id, 'PART-02', 'Operación del templo',      'Alquiler, servicios públicos, mantenimiento, limpieza y seguridad', TRUE),
    (p_ong_id, 'PART-03', 'Ministerios y actividades', 'Alabanza, escuela dominical, jóvenes, eventos y materiales', TRUE),
    (p_ong_id, 'PART-04', 'Misiones y obra social',    'Apoyo a misioneros, plantación de iglesias y benevolencia', TRUE),
    (p_ong_id, 'PART-05', 'Administración',            'Papelería, software, comisiones bancarias e imprevistos', TRUE)
  ON CONFLICT (ong_id, codigo) DO NOTHING;

  -- 2. Seed ~21 tipos de gasto linked to 5.x.x accounts and partidas
  INSERT INTO public.tipos_gasto_ekklesia (ong_id, nombre, descripcion, cuenta_gasto_id, partida_default_id, activo)
  SELECT p_ong_id, v.nombre, v.descripcion, pc.id, pt.id, TRUE
  FROM (VALUES
    ('Sostenimiento pastoral',                 'Asignación mensual pastoral',                    '5.1.01', 'PART-01'),
    ('Personal administrativo y de apoyo',     'Nómina y apoyo administrativo',                  '5.1.02', 'PART-01'),
    ('Honorarios de predicadores e invitados', 'Viáticos y honorarios de invitados',             '5.1.03', 'PART-01'),
    ('Alquiler de local / templo',             'Arrendamiento de instalaciones',                 '5.2.01', 'PART-02'),
    ('Electricidad y agua',                    'Servicios básicos de energía y agua',            '5.2.02', 'PART-02'),
    ('Internet y telefonía',                   'Conectividad y telecomunicaciones',              '5.2.02', 'PART-02'),
    ('Mantenimiento y reparaciones',           'Reparaciones locativas y equipos',               '5.2.03', 'PART-02'),
    ('Insumos de limpieza',                    'Artículos y servicios de aseo',                  '5.2.03', 'PART-02'),
    ('Seguridad y vigilancia',                 'Vigilancia y pólizas del templo',                '5.2.04', 'PART-02'),
    ('Alabanza, sonido y multimedia',          'Equipos, cables e insumos de audio/video',       '5.3.01', 'PART-03'),
    ('Escuela dominical y niños',              'Materiales y actividades infantiles',            '5.3.02', 'PART-03'),
    ('Ministerio de jóvenes',                  'Actividades y reuniones juveniles',              '5.3.02', 'PART-03'),
    ('Eventos, retiros y congresos',           'Logística de retiros y congresos',               '5.3.03', 'PART-03'),
    ('Materiales de enseñanza y evangelismo',  'Biblias, folletos y material didáctico',         '5.3.04', 'PART-03'),
    ('Apoyo a misioneros',                     'Ofrendas y sostenimiento misionero',             '5.4.01', 'PART-04'),
    ('Ayuda social y benevolencia',            'Asistencia a familias y comunidad',              '5.4.02', 'PART-04'),
    ('Papelería e insumos de oficina',         'Artículos de papelería y copiado',               '5.5.01', 'PART-05'),
    ('Software y suscripciones',               'Licencias y herramientas digitales',             '5.5.01', 'PART-05'),
    ('Comisiones bancarias e IGTF',            'Cargos bancarios e impuestos financieros',       '5.5.02', 'PART-05'),
    ('Servicios profesionales y contables',    'Honorarios legales y contables',                 '5.5.03', 'PART-05'),
    ('Gastos varios e imprevistos',            'Otros gastos operativos menores',                '5.5.04', 'PART-05')
  ) AS v(nombre, descripcion, cta_codigo, part_codigo)
  JOIN public.plan_cuentas_ekklesia pc ON pc.ong_id = p_ong_id AND pc.codigo = v.cta_codigo
  JOIN public.partidas_ekklesia pt ON pt.ong_id = p_ong_id AND pt.codigo = v.part_codigo
  ON CONFLICT (ong_id, nombre) DO NOTHING;

  -- 3. Seed cuentas_pago_ekklesia: banks from cuentas_receptoras_iglesia + 3 cajas
  FOR v_cr IN
    SELECT cr.id, cr.tipo, cr.banco, cr.tipo_fondo
    FROM public.cuentas_receptoras_iglesia cr
    WHERE cr.ong_id = p_ong_id AND cr.activa = TRUE
    ORDER BY cr.created_at ASC, cr.id ASC
  LOOP
    SELECT id, codigo INTO v_pc_id, v_pc_codigo
    FROM public.plan_cuentas_ekklesia
    WHERE ong_id = p_ong_id AND cuenta_receptora_id = v_cr.id
    LIMIT 1;

    IF v_pc_id IS NULL THEN
      CONTINUE;
    END IF;

    v_nombre := BTRIM(v_cr.banco) ||
      CASE WHEN NULLIF(BTRIM(COALESCE(v_cr.tipo_fondo, '')), '') IS NOT NULL
        THEN ' (' || BTRIM(v_cr.tipo_fondo) || ')'
        ELSE ''
      END;

    IF NOT EXISTS (
      SELECT 1 FROM public.cuentas_pago_ekklesia
      WHERE ong_id = p_ong_id AND (cuenta_receptora_id = v_cr.id OR nombre = v_nombre)
    ) THEN
      INSERT INTO public.cuentas_pago_ekklesia (
        ong_id, nombre, tipo, medio_pago, moneda, cuenta_contable_id, cuenta_receptora_id, activa
      ) VALUES (
        p_ong_id,
        v_nombre,
        'banco',
        v_cr.tipo,
        CASE WHEN v_pc_codigo LIKE '1.1.05%' THEN 'USD' ELSE 'VES' END,
        v_pc_id,
        v_cr.id,
        TRUE
      )
      ON CONFLICT (ong_id, nombre) DO NOTHING;
    END IF;
  END LOOP;

  SELECT id INTO v_cta_caja_usd FROM public.plan_cuentas_ekklesia WHERE ong_id = p_ong_id AND codigo = '1.1.01';
  SELECT id INTO v_cta_caja_ves FROM public.plan_cuentas_ekklesia WHERE ong_id = p_ong_id AND codigo = '1.1.02';
  SELECT id INTO v_cta_caja_chica FROM public.plan_cuentas_ekklesia WHERE ong_id = p_ong_id AND codigo = '1.1.03';

  IF v_cta_caja_usd IS NOT NULL THEN
    INSERT INTO public.cuentas_pago_ekklesia (ong_id, nombre, tipo, medio_pago, moneda, cuenta_contable_id, activa)
    VALUES (p_ong_id, 'Caja efectivo USD', 'caja', 'efectivo', 'USD', v_cta_caja_usd, TRUE)
    ON CONFLICT (ong_id, nombre) DO NOTHING;
  END IF;
  IF v_cta_caja_ves IS NOT NULL THEN
    INSERT INTO public.cuentas_pago_ekklesia (ong_id, nombre, tipo, medio_pago, moneda, cuenta_contable_id, activa)
    VALUES (p_ong_id, 'Caja efectivo Bs.', 'caja', 'efectivo', 'VES', v_cta_caja_ves, TRUE)
    ON CONFLICT (ong_id, nombre) DO NOTHING;
  END IF;
  IF v_cta_caja_chica IS NOT NULL THEN
    INSERT INTO public.cuentas_pago_ekklesia (ong_id, nombre, tipo, medio_pago, moneda, cuenta_contable_id, activa)
    VALUES (p_ong_id, 'Caja chica Bs.', 'caja', 'caja_chica', 'VES', v_cta_caja_chica, TRUE)
    ON CONFLICT (ong_id, nombre) DO NOTHING;
  END IF;

  SELECT COUNT(*) INTO v_partidas_count FROM public.partidas_ekklesia WHERE ong_id = p_ong_id;
  SELECT COUNT(*) INTO v_tipos_count FROM public.tipos_gasto_ekklesia WHERE ong_id = p_ong_id;
  SELECT COUNT(*) INTO v_cuentas_count FROM public.cuentas_pago_ekklesia WHERE ong_id = p_ong_id;

  RETURN jsonb_build_object(
    'plan_cuentas', v_plan_count,
    'partidas', v_partidas_count,
    'tipos_gasto', v_tipos_count,
    'cuentas_pago', v_cuentas_count
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.seed_plan_cuentas_ekklesia(p_ong_id uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_user_id UUID := auth.uid();
  v_user_ong UUID;
  v_cuenta RECORD;
  v_parent_codigo TEXT;
  v_parent_id UUID;
  v_next_seq INTEGER;
  v_subcodigo TEXT;
  v_subnombre TEXT;
  v_total INTEGER;
BEGIN
  IF p_ong_id IS NULL THEN
    RAISE EXCEPTION 'El identificador de la organización (p_ong_id) es obligatorio.' USING ERRCODE = '22023';
  END IF;
  IF v_user_id IS NOT NULL THEN
    v_user_ong := public.get_user_ong_id();
    IF NOT public.is_super_admin()
       AND NOT (v_user_ong = p_ong_id AND public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero'])) THEN
      RAISE EXCEPTION 'No autorizado para inicializar el plan de cuentas de esta iglesia.' USING ERRCODE = '42501';
    END IF;
  END IF;

  INSERT INTO public.plan_cuentas_ekklesia (ong_id, codigo, nombre, tipo, naturaleza, nivel, cuenta_padre_id, es_imputable, es_presupuestable) VALUES
    (p_ong_id, '1', 'Activo',              'activo',     'deudora',   1, NULL, FALSE, FALSE),
    (p_ong_id, '2', 'Pasivo',              'pasivo',     'acreedora', 1, NULL, FALSE, FALSE),
    (p_ong_id, '3', 'Patrimonio / Fondos', 'patrimonio', 'acreedora', 1, NULL, FALSE, FALSE),
    (p_ong_id, '4', 'Ingresos',            'ingreso',    'acreedora', 1, NULL, FALSE, FALSE),
    (p_ong_id, '5', 'Gastos',              'gasto',      'deudora',   1, NULL, FALSE, FALSE)
  ON CONFLICT (ong_id, codigo) DO NOTHING;

  INSERT INTO public.plan_cuentas_ekklesia (ong_id, codigo, nombre, tipo, naturaleza, nivel, cuenta_padre_id, es_imputable, es_presupuestable)
  SELECT p_ong_id, v.codigo, v.nombre, v.tipo, v.naturaleza, 2, p.id, FALSE, FALSE
  FROM (VALUES
    ('1.1', 'Activo Corriente / Disponible',        'activo',     'deudora',   '1'),
    ('1.2', 'Activo No Corriente',                  'activo',     'deudora',   '1'),
    ('2.1', 'Pasivo Corriente',                     'pasivo',     'acreedora', '2'),
    ('3.1', 'Fondos Patrimoniales',                 'patrimonio', 'acreedora', '3'),
    ('3.2', 'Resultados del Ejercicio',             'patrimonio', 'acreedora', '3'),
    ('4.1', 'Ingresos Eclesiásticos',               'ingreso',    'acreedora', '4'),
    ('5.1', 'Personal y Liderazgo Pastoral',        'gasto',      'deudora',   '5'),
    ('5.2', 'Operación y Mantenimiento del Templo', 'gasto',      'deudora',   '5'),
    ('5.3', 'Ministerios y Actividades Eclesiásticas', 'gasto',   'deudora',   '5'),
    ('5.4', 'Misiones y Obra Social',               'gasto',      'deudora',   '5'),
    ('5.5', 'Gastos Administrativos y Financieros', 'gasto',      'deudora',   '5')
  ) AS v(codigo, nombre, tipo, naturaleza, padre_codigo)
  JOIN public.plan_cuentas_ekklesia p ON p.ong_id = p_ong_id AND p.codigo = v.padre_codigo
  ON CONFLICT (ong_id, codigo) DO NOTHING;

  INSERT INTO public.plan_cuentas_ekklesia (ong_id, codigo, nombre, tipo, naturaleza, nivel, cuenta_padre_id, es_imputable, es_presupuestable)
  SELECT p_ong_id, v.codigo, v.nombre, v.tipo, v.naturaleza, 3, p.id, TRUE, v.es_presupuestable
  FROM (VALUES
    ('1.1.01', 'Caja General USD',                              'activo',     'deudora',   '1.1', FALSE),
    ('1.1.02', 'Caja General VES',                              'activo',     'deudora',   '1.1', FALSE),
    ('1.1.03', 'Caja Chica',                                    'activo',     'deudora',   '1.1', FALSE),
    ('1.1.04', 'Bancos Nacionales (VES)',                       'activo',     'deudora',   '1.1', FALSE),
    ('1.1.05', 'Bancos / Billeteras Digitales (USD)',           'activo',     'deudora',   '1.1', FALSE),
    ('1.1.06', 'Anticipos a Proveedores / Ministerios',         'activo',     'deudora',   '1.1', FALSE),
    ('1.2.01', 'Mobiliario y Equipos de Sonido / Media',        'activo',     'deudora',   '1.2', FALSE),
    ('1.2.02', 'Inmuebles y Mejoras al Templo',                 'activo',     'deudora',   '1.2', FALSE),
    ('2.1.01', 'Cuentas por Pagar — Proveedores',               'pasivo',     'acreedora', '2.1', FALSE),
    ('2.1.02', 'Servicios Públicos por Pagar',                  'pasivo',     'acreedora', '2.1', FALSE),
    ('2.1.03', 'Asignaciones Pastorales / Personal por Pagar',  'pasivo',     'acreedora', '2.1', FALSE),
    ('2.1.04', 'Fondos de Terceros por Remitir',                'pasivo',     'acreedora', '2.1', FALSE),
    ('3.1.01', 'Fondo General Acumulado',                       'patrimonio', 'acreedora', '3.1', FALSE),
    ('3.1.02', 'Fondo Restringido — Pro-Templo',                'patrimonio', 'acreedora', '3.1', FALSE),
    ('3.1.03', 'Fondo Restringido — Misiones',                  'patrimonio', 'acreedora', '3.1', FALSE),
    ('3.2.01', 'Excedente / Déficit del Ejercicio',             'patrimonio', 'acreedora', '3.2', FALSE),
    ('4.1.01', 'Diezmos',                                       'ingreso',    'acreedora', '4.1', FALSE),
    ('4.1.02', 'Ofrendas Generales',                            'ingreso',    'acreedora', '4.1', FALSE),
    ('4.1.03', 'Primicias',                                     'ingreso',    'acreedora', '4.1', FALSE),
    ('4.1.04', 'Ofrendas para Misiones',                        'ingreso',    'acreedora', '4.1', FALSE),
    ('4.1.05', 'Ofrendas Pro-Templo',                           'ingreso',    'acreedora', '4.1', FALSE),
    ('4.1.06', 'Otros Ingresos y Donaciones',                   'ingreso',    'acreedora', '4.1', FALSE),
    ('4.1.07', 'Ganancia por Diferencial Cambiario',            'ingreso',    'acreedora', '4.1', FALSE),
    ('5.1.01', 'Sostenimiento / Asignación Pastoral',           'gasto',      'deudora',   '5.1', TRUE),
    ('5.1.02', 'Personal Administrativo y de Apoyo',            'gasto',      'deudora',   '5.1', TRUE),
    ('5.1.03', 'Honorarios de Predicadores / Invitados',        'gasto',      'deudora',   '5.1', TRUE),
    ('5.2.01', 'Alquiler de Local / Templo',                    'gasto',      'deudora',   '5.2', TRUE),
    ('5.2.02', 'Servicios Públicos',                            'gasto',      'deudora',   '5.2', TRUE),
    ('5.2.03', 'Mantenimiento, Reparaciones y Limpieza',        'gasto',      'deudora',   '5.2', TRUE),
    ('5.2.04', 'Seguridad y Seguros',                           'gasto',      'deudora',   '5.2', TRUE),
    ('5.3.01', 'Ministerio de Alabanza, Sonido y Multimedia',   'gasto',      'deudora',   '5.3', TRUE),
    ('5.3.02', 'Escuela Dominical / Niños y Jóvenes',           'gasto',      'deudora',   '5.3', TRUE),
    ('5.3.03', 'Eventos, Retiros y Congresos',                  'gasto',      'deudora',   '5.3', TRUE),
    ('5.3.04', 'Materiales de Enseñanza y Evangelismo',         'gasto',      'deudora',   '5.3', TRUE),
    ('5.4.01', 'Apoyo a Misioneros y Plantación de Iglesias',   'gasto',      'deudora',   '5.4', TRUE),
    ('5.4.02', 'Ayuda Social / Benevolencia',                   'gasto',      'deudora',   '5.4', TRUE),
    ('5.5.01', 'Papelería, Insumos de Oficina y Software',      'gasto',      'deudora',   '5.5', TRUE),
    ('5.5.02', 'Comisiones Bancarias e Impuestos (IGTF)',       'gasto',      'deudora',   '5.5', TRUE),
    ('5.5.03', 'Servicios Profesionales',                       'gasto',      'deudora',   '5.5', TRUE),
    ('5.5.04', 'Gastos Imprevistos / Varios',                   'gasto',      'deudora',   '5.5', TRUE),
    ('5.5.05', 'Pérdida por Diferencial Cambiario',             'gasto',      'deudora',   '5.5', TRUE)
  ) AS v(codigo, nombre, tipo, naturaleza, padre_codigo, es_presupuestable)
  JOIN public.plan_cuentas_ekklesia p ON p.ong_id = p_ong_id AND p.codigo = v.padre_codigo
  ON CONFLICT (ong_id, codigo) DO NOTHING;

  FOR v_cuenta IN
    SELECT id, tipo, banco, tipo_fondo FROM public.cuentas_receptoras_iglesia
    WHERE ong_id = p_ong_id AND activa = TRUE ORDER BY created_at ASC, id ASC
  LOOP
    IF EXISTS (SELECT 1 FROM public.plan_cuentas_ekklesia pc WHERE pc.ong_id = p_ong_id AND pc.cuenta_receptora_id = v_cuenta.id) THEN
      CONTINUE;
    END IF;
    IF v_cuenta.banco ~* '(zelle|binance|paypal|usd|bofa|bank of america|chase|wells|facebank|zinli|wally|panam[aá]|d[oó]lar)'
       OR COALESCE(v_cuenta.tipo_fondo, '') ~* 'usd'
    THEN
      v_parent_codigo := '1.1.05';
    ELSE
      v_parent_codigo := '1.1.04';
    END IF;
    SELECT id INTO v_parent_id FROM public.plan_cuentas_ekklesia WHERE ong_id = p_ong_id AND codigo = v_parent_codigo;
    IF v_parent_id IS NULL THEN CONTINUE; END IF;
    SELECT COALESCE(MAX(NULLIF(REGEXP_REPLACE(SUBSTRING(codigo FROM LENGTH(v_parent_codigo) + 2), '[^0-9]', '', 'g'), '')::INTEGER), 0) + 1
    INTO v_next_seq FROM public.plan_cuentas_ekklesia WHERE ong_id = p_ong_id AND codigo LIKE v_parent_codigo || '.%';
    v_subcodigo := v_parent_codigo || '.' || LPAD(v_next_seq::TEXT, 2, '0');
    v_subnombre := BTRIM(v_cuenta.banco) || CASE WHEN NULLIF(BTRIM(COALESCE(v_cuenta.tipo_fondo, '')), '') IS NOT NULL THEN ' (' || BTRIM(v_cuenta.tipo_fondo) || ')' ELSE '' END;
    INSERT INTO public.plan_cuentas_ekklesia (ong_id, codigo, nombre, tipo, naturaleza, nivel, cuenta_padre_id, es_imputable, es_presupuestable, activa, cuenta_receptora_id)
    VALUES (p_ong_id, v_subcodigo, v_subnombre, 'activo', 'deudora', 4, v_parent_id, TRUE, FALSE, TRUE, v_cuenta.id)
    ON CONFLICT (ong_id, codigo) DO NOTHING;
  END LOOP;

  SELECT COUNT(*) INTO v_total FROM public.plan_cuentas_ekklesia WHERE ong_id = p_ong_id;
  RETURN v_total;
END;
$function$;

CREATE OR REPLACE FUNCTION public.solicitar_gasto_lider_v2(p_fecha_gasto date, p_descripcion text, p_tipo_gasto_id uuid, p_tercero_id uuid, p_moneda_original text, p_monto_original numeric, p_doc_tipo text, p_doc_numero text, p_doc_fecha date, p_doc_archivo_url text, p_partida_id uuid DEFAULT NULL::uuid, p_tasa_bcv numeric DEFAULT NULL::numeric, p_ministerio_o_fondo text DEFAULT ''::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_user_id UUID := auth.uid();
  v_ong_id UUID := public.get_user_ong_id();
  v_tipo public.tipos_gasto_ekklesia%ROWTYPE;
  v_tercero public.terceros_ekklesia%ROWTYPE;
  v_partida_id UUID;
  v_partida public.partidas_ekklesia%ROWTYPE;
  v_monto_usd NUMERIC(15, 2);
  v_doc public.documentos_gasto%ROWTYPE;
  v_sol public.solicitudes_gasto_ekklesia%ROWTYPE;
  v_codigo TEXT;
BEGIN
  IF v_ong_id IS NULL AND public.is_super_admin() THEN
    SELECT ong_id INTO v_ong_id FROM public.tipos_gasto_ekklesia WHERE id = p_tipo_gasto_id;
  END IF;

  IF v_user_id IS NULL OR v_ong_id IS NULL
     OR NOT (public.is_super_admin() OR public.has_any_role(ARRAY['lider_ministerio', 'admin_iglesia', 'administrador', 'tesorero'])) THEN
    RAISE EXCEPTION 'No autorizado para registrar solicitudes de gasto.' USING ERRCODE = '42501';
  END IF;

  IF p_fecha_gasto IS NULL OR NULLIF(BTRIM(COALESCE(p_descripcion, '')), '') IS NULL THEN
    RAISE EXCEPTION 'La fecha y descripción del gasto son obligatorias.' USING ERRCODE = '22023';
  END IF;
  IF p_doc_tipo NOT IN ('factura', 'recibo', 'nota_entrega')
     OR NULLIF(BTRIM(COALESCE(p_doc_numero, '')), '') IS NULL
     OR p_doc_fecha IS NULL
     OR NULLIF(BTRIM(COALESCE(p_doc_archivo_url, '')), '') IS NULL THEN
    RAISE EXCEPTION 'El documento soporte (tipo, número, fecha y archivo) es obligatorio.' USING ERRCODE = '22023';
  END IF;
  IF p_moneda_original NOT IN ('USD', 'VES') OR p_monto_original IS NULL OR p_monto_original <= 0 THEN
    RAISE EXCEPTION 'Moneda o monto inválidos.' USING ERRCODE = '22023';
  END IF;

  IF p_moneda_original = 'VES' THEN
    IF p_tasa_bcv IS NULL OR p_tasa_bcv <= 0 THEN
      RAISE EXCEPTION 'Debe indicar una tasa BCV válida (> 0) para montos en VES.' USING ERRCODE = '22023';
    END IF;
    v_monto_usd := ROUND((p_monto_original / p_tasa_bcv)::NUMERIC, 2);
  ELSE
    v_monto_usd := ROUND(p_monto_original::NUMERIC, 2);
  END IF;
  IF v_monto_usd <= 0 THEN
    RAISE EXCEPTION 'El monto equivalente en USD debe ser mayor a cero.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_tipo FROM public.tipos_gasto_ekklesia
  WHERE id = p_tipo_gasto_id AND ong_id = v_ong_id AND activo = TRUE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Tipo de gasto inválido o inactivo.' USING ERRCODE = '23514';
  END IF;

  v_partida_id := COALESCE(p_partida_id, v_tipo.partida_default_id);
  SELECT * INTO v_partida FROM public.partidas_ekklesia
  WHERE id = v_partida_id AND ong_id = v_ong_id AND activa = TRUE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Partida presupuestaria inválida o inactiva.' USING ERRCODE = '23514';
  END IF;

  SELECT * INTO v_tercero FROM public.terceros_ekklesia
  WHERE id = p_tercero_id AND ong_id = v_ong_id AND activo = TRUE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Proveedor o beneficiario inválido o inactivo.' USING ERRCODE = '23514';
  END IF;

  INSERT INTO public.documentos_gasto (ong_id, tipo, numero, fecha, archivo_url, subido_por)
  VALUES (v_ong_id, p_doc_tipo, BTRIM(p_doc_numero), p_doc_fecha, BTRIM(p_doc_archivo_url), v_user_id)
  RETURNING * INTO v_doc;

  v_codigo := public._ekklesia_next_solicitud_codigo(v_ong_id, p_fecha_gasto);

  INSERT INTO public.solicitudes_gasto_ekklesia (
    ong_id, codigo, fecha_gasto, descripcion, tipo_gasto_id, partida_id, tercero_id,
    documento_id, ministerio_o_fondo, moneda_original, monto_original, tasa_bcv, monto_usd,
    estado, solicitante_id
  ) VALUES (
    v_ong_id, v_codigo, p_fecha_gasto, BTRIM(p_descripcion), v_tipo.id, v_partida.id, v_tercero.id,
    v_doc.id, COALESCE(BTRIM(p_ministerio_o_fondo), ''), p_moneda_original, p_monto_original, p_tasa_bcv, v_monto_usd,
    'solicitada', v_user_id
  ) RETURNING * INTO v_sol;

  RETURN jsonb_build_object('solicitud', to_jsonb(v_sol), 'documento', to_jsonb(v_doc));
END;
$function$;

RESET lock_timeout;
RESET statement_timeout;
