-- =============================================================================
-- Módulo de Presupuestos Ekklesia — Fase 1
-- =============================================================================
-- 1. Vinculación contable directa en partidas_ekklesia (cuenta_gasto_id -> 5.x)
--    + reglas por partida (regla_sobregiro, umbral_alerta_pct).
-- 2. Ciclo de vida (borrador/aprobado/cerrado) y vínculo anual->mensual en
--    presupuestos_ekklesia.
-- 3. Política presupuestaria global por iglesia (politica_presupuesto_ekklesia).
-- 4. Historial auditable de ampliaciones, reducciones y traspasos
--    (presupuesto_ajustes_ekklesia).
-- 5. Actualización de _ekklesia_comprometer_presupuesto_v2 para aplicar
--    bloquear vs advertir_con_firma + nuevos RPCs transaccionales.
-- =============================================================================

SET lock_timeout = '5s';
SET statement_timeout = '30s';

-- -----------------------------------------------------------------------------
-- 1. Extender public.partidas_ekklesia
-- -----------------------------------------------------------------------------
ALTER TABLE public.partidas_ekklesia
  ADD COLUMN IF NOT EXISTS cuenta_gasto_id UUID,
  ADD COLUMN IF NOT EXISTS regla_sobregiro TEXT NOT NULL DEFAULT 'heredar',
  ADD COLUMN IF NOT EXISTS umbral_alerta_pct NUMERIC(5, 2);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'partidas_ekklesia_cuenta_gasto_id_fkey'
      AND conrelid = 'public.partidas_ekklesia'::regclass
  ) THEN
    ALTER TABLE public.partidas_ekklesia
      ADD CONSTRAINT partidas_ekklesia_cuenta_gasto_id_fkey
      FOREIGN KEY (cuenta_gasto_id) REFERENCES public.plan_cuentas_ekklesia(id) ON DELETE RESTRICT NOT VALID;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'partidas_ekklesia_regla_sobregiro_check'
      AND conrelid = 'public.partidas_ekklesia'::regclass
  ) THEN
    ALTER TABLE public.partidas_ekklesia
      ADD CONSTRAINT partidas_ekklesia_regla_sobregiro_check
      CHECK (regla_sobregiro IN ('heredar', 'bloquear', 'advertir_con_firma')) NOT VALID;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'partidas_ekklesia_umbral_alerta_pct_check'
      AND conrelid = 'public.partidas_ekklesia'::regclass
  ) THEN
    ALTER TABLE public.partidas_ekklesia
      ADD CONSTRAINT partidas_ekklesia_umbral_alerta_pct_check
      CHECK (umbral_alerta_pct IS NULL OR (umbral_alerta_pct > 0 AND umbral_alerta_pct <= 100)) NOT VALID;
  END IF;
END $$;

ALTER TABLE public.partidas_ekklesia VALIDATE CONSTRAINT partidas_ekklesia_cuenta_gasto_id_fkey;
ALTER TABLE public.partidas_ekklesia VALIDATE CONSTRAINT partidas_ekklesia_regla_sobregiro_check;
ALTER TABLE public.partidas_ekklesia VALIDATE CONSTRAINT partidas_ekklesia_umbral_alerta_pct_check;

-- Backfill cuenta_gasto_id desde tipos_gasto_ekklesia o primera cuenta 5.x imputable
UPDATE public.partidas_ekklesia p
SET cuenta_gasto_id = COALESCE(
  (
    SELECT t.cuenta_gasto_id
    FROM public.tipos_gasto_ekklesia t
    WHERE t.ong_id = p.ong_id
      AND (t.partida_default_id = p.id OR t.partida_id = p.id)
      AND t.cuenta_gasto_id IS NOT NULL
    ORDER BY t.created_at ASC
    LIMIT 1
  ),
  (
    SELECT c.id
    FROM public.plan_cuentas_ekklesia c
    WHERE c.ong_id = p.ong_id
      AND c.tipo = 'gasto'
      AND c.es_imputable = TRUE
      AND c.activa = TRUE
    ORDER BY c.codigo ASC
    LIMIT 1
  )
)
WHERE p.cuenta_gasto_id IS NULL;

