-- =============================================================================
-- What Tesorería writes in an internal income reaches the approved income
-- =============================================================================
-- An income that Tesorería registers, and each category of a cash count, waits
-- as a pending report. reportes_aportes has no place for everything written in
-- it, which goes in aportes_internos: the description of the count, who
-- registered it, and the amount in EUR or COP.
--
-- The reports that are already there do not change.
-- =============================================================================

SET lock_timeout = '5s';
SET statement_timeout = '30s';

CREATE TABLE public.aportes_internos (
  reporte_id UUID PRIMARY KEY REFERENCES public.reportes_aportes(id) ON DELETE CASCADE,
  descripcion TEXT NOT NULL CHECK (char_length(descripcion) BETWEEN 1 AND 4096),
  registrado_por UUID REFERENCES public.usuarios_perfiles(id) ON DELETE SET NULL,
  -- Only in a currency that reportes_aportes does not have. There it is in USD.
  divisa TEXT CHECK (divisa IN ('EUR', 'COP')),
  monto_divisa NUMERIC(15, 2) CHECK (monto_divisa > 0),
  tasa_divisa NUMERIC(14, 4) CHECK (tasa_divisa > 0),
  CONSTRAINT aportes_internos_divisa_completa CHECK (num_nulls(divisa, monto_divisa, tasa_divisa) IN (0, 3))
);

COMMENT ON TABLE public.aportes_internos IS
  'What Tesorería wrote in a report of its own. Only registrar_aporte_interno() writes it.';

ALTER TABLE public.aportes_internos ENABLE ROW LEVEL SECURITY;

-- Whoever reads the report in its table: not a Pastor of an Iglesia, who reads
-- aportes_sin_cedula.
CREATE POLICY "aportes_internos_lectura" ON public.aportes_internos
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.reportes_aportes r WHERE r.id = reporte_id));

REVOKE ALL ON public.aportes_internos FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.aportes_internos TO authenticated;

-- -----------------------------------------------------------------------------
-- Registering
-- -----------------------------------------------------------------------------
-- SECURITY DEFINER: it writes a report with its Persona, which the table does
-- not take from a request. The Usuario and the organization come from the
-- session. p_tasa is USD for each EUR, and COP or VES for each USD.
CREATE FUNCTION public.registrar_aporte_interno(
  p_nombre_aportante TEXT,
  p_descripcion TEXT,
  p_categoria_aporte TEXT,
  p_moneda TEXT,
  p_monto_original NUMERIC,
  p_tasa NUMERIC,
  p_medio_pago TEXT,
  p_fecha_pago DATE,
  p_miembro_id TEXT DEFAULT NULL,
  p_cuenta_receptora_id UUID DEFAULT NULL,
  p_referencia TEXT DEFAULT NULL,
  p_banco_emisor TEXT DEFAULT NULL,
  p_telefono_emisor TEXT DEFAULT NULL,
  p_actividad_o_responsable TEXT DEFAULT NULL,
  p_comprobante_url TEXT DEFAULT NULL
)
RETURNS public.reportes_aportes
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_ong_id UUID := public.get_user_ong_id();
  v_en_divisa BOOLEAN := COALESCE(p_moneda IN ('EUR', 'COP'), false);
  v_monto NUMERIC(15, 2);
  v_tasa NUMERIC(14, 4);
  v_usd NUMERIC(15, 2);
  v_ves NUMERIC(15, 2);
  v_reporte public.reportes_aportes;
