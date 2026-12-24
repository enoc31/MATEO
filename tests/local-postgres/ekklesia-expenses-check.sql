-- =============================================================================
-- Local PostgreSQL verification suite for MATEO Ekklesia Expenses & Accounting
-- Covers:
--   1. Idempotent Chart of Accounts seed + bank subaccount sync (1.1.04.xx/1.1.05.xx)
--   2. Cash expense (contado): double-entry balance + atomic budget deduction + FK/trigger delete block
--   3. lider_ministerio -> tesorero approval & rejection workflow
--   4. Overdraft control (block without justification vs authorized with justification)
--   5. Accrued VES expense (por_pagar) + payment FX gain (4.1.07) & FX loss (5.5.05)
--   6. Annulment with contra-asiento(s) + immutability + budget restoration + deferred balance check + RLS
-- =============================================================================

-- Fixtures (inserted as postgres superuser)
INSERT INTO public.ongs (id, nombre) VALUES
  ('10000000-0000-0000-0000-000000000001', 'Iglesia Gracia Central'),
  ('20000000-0000-0000-0000-000000000002', 'Iglesia Otra Ciudad');

INSERT INTO public.usuarios_perfiles (id, ong_id, rol) VALUES
  ('10000000-0000-0000-0000-000000000011', '10000000-0000-0000-0000-000000000001', 'tesorero'),
  ('10000000-0000-0000-0000-000000000012', '10000000-0000-0000-0000-000000000001', 'lider_ministerio'),
  ('10000000-0000-0000-0000-000000000013', '10000000-0000-0000-0000-000000000001', 'pastor'),
  ('10000000-0000-0000-0000-000000000014', '10000000-0000-0000-0000-000000000001', 'auditor_iglesia'),
  ('20000000-0000-0000-0000-000000000021', '20000000-0000-0000-0000-000000000002', 'tesorero');

INSERT INTO public.cuentas_receptoras_iglesia (id, ong_id, tipo, banco, tipo_fondo, activa) VALUES
  ('10000000-0000-0000-0000-000000000101', '10000000-0000-0000-0000-000000000001', 'transferencia', 'Banesco', 'General', TRUE),
  ('10000000-0000-0000-0000-000000000102', '10000000-0000-0000-0000-000000000001', 'transferencia', 'Zelle BofA', 'General', TRUE);

SET ROLE authenticated;

DO $$
DECLARE
  v_ong_a CONSTANT UUID := '10000000-0000-0000-0000-000000000001';
  v_ong_b CONSTANT UUID := '20000000-0000-0000-0000-000000000002';
  v_tesorero_a CONSTANT UUID := '10000000-0000-0000-0000-000000000011';
  v_lider_a CONSTANT UUID := '10000000-0000-0000-0000-000000000012';
  v_pastor_a CONSTANT UUID := '10000000-0000-0000-0000-000000000013';
  v_auditor_a CONSTANT UUID := '10000000-0000-0000-0000-000000000014';
  v_tesorero_b CONSTANT UUID := '20000000-0000-0000-0000-000000000021';

  v_count_1 INTEGER;
  v_count_2 INTEGER;
  v_cta_caja_usd UUID;
  v_cta_banesco UUID;
  v_cta_zelle UUID;
  v_cta_cxp UUID;
  v_cta_servicios UUID;
  v_cta_mantenimiento UUID;
  v_cta_fx_gain UUID;
  v_cta_fx_loss UUID;

  v_presupuesto_serv UUID;
  v_presupuesto_mant UUID;

  v_res JSONB;
  v_gasto_id UUID;
  v_asiento_id UUID;
  v_asiento_pago_id UUID;
  v_gasto_lider_id UUID;
  v_gasto_rechazo_id UUID;
  v_gasto_fx_gain_id UUID;
  v_gasto_fx_loss_id UUID;
  v_manual_asiento_id UUID;

  v_sum_debe NUMERIC(15, 2);
  v_sum_haber NUMERIC(15, 2);
  v_line_count INTEGER;
  v_ejecutado NUMERIC(15, 2);
  v_fx_amount NUMERIC(15, 2);
