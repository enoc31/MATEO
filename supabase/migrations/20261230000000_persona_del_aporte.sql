-- Tesorería relates a contribution report to its Persona when reviewing it, by
-- the cédula written in the report. The public form registers the report without
-- a Persona, and the approval records her.
SET lock_timeout = '2s';
SET statement_timeout = '30s';

-- -----------------------------------------------------------------------------
-- The Persona of each pending report
-- -----------------------------------------------------------------------------
-- SECURITY INVOKER: a Usuario only gets the reports and the Personas that RLS
-- lets them read. Without p_ong_id, those of every organization they read.
--
-- Cédulas are compared without case or punctuation. One with a letter must be the
-- same (V-123 is not E-123); one without it is compared by its digits. The same
-- letter wins over digits alone, and digits alone relate one Persona or none.
-- financeApi.ts has the same rule for Modo Demostración.
--
-- MATERIALIZED: each cédula is cleaned once, whatever plan the join gets.
CREATE FUNCTION public.personas_de_aportes(p_ong_id UUID DEFAULT NULL)
RETURNS TABLE (reporte_id UUID, miembro_id TEXT)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  WITH reportes AS MATERIALIZED (
    SELECT r.id, r.ong_id, limpia.cedula, regexp_replace(limpia.cedula, '[^0-9]', '', 'g') AS digitos
    FROM public.reportes_aportes r
    CROSS JOIN LATERAL (
      SELECT upper(regexp_replace(r.cedula_aportante, '[^0-9A-Za-z]', '', 'g')) AS cedula
    ) limpia
    WHERE r.estado = 'pendiente'
      AND NOT r.es_anonimo
      AND r.miembro_id IS NULL
      AND (p_ong_id IS NULL OR r.ong_id = p_ong_id)
      AND length(limpia.cedula) >= 4
  ),
  fichas AS MATERIALIZED (
    SELECT b.id, b.ong_id, b.created_at, limpia.cedula,
      regexp_replace(limpia.cedula, '[^0-9]', '', 'g') AS digitos,
      limpia.cedula ~ '[A-Z]' AS con_letra
    FROM public.beneficiarios b
    CROSS JOIN LATERAL (
      SELECT upper(regexp_replace(b.cedula, '[^0-9A-Za-z]', '', 'g')) AS cedula
    ) limpia
    WHERE p_ong_id IS NULL OR b.ong_id = p_ong_id
  ),
  posibles AS (
    SELECT r.id AS reporte_id, f.id AS miembro_id, f.con_letra, f.created_at,
      count(*) FILTER (WHERE NOT f.con_letra) OVER (PARTITION BY r.id) AS sin_letra
    FROM reportes r
    JOIN fichas f ON f.ong_id = r.ong_id AND f.digitos = r.digitos
    WHERE r.digitos <> ''
      AND (f.cedula = r.cedula OR NOT f.con_letra)
  )
  SELECT DISTINCT ON (p.reporte_id) p.reporte_id, p.miembro_id
  FROM posibles p
  WHERE p.con_letra OR p.sin_letra = 1
  ORDER BY p.reporte_id, p.con_letra DESC, p.created_at DESC, p.miembro_id;
$$;