BEGIN
  IF v_ong_id IS NULL
    OR NOT public.has_any_role(ARRAY['administrador', 'admin_iglesia', 'tesorero', 'director']) THEN
    RAISE EXCEPTION 'No autorizado para registrar ingresos.' USING ERRCODE = '42501';
  END IF;

  -- NaN is greater than any number.
  IF p_monto_original IS NULL OR NOT (p_monto_original > 0 AND p_monto_original < 'Infinity')
    OR NOT COALESCE(p_tasa > 0 AND p_tasa < 'Infinity', true) THEN
    RAISE EXCEPTION 'El monto y la tasa deben ser mayores a 0.' USING ERRCODE = '22023';
  END IF;
  v_monto := p_monto_original;
  v_tasa := p_tasa;

  CASE p_moneda
    WHEN 'USD' THEN
      v_usd := v_monto;
      v_ves := v_monto * v_tasa;
    WHEN 'VES' THEN
      v_usd := v_monto / NULLIF(v_tasa, 0);
      v_ves := v_monto;
    WHEN 'EUR' THEN
      v_usd := v_monto * v_tasa;
    WHEN 'COP' THEN
      v_usd := v_monto / NULLIF(v_tasa, 0);
    ELSE
      RAISE EXCEPTION 'La moneda no es válida.' USING ERRCODE = '22023';
  END CASE;
  IF v_usd IS NULL OR v_usd <= 0 THEN
    RAISE EXCEPTION 'Falta la tasa, o el monto no llega a un centavo de dólar.' USING ERRCODE = '22023';
  END IF;

  IF p_miembro_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.beneficiarios b WHERE b.id = p_miembro_id AND b.ong_id = v_ong_id
  ) THEN
    RAISE EXCEPTION 'La Persona no pertenece a la organización.' USING ERRCODE = '22023';
  END IF;
  IF p_cuenta_receptora_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.cuentas_receptoras_iglesia c
    WHERE c.id = p_cuenta_receptora_id AND c.ong_id = v_ong_id
  ) THEN
    RAISE EXCEPTION 'La cuenta receptora no pertenece a la organización.' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.reportes_aportes (
    ong_id, codigo_confirmacion, estado, es_anonimo, nombre_aportante, miembro_id, cuenta_receptora_id,
    categoria_aporte, moneda, monto_original, tasa_bcv, monto_usd, monto_ves,
    medio_pago, referencia, banco_emisor, telefono_emisor, fecha_pago, actividad_o_responsable, comprobante_url
  ) VALUES (
    v_ong_id,
    'APO-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6)),
    'pendiente',
    false,
    NULLIF(btrim(p_nombre_aportante), ''),
    p_miembro_id,
    p_cuenta_receptora_id,
    p_categoria_aporte,
    CASE WHEN v_en_divisa THEN 'USD' ELSE p_moneda END,
    CASE WHEN v_en_divisa THEN v_usd ELSE v_monto END,
    CASE WHEN NOT v_en_divisa THEN v_tasa END,
    v_usd,
    v_ves,
    p_medio_pago,
    NULLIF(btrim(p_referencia), ''),
    NULLIF(btrim(p_banco_emisor), ''),
    NULLIF(btrim(p_telefono_emisor), ''),
    p_fecha_pago,
    NULLIF(btrim(p_actividad_o_responsable), ''),
    NULLIF(btrim(p_comprobante_url), '')
  )
  RETURNING * INTO v_reporte;

  INSERT INTO public.aportes_internos (reporte_id, descripcion, registrado_por, divisa, monto_divisa, tasa_divisa)
  VALUES (
    v_reporte.id,
    btrim(p_descripcion),
    auth.uid(),
    CASE WHEN v_en_divisa THEN p_moneda END,
    CASE WHEN v_en_divisa THEN v_monto END,
    CASE WHEN v_en_divisa THEN v_tasa END
  );

  RETURN v_reporte;
END;
$$;

REVOKE ALL ON FUNCTION public.registrar_aporte_interno(
  TEXT, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, TEXT, DATE, TEXT, UUID, TEXT, TEXT, TEXT, TEXT, TEXT
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.registrar_aporte_interno(
  TEXT, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, TEXT, DATE, TEXT, UUID, TEXT, TEXT, TEXT, TEXT, TEXT
) TO authenticated;

-- -----------------------------------------------------------------------------
-- Approval
-- -----------------------------------------------------------------------------
-- As 20261230000000_persona_del_aporte.sql, with the detail of an internal income.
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
  v_interno public.aportes_internos%ROWTYPE;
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

  SELECT * INTO v_interno
  FROM public.aportes_internos
  WHERE reporte_id = v_reporte.id;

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
    COALESCE(v_interno.descripcion, CONCAT(
      UPPER(v_reporte.categoria_aporte),
      ' (', v_reporte.codigo_confirmacion, ')',
      CASE WHEN v_reporte.actividad_o_responsable IS NOT NULL THEN ' — ' || v_reporte.actividad_o_responsable ELSE '' END
    )),
    v_reporte.fecha_pago,
    COALESCE(v_interno.divisa, v_reporte.moneda),
    v_reporte.medio_pago,
    COALESCE(v_interno.monto_divisa, v_reporte.monto_original),
    COALESCE(v_interno.tasa_divisa, v_final_tasa),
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
