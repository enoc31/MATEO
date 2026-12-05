-- =============================================================================
-- MATEO Ekklesia - Resolve tenant for super_admin (ong_id NULL) in expense RPCs
-- Idempotent: CREATE OR REPLACE FUNCTION only
-- =============================================================================

SET lock_timeout = '5s';
SET statement_timeout = '30s';

CREATE OR REPLACE FUNCTION public.registrar_gasto_ekklesia(
  p_fecha_gasto DATE, p_descripcion TEXT, p_cuenta_gasto_id UUID, p_cuenta_contrapartida_id UUID,
  p_modalidad_pago TEXT, p_moneda_original TEXT, p_monto_original NUMERIC, p_tasa_bcv NUMERIC DEFAULT NULL,
  p_proveedor TEXT DEFAULT NULL, p_ministerio_o_fondo TEXT DEFAULT '', p_referencia_pago TEXT DEFAULT NULL,
  p_comprobante_url TEXT DEFAULT NULL, p_autorizar_sobregiro BOOLEAN DEFAULT FALSE, p_justificacion_sobregiro TEXT DEFAULT NULL
)
RETURNS JSONB LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_ong_id UUID := public.get_user_ong_id();
  v_role TEXT := public.get_user_role()::TEXT;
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
     OR v_role NOT IN ('admin_iglesia', 'administrador', 'super_admin', 'tesorero', 'lider_ministerio') THEN
    RAISE EXCEPTION 'No autorizado para registrar gastos en Ekklesia.' USING ERRCODE = '42501';
  END IF;
  IF p_fecha_gasto IS NULL OR NULLIF(BTRIM(COALESCE(p_descripcion, '')), '') IS NULL THEN
    RAISE EXCEPTION 'La fecha y descripciÃ³n del gasto son obligatorias.' USING ERRCODE = '22023';
  END IF;
  IF p_modalidad_pago NOT IN ('contado', 'por_pagar') THEN
    RAISE EXCEPTION 'Modalidad de pago invÃ¡lida. Use contado o por_pagar.' USING ERRCODE = '22023';
  END IF;
  IF p_moneda_original NOT IN ('USD', 'VES') THEN
    RAISE EXCEPTION 'Moneda invÃ¡lida. Use USD o VES.' USING ERRCODE = '22023';
  END IF;
  IF p_monto_original IS NULL OR p_monto_original <= 0 THEN
    RAISE EXCEPTION 'El monto del gasto debe ser mayor a cero.' USING ERRCODE = '22023';
  END IF;
  IF p_moneda_original = 'VES' THEN
    IF p_tasa_bcv IS NULL OR p_tasa_bcv <= 0 THEN
      RAISE EXCEPTION 'Debe indicar una tasa BCV vÃ¡lida (> 0) para gastos en VES.' USING ERRCODE = '22023';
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
    RAISE EXCEPTION 'La cuenta de gasto seleccionada no es vÃ¡lida, no es imputable o estÃ¡ inactiva.' USING ERRCODE = '23514';
  END IF;
  SELECT * INTO v_cuenta_contra FROM public.plan_cuentas_ekklesia WHERE id = p_cuenta_contrapartida_id AND ong_id = v_ong_id AND activa = TRUE;
  IF NOT FOUND OR NOT v_cuenta_contra.es_imputable THEN
    RAISE EXCEPTION 'La cuenta contrapartida seleccionada no es vÃ¡lida, no es imputable o estÃ¡ inactiva.' USING ERRCODE = '23514';
  END IF;
  IF p_modalidad_pago = 'contado' AND NOT (v_cuenta_contra.tipo = 'activo' AND v_cuenta_contra.codigo LIKE '1.1.%') THEN
    RAISE EXCEPTION 'Para gastos de contado, la contrapartida debe ser una cuenta de Activo Disponible (1.1.x).' USING ERRCODE = '23514';
  END IF;
  IF p_modalidad_pago = 'por_pagar' AND NOT (v_cuenta_contra.tipo = 'pasivo' AND v_cuenta_contra.codigo LIKE '2.1.%') THEN
    RAISE EXCEPTION 'Para gastos por pagar, la contrapartida debe ser una cuenta de Pasivo Corriente (2.1.x).' USING ERRCODE = '23514';
  END IF;

  v_codigo := public._ekklesia_next_gasto_codigo(v_ong_id, p_fecha_gasto);

  IF v_role = 'lider_ministerio' THEN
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
      RAISE EXCEPTION 'Sobregiro presupuestario detectado. Requiere autorizaciÃ³n explÃ­cita y justificaciÃ³n obligatoria.' USING ERRCODE = '23514';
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
  VALUES (v_ong_id, public._ekklesia_next_asiento_numero(v_ong_id), p_fecha_gasto, v_codigo || ' â€” ' || BTRIM(p_descripcion), 'gasto', 'gasto_ekklesia', v_gasto_id, 'contabilizado', v_user_id)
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
$$;