-- -----------------------------------------------------------------------------
-- 2. Extender public.presupuestos_ekklesia
-- -----------------------------------------------------------------------------
ALTER TABLE public.presupuestos_ekklesia
  ADD COLUMN IF NOT EXISTS estado TEXT NOT NULL DEFAULT 'borrador',
  ADD COLUMN IF NOT EXISTS aprobado_por UUID,
  ADD COLUMN IF NOT EXISTS aprobado_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS presupuesto_anual_id UUID;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'presupuestos_ekklesia_estado_check'
      AND conrelid = 'public.presupuestos_ekklesia'::regclass
  ) THEN
    ALTER TABLE public.presupuestos_ekklesia
      ADD CONSTRAINT presupuestos_ekklesia_estado_check
      CHECK (estado IN ('borrador', 'aprobado', 'cerrado')) NOT VALID;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'presupuestos_ekklesia_aprobado_por_fkey'
      AND conrelid = 'public.presupuestos_ekklesia'::regclass
  ) THEN
    ALTER TABLE public.presupuestos_ekklesia
      ADD CONSTRAINT presupuestos_ekklesia_aprobado_por_fkey
      FOREIGN KEY (aprobado_por) REFERENCES auth.users(id) ON DELETE SET NULL NOT VALID;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'presupuestos_ekklesia_anual_id_fkey'
      AND conrelid = 'public.presupuestos_ekklesia'::regclass
  ) THEN
    ALTER TABLE public.presupuestos_ekklesia
      ADD CONSTRAINT presupuestos_ekklesia_anual_id_fkey
      FOREIGN KEY (presupuesto_anual_id) REFERENCES public.presupuestos_ekklesia(id) ON DELETE SET NULL NOT VALID;
  END IF;
END $$;

ALTER TABLE public.presupuestos_ekklesia VALIDATE CONSTRAINT presupuestos_ekklesia_estado_check;
ALTER TABLE public.presupuestos_ekklesia VALIDATE CONSTRAINT presupuestos_ekklesia_aprobado_por_fkey;
ALTER TABLE public.presupuestos_ekklesia VALIDATE CONSTRAINT presupuestos_ekklesia_anual_id_fkey;

CREATE INDEX IF NOT EXISTS idx_presupuestos_ekklesia_anual_parent
  ON public.presupuestos_ekklesia (presupuesto_anual_id)
  WHERE presupuesto_anual_id IS NOT NULL;

-- -----------------------------------------------------------------------------
-- 3. Tabla public.politica_presupuesto_ekklesia
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.politica_presupuesto_ekklesia (
  ong_id UUID PRIMARY KEY REFERENCES public.ongs(id) ON DELETE CASCADE,
  regla_sobregiro_default TEXT NOT NULL DEFAULT 'advertir_con_firma'
    CHECK (regla_sobregiro_default IN ('bloquear', 'advertir_con_firma')),
  umbral_alerta_default_pct NUMERIC(5, 2) NOT NULL DEFAULT 80.00
    CHECK (umbral_alerta_default_pct > 0 AND umbral_alerta_default_pct <= 100),
  exigir_doble_firma_sobregiro BOOLEAN NOT NULL DEFAULT TRUE,
  updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc'::text, NOW()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc'::text, NOW())
);

ALTER TABLE public.politica_presupuesto_ekklesia ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "politica_presupuesto_select" ON public.politica_presupuesto_ekklesia;
CREATE POLICY "politica_presupuesto_select"
  ON public.politica_presupuesto_ekklesia
  FOR SELECT
  TO authenticated
  USING (
    public.is_super_admin()
    OR (
      ong_id = public.get_user_ong_id()
      AND public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero', 'pastor', 'auditor', 'lider_ministerio'])
    )
  );

