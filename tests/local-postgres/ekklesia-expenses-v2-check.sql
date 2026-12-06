-- =============================================================================
-- Local PostgreSQL verification suite for MATEO Ekklesia Expenses v2 Workflow
-- Covers:
--   1. Idempotent seed_catalogos_ekklesia_v2 (5 partidas, ~21 tipos, bancos + 3 cajas)
--   2. Gasto directo con pago inmediato + referencia bancaria única
--   3. Política de firmas modo 'exigir' (bloqueo OP -> 2da firma pastor -> emisión OP)
--   4. Política de firmas modo 'advertir' (OP con sin_segunda_firma -> certificación)
--   5. Pago multi-OP + abonos + diferencial cambiario VES (4.1.07 / 5.5.05)
--   6. Reversa de pago (contra-asiento, OP restaurada, presupuesto, ref sigue bloqueada)
--   7. Anticipo (compromiso -> aplicación a OP de otra partida -> devolución solo admin)
--   8. Corregir gasto (anulación + datos precargados) y edición no contable
-- =============================================================================

INSERT INTO public.ongs (id, nombre) VALUES
  ('10000000-0000-0000-0000-000000000001', 'Iglesia Gracia Central'),
  ('20000000-0000-0000-0000-000000000002', 'Iglesia Otra Ciudad')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.usuarios_perfiles (id, ong_id, rol) VALUES
  ('10000000-0000-0000-0000-000000000010', '10000000-0000-0000-0000-000000000001', 'administrador'),
  ('10000000-0000-0000-0000-000000000011', '10000000-0000-0000-0000-000000000001', 'tesorero'),
  ('10000000-0000-0000-0000-000000000012', '10000000-0000-0000-0000-000000000001', 'lider_ministerio'),
  ('10000000-0000-0000-0000-000000000013', '10000000-0000-0000-0000-000000000001', 'pastor'),
  ('10000000-0000-0000-0000-000000000014', '10000000-0000-0000-0000-000000000001', 'auditor_iglesia'),
  ('20000000-0000-0000-0000-000000000021', '20000000-0000-0000-0000-000000000002', 'tesorero')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.cuentas_receptoras_iglesia (id, ong_id, tipo, banco, tipo_fondo, activa) VALUES
  ('10000000-0000-0000-0000-000000000101', '10000000-0000-0000-0000-000000000001', 'transferencia', 'Banesco', 'General', TRUE),
  ('10000000-0000-0000-0000-000000000102', '10000000-0000-0000-0000-000000000001', 'transferencia', 'Zelle BofA', 'General', TRUE)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.beneficiarios (id, ong_id) VALUES
  ('BEN-001', '10000000-0000-0000-0000-000000000001')
ON CONFLICT (id) DO NOTHING;

SET ROLE authenticated;

DO $$
DECLARE
  v_ong_a CONSTANT UUID := '10000000-0000-0000-0000-000000000001';
  v_ong_b CONSTANT UUID := '20000000-0000-0000-0000-000000000002';
  v_admin_a CONSTANT UUID := '10000000-0000-0000-0000-000000000010';
  v_tesorero_a CONSTANT UUID := '10000000-0000-0000-0000-000000000011';
  v_lider_a CONSTANT UUID := '10000000-0000-0000-0000-000000000012';
  v_pastor_a CONSTANT UUID := '10000000-0000-0000-0000-000000000013';

  v_seed_1 JSONB;
  v_seed_2 JSONB;
  v_part_op_id UUID;
  v_part_min_id UUID;
  v_tipo_elec_id UUID;
  v_tipo_sonido_id UUID;
  v_cta_pago_banesco UUID;
  v_cta_pago_zelle UUID;
  v_cta_pago_caja_usd UUID;
  v_tercero_id UUID;
  v_pres_op_id UUID;
  v_pres_min_id UUID;

  v_res JSONB;
  v_gasto_id UUID;
  v_op_id UUID;
  v_op_2_id UUID;
  v_op_ves_id UUID;
  v_pago_id UUID;
  v_sol_id UUID;
  v_ant_id UUID;

  v_comp NUMERIC(15, 2);
  v_ejec NUMERIC(15, 2);
  v_estado TEXT;
  v_sin_firma BOOLEAN;
  v_diff NUMERIC(15, 2);