CREATE OR REPLACE FUNCTION public.aprobar_gasto_ekklesia(
  p_gasto_id UUID, p_autorizar_sobregiro BOOLEAN DEFAULT FALSE, p_justificacion_sobregiro TEXT DEFAULT NULL
)
RETURNS JSONB LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_ong_id UUID := public.get_user_ong_id();
  v_role TEXT := public.get_user_role()::TEXT;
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
     OR v_role NOT IN ('admin_iglesia', 'administrador', 'super_admin', 'tesorero') THEN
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
      RAISE EXCEPTION 'Sobregiro presupuestario detectado. Requiere autorizaciÃ³n explÃ­cita y justificaciÃ³n obligatoria.' USING ERRCODE = '23514';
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
  VALUES (v_ong_id, public._ekklesia_next_asiento_numero(v_ong_id), v_gasto.fecha_gasto, COALESCE(v_gasto.codigo, 'GAS') || ' â€” ' || v_gasto.descripcion, 'gasto', 'gasto_ekklesia', v_gasto.id, 'contabilizado', v_user_id)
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
$$;

CREATE OR REPLACE FUNCTION public.rechazar_gasto_ekklesia(p_gasto_id UUID, p_motivo TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_ong_id UUID := public.get_user_ong_id();
  v_role TEXT := public.get_user_role()::TEXT;
  v_gasto public.gastos_ekklesia%ROWTYPE;
BEGIN
  IF v_ong_id IS NULL AND public.is_super_admin() THEN
    SELECT ong_id INTO v_ong_id FROM public.gastos_ekklesia WHERE id = p_gasto_id;
  END IF;
  IF v_user_id IS NULL OR v_ong_id IS NULL
     OR v_role NOT IN ('admin_iglesia', 'administrador', 'super_admin', 'tesorero') THEN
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
$$;

CREATE OR REPLACE FUNCTION public.pagar_gasto_ekklesia(
  p_gasto_id UUID, p_cuenta_banco_id UUID, p_fecha_pago DATE, p_tasa_bcv_pago NUMERIC DEFAULT NULL, p_referencia_pago TEXT DEFAULT NULL
)
RETURNS JSONB LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_ong_id UUID := public.get_user_ong_id();
  v_role TEXT := public.get_user_role()::TEXT;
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
     OR v_role NOT IN ('admin_iglesia', 'administrador', 'super_admin', 'tesorero') THEN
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
      RAISE EXCEPTION 'Debe indicar una tasa BCV de pago vÃ¡lida (> 0) para cuentas por pagar en VES.' USING ERRCODE = '22023';
    END IF;
    v_monto_usd_pago := ROUND((v_gasto.monto_original / v_tasa_pago)::NUMERIC, 2);
  ELSE
    v_monto_usd_pago := v_gasto.monto_usd;
  END IF;
  IF v_monto_usd_pago <= 0 THEN RAISE EXCEPTION 'El monto equivalente de pago en USD debe ser mayor a cero.' USING ERRCODE = '22023'; END IF;

  v_diff := v_monto_usd_pago - v_gasto.monto_usd;

  INSERT INTO public.asientos_contables (ong_id, numero_asiento, fecha, descripcion, tipo, origen_tipo, origen_id, estado, creado_por)
  VALUES (v_ong_id, public._ekklesia_next_asiento_numero(v_ong_id), p_fecha_pago, 'Pago CxP ' || COALESCE(v_gasto.codigo, '') || ' â€” ' || v_gasto.descripcion, 'pago_cxp', 'gasto_ekklesia', v_gasto.id, 'contabilizado', v_user_id)
  RETURNING * INTO v_asiento_pago;

  IF v_diff = 0 THEN
    INSERT INTO public.asientos_lineas (asiento_id, ong_id, cuenta_id, descripcion, debe, haber) VALUES
      (v_asiento_pago.id, v_ong_id, v_gasto.cuenta_contrapartida_id, 'CancelaciÃ³n CxP: ' || v_gasto.descripcion, v_gasto.monto_usd, 0.00),
      (v_asiento_pago.id, v_ong_id, p_cuenta_banco_id, 'Desembolso: ' || v_gasto.descripcion, 0.00, v_monto_usd_pago);
  ELSIF v_diff < 0 THEN
    SELECT id INTO v_cuenta_fx_id FROM public.plan_cuentas_ekklesia WHERE ong_id = v_ong_id AND codigo = '4.1.07' AND activa = TRUE;
    IF v_cuenta_fx_id IS NULL THEN RAISE EXCEPTION 'Cuenta 4.1.07 (Ganancia por Diferencial Cambiario) no encontrada en el plan de cuentas.' USING ERRCODE = '23514'; END IF;
    INSERT INTO public.asientos_lineas (asiento_id, ong_id, cuenta_id, descripcion, debe, haber) VALUES
      (v_asiento_pago.id, v_ong_id, v_gasto.cuenta_contrapartida_id, 'CancelaciÃ³n CxP: ' || v_gasto.descripcion, v_gasto.monto_usd, 0.00),
      (v_asiento_pago.id, v_ong_id, p_cuenta_banco_id, 'Desembolso: ' || v_gasto.descripcion, 0.00, v_monto_usd_pago),
      (v_asiento_pago.id, v_ong_id, v_cuenta_fx_id, 'Ganancia por diferencial cambiario', 0.00, ABS(v_diff));
  ELSE
    SELECT id INTO v_cuenta_fx_id FROM public.plan_cuentas_ekklesia WHERE ong_id = v_ong_id AND codigo = '5.5.05' AND activa = TRUE;
    IF v_cuenta_fx_id IS NULL THEN RAISE EXCEPTION 'Cuenta 5.5.05 (PÃ©rdida por Diferencial Cambiario) no encontrada en el plan de cuentas.' USING ERRCODE = '23514'; END IF;
    INSERT INTO public.asientos_lineas (asiento_id, ong_id, cuenta_id, descripcion, debe, haber) VALUES
      (v_asiento_pago.id, v_ong_id, v_gasto.cuenta_contrapartida_id, 'CancelaciÃ³n CxP: ' || v_gasto.descripcion, v_gasto.monto_usd, 0.00),
      (v_asiento_pago.id, v_ong_id, v_cuenta_fx_id, 'PÃ©rdida por diferencial cambiario', v_diff, 0.00),
      (v_asiento_pago.id, v_ong_id, p_cuenta_banco_id, 'Desembolso: ' || v_gasto.descripcion, 0.00, v_monto_usd_pago);
  END IF;

  UPDATE public.gastos_ekklesia
  SET estado = 'pagado', asiento_pago_id = v_asiento_pago.id,
      referencia_pago = COALESCE(NULLIF(BTRIM(COALESCE(p_referencia_pago, '')), ''), referencia_pago)
  WHERE id = v_gasto.id AND ong_id = v_ong_id RETURNING * INTO v_gasto;

  RETURN jsonb_build_object('gasto', to_jsonb(v_gasto), 'asiento_pago', to_jsonb(v_asiento_pago), 'monto_usd_pago', v_monto_usd_pago, 'diferencial_cambiario_usd', v_diff);
END;
$$;

CREATE OR REPLACE FUNCTION public.anular_gasto_ekklesia(p_gasto_id UUID, p_motivo TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_ong_id UUID := public.get_user_ong_id();
  v_role TEXT := public.get_user_role()::TEXT;
  v_gasto public.gastos_ekklesia%ROWTYPE;
  v_rev_gasto_id UUID := NULL;
  v_rev_pago_id UUID := NULL;
BEGIN
  IF v_ong_id IS NULL AND public.is_super_admin() THEN
    SELECT ong_id INTO v_ong_id FROM public.gastos_ekklesia WHERE id = p_gasto_id;
  END IF;
  IF v_user_id IS NULL OR v_ong_id IS NULL
     OR v_role NOT IN ('admin_iglesia', 'administrador', 'super_admin', 'tesorero') THEN
    RAISE EXCEPTION 'Solo el Tesorero o Administrador de Iglesia puede anular gastos contabilizados.' USING ERRCODE = '42501';
  END IF;
  IF NULLIF(BTRIM(COALESCE(p_motivo, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Debe indicar un motivo de anulaciÃ³n.' USING ERRCODE = '22023';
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
$$;

RESET lock_timeout;
RESET statement_timeout;