DROP POLICY IF EXISTS "politica_presupuesto_write" ON public.politica_presupuesto_ekklesia;
CREATE POLICY "politica_presupuesto_write"
  ON public.politica_presupuesto_ekklesia
  FOR ALL
  TO authenticated
  USING (
    public.is_super_admin()
    OR (
      ong_id = public.get_user_ong_id()
      AND public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero'])
    )
  )
  WITH CHECK (
    public.is_super_admin()
    OR (
      ong_id = public.get_user_ong_id()
      AND public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero'])
    )
  );

-- -----------------------------------------------------------------------------
-- 4. Tabla public.presupuesto_ajustes_ekklesia
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.presupuesto_ajustes_ekklesia (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ong_id UUID NOT NULL REFERENCES public.ongs(id) ON DELETE CASCADE,
  tipo TEXT NOT NULL CHECK (tipo IN ('ampliacion', 'reduccion', 'traspaso')),
  presupuesto_origen_id UUID REFERENCES public.presupuestos_ekklesia(id) ON DELETE RESTRICT,
  presupuesto_destino_id UUID REFERENCES public.presupuestos_ekklesia(id) ON DELETE RESTRICT,
  monto_usd NUMERIC(15, 2) NOT NULL CHECK (monto_usd > 0),
  motivo TEXT NOT NULL CHECK (char_length(BTRIM(motivo)) >= 3),
  estado TEXT NOT NULL DEFAULT 'aplicado' CHECK (estado IN ('aplicado', 'anulado')),
  creado_por UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  aprobado_por UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc'::text, NOW())
);

CREATE INDEX IF NOT EXISTS idx_presupuesto_ajustes_ong_created
  ON public.presupuesto_ajustes_ekklesia (ong_id, created_at DESC);

ALTER TABLE public.presupuesto_ajustes_ekklesia ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "presupuesto_ajustes_select" ON public.presupuesto_ajustes_ekklesia;
CREATE POLICY "presupuesto_ajustes_select"
  ON public.presupuesto_ajustes_ekklesia
  FOR SELECT
  TO authenticated
  USING (
    public.is_super_admin()
    OR (
      ong_id = public.get_user_ong_id()
      AND public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero', 'pastor', 'auditor'])
    )
  );

DROP POLICY IF EXISTS "presupuesto_ajustes_insert" ON public.presupuesto_ajustes_ekklesia;
CREATE POLICY "presupuesto_ajustes_insert"
  ON public.presupuesto_ajustes_ekklesia
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_super_admin()
    OR (
      ong_id = public.get_user_ong_id()
      AND public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero'])
    )
  );

