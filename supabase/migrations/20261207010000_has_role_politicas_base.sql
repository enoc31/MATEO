-- =============================================================================
-- Políticas a has_role, lote A de 2: base, finanzas e ingresos (#86, ADR 0005)
-- =============================================================================
-- Every policy and command function of this batch that asked the single role
-- through get_user_role() now asks the role table through has_any_role().
-- With one role per Usuario the behaviour is identical; with several, an action
-- is allowed when at least one of the Usuario's roles allows it.
--
-- ALTER POLICY keeps each policy's name, command and target roles, and only
-- swaps its expressions. Every role check stays inside
-- `ong_id = get_user_ong_id() AND (…)`; none is joined to the tenant with OR.
--
-- The platform super admin is still resolved by is_super_admin(). The functions
-- below use it in place of `get_user_role() = 'super_admin'`.
--
-- Lote B (Ekklesia expenses and accounting) is #111.
-- =============================================================================

SET lock_timeout = '5s';
SET statement_timeout = '30s';

-- -----------------------------------------------------------------------------
-- categorias_gasto
-- -----------------------------------------------------------------------------
ALTER POLICY "Actualización de categorias propias" ON public.categorias_gasto
  USING (
    ong_id = public.get_user_ong_id()
    AND public.has_any_role(ARRAY['administrador', 'director'])
  )
  WITH CHECK (
    ong_id = public.get_user_ong_id()
    AND public.has_any_role(ARRAY['administrador', 'director'])
  );

ALTER POLICY "Eliminación de categorias propias" ON public.categorias_gasto
  USING (
    ong_id = public.get_user_ong_id()
    AND public.has_any_role(ARRAY['administrador', 'director'])
  );

ALTER POLICY "Inserción de categorias propias" ON public.categorias_gasto
  WITH CHECK (
    ong_id = public.get_user_ong_id()
    AND public.has_any_role(ARRAY['administrador', 'director'])
  );

-- -----------------------------------------------------------------------------
-- categorias_ingreso
-- -----------------------------------------------------------------------------
ALTER POLICY "categorias_ingreso_manage_delete" ON public.categorias_ingreso
  USING (
    public.is_super_admin()
    OR (
      ong_id = public.get_user_ong_id()
      AND public.has_any_role(ARRAY['administrador', 'admin_iglesia', 'tesorero', 'director'])
    )
  );

ALTER POLICY "categorias_ingreso_manage_insert" ON public.categorias_ingreso
  WITH CHECK (
    public.is_super_admin()
    OR (
      ong_id = public.get_user_ong_id()
      AND public.has_any_role(ARRAY['administrador', 'admin_iglesia', 'tesorero', 'director'])
    )
  );

ALTER POLICY "categorias_ingreso_manage_update" ON public.categorias_ingreso
  USING (
    public.is_super_admin()
    OR (
      ong_id = public.get_user_ong_id()
      AND public.has_any_role(ARRAY['administrador', 'admin_iglesia', 'tesorero', 'director'])
    )
  )
  WITH CHECK (
    public.is_super_admin()
    OR (
      ong_id = public.get_user_ong_id()
      AND public.has_any_role(ARRAY['administrador', 'admin_iglesia', 'tesorero', 'director'])
    )
  );

ALTER POLICY "categorias_ingreso_public_read" ON public.categorias_ingreso
  USING (
    activa = true
    OR public.is_super_admin()
    OR (
      ong_id = public.get_user_ong_id()
      AND public.has_any_role(ARRAY[
        'administrador', 'admin_iglesia', 'tesorero', 'pastor',
        'auditor_iglesia', 'director', 'auditor'
      ])
    )
  );

-- -----------------------------------------------------------------------------
-- comprobantes_gasto
-- -----------------------------------------------------------------------------
ALTER POLICY "Administradores pueden eliminar comprobantes de su ONG" ON public.comprobantes_gasto
  USING (
    ong_id = public.get_user_ong_id()
    AND public.has_any_role(ARRAY['administrador', 'director'])
  );

ALTER POLICY "Auditores y Admins modifican comprobantes de su ONG" ON public.comprobantes_gasto
  USING (
    ong_id = public.get_user_ong_id()
    AND public.has_any_role(ARRAY['administrador', 'auditor', 'director'])
  )
  WITH CHECK (
    ong_id = public.get_user_ong_id()
    AND public.has_any_role(ARRAY['administrador', 'auditor', 'director'])
  );

ALTER POLICY "Coordinadores pueden insertar comprobantes" ON public.comprobantes_gasto
  WITH CHECK (
    ong_id = public.get_user_ong_id()
    AND auth.uid() = solicitante_id
    AND public.has_any_role(ARRAY[
      'coordinador', 'administrador', 'director', 'lider_ministerio',
      'admin_iglesia', 'tesorero', 'pastor'
    ])
  );

ALTER POLICY "Lectura de comprobantes para roles autorizados" ON public.comprobantes_gasto
  USING (
    ong_id = public.get_user_ong_id()
    AND (
      auth.uid() = solicitante_id
      OR public.has_any_role(ARRAY[
        'administrador', 'auditor', 'director', 'super_admin',
        'admin_iglesia', 'tesorero', 'pastor', 'auditor_iglesia'
      ])
    )
  );

-- -----------------------------------------------------------------------------
-- cuentas_receptoras_iglesia
-- -----------------------------------------------------------------------------
ALTER POLICY "cuentas_receptoras_manage" ON public.cuentas_receptoras_iglesia
  USING (
    public.is_super_admin()
    OR (
      ong_id = public.get_user_ong_id()
      AND public.has_any_role(ARRAY['administrador', 'admin_iglesia', 'tesorero'])
    )
  )
  WITH CHECK (
    public.is_super_admin()
    OR (
      ong_id = public.get_user_ong_id()
      AND public.has_any_role(ARRAY['administrador', 'admin_iglesia', 'tesorero'])
    )
  );

ALTER POLICY "cuentas_receptoras_public_read" ON public.cuentas_receptoras_iglesia
  USING (
    activa = true
    OR public.is_super_admin()
    OR (
      ong_id = public.get_user_ong_id()
      AND public.has_any_role(ARRAY[
        'administrador', 'admin_iglesia', 'tesorero', 'pastor', 'auditor_iglesia'
      ])
    )
  );

-- -----------------------------------------------------------------------------
-- donaciones
-- -----------------------------------------------------------------------------
ALTER POLICY "Actualizacion de donaciones por ong" ON public.donaciones
  USING (
    ong_id = public.get_user_ong_id()
    AND public.has_any_role(ARRAY[
      'administrador', 'auditor', 'director', 'admin_iglesia', 'tesorero'
    ])
  )
  WITH CHECK (
    ong_id = public.get_user_ong_id()
    AND public.has_any_role(ARRAY[
      'administrador', 'auditor', 'director', 'admin_iglesia', 'tesorero'
    ])
  );

ALTER POLICY "Eliminacion de donaciones por ong" ON public.donaciones
  USING (
    ong_id = public.get_user_ong_id()
    AND public.has_any_role(ARRAY['administrador', 'auditor', 'director'])
  );

ALTER POLICY "Insercion de donaciones por ong" ON public.donaciones
  WITH CHECK (
    ong_id = public.get_user_ong_id()
    AND public.has_any_role(ARRAY[
      'administrador', 'auditor', 'director', 'admin_iglesia', 'tesorero'
    ])
  );

ALTER POLICY "Lectura de donaciones por ong y rol" ON public.donaciones
  USING (
    ong_id = public.get_user_ong_id()
    AND public.has_any_role(ARRAY[
      'administrador', 'auditor', 'director', 'coordinador', 'donante',
      'super_admin', 'admin_iglesia', 'tesorero', 'pastor', 'auditor_iglesia'
    ])
  );

-- -----------------------------------------------------------------------------
-- invitaciones
-- -----------------------------------------------------------------------------
ALTER POLICY "Administradores actualizan invitaciones de su ONG" ON public.invitaciones
  USING (
    ong_id = public.get_user_ong_id()
    AND public.has_any_role(ARRAY['administrador', 'admin_iglesia'])
  )
  WITH CHECK (
    ong_id = public.get_user_ong_id()
    AND public.has_any_role(ARRAY['administrador', 'admin_iglesia'])
  );

ALTER POLICY "Administradores crean invitaciones para su ONG" ON public.invitaciones
  WITH CHECK (
    ong_id = public.get_user_ong_id()
    AND public.has_any_role(ARRAY['administrador', 'admin_iglesia'])
  );

ALTER POLICY "Administradores eliminan invitaciones de su ONG" ON public.invitaciones
  USING (
    ong_id = public.get_user_ong_id()
    AND public.has_any_role(ARRAY['administrador', 'admin_iglesia'])
  );

ALTER POLICY "Administradores leen invitaciones de su ONG" ON public.invitaciones
  USING (
    ong_id = public.get_user_ong_id()
    AND public.has_any_role(ARRAY['administrador', 'admin_iglesia'])
  );

-- -----------------------------------------------------------------------------
-- ongs
-- -----------------------------------------------------------------------------
ALTER POLICY "ongs_admin_update" ON public.ongs
  USING (
    public.is_super_admin()
    OR (
      id = public.get_user_ong_id()
      AND public.has_any_role(ARRAY['administrador', 'admin_iglesia'])
    )
  )
  WITH CHECK (
    public.is_super_admin()
    OR (
      id = public.get_user_ong_id()
      AND public.has_any_role(ARRAY['administrador', 'admin_iglesia'])
    )
  );

-- -----------------------------------------------------------------------------
-- partidas_gasto
-- -----------------------------------------------------------------------------
ALTER POLICY "Actualizacion de partidas por ong" ON public.partidas_gasto
  USING (
    ong_id = public.get_user_ong_id()
    AND public.has_any_role(ARRAY['administrador', 'director'])
  )
  WITH CHECK (
    ong_id = public.get_user_ong_id()
    AND public.has_any_role(ARRAY['administrador', 'director'])
  );

ALTER POLICY "Eliminacion de partidas por ong" ON public.partidas_gasto
  USING (
    ong_id = public.get_user_ong_id()
    AND public.has_any_role(ARRAY['administrador', 'director'])
  );

ALTER POLICY "Escritura de partidas por ong" ON public.partidas_gasto
  WITH CHECK (
    ong_id = public.get_user_ong_id()
    AND public.has_any_role(ARRAY['administrador', 'director'])
  );

-- -----------------------------------------------------------------------------
-- reportes_aportes
-- -----------------------------------------------------------------------------
ALTER POLICY "reportes_aportes_finance_read" ON public.reportes_aportes
  USING (
    public.is_super_admin()
    OR (
      ong_id = public.get_user_ong_id()
      AND public.has_any_role(ARRAY[
        'administrador', 'admin_iglesia', 'tesorero', 'pastor',
        'auditor_iglesia', 'director', 'auditor'
      ])
    )
  );

ALTER POLICY "reportes_aportes_finance_update" ON public.reportes_aportes
  USING (
    public.is_super_admin()
    OR (
      ong_id = public.get_user_ong_id()
      AND public.has_any_role(ARRAY['administrador', 'admin_iglesia', 'tesorero', 'director'])
    )
  )
  WITH CHECK (
    public.is_super_admin()
    OR (
      ong_id = public.get_user_ong_id()
      AND public.has_any_role(ARRAY['administrador', 'admin_iglesia', 'tesorero', 'director'])
    )
  );

-- -----------------------------------------------------------------------------
-- solicitudes_gasto
-- -----------------------------------------------------------------------------
ALTER POLICY "Administradores pueden eliminar solicitudes de su ONG" ON public.solicitudes_gasto
  USING (
    ong_id = public.get_user_ong_id()
    AND public.has_any_role(ARRAY['administrador', 'director'])
  );

ALTER POLICY "Coordinadores pueden crear solicitudes" ON public.solicitudes_gasto
  WITH CHECK (
    ong_id = public.get_user_ong_id()
    AND auth.uid() = solicitante_id
    AND public.has_any_role(ARRAY[
      'coordinador', 'administrador', 'director', 'lider_ministerio',
      'admin_iglesia', 'tesorero', 'pastor'
    ])
  );

ALTER POLICY "Roles autorizados aprueban o rechazan solicitudes ONG" ON public.solicitudes_gasto
  USING (
    ong_id = public.get_user_ong_id()
    AND public.has_any_role(ARRAY[
      'administrador', 'director', 'admin_iglesia', 'tesorero', 'pastor'
    ])
  )
  WITH CHECK (
    ong_id = public.get_user_ong_id()
    AND public.has_any_role(ARRAY[
      'administrador', 'director', 'admin_iglesia', 'tesorero', 'pastor'
    ])
  );

ALTER POLICY "Visualización de solicitudes según rol" ON public.solicitudes_gasto
  USING (
    ong_id = public.get_user_ong_id()
    AND (
      auth.uid() = solicitante_id
      OR public.has_any_role(ARRAY[
        'administrador', 'auditor', 'director', 'super_admin',
        'admin_iglesia', 'tesorero', 'pastor', 'auditor_iglesia'
      ])
    )
  );

-- -----------------------------------------------------------------------------
-- tasas_bcv
-- -----------------------------------------------------------------------------
ALTER POLICY "Administradores y directores actualizan tasas de su ONG" ON public.tasas_bcv
  USING (
    ong_id = public.get_user_ong_id()
    AND public.has_any_role(ARRAY['administrador', 'director', 'admin_iglesia', 'tesorero'])
  )
  WITH CHECK (
    ong_id = public.get_user_ong_id()
    AND public.has_any_role(ARRAY['administrador', 'director', 'admin_iglesia', 'tesorero'])
  );

ALTER POLICY "Administradores y directores eliminan tasas de su ONG" ON public.tasas_bcv
  USING (
    ong_id = public.get_user_ong_id()
    AND public.has_any_role(ARRAY['administrador', 'director', 'admin_iglesia', 'tesorero'])
  );

ALTER POLICY "Administradores y directores insertan tasas de su ONG" ON public.tasas_bcv
  WITH CHECK (
    ong_id = public.get_user_ong_id()
    AND public.has_any_role(ARRAY['administrador', 'director', 'admin_iglesia', 'tesorero'])
  );

-- -----------------------------------------------------------------------------
-- usuarios_perfiles
-- -----------------------------------------------------------------------------
-- A Usuario editing their own profile may only leave in it a role they already
-- hold. With one role per Usuario that is the old "role unchanged" rule.
ALTER POLICY "upd_perfiles_aislamiento" ON public.usuarios_perfiles
  USING (
    public.is_super_admin()
    OR (
      ong_id = public.get_user_ong_id()
      AND public.has_any_role(ARRAY['administrador', 'admin_iglesia'])
    )
    OR auth.uid() = id
  )
  WITH CHECK (
    public.is_super_admin()
    OR (
      ong_id = public.get_user_ong_id()
      AND public.has_any_role(ARRAY['administrador', 'admin_iglesia'])
    )
    OR (auth.uid() = id AND public.has_role(rol::text))
  );

-- -----------------------------------------------------------------------------
-- Contribution reports: approve and reject
-- -----------------------------------------------------------------------------
-- Same bodies as 20261121000000_ekklesia_finance_and_roles.sql except the
-- authorization. has_any_role() never returns NULL, so an authenticated Usuario
-- without a profile is now refused instead of slipping through a NULL check,
-- and the tenant comparison is null-safe for the same reason.
CREATE OR REPLACE FUNCTION public.aprobar_reporte_aporte(
  p_reporte_id UUID,
  p_tasa_bcv NUMERIC DEFAULT NULL,
  p_transaccion_id UUID DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID;
  v_user_ong UUID;
  v_es_super_admin BOOLEAN;
  v_reporte public.reportes_aportes%ROWTYPE;
  v_final_tasa NUMERIC;
  v_final_usd NUMERIC;
  v_final_ves NUMERIC;
  v_donante_label TEXT;
  v_new_donacion_id UUID;
BEGIN
  v_user_id := auth.uid();
  v_user_ong := public.get_user_ong_id();
  v_es_super_admin := public.is_super_admin();

  IF v_user_id IS NULL OR NOT (
    v_es_super_admin
    OR public.has_any_role(ARRAY['administrador', 'admin_iglesia', 'tesorero', 'director'])
  ) THEN
    RAISE EXCEPTION 'No autorizado para aprobar reportes de aportes.';
  END IF;

  SELECT * INTO v_reporte
  FROM public.reportes_aportes
  WHERE id = p_reporte_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Reporte de aporte no encontrado.';
  END IF;

  IF NOT v_es_super_admin AND v_reporte.ong_id IS DISTINCT FROM v_user_ong THEN
    RAISE EXCEPTION 'No autorizado para modificar reportes de otra organización.';
  END IF;

  IF v_reporte.estado <> 'pendiente' THEN
    RAISE EXCEPTION 'Este reporte ya fue procesado anteriormente.';
  END IF;

  v_final_tasa := COALESCE(p_tasa_bcv, v_reporte.tasa_bcv);
  IF v_reporte.moneda = 'VES' AND v_final_tasa IS NOT NULL AND v_final_tasa > 0 THEN
    v_final_ves := v_reporte.monto_original;
    v_final_usd := ROUND((v_reporte.monto_original / v_final_tasa)::NUMERIC, 2);
  ELSE
    v_final_usd := v_reporte.monto_usd;
    v_final_ves := v_reporte.monto_ves;
  END IF;

  IF v_reporte.es_anonimo THEN
    v_donante_label := 'Aporte Anónimo / Visitante';
  ELSIF v_reporte.miembro_id IS NOT NULL THEN
    SELECT COALESCE(NULLIF(BTRIM(CONCAT(nombre, ' ', apellido)), ''), v_reporte.nombre_aportante, 'Miembro de Iglesia')
    INTO v_donante_label
    FROM public.beneficiarios
    WHERE id = v_reporte.miembro_id;
  ELSE
    v_donante_label := COALESCE(NULLIF(BTRIM(v_reporte.nombre_aportante), ''), 'Visitante');
  END IF;

  INSERT INTO public.donaciones (
    ong_id,
    transaccion_id,
    donante,
    monto,
    descripcion,
    fecha,
    moneda,
    medio_pago,
    monto_original,
    tasa_bcv,
    monto_usd,
    monto_ves,
    created_by,
    categoria_aporte,
    referencia,
    banco_emisor,
    telefono_emisor,
    comprobante_url,
    miembro_id,
    cuenta_receptora_id,
    reporte_origen_id,
    actividad_o_responsable
  ) VALUES (
    v_reporte.ong_id,
    p_transaccion_id,
    v_donante_label,
    v_final_usd,
    CONCAT(
      UPPER(v_reporte.categoria_aporte),
      ' (', v_reporte.codigo_confirmacion, ')',
      CASE WHEN v_reporte.actividad_o_responsable IS NOT NULL THEN ' — ' || v_reporte.actividad_o_responsable ELSE '' END
    ),
    v_reporte.fecha_pago,
    v_reporte.moneda,
    v_reporte.medio_pago,
    v_reporte.monto_original,
    v_final_tasa,
    v_final_usd,
    v_final_ves,
    v_user_id,
    v_reporte.categoria_aporte,
    v_reporte.referencia,
    v_reporte.banco_emisor,
    v_reporte.telefono_emisor,
    v_reporte.comprobante_url,
    v_reporte.miembro_id,
    v_reporte.cuenta_receptora_id,
    v_reporte.id,
    v_reporte.actividad_o_responsable
  )
  RETURNING id INTO v_new_donacion_id;

  IF p_transaccion_id IS NOT NULL THEN
    UPDATE public.transacciones_bancarias
    SET estado = 'conciliado'::public.transaction_status
    WHERE id = p_transaccion_id
      AND ong_id = v_reporte.ong_id;
  END IF;

  UPDATE public.reportes_aportes
  SET estado = 'aprobado',
      tasa_bcv = v_final_tasa,
      monto_usd = v_final_usd,
      monto_ves = v_final_ves,
      verificado_por = v_user_id,
      verificado_at = TIMEZONE('utc'::text, NOW()),
      donacion_id = v_new_donacion_id
  WHERE id = p_reporte_id;

  RETURN v_new_donacion_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.rechazar_reporte_aporte(p_reporte_id UUID, p_motivo TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID;
  v_user_ong UUID;
  v_es_super_admin BOOLEAN;
  v_reporte public.reportes_aportes%ROWTYPE;
BEGIN
  v_user_id := auth.uid();
  v_user_ong := public.get_user_ong_id();
  v_es_super_admin := public.is_super_admin();

  IF v_user_id IS NULL OR NOT (
    v_es_super_admin
    OR public.has_any_role(ARRAY['administrador', 'admin_iglesia', 'tesorero', 'director'])
  ) THEN
    RAISE EXCEPTION 'No autorizado para rechazar reportes de aportes.';
  END IF;

  IF NULLIF(BTRIM(COALESCE(p_motivo, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Debe indicar un motivo de rechazo.';
  END IF;

  SELECT * INTO v_reporte
  FROM public.reportes_aportes
  WHERE id = p_reporte_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Reporte de aporte no encontrado.';
  END IF;

  IF NOT v_es_super_admin AND v_reporte.ong_id IS DISTINCT FROM v_user_ong THEN
    RAISE EXCEPTION 'No autorizado para modificar reportes de otra organización.';
  END IF;

  IF v_reporte.estado <> 'pendiente' THEN
    RAISE EXCEPTION 'Este reporte ya fue procesado anteriormente.';
  END IF;

  UPDATE public.reportes_aportes
  SET estado = 'rechazado',
      motivo_rechazo = BTRIM(p_motivo),
      verificado_por = v_user_id,
      verificado_at = TIMEZONE('utc'::text, NOW())
  WHERE id = p_reporte_id;
END;
$$;

-- CREATE OR REPLACE keeps the existing grants; restated so this file stands alone.
REVOKE ALL ON FUNCTION public.aprobar_reporte_aporte(UUID, NUMERIC, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.aprobar_reporte_aporte(UUID, NUMERIC, UUID) TO authenticated;
REVOKE ALL ON FUNCTION public.rechazar_reporte_aporte(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rechazar_reporte_aporte(UUID, TEXT) TO authenticated;

RESET lock_timeout;
RESET statement_timeout;