REVOKE ALL ON FUNCTION public.personas_de_aportes(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.personas_de_aportes(UUID) TO authenticated;

-- -----------------------------------------------------------------------------
-- The public form
-- -----------------------------------------------------------------------------
-- Kept for the versions of the app that call it, which then ask for the name of
-- whoever contributes.
CREATE OR REPLACE FUNCTION public.buscar_miembro_para_aporte(p_ong_id UUID, p_cedula TEXT)
RETURNS JSONB
LANGUAGE sql
IMMUTABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT pg_catalog.jsonb_build_object('encontrado', FALSE);
$$;

-- As 20261121210018_fix_public_rate_and_rpc.sql, without the Persona:
-- p_miembro_id stays for the versions of the app that send it, and is not used.
CREATE OR REPLACE FUNCTION public.registrar_reporte_aporte(
  p_ong_id UUID,
  p_cuenta_receptora_id UUID DEFAULT NULL,
  p_miembro_id TEXT DEFAULT NULL,
  p_es_anonimo BOOLEAN DEFAULT false,
  p_nombre_aportante TEXT DEFAULT NULL,
  p_telefono_aportante TEXT DEFAULT NULL,
  p_cedula_aportante TEXT DEFAULT NULL,
  p_categoria_aporte TEXT DEFAULT 'diezmo',
  p_moneda TEXT DEFAULT 'VES',
  p_monto_original NUMERIC DEFAULT 0,
  p_tasa_bcv NUMERIC DEFAULT NULL,
  p_monto_usd NUMERIC DEFAULT 0,
  p_monto_ves NUMERIC DEFAULT NULL,
  p_medio_pago TEXT DEFAULT 'pago_movil',
  p_banco_emisor TEXT DEFAULT NULL,
  p_telefono_emisor TEXT DEFAULT NULL,
  p_referencia TEXT DEFAULT NULL,
  p_sin_referencia_mismo_banco BOOLEAN DEFAULT false,
  p_fecha_pago DATE DEFAULT CURRENT_DATE,
  p_actividad_o_responsable TEXT DEFAULT NULL,
  p_comprobante_url TEXT DEFAULT NULL,
  p_codigo_confirmacion TEXT DEFAULT NULL
)
RETURNS public.reportes_aportes
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_codigo TEXT;
  v_row public.reportes_aportes;
BEGIN
  IF p_ong_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.ongs WHERE id = p_ong_id) THEN
    RAISE EXCEPTION 'La iglesia u organización indicada no existe.';
  END IF;

  IF p_monto_original IS NULL OR p_monto_original <= 0 THEN
    RAISE EXCEPTION 'El monto del aporte debe ser mayor a 0.';
  END IF;

  IF p_monto_usd IS NULL OR p_monto_usd <= 0 THEN
    RAISE EXCEPTION 'El monto equivalente en USD debe ser mayor a 0.';
  END IF;

  IF p_cuenta_receptora_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM public.cuentas_receptoras_iglesia
    WHERE id = p_cuenta_receptora_id AND ong_id = p_ong_id
  ) THEN
    RAISE EXCEPTION 'La cuenta receptora seleccionada no pertenece a esta iglesia.';
  END IF;

  v_codigo := COALESCE(
    NULLIF(TRIM(p_codigo_confirmacion), ''),
    'APO-' || UPPER(SUBSTRING(REPLACE(gen_random_uuid()::text, '-', '') FROM 1 FOR 6))
  );

  INSERT INTO public.reportes_aportes (
    ong_id,
    cuenta_receptora_id,
    es_anonimo,
    nombre_aportante,
    telefono_aportante,
    cedula_aportante,
    categoria_aporte,
    moneda,
    monto_original,
    tasa_bcv,
    monto_usd,
    monto_ves,
    medio_pago,
    banco_emisor,
    telefono_emisor,
    referencia,
    sin_referencia_mismo_banco,
    fecha_pago,
    actividad_o_responsable,
    comprobante_url,
    codigo_confirmacion,
    estado
  )
  VALUES (
    p_ong_id,
    p_cuenta_receptora_id,
    COALESCE(p_es_anonimo, false),
    CASE WHEN COALESCE(p_es_anonimo, false) THEN NULL ELSE NULLIF(TRIM(p_nombre_aportante), '') END,
    CASE WHEN COALESCE(p_es_anonimo, false) THEN NULL ELSE NULLIF(TRIM(p_telefono_aportante), '') END,
    CASE WHEN COALESCE(p_es_anonimo, false) THEN NULL ELSE NULLIF(TRIM(p_cedula_aportante), '') END,
    p_categoria_aporte,
    p_moneda,
    p_monto_original,
    p_tasa_bcv,
    p_monto_usd,
    p_monto_ves,
    p_medio_pago,
    NULLIF(TRIM(p_banco_emisor), ''),
    NULLIF(TRIM(p_telefono_emisor), ''),
    NULLIF(TRIM(p_referencia), ''),
    COALESCE(p_sin_referencia_mismo_banco, false),
    COALESCE(p_fecha_pago, CURRENT_DATE),
    NULLIF(TRIM(p_actividad_o_responsable), ''),
    NULLIF(TRIM(p_comprobante_url), ''),
    v_codigo,
    'pendiente'
  )
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

-- No version of the app calls crear_reporte_aporte any more.
DO $$
DECLARE
  v_funcion REGPROCEDURE;
BEGIN
  FOR v_funcion IN
    SELECT p.oid::regprocedure
    FROM pg_catalog.pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'crear_reporte_aporte'
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', v_funcion);
  END LOOP;
END;
$$;

ALTER POLICY "reportes_aportes_public_insert" ON public.reportes_aportes
  WITH CHECK (
    estado = 'pendiente'
    AND ong_id IS NOT NULL
    AND miembro_id IS NULL
  );

-- -----------------------------------------------------------------------------
-- Approval records the Persona
-- -----------------------------------------------------------------------------
-- As 20261207010000_has_role_politicas_base.sql, with the Persona of the cédula.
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

  IF v_reporte.miembro_id IS NULL THEN
    SELECT p.miembro_id INTO v_reporte.miembro_id
    FROM public.personas_de_aportes(v_reporte.ong_id) p
    WHERE p.reporte_id = v_reporte.id;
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
      miembro_id = v_reporte.miembro_id,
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

RESET lock_timeout;
RESET statement_timeout;