-- -----------------------------------------------------------------------------
-- 5. Actualizar _ekklesia_comprometer_presupuesto_v2 con regla bloquear vs advertir_con_firma
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._ekklesia_comprometer_presupuesto_v2(
  p_ong_id UUID,
  p_partida_id UUID,
  p_fecha DATE,
  p_ministerio TEXT,
  p_monto_usd NUMERIC,
  p_autorizar_sobregiro BOOLEAN,
  p_justificacion TEXT,
  OUT out_presupuesto_id UUID,
  OUT out_en_sobregiro BOOLEAN,
  OUT out_justificacion TEXT
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_presupuesto public.presupuestos_ekklesia%ROWTYPE;
  v_partida public.partidas_ekklesia%ROWTYPE;
  v_pol public.politica_presupuesto_ekklesia%ROWTYPE;
  v_regla TEXT := 'advertir_con_firma';
  v_found BOOLEAN := FALSE;
  v_disponible NUMERIC(15, 2) := 0.00;
  v_just TEXT := NULLIF(BTRIM(COALESCE(p_justificacion, '')), '');
  v_min TEXT := COALESCE(BTRIM(p_ministerio), '');
BEGIN
  SELECT * INTO v_partida
  FROM public.partidas_ekklesia
  WHERE id = p_partida_id AND ong_id = p_ong_id;

  SELECT * INTO v_pol
  FROM public.politica_presupuesto_ekklesia
  WHERE ong_id = p_ong_id;

  IF v_partida.id IS NOT NULL AND v_partida.regla_sobregiro IS NOT NULL AND v_partida.regla_sobregiro <> 'heredar' THEN
    v_regla := v_partida.regla_sobregiro;
  ELSIF v_pol.ong_id IS NOT NULL THEN
    v_regla := v_pol.regla_sobregiro_default;
  END IF;

  SELECT * INTO v_presupuesto
  FROM public.presupuestos_ekklesia
  WHERE ong_id = p_ong_id
    AND partida_id = p_partida_id
    AND (
      (tipo_periodo = 'mensual' AND periodo = TO_CHAR(p_fecha, 'YYYY-MM') AND ministerio_o_fondo IN (v_min, ''))
      OR (tipo_periodo = 'anual' AND periodo = TO_CHAR(p_fecha, 'YYYY') AND ministerio_o_fondo IN (v_min, ''))
    )
  ORDER BY
    CASE WHEN tipo_periodo = 'mensual' THEN 0 ELSE 1 END,
    CASE WHEN ministerio_o_fondo = v_min THEN 0 ELSE 1 END
  LIMIT 1
  FOR UPDATE;

  v_found := FOUND;
  IF v_found THEN
    v_disponible := v_presupuesto.monto_asignado - v_presupuesto.monto_comprometido - v_presupuesto.monto_ejecutado;
  END IF;

  IF NOT v_found OR v_disponible < p_monto_usd THEN
    IF v_regla = 'bloquear' THEN
      RAISE EXCEPTION 'Sobregiro bloqueado por regla presupuestaria de la partida (disponible: %, requerido: %). Registre una ampliación o traspaso presupuestario primero.',
        v_disponible, p_monto_usd
        USING ERRCODE = '23514';
    END IF;
    IF NOT COALESCE(p_autorizar_sobregiro, FALSE) OR v_just IS NULL THEN
      RAISE EXCEPTION 'Sobregiro presupuestario detectado (disponible: %, requerido: %). Requiere autorización explícita y justificación obligatoria.',
        v_disponible, p_monto_usd
        USING ERRCODE = '23514';
    END IF;
    out_en_sobregiro := TRUE;
    out_justificacion := v_just;
  ELSE
    out_en_sobregiro := FALSE;
    out_justificacion := NULL;
  END IF;

  IF v_found THEN
    UPDATE public.presupuestos_ekklesia
    SET monto_comprometido = monto_comprometido + p_monto_usd
    WHERE id = v_presupuesto.id AND ong_id = p_ong_id;
    out_presupuesto_id := v_presupuesto.id;
  ELSE
    out_presupuesto_id := NULL;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public._ekklesia_comprometer_presupuesto_v2(UUID, UUID, DATE, TEXT, NUMERIC, BOOLEAN, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public._ekklesia_comprometer_presupuesto_v2(UUID, UUID, DATE, TEXT, NUMERIC, BOOLEAN, TEXT) TO authenticated;

-- -----------------------------------------------------------------------------
-- 6. RPC: aprobar_presupuesto_ekklesia
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.aprobar_presupuesto_ekklesia(
  p_presupuesto_ids UUID[]
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_ong_id UUID := public.get_user_ong_id();
  v_updated BIGINT := 0;
BEGIN
  IF v_user_id IS NULL OR NOT (
    public.is_super_admin()
    OR public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero', 'pastor'])
  ) THEN
    RAISE EXCEPTION 'No tiene permisos para aprobar presupuestos.' USING ERRCODE = '42501';
  END IF;

  IF p_presupuesto_ids IS NULL OR array_length(p_presupuesto_ids, 1) IS NULL THEN
    RAISE EXCEPTION 'Debe indicar al menos un presupuesto para aprobar.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.presupuestos_ekklesia
  SET
    estado = 'aprobado',
    aprobado_por = v_user_id,
    aprobado_at = TIMEZONE('utc'::text, NOW())
  WHERE id = ANY (p_presupuesto_ids)
    AND (public.is_super_admin() OR ong_id = v_ong_id)
    AND estado = 'borrador';

  GET DIAGNOSTICS v_updated = ROW_COUNT;

  RETURN jsonb_build_object(
    'aprobados', v_updated,
    'aprobado_por', v_user_id,
    'aprobado_at', TIMEZONE('utc'::text, NOW())
  );
END;
$$;

REVOKE ALL ON FUNCTION public.aprobar_presupuesto_ekklesia(UUID[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.aprobar_presupuesto_ekklesia(UUID[]) TO authenticated;

-- -----------------------------------------------------------------------------
-- 7. RPC: registrar_ajuste_presupuesto_v2 (ampliación, reducción, traspaso)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.registrar_ajuste_presupuesto_v2(
  p_tipo TEXT,
  p_origen_id UUID,
  p_destino_id UUID,
  p_monto_usd NUMERIC,
  p_motivo TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_ong_id UUID := public.get_user_ong_id();
  v_origen public.presupuestos_ekklesia%ROWTYPE;
  v_destino public.presupuestos_ekklesia%ROWTYPE;
  v_disponible_origen NUMERIC(15, 2);
  v_ajuste public.presupuesto_ajustes_ekklesia%ROWTYPE;
  v_motivo TEXT := NULLIF(BTRIM(COALESCE(p_motivo, '')), '');
BEGIN
  IF v_user_id IS NULL OR NOT (
    public.is_super_admin()
    OR public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero'])
  ) THEN
    RAISE EXCEPTION 'Solo Administrador o Tesorero puede registrar ajustes presupuestarios.' USING ERRCODE = '42501';
  END IF;

  IF p_tipo NOT IN ('ampliacion', 'reduccion', 'traspaso') THEN
    RAISE EXCEPTION 'Tipo de ajuste inválido (ampliacion, reduccion o traspaso).' USING ERRCODE = '22023';
  END IF;

  IF p_monto_usd IS NULL OR p_monto_usd <= 0 THEN
    RAISE EXCEPTION 'El monto del ajuste debe ser mayor a cero.' USING ERRCODE = '22023';
  END IF;

  IF v_motivo IS NULL OR char_length(v_motivo) < 3 THEN
    RAISE EXCEPTION 'Debe indicar un motivo válido para el ajuste presupuestario.' USING ERRCODE = '22023';
  END IF;

  IF p_tipo IN ('reduccion', 'traspaso') THEN
    IF p_origen_id IS NULL THEN
      RAISE EXCEPTION 'Debe seleccionar la partida/presupuesto de origen.' USING ERRCODE = '22023';
    END IF;
    SELECT * INTO v_origen
    FROM public.presupuestos_ekklesia
    WHERE id = p_origen_id
      AND (public.is_super_admin() OR ong_id = v_ong_id)
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Presupuesto de origen no encontrado.' USING ERRCODE = '23514';
    END IF;
    v_ong_id := COALESCE(v_ong_id, v_origen.ong_id);
    v_disponible_origen := v_origen.monto_asignado - v_origen.monto_comprometido - v_origen.monto_ejecutado;
    IF v_disponible_origen < p_monto_usd THEN
      RAISE EXCEPTION 'Saldo disponible insuficiente en origen (disponible: %, solicitado: %).',
        v_disponible_origen, p_monto_usd
        USING ERRCODE = '23514';
    END IF;
  END IF;

  IF p_tipo IN ('ampliacion', 'traspaso') THEN
    IF p_destino_id IS NULL THEN
      RAISE EXCEPTION 'Debe seleccionar la partida/presupuesto de destino.' USING ERRCODE = '22023';
    END IF;
    IF p_tipo = 'traspaso' AND p_origen_id = p_destino_id THEN
      RAISE EXCEPTION 'El presupuesto de origen y destino deben ser distintos.' USING ERRCODE = '22023';
    END IF;
    SELECT * INTO v_destino
    FROM public.presupuestos_ekklesia
    WHERE id = p_destino_id
      AND (public.is_super_admin() OR ong_id = v_ong_id)
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Presupuesto de destino no encontrado.' USING ERRCODE = '23514';
    END IF;
    v_ong_id := COALESCE(v_ong_id, v_destino.ong_id);
  END IF;

  IF p_tipo IN ('reduccion', 'traspaso') THEN
    UPDATE public.presupuestos_ekklesia
    SET monto_asignado = monto_asignado - p_monto_usd
    WHERE id = v_origen.id;
  END IF;

  IF p_tipo IN ('ampliacion', 'traspaso') THEN
    UPDATE public.presupuestos_ekklesia
    SET monto_asignado = monto_asignado + p_monto_usd
    WHERE id = v_destino.id;
  END IF;

  INSERT INTO public.presupuesto_ajustes_ekklesia (
    ong_id,
    tipo,
    presupuesto_origen_id,
    presupuesto_destino_id,
    monto_usd,
    motivo,
    estado,
    creado_por,
    aprobado_por
  ) VALUES (
    v_ong_id,
    p_tipo,
    CASE WHEN p_tipo IN ('reduccion', 'traspaso') THEN v_origen.id ELSE NULL END,
    CASE WHEN p_tipo IN ('ampliacion', 'traspaso') THEN v_destino.id ELSE NULL END,
    ROUND(p_monto_usd::NUMERIC, 2),
    v_motivo,
    'aplicado',
    v_user_id,
    v_user_id
  )
  RETURNING * INTO v_ajuste;

  RETURN jsonb_build_object('ajuste', to_jsonb(v_ajuste));
END;
$$;

REVOKE ALL ON FUNCTION public.registrar_ajuste_presupuesto_v2(TEXT, UUID, UUID, NUMERIC, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.registrar_ajuste_presupuesto_v2(TEXT, UUID, UUID, NUMERIC, TEXT) TO authenticated;

-- -----------------------------------------------------------------------------
-- 8. RPC: distribuir_presupuesto_anual_v2 (bolsa anual + 12 meses)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.distribuir_presupuesto_anual_v2(
  p_partida_id UUID,
  p_anio BIGINT,
  p_ministerio TEXT,
  p_monto_anual NUMERIC,
  p_montos_mensuales JSONB DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_ong_id UUID := public.get_user_ong_id();
  v_partida public.partidas_ekklesia%ROWTYPE;
  v_min TEXT := COALESCE(BTRIM(p_ministerio), '');
  v_anio_str TEXT;
  v_anual_id UUID;
  v_mes BIGINT;
  v_periodo_mes TEXT;
  v_monto_mes NUMERIC(15, 2);
  v_base_mes NUMERIC(15, 2);
  v_acum NUMERIC(15, 2) := 0;
  v_total_anual NUMERIC(15, 2) := 0;
  v_cuenta_gasto_id UUID;
BEGIN
  IF v_user_id IS NULL OR NOT (
    public.is_super_admin()
    OR public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'tesorero'])
  ) THEN
    RAISE EXCEPTION 'Solo Administrador o Tesorero puede distribuir presupuestos.' USING ERRCODE = '42501';
  END IF;

  IF p_anio IS NULL OR p_anio < 2020 OR p_anio > 2100 THEN
    RAISE EXCEPTION 'Año presupuestario inválido.' USING ERRCODE = '22023';
  END IF;

  IF p_monto_anual IS NULL OR p_monto_anual < 0 THEN
    RAISE EXCEPTION 'El monto anual debe ser mayor o igual a cero.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_partida
  FROM public.partidas_ekklesia
  WHERE id = p_partida_id
    AND (public.is_super_admin() OR ong_id = v_ong_id);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Partida presupuestaria no encontrada.' USING ERRCODE = '23514';
  END IF;

  v_ong_id := COALESCE(v_ong_id, v_partida.ong_id);
  v_anio_str := p_anio::TEXT;

  v_cuenta_gasto_id := COALESCE(
    v_partida.cuenta_gasto_id,
    (
      SELECT c.id FROM public.plan_cuentas_ekklesia c
      WHERE c.ong_id = v_ong_id AND c.tipo = 'gasto' AND c.es_imputable = TRUE AND c.activa = TRUE
      ORDER BY c.codigo ASC LIMIT 1
    )
  );

  -- Calcular total real cuando se envían montos mensuales personalizados
  IF p_montos_mensuales IS NOT NULL AND jsonb_typeof(p_montos_mensuales) = 'array' AND jsonb_array_length(p_montos_mensuales) = 12 THEN
    FOR v_mes IN 1..12 LOOP
      v_monto_mes := ROUND(GREATEST(0, COALESCE((p_montos_mensuales ->> (v_mes - 1)::INT)::NUMERIC, 0)), 2);
      v_total_anual := v_total_anual + v_monto_mes;
    END LOOP;
  ELSE
    v_total_anual := ROUND(p_monto_anual::NUMERIC, 2);
  END IF;

  -- Upsert presupuesto anual padre
  SELECT id INTO v_anual_id
  FROM public.presupuestos_ekklesia
  WHERE ong_id = v_ong_id
    AND partida_id = p_partida_id
    AND tipo_periodo = 'anual'
    AND periodo = v_anio_str
    AND ministerio_o_fondo = v_min
  LIMIT 1;

  IF v_anual_id IS NOT NULL THEN
    UPDATE public.presupuestos_ekklesia
    SET monto_asignado = v_total_anual,
        cuenta_gasto_id = COALESCE(cuenta_gasto_id, v_cuenta_gasto_id)
    WHERE id = v_anual_id;
  ELSE
    INSERT INTO public.presupuestos_ekklesia (
      ong_id, partida_id, cuenta_gasto_id, tipo_periodo, periodo,
      ministerio_o_fondo, monto_asignado, estado
    ) VALUES (
      v_ong_id, p_partida_id, v_cuenta_gasto_id, 'anual', v_anio_str,
      v_min, v_total_anual, 'borrador'
    )
    RETURNING id INTO v_anual_id;
  END IF;

  -- Upsert 12 períodos mensuales vinculados
  v_base_mes := ROUND((v_total_anual / 12.0)::NUMERIC, 2);
  FOR v_mes IN 1..12 LOOP
    v_periodo_mes := v_anio_str || '-' || LPAD(v_mes::TEXT, 2, '0');
    IF p_montos_mensuales IS NOT NULL AND jsonb_typeof(p_montos_mensuales) = 'array' AND jsonb_array_length(p_montos_mensuales) = 12 THEN
      v_monto_mes := ROUND(GREATEST(0, COALESCE((p_montos_mensuales ->> (v_mes - 1)::INT)::NUMERIC, 0)), 2);
    ELSIF v_mes < 12 THEN
      v_monto_mes := v_base_mes;
      v_acum := v_acum + v_monto_mes;
    ELSE
      v_monto_mes := ROUND(GREATEST(0, v_total_anual - v_acum), 2);
    END IF;

    IF EXISTS (
      SELECT 1 FROM public.presupuestos_ekklesia
      WHERE ong_id = v_ong_id
        AND partida_id = p_partida_id
        AND tipo_periodo = 'mensual'
        AND periodo = v_periodo_mes
        AND ministerio_o_fondo = v_min
    ) THEN
      UPDATE public.presupuestos_ekklesia
      SET monto_asignado = v_monto_mes,
          presupuesto_anual_id = v_anual_id,
          cuenta_gasto_id = COALESCE(cuenta_gasto_id, v_cuenta_gasto_id)
      WHERE ong_id = v_ong_id
        AND partida_id = p_partida_id
        AND tipo_periodo = 'mensual'
        AND periodo = v_periodo_mes
        AND ministerio_o_fondo = v_min;
    ELSE
      INSERT INTO public.presupuestos_ekklesia (
        ong_id, partida_id, cuenta_gasto_id, tipo_periodo, periodo,
        ministerio_o_fondo, monto_asignado, estado, presupuesto_anual_id
      ) VALUES (
        v_ong_id, p_partida_id, v_cuenta_gasto_id, 'mensual', v_periodo_mes,
        v_min, v_monto_mes, 'borrador', v_anual_id
      );
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'presupuesto_anual_id', v_anual_id,
    'anio', p_anio,
    'monto_anual', v_total_anual
  );
END;
$$;

REVOKE ALL ON FUNCTION public.distribuir_presupuesto_anual_v2(UUID, BIGINT, TEXT, NUMERIC, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.distribuir_presupuesto_anual_v2(UUID, BIGINT, TEXT, NUMERIC, JSONB) TO authenticated;