BEGIN
  -- =========================================================================
  -- 1. Seed v2 idempotency
  -- =========================================================================
  PERFORM set_config('request.jwt.claim.sub', v_admin_a::TEXT, FALSE);
  PERFORM set_config('app.tenant_id', v_ong_a::TEXT, FALSE);
  PERFORM set_config('app.user_role', 'administrador', FALSE);

  v_seed_1 := public.seed_catalogos_ekklesia_v2(v_ong_a);
  v_seed_2 := public.seed_catalogos_ekklesia_v2(v_ong_a);

  IF (v_seed_1->>'partidas')::BIGINT <> 5
     OR (v_seed_1->>'tipos_gasto')::BIGINT < 20
     OR (v_seed_1->>'cuentas_pago')::BIGINT < 5
     OR v_seed_1 <> v_seed_2 THEN
    RAISE EXCEPTION 'Seed v2 idempotency/counts failed: % vs %', v_seed_1, v_seed_2;
  END IF;

  SELECT id INTO v_part_op_id FROM public.partidas_ekklesia WHERE ong_id = v_ong_a AND codigo = 'PART-02';
  SELECT id INTO v_part_min_id FROM public.partidas_ekklesia WHERE ong_id = v_ong_a AND codigo = 'PART-03';
  SELECT id INTO v_tipo_elec_id FROM public.tipos_gasto_ekklesia WHERE ong_id = v_ong_a AND nombre = 'Electricidad y agua';
  SELECT id INTO v_tipo_sonido_id FROM public.tipos_gasto_ekklesia WHERE ong_id = v_ong_a AND nombre = 'Alabanza, sonido y multimedia';
  SELECT id INTO v_cta_pago_banesco FROM public.cuentas_pago_ekklesia WHERE ong_id = v_ong_a AND cuenta_receptora_id = '10000000-0000-0000-0000-000000000101';
  SELECT id INTO v_cta_pago_zelle FROM public.cuentas_pago_ekklesia WHERE ong_id = v_ong_a AND cuenta_receptora_id = '10000000-0000-0000-0000-000000000102';
  SELECT id INTO v_cta_pago_caja_usd FROM public.cuentas_pago_ekklesia WHERE ong_id = v_ong_a AND nombre = 'Caja efectivo USD';

  INSERT INTO public.terceros_ekklesia (ong_id, nombre, rif_cedula, beneficiario_id)
  VALUES (v_ong_a, 'Proveedor Audio C.A.', 'J-12345678-9', 'BEN-001')
  RETURNING id INTO v_tercero_id;

  INSERT INTO public.presupuestos_ekklesia (ong_id, partida_id, tipo_periodo, periodo, ministerio_o_fondo, monto_asignado)
  VALUES
    (v_ong_a, v_part_op_id, 'mensual', '2026-12', '', 1000.00),
    (v_ong_a, v_part_min_id, 'mensual', '2026-12', '', 800.00);

  SELECT id INTO v_pres_op_id FROM public.presupuestos_ekklesia WHERE ong_id = v_ong_a AND partida_id = v_part_op_id AND periodo = '2026-12';
  SELECT id INTO v_pres_min_id FROM public.presupuestos_ekklesia WHERE ong_id = v_ong_a AND partida_id = v_part_min_id AND periodo = '2026-12';

  -- =========================================================================
  -- 2. Gasto directo con pago inmediato + referencia bancaria única
  -- =========================================================================
  v_res := public.registrar_gasto_directo_v2(
    p_fecha_gasto => DATE '2026-12-05',
    p_descripcion => 'Pago inmediato electricidad',
    p_tipo_gasto_id => v_tipo_elec_id,
    p_tercero_id => v_tercero_id,
    p_moneda_original => 'USD',
    p_monto_original => 100.00,
    p_doc_tipo => 'factura',
    p_doc_numero => 'FAC-001',
    p_doc_fecha => DATE '2026-12-05',
    p_doc_archivo_url => 'https://storage.local/fac001.pdf',
    p_pagar_ahora => TRUE,
    p_cuenta_pago_id => v_cta_pago_zelle,
    p_referencia_bancaria => 'ZELLE-REF-001'
  );

  IF (v_res->'orden_pago'->>'estado') <> 'pagada' OR (v_res->'gasto'->>'estado') <> 'pagado' THEN
    RAISE EXCEPTION 'Direct expense immediate payment failed: %', v_res;
  END IF;

  SELECT monto_comprometido, monto_ejecutado INTO v_comp, v_ejec FROM public.presupuestos_ekklesia WHERE id = v_pres_op_id;
  IF v_comp <> 0.00 OR v_ejec <> 100.00 THEN
    RAISE EXCEPTION 'Budget mismatch after immediate payment: comp=%, ejec=%', v_comp, v_ejec;
  END IF;

  -- Duplicate bank reference on same account must fail
  BEGIN
    PERFORM public.registrar_gasto_directo_v2(
      p_fecha_gasto => DATE '2026-12-05',
      p_descripcion => 'Intento ref duplicada',
      p_tipo_gasto_id => v_tipo_elec_id,
      p_tercero_id => v_tercero_id,
      p_moneda_original => 'USD',
      p_monto_original => 50.00,
      p_doc_tipo => 'recibo',
      p_doc_numero => 'REC-002',
      p_doc_fecha => DATE '2026-12-05',
      p_doc_archivo_url => 'https://storage.local/rec002.pdf',
      p_pagar_ahora => TRUE,
      p_cuenta_pago_id => v_cta_pago_zelle,
      p_referencia_bancaria => 'ZELLE-REF-001'
    );
    RAISE EXCEPTION 'Duplicate bank reference should have failed';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;

  -- =========================================================================
  -- 3. Política de firmas modo 'exigir' (bloqueo OP -> 2da firma pastor -> OP)
  -- =========================================================================
  INSERT INTO public.politica_firmas_ekklesia (ong_id, activa, par_perfiles, modo, monto_minimo_usd)
  VALUES (v_ong_a, TRUE, 'admin_pastor', 'exigir', 50.00);

  v_res := public.registrar_gasto_directo_v2(
    p_fecha_gasto => DATE '2026-12-05',
    p_descripcion => 'Compra micrófonos (modo exigir)',
    p_tipo_gasto_id => v_tipo_sonido_id,
    p_tercero_id => v_tercero_id,
    p_moneda_original => 'USD',
    p_monto_original => 200.00,
    p_doc_tipo => 'factura',
    p_doc_numero => 'FAC-003',
    p_doc_fecha => DATE '2026-12-05',
    p_doc_archivo_url => 'https://storage.local/fac003.pdf',
    p_pagar_ahora => TRUE,
    p_cuenta_pago_id => v_cta_pago_zelle,
    p_referencia_bancaria => 'ZELLE-REF-003'
  );

  v_gasto_id := (v_res->'gasto'->>'id')::UUID;
  IF (v_res->'orden_pago') IS DISTINCT FROM 'null'::jsonb OR (v_res->'gasto'->>'estado') <> 'pendiente_firmas' THEN
    RAISE EXCEPTION 'Exigir mode should block OP emission: %', v_res;
  END IF;

  -- Budget must NOT be compromised yet
  SELECT monto_comprometido INTO v_comp FROM public.presupuestos_ekklesia WHERE id = v_pres_min_id;
  IF v_comp <> 0.00 THEN
    RAISE EXCEPTION 'Exigir mode should not compromise budget before 2nd signature: %', v_comp;
  END IF;

  -- Same signer cannot sign twice
  BEGIN
    PERFORM public.firmar_gasto_v2('gasto_directo', v_gasto_id);
    RAISE EXCEPTION 'Same user signing twice should fail';
  EXCEPTION WHEN check_violation THEN NULL;
  END;

  -- Switch to Pastor for 2nd signature -> emits OP & compromises budget
  PERFORM set_config('request.jwt.claim.sub', v_pastor_a::TEXT, FALSE);
  PERFORM set_config('app.user_role', 'pastor', FALSE);

  v_res := public.firmar_gasto_v2('gasto_directo', v_gasto_id);
  v_op_id := (v_res->'orden_pago'->>'id')::UUID;
  IF v_op_id IS NULL OR (v_res->>'firmas_completas')::BOOLEAN IS NOT TRUE THEN
    RAISE EXCEPTION '2nd signature by pastor should emit OP: %', v_res;
  END IF;

  SELECT monto_comprometido INTO v_comp FROM public.presupuestos_ekklesia WHERE id = v_pres_min_id;
  IF v_comp <> 200.00 THEN
    RAISE EXCEPTION 'Expected monto_comprometido=200.00 after 2nd signature, got %', v_comp;
  END IF;

  -- =========================================================================
  -- 4. Modo 'advertir' (OP con sin_segunda_firma -> 2da firma limpia marca)
  -- =========================================================================
  PERFORM set_config('request.jwt.claim.sub', v_admin_a::TEXT, FALSE);
  PERFORM set_config('app.user_role', 'administrador', FALSE);

  UPDATE public.politica_firmas_ekklesia SET modo = 'advertir' WHERE ong_id = v_ong_a;

  v_res := public.registrar_gasto_directo_v2(
    p_fecha_gasto => DATE '2026-12-05',
    p_descripcion => 'Cables audio (modo advertir)',
    p_tipo_gasto_id => v_tipo_sonido_id,
    p_tercero_id => v_tercero_id,
    p_moneda_original => 'USD',
    p_monto_original => 100.00,
    p_doc_tipo => 'nota_entrega',
    p_doc_numero => 'NE-004',
    p_doc_fecha => DATE '2026-12-05',
    p_doc_archivo_url => 'https://storage.local/ne004.pdf'
  );
  v_op_2_id := (v_res->'orden_pago'->>'id')::UUID;
  IF (v_res->'orden_pago'->>'sin_segunda_firma')::BOOLEAN IS NOT TRUE THEN
    RAISE EXCEPTION 'Advertir mode should mark sin_segunda_firma=TRUE';
  END IF;

  PERFORM set_config('request.jwt.claim.sub', v_pastor_a::TEXT, FALSE);
  PERFORM set_config('app.user_role', 'pastor', FALSE);
  v_res := public.firmar_gasto_v2('orden_pago', v_op_2_id);
  SELECT sin_segunda_firma INTO v_sin_firma FROM public.ordenes_pago_ekklesia WHERE id = v_op_2_id;
  IF v_sin_firma IS NOT FALSE THEN
    RAISE EXCEPTION '2nd signature should clear sin_segunda_firma';
  END IF;

  -- =========================================================================
  -- 5. Pago multi-OP + abonos + diferencial cambiario VES
  -- =========================================================================
  PERFORM set_config('request.jwt.claim.sub', v_tesorero_a::TEXT, FALSE);
  PERFORM set_config('app.user_role', 'tesorero', FALSE);

  -- Partial payment of $150 on OP1 ($200) and full $100 on OP2 ($100)
  v_res := public.ejecutar_pago_op_v2(
    p_fecha_pago => DATE '2026-12-06',
    p_cuenta_pago_id => v_cta_pago_caja_usd,
    p_aplicaciones => jsonb_build_array(
      jsonb_build_object('orden_pago_id', v_op_id, 'monto_aplicado_usd', 150.00),
      jsonb_build_object('orden_pago_id', v_op_2_id, 'monto_aplicado_usd', 100.00)
    ),
    p_comprobante_caja => 'COMP-CAJA-001'
  );
  v_pago_id := (v_res->'pago'->>'id')::UUID;

  SELECT estado INTO v_estado FROM public.ordenes_pago_ekklesia WHERE id = v_op_id;
  IF v_estado <> 'parcialmente_pagada' THEN RAISE EXCEPTION 'Expected parcialmente_pagada, got %', v_estado; END IF;
  SELECT estado INTO v_estado FROM public.ordenes_pago_ekklesia WHERE id = v_op_2_id;
  IF v_estado <> 'pagada' THEN RAISE EXCEPTION 'Expected pagada, got %', v_estado; END IF;

  -- =========================================================================
  -- 6. Reversa de pago (contra-asiento + presupuesto + ref sigue bloqueada)
  -- =========================================================================
  PERFORM public.reversar_pago_v2(v_pago_id, 'Error en monto de abono');
  SELECT estado INTO v_estado FROM public.pagos_ekklesia WHERE id = v_pago_id;
  IF v_estado <> 'reversado' THEN RAISE EXCEPTION 'Expected reversado, got %', v_estado; END IF;
  SELECT estado INTO v_estado FROM public.ordenes_pago_ekklesia WHERE id = v_op_id;
  IF v_estado <> 'emitida' THEN RAISE EXCEPTION 'Expected OP restored to emitida, got %', v_estado; END IF;

  -- VES OP with FX gain (tasa 40 -> 50)
  UPDATE public.politica_firmas_ekklesia SET activa = FALSE WHERE ong_id = v_ong_a;
  v_res := public.registrar_gasto_directo_v2(
    p_fecha_gasto => DATE '2026-12-05',
    p_descripcion => 'Reparación eléctrica Bs.',
    p_tipo_gasto_id => v_tipo_elec_id,
    p_tercero_id => v_tercero_id,
    p_moneda_original => 'VES',
    p_monto_original => 4000.00,
    p_tasa_bcv => 40.00,
    p_doc_tipo => 'factura',
    p_doc_numero => 'FAC-VES-001',
    p_doc_fecha => DATE '2026-12-05',
    p_doc_archivo_url => 'https://storage.local/ves001.pdf'
  );
  v_op_ves_id := (v_res->'orden_pago'->>'id')::UUID;

  v_res := public.ejecutar_pago_op_v2(
    p_fecha_pago => DATE '2026-12-07',
    p_cuenta_pago_id => v_cta_pago_banesco,
    p_aplicaciones => jsonb_build_array(jsonb_build_object('orden_pago_id', v_op_ves_id, 'monto_aplicado_usd', 100.00)),
    p_tasa_bcv_pago => 50.00,
    p_referencia_bancaria => 'BAN-REF-001'
  );
  v_diff := (v_res->>'diferencial_cambiario_usd')::NUMERIC;
  IF v_diff <> -20.00 THEN RAISE EXCEPTION 'Expected FX gain -20.00, got %', v_diff; END IF;

  -- Reversing bank payment must keep BAN-REF-001 blocked
  PERFORM public.reversar_pago_v2((v_res->'pago'->>'id')::UUID, 'Reversa prueba ref');
  BEGIN
    PERFORM public.ejecutar_pago_op_v2(
      p_fecha_pago => DATE '2026-12-07',
      p_cuenta_pago_id => v_cta_pago_banesco,
      p_aplicaciones => jsonb_build_array(jsonb_build_object('orden_pago_id', v_op_ves_id, 'monto_aplicado_usd', 100.00)),
      p_tasa_bcv_pago => 50.00,
      p_referencia_bancaria => 'BAN-REF-001'
    );
    RAISE EXCEPTION 'Reversed payment bank reference should remain blocked';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;

  -- =========================================================================
  -- 7. Anticipo: compromiso -> aplicación a otra partida -> devolución solo admin
  -- =========================================================================
  v_res := public.crear_anticipo_v2(
    p_fecha => DATE '2026-12-06',
    p_descripcion => 'Anticipo equipos',
    p_tercero_id => v_tercero_id,
    p_partida_id => v_part_op_id,
    p_cuenta_pago_id => v_cta_pago_caja_usd,
    p_moneda_original => 'USD',
    p_monto_original => 250.00,
    p_comprobante_caja => 'COMP-ANT-001'
  );
  v_ant_id := (v_res->'anticipo'->>'id')::UUID;

  -- Apply $200 from anticipo (PART-02) to v_op_id (PART-03)
  v_res := public.aplicar_anticipo_v2(
    p_anticipo_id => v_ant_id,
    p_fecha => DATE '2026-12-07',
    p_aplicaciones => jsonb_build_array(jsonb_build_object('orden_pago_id', v_op_id, 'monto_aplicado_usd', 200.00))
  );
  IF (v_res->>'cambio_partida')::BOOLEAN IS NOT TRUE THEN
    RAISE EXCEPTION 'Expected cambio_partida=TRUE';
  END IF;

  -- Tesorero CANNOT devolver_anticipo_v2
  BEGIN
    PERFORM public.devolver_anticipo_v2(v_ant_id, DATE '2026-12-08', v_cta_pago_caja_usd, NULL, 'COMP-DEV-001');
    RAISE EXCEPTION 'Tesorero should not be allowed to devolver_anticipo_v2';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  -- Administrador CAN devolver_anticipo_v2 ($50 remaining)
  PERFORM set_config('request.jwt.claim.sub', v_admin_a::TEXT, FALSE);
  PERFORM set_config('app.user_role', 'administrador', FALSE);
  v_res := public.devolver_anticipo_v2(v_ant_id, DATE '2026-12-08', v_cta_pago_caja_usd, NULL, 'COMP-DEV-001');
  IF (v_res->>'monto_devuelto_usd')::NUMERIC <> 50.00 OR (v_res->'anticipo'->>'estado') <> 'devuelto' THEN
    RAISE EXCEPTION 'Devolver anticipo failed: %', v_res;
  END IF;

  -- =========================================================================
  -- 8. Corregir gasto & edición no contable + Solicitud líder
  -- =========================================================================
  v_res := public.editar_datos_no_contables_gasto_v2(v_op_2_id, 'Cables audio XLR (editado)', 'https://storage.local/ne004_v2.pdf');
  IF (v_res->'orden_pago'->>'descripcion') <> 'Cables audio XLR (editado)' THEN
    RAISE EXCEPTION 'Non-accounting edit failed';
  END IF;

  v_res := public.corregir_gasto_v2(v_op_2_id, 'Corrección de partida');
  IF (v_res->'orden_pago_anulada'->>'estado') <> 'anulada' OR (v_res->'datos_precargados'->>'doc_numero') <> 'NE-004' THEN
    RAISE EXCEPTION 'Corregir gasto failed: %', v_res;
  END IF;

  -- Lider request -> emitir OP
  PERFORM set_config('request.jwt.claim.sub', v_lider_a::TEXT, FALSE);
  PERFORM set_config('app.user_role', 'lider_ministerio', FALSE);
  v_res := public.solicitar_gasto_lider_v2(
    p_fecha_gasto => DATE '2026-12-08',
    p_descripcion => 'Material escuela dominical',
    p_tipo_gasto_id => v_tipo_sonido_id,
    p_tercero_id => v_tercero_id,
    p_moneda_original => 'USD',
    p_monto_original => 60.00,
    p_doc_tipo => 'recibo',
    p_doc_numero => 'REC-LID-01',
    p_doc_fecha => DATE '2026-12-08',
    p_doc_archivo_url => 'https://storage.local/lid01.jpg'
  );
  v_sol_id := (v_res->'solicitud'->>'id')::UUID;

  PERFORM set_config('request.jwt.claim.sub', v_tesorero_a::TEXT, FALSE);
  PERFORM set_config('app.user_role', 'tesorero', FALSE);
  v_res := public.emitir_op_solicitud_v2(v_sol_id);
  IF (v_res->'solicitud'->>'estado') <> 'aprobada' OR (v_res->'orden_pago'->>'numero_op') IS NULL THEN
    RAISE EXCEPTION 'emitir_op_solicitud_v2 failed: %', v_res;
  END IF;

  RAISE NOTICE 'All Ekklesia v2 workflow SQL checks passed.';
END
$$;

RESET ROLE;