BEGIN
  -- =========================================================================
  -- SCENARIO 1: Idempotent Chart of Accounts seed + bank subaccount sync
  -- =========================================================================
  PERFORM set_config('request.jwt.claim.sub', v_tesorero_a::TEXT, FALSE);
  PERFORM set_config('app.tenant_id', v_ong_a::TEXT, FALSE);
  PERFORM set_config('app.user_role', 'tesorero', FALSE);

  v_count_1 := public.seed_plan_cuentas_ekklesia(v_ong_a);
  v_count_2 := public.seed_plan_cuentas_ekklesia(v_ong_a);

  IF v_count_1 < 55 OR v_count_1 <> v_count_2 THEN
    RAISE EXCEPTION 'Seed idempotency failed: first=%, second=%', v_count_1, v_count_2;
  END IF;

  -- Cross-tenant seed must be rejected
  BEGIN
    PERFORM public.seed_plan_cuentas_ekklesia(v_ong_b);
    RAISE EXCEPTION 'Cross-tenant seed should have failed';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  SELECT id INTO v_cta_caja_usd FROM public.plan_cuentas_ekklesia WHERE ong_id = v_ong_a AND codigo = '1.1.01';
  SELECT id INTO v_cta_banesco FROM public.plan_cuentas_ekklesia WHERE ong_id = v_ong_a AND codigo = '1.1.04.01' AND cuenta_receptora_id = '10000000-0000-0000-0000-000000000101';
  SELECT id INTO v_cta_zelle FROM public.plan_cuentas_ekklesia WHERE ong_id = v_ong_a AND codigo = '1.1.05.01' AND cuenta_receptora_id = '10000000-0000-0000-0000-000000000102';
  SELECT id INTO v_cta_cxp FROM public.plan_cuentas_ekklesia WHERE ong_id = v_ong_a AND codigo = '2.1.01';
  SELECT id INTO v_cta_servicios FROM public.plan_cuentas_ekklesia WHERE ong_id = v_ong_a AND codigo = '5.2.02';
  SELECT id INTO v_cta_mantenimiento FROM public.plan_cuentas_ekklesia WHERE ong_id = v_ong_a AND codigo = '5.2.03';
  SELECT id INTO v_cta_fx_gain FROM public.plan_cuentas_ekklesia WHERE ong_id = v_ong_a AND codigo = '4.1.07';
  SELECT id INTO v_cta_fx_loss FROM public.plan_cuentas_ekklesia WHERE ong_id = v_ong_a AND codigo = '5.5.05';

  IF v_cta_caja_usd IS NULL OR v_cta_banesco IS NULL OR v_cta_zelle IS NULL
     OR v_cta_cxp IS NULL OR v_cta_servicios IS NULL OR v_cta_mantenimiento IS NULL
     OR v_cta_fx_gain IS NULL OR v_cta_fx_loss IS NULL THEN
    RAISE EXCEPTION 'Required seeded accounts or bank subaccounts are missing';
  END IF;

  -- =========================================================================
  -- SCENARIO 2: Cash expense (contado) -> double-entry + budget deduction
  -- =========================================================================
  INSERT INTO public.presupuestos_ekklesia (
    ong_id, cuenta_gasto_id, tipo_periodo, periodo, ministerio_o_fondo, monto_asignado
  ) VALUES (
    v_ong_a, v_cta_servicios, 'mensual', '2026-12', '', 500.00
  ) RETURNING id INTO v_presupuesto_serv;

  v_res := public.registrar_gasto_ekklesia(
    p_fecha_gasto => DATE '2026-12-04',
    p_descripcion => 'Pago factura electricidad templo',
    p_cuenta_gasto_id => v_cta_servicios,
    p_cuenta_contrapartida_id => v_cta_caja_usd,
    p_modalidad_pago => 'contado',
    p_moneda_original => 'USD',
    p_monto_original => 120.00,
    p_proveedor => 'Corpoelec'
  );

  v_gasto_id := (v_res->'gasto'->>'id')::UUID;
  v_asiento_id := (v_res->'asiento'->>'id')::UUID;

  IF (v_res->'gasto'->>'estado') <> 'contabilizado' OR v_asiento_id IS NULL THEN
    RAISE EXCEPTION 'Cash expense was not contabilizado immediately';
  END IF;

  SELECT COUNT(*), SUM(debe), SUM(haber)
  INTO v_line_count, v_sum_debe, v_sum_haber
  FROM public.asientos_lineas
  WHERE asiento_id = v_asiento_id;

  IF v_line_count <> 2 OR v_sum_debe <> 120.00 OR v_sum_haber <> 120.00 THEN
    RAISE EXCEPTION 'Double-entry mismatch on cash expense: lines=%, debe=%, haber=%', v_line_count, v_sum_debe, v_sum_haber;
  END IF;

  SELECT monto_ejecutado INTO v_ejecutado FROM public.presupuestos_ekklesia WHERE id = v_presupuesto_serv;
  IF v_ejecutado <> 120.00 THEN
    RAISE EXCEPTION 'Expected monto_ejecutado=120.00, got %', v_ejecutado;
  END IF;

  -- Deleting an account with ledger movements must fail
  BEGIN
    DELETE FROM public.plan_cuentas_ekklesia WHERE id = v_cta_servicios;
    RAISE EXCEPTION 'Deleting account with movements should have failed';
  EXCEPTION WHEN foreign_key_violation THEN NULL;
  END;

  -- =========================================================================
  -- SCENARIO 3: lider_ministerio -> tesorero approval & rejection workflow
  -- =========================================================================
  PERFORM set_config('request.jwt.claim.sub', v_lider_a::TEXT, FALSE);
  PERFORM set_config('app.user_role', 'lider_ministerio', FALSE);

  v_res := public.registrar_gasto_ekklesia(
    p_fecha_gasto => DATE '2026-12-05',
    p_descripcion => 'Servicio de agua potable',
    p_cuenta_gasto_id => v_cta_servicios,
    p_cuenta_contrapartida_id => v_cta_caja_usd,
    p_modalidad_pago => 'contado',
    p_moneda_original => 'USD',
    p_monto_original => 80.00
  );

  v_gasto_lider_id := (v_res->'gasto'->>'id')::UUID;

  IF (v_res->'gasto'->>'estado') <> 'pendiente_aprobacion'
     OR (v_res->'gasto'->>'asiento_gasto_id') IS NOT NULL THEN
    RAISE EXCEPTION 'lider_ministerio expense must stay pendiente_aprobacion without asiento';
  END IF;

  -- Budget must remain untouched (120.00)
  SELECT monto_ejecutado INTO v_ejecutado FROM public.presupuestos_ekklesia WHERE id = v_presupuesto_serv;
  IF v_ejecutado <> 120.00 THEN
    RAISE EXCEPTION 'lider_ministerio submission must not affect budget, got %', v_ejecutado;
  END IF;

  -- lider_ministerio cannot approve own expense
  BEGIN
    PERFORM public.aprobar_gasto_ekklesia(v_gasto_lider_id);
    RAISE EXCEPTION 'lider_ministerio should not be able to approve expense';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  -- Submit a second expense to test rejection
  v_res := public.registrar_gasto_ekklesia(
    p_fecha_gasto => DATE '2026-12-05',
    p_descripcion => 'Gasto sin factura válida',
    p_cuenta_gasto_id => v_cta_servicios,
    p_cuenta_contrapartida_id => v_cta_caja_usd,
    p_modalidad_pago => 'contado',
    p_moneda_original => 'USD',
    p_monto_original => 50.00
  );
  v_gasto_rechazo_id := (v_res->'gasto'->>'id')::UUID;

  -- Switch to tesorero: approve first, reject second
  PERFORM set_config('request.jwt.claim.sub', v_tesorero_a::TEXT, FALSE);
  PERFORM set_config('app.user_role', 'tesorero', FALSE);

  v_res := public.aprobar_gasto_ekklesia(v_gasto_lider_id);
  IF (v_res->'gasto'->>'estado') <> 'contabilizado' OR (v_res->'asiento'->>'id') IS NULL THEN
    RAISE EXCEPTION 'Approving lider_ministerio expense failed';
  END IF;

  SELECT monto_ejecutado INTO v_ejecutado FROM public.presupuestos_ekklesia WHERE id = v_presupuesto_serv;
  IF v_ejecutado <> 200.00 THEN
    RAISE EXCEPTION 'Expected monto_ejecutado=200.00 after approval, got %', v_ejecutado;
  END IF;

  v_res := public.rechazar_gasto_ekklesia(v_gasto_rechazo_id, 'Falta comprobante fiscal');
  IF (v_res->'gasto'->>'estado') <> 'rechazado' THEN
    RAISE EXCEPTION 'Rejection failed';
  END IF;

  SELECT monto_ejecutado INTO v_ejecutado FROM public.presupuestos_ekklesia WHERE id = v_presupuesto_serv;
  IF v_ejecutado <> 200.00 THEN
    RAISE EXCEPTION 'Rejected expense should not modify budget, got %', v_ejecutado;
  END IF;

  -- =========================================================================
  -- SCENARIO 4: Overdraft control (block vs authorized with justification)
  -- Remaining balance on 5.2.02 is 300.00 (500.00 - 200.00)
  -- =========================================================================
  BEGIN
    PERFORM public.registrar_gasto_ekklesia(
      p_fecha_gasto => DATE '2026-12-06',
      p_descripcion => 'Reparación urgente acometida eléctrica',
      p_cuenta_gasto_id => v_cta_servicios,
      p_cuenta_contrapartida_id => v_cta_caja_usd,
      p_modalidad_pago => 'contado',
      p_moneda_original => 'USD',
      p_monto_original => 350.00,
      p_autorizar_sobregiro => FALSE
    );
    RAISE EXCEPTION 'Overdraft without authorization should have failed';
  EXCEPTION WHEN check_violation THEN NULL;
  END;

  BEGIN
    PERFORM public.registrar_gasto_ekklesia(
      p_fecha_gasto => DATE '2026-12-06',
      p_descripcion => 'Reparación urgente acometida eléctrica',
      p_cuenta_gasto_id => v_cta_servicios,
      p_cuenta_contrapartida_id => v_cta_caja_usd,
      p_modalidad_pago => 'contado',
      p_moneda_original => 'USD',
      p_monto_original => 350.00,
      p_autorizar_sobregiro => TRUE,
      p_justificacion_sobregiro => '   '
    );
    RAISE EXCEPTION 'Overdraft with blank justification should have failed';
  EXCEPTION WHEN check_violation THEN NULL;
  END;

  v_res := public.registrar_gasto_ekklesia(
    p_fecha_gasto => DATE '2026-12-06',
    p_descripcion => 'Reparación urgente acometida eléctrica',
    p_cuenta_gasto_id => v_cta_servicios,
    p_cuenta_contrapartida_id => v_cta_caja_usd,
    p_modalidad_pago => 'contado',
    p_moneda_original => 'USD',
    p_monto_original => 350.00,
    p_autorizar_sobregiro => TRUE,
    p_justificacion_sobregiro => 'Emergencia eléctrica aprobada por junta'
  );

  IF (v_res->'gasto'->>'en_sobregiro')::BOOLEAN IS NOT TRUE THEN
    RAISE EXCEPTION 'Authorized overdraft must be flagged en_sobregiro=TRUE';
  END IF;

  SELECT monto_ejecutado INTO v_ejecutado FROM public.presupuestos_ekklesia WHERE id = v_presupuesto_serv;
  IF v_ejecutado <> 550.00 THEN
    RAISE EXCEPTION 'Expected monto_ejecutado=550.00 after overdraft, got %', v_ejecutado;
  END IF;

  -- =========================================================================
  -- SCENARIO 5: Accrued VES expense (por_pagar) + FX gain (4.1.07) & loss (5.5.05)
  -- =========================================================================
  INSERT INTO public.presupuestos_ekklesia (
    ong_id, cuenta_gasto_id, tipo_periodo, periodo, ministerio_o_fondo, monto_asignado
  ) VALUES (
    v_ong_a, v_cta_mantenimiento, 'mensual', '2026-12', '', 1000.00
  ) RETURNING id INTO v_presupuesto_mant;

  -- 5A: 4000 VES @ 40 BCV = 100.00 USD -> paid @ 50 BCV = 80.00 USD -> FX GAIN 20.00 USD (4.1.07)
  v_res := public.registrar_gasto_ekklesia(
    p_fecha_gasto => DATE '2026-12-07',
    p_descripcion => 'Pintura fachada templo',
    p_cuenta_gasto_id => v_cta_mantenimiento,
    p_cuenta_contrapartida_id => v_cta_cxp,
    p_modalidad_pago => 'por_pagar',
    p_moneda_original => 'VES',
    p_monto_original => 4000.00,
    p_tasa_bcv => 40.0000,
    p_proveedor => 'Ferretería Central'
  );
  v_gasto_fx_gain_id := (v_res->'gasto'->>'id')::UUID;

  IF (v_res->'gasto'->>'estado') <> 'pendiente_pago' OR (v_res->'gasto'->>'monto_usd')::NUMERIC <> 100.00 THEN
    RAISE EXCEPTION 'VES por_pagar expense setup failed';
  END IF;

  v_res := public.pagar_gasto_ekklesia(
    p_gasto_id => v_gasto_fx_gain_id,
    p_cuenta_banco_id => v_cta_banesco,
    p_fecha_pago => DATE '2026-12-10',
    p_tasa_bcv_pago => 50.0000,
    p_referencia_pago => 'REF-BAN-001'
  );
  v_asiento_pago_id := (v_res->'asiento_pago'->>'id')::UUID;

  IF (v_res->'gasto'->>'estado') <> 'pagado' OR (v_res->>'diferencial_cambiario_usd')::NUMERIC <> -20.00 THEN
    RAISE EXCEPTION 'FX gain payment failed: %', v_res;
  END IF;

  SELECT haber INTO v_fx_amount
  FROM public.asientos_lineas
  WHERE asiento_id = v_asiento_pago_id AND cuenta_id = v_cta_fx_gain;

  IF v_fx_amount <> 20.00 THEN
    RAISE EXCEPTION 'Expected 20.00 Haber on 4.1.07 (FX Gain), got %', v_fx_amount;
  END IF;

  SELECT COUNT(*), SUM(debe), SUM(haber)
  INTO v_line_count, v_sum_debe, v_sum_haber
  FROM public.asientos_lineas
  WHERE asiento_id = v_asiento_pago_id;

  IF v_line_count <> 3 OR v_sum_debe <> 100.00 OR v_sum_haber <> 100.00 THEN
    RAISE EXCEPTION 'FX gain payment entry unbalanced: lines=%, debe=%, haber=%', v_line_count, v_sum_debe, v_sum_haber;
  END IF;

  -- 5B: 4000 VES @ 50 BCV = 80.00 USD -> paid @ 40 BCV = 100.00 USD -> FX LOSS 20.00 USD (5.5.05)
  v_res := public.registrar_gasto_ekklesia(
    p_fecha_gasto => DATE '2026-12-08',
    p_descripcion => 'Plomería baños templo',
    p_cuenta_gasto_id => v_cta_mantenimiento,
    p_cuenta_contrapartida_id => v_cta_cxp,
    p_modalidad_pago => 'por_pagar',
    p_moneda_original => 'VES',
    p_monto_original => 4000.00,
    p_tasa_bcv => 50.0000
  );
  v_gasto_fx_loss_id := (v_res->'gasto'->>'id')::UUID;

  v_res := public.pagar_gasto_ekklesia(
    p_gasto_id => v_gasto_fx_loss_id,
    p_cuenta_banco_id => v_cta_banesco,
    p_fecha_pago => DATE '2026-12-11',
    p_tasa_bcv_pago => 40.0000,
    p_referencia_pago => 'REF-BAN-002'
  );
  v_asiento_pago_id := (v_res->'asiento_pago'->>'id')::UUID;

  IF (v_res->>'diferencial_cambiario_usd')::NUMERIC <> 20.00 THEN
    RAISE EXCEPTION 'FX loss payment failed: %', v_res;
  END IF;

  SELECT debe INTO v_fx_amount
  FROM public.asientos_lineas
  WHERE asiento_id = v_asiento_pago_id AND cuenta_id = v_cta_fx_loss;

  IF v_fx_amount <> 20.00 THEN
    RAISE EXCEPTION 'Expected 20.00 Debe on 5.5.05 (FX Loss), got %', v_fx_amount;
  END IF;

  SELECT monto_ejecutado INTO v_ejecutado FROM public.presupuestos_ekklesia WHERE id = v_presupuesto_mant;
  IF v_ejecutado <> 180.00 THEN
    RAISE EXCEPTION 'Expected monto_ejecutado=180.00 on 5.2.03, got %', v_ejecutado;
  END IF;

  -- =========================================================================
  -- SCENARIO 6: Annulment (contra-asiento) + immutability + budget restoration
  -- =========================================================================
  v_res := public.anular_gasto_ekklesia(v_gasto_fx_gain_id, 'Factura duplicada del proveedor');

  IF (v_res->'gasto'->>'estado') <> 'anulado'
     OR (v_res->>'asiento_reversa_gasto_id') IS NULL
     OR (v_res->>'asiento_reversa_pago_id') IS NULL THEN
    RAISE EXCEPTION 'Annulment did not create both contra-asientos: %', v_res;
  END IF;

  -- Budget on 5.2.03 must be restored from 180.00 to 80.00
  SELECT monto_ejecutado INTO v_ejecutado FROM public.presupuestos_ekklesia WHERE id = v_presupuesto_mant;
  IF v_ejecutado <> 80.00 THEN
    RAISE EXCEPTION 'Budget was not restored on annulment: expected 80.00, got %', v_ejecutado;
  END IF;

  -- Verify contra-asiento of payment is balanced (100.00 = 100.00)
  SELECT SUM(debe), SUM(haber)
  INTO v_sum_debe, v_sum_haber
  FROM public.asientos_lineas
  WHERE asiento_id = (v_res->>'asiento_reversa_pago_id')::UUID;

  IF v_sum_debe <> 100.00 OR v_sum_haber <> 100.00 THEN
    RAISE EXCEPTION 'Contra-asiento of payment is unbalanced: debe=%, haber=%', v_sum_debe, v_sum_haber;
  END IF;

  -- Immutability: modifying descripcion of an asiento must fail
  BEGIN
    UPDATE public.asientos_contables
    SET descripcion = 'Intento de alteración'
    WHERE id = v_asiento_id;
    RAISE EXCEPTION 'Updating asiento descripcion should have failed';
  EXCEPTION WHEN check_violation THEN NULL;
  END;

  -- Deferred double-entry balance trigger must reject unbalanced manual entry
  BEGIN
    INSERT INTO public.asientos_contables (
      ong_id, numero_asiento, fecha, descripcion, tipo, estado, creado_por
    ) VALUES (
      v_ong_a, public._ekklesia_next_asiento_numero(v_ong_a), DATE '2026-12-12', 'Asiento descuadrado', 'manual', 'contabilizado', v_tesorero_a
    ) RETURNING id INTO v_manual_asiento_id;

    INSERT INTO public.asientos_lineas (asiento_id, ong_id, cuenta_id, descripcion, debe, haber)
    VALUES
      (v_manual_asiento_id, v_ong_a, v_cta_servicios, 'Línea 1', 100.00, 0.00),
      (v_manual_asiento_id, v_ong_a, v_cta_caja_usd, 'Línea 2', 0.00, 90.00);

    SET CONSTRAINTS ALL IMMEDIATE;
    RAISE EXCEPTION 'Unbalanced manual asiento should have failed';
  EXCEPTION WHEN check_violation THEN NULL;
  END;

  -- Read-only roles (pastor & auditor_iglesia) can read Tenant A, cannot write
  PERFORM set_config('request.jwt.claim.sub', v_auditor_a::TEXT, FALSE);
  PERFORM set_config('app.user_role', 'auditor_iglesia', FALSE);

  IF (SELECT COUNT(*) FROM public.gastos_ekklesia WHERE ong_id = v_ong_a) < 4 THEN
    RAISE EXCEPTION 'auditor_iglesia should be able to read Tenant A expenses';
  END IF;

  BEGIN
    PERFORM public.registrar_gasto_ekklesia(
      p_fecha_gasto => DATE '2026-12-12',
      p_descripcion => 'Intento de auditor',
      p_cuenta_gasto_id => v_cta_servicios,
      p_cuenta_contrapartida_id => v_cta_caja_usd,
      p_modalidad_pago => 'contado',
      p_moneda_original => 'USD',
      p_monto_original => 10.00
    );
    RAISE EXCEPTION 'auditor_iglesia should not be able to register expenses';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  -- Flush deferred balance constraints while still in Tenant A context
  SET CONSTRAINTS ALL IMMEDIATE;

  -- Multi-tenant isolation: Tenant B cannot see Tenant A's expenses or ledger
  PERFORM set_config('request.jwt.claim.sub', v_tesorero_b::TEXT, FALSE);
  PERFORM set_config('app.tenant_id', v_ong_b::TEXT, FALSE);
  PERFORM set_config('app.user_role', 'tesorero', FALSE);

  IF (SELECT COUNT(*) FROM public.gastos_ekklesia) <> 0
     OR (SELECT COUNT(*) FROM public.asientos_contables) <> 0 THEN
    RAISE EXCEPTION 'Multi-tenant RLS isolation breach detected';
  END IF;
END
$$;

-- Verify trigger-level immutability even as table owner / superuser
RESET ROLE;

DO $$
DECLARE
  v_any_asiento UUID;
  v_any_linea UUID;
BEGIN
  SELECT id INTO v_any_asiento FROM public.asientos_contables LIMIT 1;
  SELECT id INTO v_any_linea FROM public.asientos_lineas LIMIT 1;

  BEGIN
    DELETE FROM public.asientos_contables WHERE id = v_any_asiento;
    RAISE EXCEPTION 'DELETE on asientos_contables should be blocked by immutability trigger';
  EXCEPTION WHEN check_violation THEN NULL;
  END;

  BEGIN
    UPDATE public.asientos_lineas SET debe = 999.99 WHERE id = v_any_linea;
    RAISE EXCEPTION 'UPDATE on asientos_lineas should be blocked by immutability trigger';
  EXCEPTION WHEN check_violation THEN NULL;
  END;

  BEGIN
    DELETE FROM public.asientos_lineas WHERE id = v_any_linea;
    RAISE EXCEPTION 'DELETE on asientos_lineas should be blocked by immutability trigger';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
END
$$;
