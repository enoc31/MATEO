-- =============================================================================
-- MATEO Ekklesia — Módulo de Gastos, Contabilidad por Partida Doble y Presupuesto
-- Safe & Idempotent migration compatible with PostgreSQL 16/17 & Squawk
-- 100% decoupled from legacy ONG tables
-- =============================================================================

SET lock_timeout = '5s';
SET statement_timeout = '30s';

-- -----------------------------------------------------------------------------
-- 1. TABLE: public.plan_cuentas_ekklesia
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.plan_cuentas_ekklesia (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ong_id UUID NOT NULL REFERENCES public.ongs(id) ON DELETE CASCADE,
  codigo TEXT NOT NULL,
  nombre TEXT NOT NULL,
  tipo TEXT NOT NULL CHECK (tipo IN ('activo', 'pasivo', 'patrimonio', 'ingreso', 'gasto')),
  naturaleza TEXT NOT NULL CHECK (naturaleza IN ('deudora', 'acreedora')),
  nivel SMALLINT NOT NULL CHECK (nivel BETWEEN 1 AND 4),
  cuenta_padre_id UUID REFERENCES public.plan_cuentas_ekklesia(id) ON DELETE RESTRICT,
  es_imputable BOOLEAN NOT NULL DEFAULT TRUE,
  es_presupuestable BOOLEAN NOT NULL DEFAULT FALSE,
  activa BOOLEAN NOT NULL DEFAULT TRUE,
  cuenta_receptora_id UUID REFERENCES public.cuentas_receptoras_iglesia(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc'::text, NOW()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc'::text, NOW()),
  CONSTRAINT plan_cuentas_ekklesia_ong_codigo_key UNIQUE (ong_id, codigo),
  CONSTRAINT plan_cuentas_ekklesia_codigo_len CHECK (char_length(btrim(codigo)) BETWEEN 1 AND 32),
  CONSTRAINT plan_cuentas_ekklesia_nombre_len CHECK (char_length(btrim(nombre)) BETWEEN 1 AND 160)
);

CREATE INDEX IF NOT EXISTS idx_plan_cuentas_ekklesia_ong_tipo
  ON public.plan_cuentas_ekklesia (ong_id, tipo, activa);

CREATE INDEX IF NOT EXISTS idx_plan_cuentas_ekklesia_padre
  ON public.plan_cuentas_ekklesia (cuenta_padre_id);

CREATE UNIQUE INDEX IF NOT EXISTS idx_plan_cuentas_ekklesia_cuenta_receptora
  ON public.plan_cuentas_ekklesia (ong_id, cuenta_receptora_id)
  WHERE cuenta_receptora_id IS NOT NULL;

-- -----------------------------------------------------------------------------
-- 2. TABLE: public.presupuestos_ekklesia
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.presupuestos_ekklesia (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ong_id UUID NOT NULL REFERENCES public.ongs(id) ON DELETE CASCADE,
  cuenta_gasto_id UUID NOT NULL REFERENCES public.plan_cuentas_ekklesia(id) ON DELETE RESTRICT,
  tipo_periodo TEXT NOT NULL CHECK (tipo_periodo IN ('mensual', 'anual')),
  periodo TEXT NOT NULL,
  ministerio_o_fondo TEXT NOT NULL DEFAULT '',
  monto_asignado NUMERIC(15, 2) NOT NULL CHECK (monto_asignado >= 0),
  monto_ejecutado NUMERIC(15, 2) NOT NULL DEFAULT 0.00 CHECK (monto_ejecutado >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc'::text, NOW()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc'::text, NOW()),
  CONSTRAINT presupuestos_ekklesia_unique_key
    UNIQUE (ong_id, cuenta_gasto_id, periodo, ministerio_o_fondo),
  CONSTRAINT presupuestos_ekklesia_periodo_format CHECK (
    (tipo_periodo = 'mensual' AND periodo ~ '^\d{4}-(0[1-9]|1[0-2])$')
    OR (tipo_periodo = 'anual' AND periodo ~ '^\d{4}$')
  )
);

CREATE INDEX IF NOT EXISTS idx_presupuestos_ekklesia_ong_periodo
  ON public.presupuestos_ekklesia (ong_id, periodo, cuenta_gasto_id);

-- -----------------------------------------------------------------------------
-- 3. TABLES: public.asientos_contables & public.asientos_lineas
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.asientos_contables (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ong_id UUID NOT NULL REFERENCES public.ongs(id) ON DELETE CASCADE,
  numero_asiento BIGINT NOT NULL,
  fecha DATE NOT NULL,
  descripcion TEXT NOT NULL,
  tipo TEXT NOT NULL CHECK (tipo IN ('gasto', 'pago_cxp', 'reversa', 'manual')),
  origen_tipo TEXT,
  origen_id UUID,
  asiento_reversa_id UUID REFERENCES public.asientos_contables(id) ON DELETE RESTRICT,
  estado TEXT NOT NULL DEFAULT 'contabilizado' CHECK (estado IN ('contabilizado', 'anulado')),
  creado_por UUID REFERENCES public.usuarios_perfiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc'::text, NOW()),
  CONSTRAINT asientos_contables_ong_numero_key UNIQUE (ong_id, numero_asiento)
);

CREATE INDEX IF NOT EXISTS idx_asientos_contables_ong_fecha
  ON public.asientos_contables (ong_id, fecha DESC, numero_asiento DESC);

CREATE INDEX IF NOT EXISTS idx_asientos_contables_origen
  ON public.asientos_contables (ong_id, origen_tipo, origen_id);

CREATE TABLE IF NOT EXISTS public.asientos_lineas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  asiento_id UUID NOT NULL REFERENCES public.asientos_contables(id) ON DELETE RESTRICT,
  ong_id UUID NOT NULL REFERENCES public.ongs(id) ON DELETE CASCADE,
  cuenta_id UUID NOT NULL REFERENCES public.plan_cuentas_ekklesia(id) ON DELETE RESTRICT,
  descripcion TEXT,
  debe NUMERIC(15, 2) NOT NULL DEFAULT 0.00 CHECK (debe >= 0),
  haber NUMERIC(15, 2) NOT NULL DEFAULT 0.00 CHECK (haber >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc'::text, NOW()),
  CONSTRAINT asientos_lineas_debe_or_haber CHECK (
    (debe > 0 AND haber = 0) OR (haber > 0 AND debe = 0)
  )
);

CREATE INDEX IF NOT EXISTS idx_asientos_lineas_asiento
  ON public.asientos_lineas (asiento_id);

CREATE INDEX IF NOT EXISTS idx_asientos_lineas_ong_cuenta
  ON public.asientos_lineas (ong_id, cuenta_id);

-- -----------------------------------------------------------------------------
-- 4. TABLE: public.gastos_ekklesia
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.gastos_ekklesia (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ong_id UUID NOT NULL REFERENCES public.ongs(id) ON DELETE CASCADE,
  codigo TEXT,
  fecha_gasto DATE NOT NULL,
  descripcion TEXT NOT NULL,
  proveedor TEXT,
  ministerio_o_fondo TEXT NOT NULL DEFAULT '',
  cuenta_gasto_id UUID NOT NULL REFERENCES public.plan_cuentas_ekklesia(id) ON DELETE RESTRICT,
  cuenta_contrapartida_id UUID NOT NULL REFERENCES public.plan_cuentas_ekklesia(id) ON DELETE RESTRICT,
  modalidad_pago TEXT NOT NULL CHECK (modalidad_pago IN ('contado', 'por_pagar')),
  moneda_original TEXT NOT NULL CHECK (moneda_original IN ('USD', 'VES')),
  monto_original NUMERIC(15, 2) NOT NULL CHECK (monto_original > 0),
  tasa_bcv NUMERIC(14, 4) CHECK (tasa_bcv IS NULL OR tasa_bcv > 0),
  monto_usd NUMERIC(15, 2) NOT NULL CHECK (monto_usd > 0),
  referencia_pago TEXT,
  comprobante_url TEXT,
  estado TEXT NOT NULL CHECK (
    estado IN (
      'pendiente_aprobacion',
      'contabilizado',
      'pendiente_pago',
      'pagado',
      'rechazado',
      'anulado'
    )
  ),
  en_sobregiro BOOLEAN NOT NULL DEFAULT FALSE,
  justificacion_sobregiro TEXT,
  presupuesto_id UUID REFERENCES public.presupuestos_ekklesia(id) ON DELETE SET NULL,
  asiento_gasto_id UUID REFERENCES public.asientos_contables(id) ON DELETE RESTRICT,
  asiento_pago_id UUID REFERENCES public.asientos_contables(id) ON DELETE RESTRICT,
  registrado_por UUID REFERENCES public.usuarios_perfiles(id) ON DELETE SET NULL,
  aprobado_por UUID REFERENCES public.usuarios_perfiles(id) ON DELETE SET NULL,
  aprobado_at TIMESTAMPTZ,
  motivo_rechazo TEXT,
  anulado_por UUID REFERENCES public.usuarios_perfiles(id) ON DELETE SET NULL,
  anulado_at TIMESTAMPTZ,
  motivo_anulacion TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc'::text, NOW()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc'::text, NOW())
);

CREATE INDEX IF NOT EXISTS idx_gastos_ekklesia_ong_fecha
  ON public.gastos_ekklesia (ong_id, fecha_gasto DESC);

CREATE INDEX IF NOT EXISTS idx_gastos_ekklesia_ong_estado
  ON public.gastos_ekklesia (ong_id, estado);

CREATE INDEX IF NOT EXISTS idx_gastos_ekklesia_cuenta_gasto
  ON public.gastos_ekklesia (ong_id, cuenta_gasto_id);

-- -----------------------------------------------------------------------------
-- 5. INTEGRITY, UPDATED_AT & IMMUTABILITY TRIGGERS
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ekklesia_touch_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  NEW.updated_at := TIMEZONE('utc'::text, NOW());
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_plan_cuentas_ekklesia_updated_at ON public.plan_cuentas_ekklesia;
CREATE TRIGGER trg_plan_cuentas_ekklesia_updated_at
  BEFORE UPDATE ON public.plan_cuentas_ekklesia
  FOR EACH ROW
  EXECUTE FUNCTION public.ekklesia_touch_updated_at();

DROP TRIGGER IF EXISTS trg_presupuestos_ekklesia_updated_at ON public.presupuestos_ekklesia;
CREATE TRIGGER trg_presupuestos_ekklesia_updated_at
  BEFORE UPDATE ON public.presupuestos_ekklesia
  FOR EACH ROW
  EXECUTE FUNCTION public.ekklesia_touch_updated_at();

DROP TRIGGER IF EXISTS trg_gastos_ekklesia_updated_at ON public.gastos_ekklesia;
CREATE TRIGGER trg_gastos_ekklesia_updated_at
  BEFORE UPDATE ON public.gastos_ekklesia
  FOR EACH ROW
  EXECUTE FUNCTION public.ekklesia_touch_updated_at();

-- Prevent deleting an account that already has ledger movements
CREATE OR REPLACE FUNCTION public.prevent_delete_cuenta_con_movimientos()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.asientos_lineas al
    WHERE al.cuenta_id = OLD.id
  ) THEN
    RAISE EXCEPTION 'No se puede eliminar la cuenta % (%) porque tiene movimientos contables registrados.',
      OLD.codigo, OLD.nombre
      USING ERRCODE = '23503';
  END IF;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_delete_cuenta_con_movimientos ON public.plan_cuentas_ekklesia;
CREATE TRIGGER trg_prevent_delete_cuenta_con_movimientos
  BEFORE DELETE ON public.plan_cuentas_ekklesia
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_delete_cuenta_con_movimientos();

-- Immutability on asientos_contables (no DELETE; UPDATE only contabilizado -> anulado)
CREATE OR REPLACE FUNCTION public.enforce_asiento_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Los asientos contables son inmutables y no pueden eliminarse. Utilice un contra-asiento de reversa.'
      USING ERRCODE = '23514';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.estado = 'contabilizado'
       AND NEW.estado = 'anulado'
       AND NEW.id = OLD.id
       AND NEW.ong_id = OLD.ong_id
       AND NEW.numero_asiento = OLD.numero_asiento
       AND NEW.fecha = OLD.fecha
       AND NEW.descripcion = OLD.descripcion
       AND NEW.tipo = OLD.tipo
       AND NEW.origen_tipo IS NOT DISTINCT FROM OLD.origen_tipo
       AND NEW.origen_id IS NOT DISTINCT FROM OLD.origen_id
       AND NEW.asiento_reversa_id IS NOT DISTINCT FROM OLD.asiento_reversa_id
       AND NEW.creado_por IS NOT DISTINCT FROM OLD.creado_por
       AND NEW.created_at = OLD.created_at
    THEN
      RETURN NEW;
    END IF;

    RAISE EXCEPTION 'Los asientos contables son inmutables; solo se permite cambiar estado de contabilizado a anulado.'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_asiento_immutability ON public.asientos_contables;
CREATE TRIGGER trg_enforce_asiento_immutability
  BEFORE UPDATE OR DELETE ON public.asientos_contables
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_asiento_immutability();

-- Immutability on asientos_lineas (no UPDATE, no DELETE)
CREATE OR REPLACE FUNCTION public.enforce_asiento_linea_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  RAISE EXCEPTION 'Las líneas de asientos contables son inmutables y no pueden modificarse ni eliminarse.'
    USING ERRCODE = '23514';
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_asiento_linea_immutability ON public.asientos_lineas;
CREATE TRIGGER trg_enforce_asiento_linea_immutability
  BEFORE UPDATE OR DELETE ON public.asientos_lineas
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_asiento_linea_immutability();

-- Validate account tenant & imputability before inserting a ledger line
CREATE OR REPLACE FUNCTION public.validate_asiento_linea_account()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_asiento_ong UUID;
  v_cuenta RECORD;
BEGIN
  SELECT ong_id INTO v_asiento_ong
  FROM public.asientos_contables
  WHERE id = NEW.asiento_id;

  IF NOT FOUND OR v_asiento_ong <> NEW.ong_id THEN
    RAISE EXCEPTION 'La línea contable no corresponde al tenant del asiento.'
      USING ERRCODE = '23514';
  END IF;

  SELECT ong_id, es_imputable INTO v_cuenta
  FROM public.plan_cuentas_ekklesia
  WHERE id = NEW.cuenta_id;

  IF NOT FOUND OR v_cuenta.ong_id <> NEW.ong_id THEN
    RAISE EXCEPTION 'La cuenta contable no pertenece a la organización.'
      USING ERRCODE = '23514';
  END IF;

  IF NOT v_cuenta.es_imputable THEN
    RAISE EXCEPTION 'No se pueden registrar movimientos en cuentas agrupadoras no imputables.'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_validate_asiento_linea_account ON public.asientos_lineas;
CREATE TRIGGER trg_validate_asiento_linea_account
  BEFORE INSERT ON public.asientos_lineas
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_asiento_linea_account();

-- Double-entry balance constraint trigger (DEFERRABLE INITIALLY DEFERRED)
CREATE OR REPLACE FUNCTION public.validate_asiento_balance()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_line_count INTEGER;
  v_total_debe NUMERIC(15, 2);
  v_total_haber NUMERIC(15, 2);
BEGIN
  SELECT COUNT(*), COALESCE(SUM(debe), 0.00), COALESCE(SUM(haber), 0.00)
  INTO v_line_count, v_total_debe, v_total_haber
  FROM public.asientos_lineas
  WHERE asiento_id = NEW.asiento_id;

  IF v_line_count < 2 OR v_total_debe <= 0 OR v_total_debe <> v_total_haber THEN
    RAISE EXCEPTION 'Asiento contable % descuadrado (líneas=%, debe=%, haber=%).',
      NEW.asiento_id, v_line_count, v_total_debe, v_total_haber
      USING ERRCODE = '23514';
  END IF;

  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_validate_asiento_balance ON public.asientos_lineas;
CREATE CONSTRAINT TRIGGER trg_validate_asiento_balance
  AFTER INSERT ON public.asientos_lineas
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_asiento_balance();

-- -----------------------------------------------------------------------------
-- 6. ROW LEVEL SECURITY (STRICT MULTI-TENANT BY ong_id & EKKLESIA ROLES)
-- -----------------------------------------------------------------------------
ALTER TABLE public.plan_cuentas_ekklesia ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.presupuestos_ekklesia ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.asientos_contables ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.asientos_lineas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gastos_ekklesia ENABLE ROW LEVEL SECURITY;

-- Grants for authenticated role (RLS enforces tenant & role rules)
GRANT SELECT, INSERT, UPDATE, DELETE ON public.plan_cuentas_ekklesia TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.presupuestos_ekklesia TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.asientos_contables TO authenticated;
GRANT SELECT, INSERT ON public.asientos_lineas TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.gastos_ekklesia TO authenticated;

-- 6.1 plan_cuentas_ekklesia policies
DROP POLICY IF EXISTS "plan_cuentas_ekklesia_select" ON public.plan_cuentas_ekklesia;
CREATE POLICY "plan_cuentas_ekklesia_select"
  ON public.plan_cuentas_ekklesia
  FOR SELECT
  TO authenticated
  USING (
    public.is_super_admin()
    OR (
      ong_id = public.get_user_ong_id()
      AND public.get_user_role()::text IN (
        'admin_iglesia', 'tesorero', 'lider_ministerio', 'pastor', 'auditor_iglesia'
      )
    )
  );

DROP POLICY IF EXISTS "plan_cuentas_ekklesia_insert" ON public.plan_cuentas_ekklesia;
CREATE POLICY "plan_cuentas_ekklesia_insert"
  ON public.plan_cuentas_ekklesia
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_super_admin()
    OR (
      ong_id = public.get_user_ong_id()
      AND public.get_user_role()::text IN ('admin_iglesia', 'tesorero')
    )
  );

DROP POLICY IF EXISTS "plan_cuentas_ekklesia_update" ON public.plan_cuentas_ekklesia;
CREATE POLICY "plan_cuentas_ekklesia_update"
  ON public.plan_cuentas_ekklesia
  FOR UPDATE
  TO authenticated
  USING (
    public.is_super_admin()
    OR (
      ong_id = public.get_user_ong_id()
      AND public.get_user_role()::text IN ('admin_iglesia', 'tesorero')
    )
  )
  WITH CHECK (
    public.is_super_admin()
    OR (
      ong_id = public.get_user_ong_id()
      AND public.get_user_role()::text IN ('admin_iglesia', 'tesorero')
    )
  );

DROP POLICY IF EXISTS "plan_cuentas_ekklesia_delete" ON public.plan_cuentas_ekklesia;
CREATE POLICY "plan_cuentas_ekklesia_delete"
  ON public.plan_cuentas_ekklesia
  FOR DELETE
  TO authenticated
  USING (
    public.is_super_admin()
    OR (
      ong_id = public.get_user_ong_id()
      AND public.get_user_role()::text IN ('admin_iglesia', 'tesorero')
    )
  );

-- 6.2 presupuestos_ekklesia policies
DROP POLICY IF EXISTS "presupuestos_ekklesia_select" ON public.presupuestos_ekklesia;
CREATE POLICY "presupuestos_ekklesia_select"
  ON public.presupuestos_ekklesia
  FOR SELECT
  TO authenticated
  USING (
    public.is_super_admin()
    OR (
      ong_id = public.get_user_ong_id()
      AND public.get_user_role()::text IN (
        'admin_iglesia', 'tesorero', 'lider_ministerio', 'pastor', 'auditor_iglesia'
      )
    )
  );

DROP POLICY IF EXISTS "presupuestos_ekklesia_insert" ON public.presupuestos_ekklesia;
CREATE POLICY "presupuestos_ekklesia_insert"
  ON public.presupuestos_ekklesia
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_super_admin()
    OR (
      ong_id = public.get_user_ong_id()
      AND public.get_user_role()::text IN ('admin_iglesia', 'tesorero')
    )
  );

DROP POLICY IF EXISTS "presupuestos_ekklesia_update" ON public.presupuestos_ekklesia;
CREATE POLICY "presupuestos_ekklesia_update"
  ON public.presupuestos_ekklesia
  FOR UPDATE
  TO authenticated
  USING (
    public.is_super_admin()
    OR (
      ong_id = public.get_user_ong_id()
      AND public.get_user_role()::text IN ('admin_iglesia', 'tesorero')
    )
  )
  WITH CHECK (
    public.is_super_admin()
    OR (
      ong_id = public.get_user_ong_id()
      AND public.get_user_role()::text IN ('admin_iglesia', 'tesorero')
    )
  );

DROP POLICY IF EXISTS "presupuestos_ekklesia_delete" ON public.presupuestos_ekklesia;
CREATE POLICY "presupuestos_ekklesia_delete"
  ON public.presupuestos_ekklesia
  FOR DELETE
  TO authenticated
  USING (
    public.is_super_admin()
    OR (
      ong_id = public.get_user_ong_id()
      AND public.get_user_role()::text IN ('admin_iglesia', 'tesorero')
    )
  );

-- 6.3 asientos_contables policies
DROP POLICY IF EXISTS "asientos_contables_select" ON public.asientos_contables;
CREATE POLICY "asientos_contables_select"
  ON public.asientos_contables
  FOR SELECT
  TO authenticated
  USING (
    public.is_super_admin()
    OR (
      ong_id = public.get_user_ong_id()
      AND public.get_user_role()::text IN (
        'admin_iglesia', 'tesorero', 'pastor', 'auditor_iglesia'
      )
    )
  );

DROP POLICY IF EXISTS "asientos_contables_insert" ON public.asientos_contables;
CREATE POLICY "asientos_contables_insert"
  ON public.asientos_contables
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_super_admin()
    OR (
      ong_id = public.get_user_ong_id()
      AND public.get_user_role()::text IN ('admin_iglesia', 'tesorero')
    )
  );

DROP POLICY IF EXISTS "asientos_contables_update" ON public.asientos_contables;
CREATE POLICY "asientos_contables_update"
  ON public.asientos_contables
  FOR UPDATE
  TO authenticated
  USING (
    public.is_super_admin()
    OR (
      ong_id = public.get_user_ong_id()
      AND public.get_user_role()::text IN ('admin_iglesia', 'tesorero')
    )
  )
  WITH CHECK (
    public.is_super_admin()
    OR (
      ong_id = public.get_user_ong_id()
      AND public.get_user_role()::text IN ('admin_iglesia', 'tesorero')
    )
  );

-- 6.4 asientos_lineas policies
DROP POLICY IF EXISTS "asientos_lineas_select" ON public.asientos_lineas;
CREATE POLICY "asientos_lineas_select"
  ON public.asientos_lineas
  FOR SELECT
  TO authenticated
  USING (
    public.is_super_admin()
    OR (
      ong_id = public.get_user_ong_id()
      AND public.get_user_role()::text IN (
        'admin_iglesia', 'tesorero', 'pastor', 'auditor_iglesia'
      )
    )
  );

DROP POLICY IF EXISTS "asientos_lineas_insert" ON public.asientos_lineas;
CREATE POLICY "asientos_lineas_insert"
  ON public.asientos_lineas
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_super_admin()
    OR (
      ong_id = public.get_user_ong_id()
      AND public.get_user_role()::text IN ('admin_iglesia', 'tesorero')
    )
  );

-- 6.5 gastos_ekklesia policies
DROP POLICY IF EXISTS "gastos_ekklesia_select" ON public.gastos_ekklesia;
CREATE POLICY "gastos_ekklesia_select"
  ON public.gastos_ekklesia
  FOR SELECT
  TO authenticated
  USING (
    public.is_super_admin()
    OR (
      ong_id = public.get_user_ong_id()
      AND (
        public.get_user_role()::text IN ('admin_iglesia', 'tesorero', 'pastor', 'auditor_iglesia')
        OR (
          public.get_user_role()::text = 'lider_ministerio'
          AND registrado_por = auth.uid()
        )
      )
    )
  );

DROP POLICY IF EXISTS "gastos_ekklesia_insert" ON public.gastos_ekklesia;
CREATE POLICY "gastos_ekklesia_insert"
  ON public.gastos_ekklesia
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_super_admin()
    OR (
      ong_id = public.get_user_ong_id()
      AND (
        public.get_user_role()::text IN ('admin_iglesia', 'tesorero')
        OR (
          public.get_user_role()::text = 'lider_ministerio'
          AND estado = 'pendiente_aprobacion'
          AND registrado_por = auth.uid()
        )
      )
    )
  );

DROP POLICY IF EXISTS "gastos_ekklesia_update" ON public.gastos_ekklesia;
CREATE POLICY "gastos_ekklesia_update"
  ON public.gastos_ekklesia
  FOR UPDATE
  TO authenticated
  USING (
    public.is_super_admin()
    OR (
      ong_id = public.get_user_ong_id()
      AND public.get_user_role()::text IN ('admin_iglesia', 'tesorero')
    )
  )
  WITH CHECK (
    public.is_super_admin()
    OR (
      ong_id = public.get_user_ong_id()
      AND public.get_user_role()::text IN ('admin_iglesia', 'tesorero')
    )
  );

-- -----------------------------------------------------------------------------
-- 7. SEED FUNCTION: public.seed_plan_cuentas_ekklesia(p_ong_id UUID)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.seed_plan_cuentas_ekklesia(p_ong_id UUID)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_user_role TEXT;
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
    RAISE EXCEPTION 'El identificador de la organización (p_ong_id) es obligatorio.'
      USING ERRCODE = '22023';
  END IF;

  IF v_user_id IS NOT NULL THEN
    v_user_role := public.get_user_role()::text;
    v_user_ong := public.get_user_ong_id();
    IF NOT public.is_super_admin()
       AND NOT (v_user_ong = p_ong_id AND v_user_role IN ('admin_iglesia', 'tesorero')) THEN
      RAISE EXCEPTION 'No autorizado para inicializar el plan de cuentas de esta iglesia.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  -- Level 1: Clases
  INSERT INTO public.plan_cuentas_ekklesia (
    ong_id, codigo, nombre, tipo, naturaleza, nivel, cuenta_padre_id, es_imputable, es_presupuestable
  ) VALUES
    (p_ong_id, '1', 'Activo',              'activo',     'deudora',   1, NULL, FALSE, FALSE),
    (p_ong_id, '2', 'Pasivo',              'pasivo',     'acreedora', 1, NULL, FALSE, FALSE),
    (p_ong_id, '3', 'Patrimonio / Fondos', 'patrimonio', 'acreedora', 1, NULL, FALSE, FALSE),
    (p_ong_id, '4', 'Ingresos',            'ingreso',    'acreedora', 1, NULL, FALSE, FALSE),
    (p_ong_id, '5', 'Gastos',              'gasto',      'deudora',   1, NULL, FALSE, FALSE)
  ON CONFLICT (ong_id, codigo) DO NOTHING;

  -- Level 2: Grupos
  INSERT INTO public.plan_cuentas_ekklesia (
    ong_id, codigo, nombre, tipo, naturaleza, nivel, cuenta_padre_id, es_imputable, es_presupuestable
  )
  SELECT
    p_ong_id,
    v.codigo,
    v.nombre,
    v.tipo,
    v.naturaleza,
    2,
    p.id,
    FALSE,
    FALSE
  FROM (
    VALUES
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
  JOIN public.plan_cuentas_ekklesia p
    ON p.ong_id = p_ong_id AND p.codigo = v.padre_codigo
  ON CONFLICT (ong_id, codigo) DO NOTHING;

  -- Level 3: Cuentas imputables
  INSERT INTO public.plan_cuentas_ekklesia (
    ong_id, codigo, nombre, tipo, naturaleza, nivel, cuenta_padre_id, es_imputable, es_presupuestable
  )
  SELECT
    p_ong_id,
    v.codigo,
    v.nombre,
    v.tipo,
    v.naturaleza,
    3,
    p.id,
    TRUE,
    v.es_presupuestable
  FROM (
    VALUES
      -- 1.1 Activo Corriente / Disponible
      ('1.1.01', 'Caja General USD',                              'activo',     'deudora',   '1.1', FALSE),
      ('1.1.02', 'Caja General VES',                              'activo',     'deudora',   '1.1', FALSE),
      ('1.1.03', 'Caja Chica',                                    'activo',     'deudora',   '1.1', FALSE),
      ('1.1.04', 'Bancos Nacionales (VES)',                       'activo',     'deudora',   '1.1', FALSE),
      ('1.1.05', 'Bancos / Billeteras Digitales (USD)',           'activo',     'deudora',   '1.1', FALSE),
      ('1.1.06', 'Anticipos a Proveedores / Ministerios',         'activo',     'deudora',   '1.1', FALSE),
      -- 1.2 Activo No Corriente
      ('1.2.01', 'Mobiliario y Equipos de Sonido / Media',        'activo',     'deudora',   '1.2', FALSE),
      ('1.2.02', 'Inmuebles y Mejoras al Templo',                 'activo',     'deudora',   '1.2', FALSE),
      -- 2.1 Pasivo Corriente
      ('2.1.01', 'Cuentas por Pagar — Proveedores',               'pasivo',     'acreedora', '2.1', FALSE),
      ('2.1.02', 'Servicios Públicos por Pagar',                  'pasivo',     'acreedora', '2.1', FALSE),
      ('2.1.03', 'Asignaciones Pastorales / Personal por Pagar',  'pasivo',     'acreedora', '2.1', FALSE),
      ('2.1.04', 'Fondos de Terceros por Remitir',                'pasivo',     'acreedora', '2.1', FALSE),
      -- 3.1 / 3.2 Patrimonio / Fondos
      ('3.1.01', 'Fondo General Acumulado',                       'patrimonio', 'acreedora', '3.1', FALSE),
      ('3.1.02', 'Fondo Restringido — Pro-Templo',                'patrimonio', 'acreedora', '3.1', FALSE),
      ('3.1.03', 'Fondo Restringido — Misiones',                  'patrimonio', 'acreedora', '3.1', FALSE),
      ('3.2.01', 'Excedente / Déficit del Ejercicio',             'patrimonio', 'acreedora', '3.2', FALSE),
      -- 4.1 Ingresos
      ('4.1.01', 'Diezmos',                                       'ingreso',    'acreedora', '4.1', FALSE),
      ('4.1.02', 'Ofrendas Generales',                            'ingreso',    'acreedora', '4.1', FALSE),
      ('4.1.03', 'Primicias',                                     'ingreso',    'acreedora', '4.1', FALSE),
      ('4.1.04', 'Ofrendas para Misiones',                        'ingreso',    'acreedora', '4.1', FALSE),
      ('4.1.05', 'Ofrendas Pro-Templo',                           'ingreso',    'acreedora', '4.1', FALSE),
      ('4.1.06', 'Otros Ingresos y Donaciones',                   'ingreso',    'acreedora', '4.1', FALSE),
      ('4.1.07', 'Ganancia por Diferencial Cambiario',            'ingreso',    'acreedora', '4.1', FALSE),
      -- 5.1 Personal y Liderazgo Pastoral
      ('5.1.01', 'Sostenimiento / Asignación Pastoral',           'gasto',      'deudora',   '5.1', TRUE),
      ('5.1.02', 'Personal Administrativo y de Apoyo',            'gasto',      'deudora',   '5.1', TRUE),
      ('5.1.03', 'Honorarios de Predicadores / Invitados',        'gasto',      'deudora',   '5.1', TRUE),
      -- 5.2 Operación y Mantenimiento del Templo
      ('5.2.01', 'Alquiler de Local / Templo',                    'gasto',      'deudora',   '5.2', TRUE),
      ('5.2.02', 'Servicios Públicos',                            'gasto',      'deudora',   '5.2', TRUE),
      ('5.2.03', 'Mantenimiento, Reparaciones y Limpieza',        'gasto',      'deudora',   '5.2', TRUE),
      ('5.2.04', 'Seguridad y Seguros',                           'gasto',      'deudora',   '5.2', TRUE),
      -- 5.3 Ministerios y Actividades Eclesiásticas
      ('5.3.01', 'Ministerio de Alabanza, Sonido y Multimedia',   'gasto',      'deudora',   '5.3', TRUE),
      ('5.3.02', 'Escuela Dominical / Niños y Jóvenes',           'gasto',      'deudora',   '5.3', TRUE),
      ('5.3.03', 'Eventos, Retiros y Congresos',                  'gasto',      'deudora',   '5.3', TRUE),
      ('5.3.04', 'Materiales de Enseñanza y Evangelismo',         'gasto',      'deudora',   '5.3', TRUE),
      -- 5.4 Misiones y Obra Social
      ('5.4.01', 'Apoyo a Misioneros y Plantación de Iglesias',   'gasto',      'deudora',   '5.4', TRUE),
      ('5.4.02', 'Ayuda Social / Benevolencia',                   'gasto',      'deudora',   '5.4', TRUE),
      -- 5.5 Gastos Administrativos y Financieros
      ('5.5.01', 'Papelería, Insumos de Oficina y Software',      'gasto',      'deudora',   '5.5', TRUE),
      ('5.5.02', 'Comisiones Bancarias e Impuestos (IGTF)',       'gasto',      'deudora',   '5.5', TRUE),
      ('5.5.03', 'Servicios Profesionales',                       'gasto',      'deudora',   '5.5', TRUE),
      ('5.5.04', 'Gastos Imprevistos / Varios',                   'gasto',      'deudora',   '5.5', TRUE),
      ('5.5.05', 'Pérdida por Diferencial Cambiario',             'gasto',      'deudora',   '5.5', TRUE)
  ) AS v(codigo, nombre, tipo, naturaleza, padre_codigo, es_presupuestable)
  JOIN public.plan_cuentas_ekklesia p
    ON p.ong_id = p_ong_id AND p.codigo = v.padre_codigo
  ON CONFLICT (ong_id, codigo) DO NOTHING;

  -- Level 4: Synchronize active cuentas_receptoras_iglesia into 1.1.04.xx (VES) / 1.1.05.xx (USD)
  FOR v_cuenta IN
    SELECT id, tipo, banco, tipo_fondo
    FROM public.cuentas_receptoras_iglesia
    WHERE ong_id = p_ong_id
      AND activa = TRUE
    ORDER BY created_at ASC, id ASC
  LOOP
    IF EXISTS (
      SELECT 1
      FROM public.plan_cuentas_ekklesia pc
      WHERE pc.ong_id = p_ong_id
        AND pc.cuenta_receptora_id = v_cuenta.id
    ) THEN
      CONTINUE;
    END IF;

    IF v_cuenta.banco ~* '(zelle|binance|paypal|usd|bofa|bank of america|chase|wells|facebank|zinli|wally|panam[aá]|d[oó]lar)'
       OR COALESCE(v_cuenta.tipo_fondo, '') ~* 'usd'
    THEN
      v_parent_codigo := '1.1.05';
    ELSE
      v_parent_codigo := '1.1.04';
    END IF;

    SELECT id INTO v_parent_id
    FROM public.plan_cuentas_ekklesia
    WHERE ong_id = p_ong_id AND codigo = v_parent_codigo;

    IF v_parent_id IS NULL THEN
      CONTINUE;
    END IF;

    SELECT COALESCE(
      MAX(NULLIF(REGEXP_REPLACE(SUBSTRING(codigo FROM LENGTH(v_parent_codigo) + 2), '[^0-9]', '', 'g'), '')::INTEGER),
      0
    ) + 1
    INTO v_next_seq
    FROM public.plan_cuentas_ekklesia
    WHERE ong_id = p_ong_id
      AND codigo LIKE v_parent_codigo || '.%';

    v_subcodigo := v_parent_codigo || '.' || LPAD(v_next_seq::TEXT, 2, '0');
    v_subnombre := BTRIM(v_cuenta.banco) ||
      CASE
        WHEN NULLIF(BTRIM(COALESCE(v_cuenta.tipo_fondo, '')), '') IS NOT NULL
        THEN ' (' || BTRIM(v_cuenta.tipo_fondo) || ')'
        ELSE ''
      END;

    INSERT INTO public.plan_cuentas_ekklesia (
      ong_id, codigo, nombre, tipo, naturaleza, nivel,
      cuenta_padre_id, es_imputable, es_presupuestable, activa, cuenta_receptora_id
    ) VALUES (
      p_ong_id, v_subcodigo, v_subnombre, 'activo', 'deudora', 4,
      v_parent_id, TRUE, FALSE, TRUE, v_cuenta.id
    )
    ON CONFLICT (ong_id, codigo) DO NOTHING;
  END LOOP;

  SELECT COUNT(*) INTO v_total
  FROM public.plan_cuentas_ekklesia
  WHERE ong_id = p_ong_id;

  RETURN v_total;
END;
$$;

REVOKE ALL ON FUNCTION public.seed_plan_cuentas_ekklesia(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.seed_plan_cuentas_ekklesia(UUID) TO authenticated;

-- -----------------------------------------------------------------------------
-- 8. INTERNAL ACCOUNTING & BUDGET HELPERS (SECURITY INVOKER)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._ekklesia_next_asiento_numero(p_ong_id UUID)
RETURNS BIGINT
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_next BIGINT;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('ekklesia_asiento_' || p_ong_id::TEXT));
  SELECT COALESCE(MAX(numero_asiento), 0) + 1
  INTO v_next
  FROM public.asientos_contables
  WHERE ong_id = p_ong_id;
  RETURN v_next;
END;
$$;

REVOKE ALL ON FUNCTION public._ekklesia_next_asiento_numero(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public._ekklesia_next_asiento_numero(UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public._ekklesia_next_gasto_codigo(p_ong_id UUID, p_fecha DATE)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_year TEXT := TO_CHAR(p_fecha, 'YYYY');
  v_prefix TEXT := 'GAS-' || v_year || '-';
  v_next BIGINT;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('ekklesia_gasto_' || p_ong_id::TEXT || '_' || v_year));
  SELECT COALESCE(
    MAX(NULLIF(REGEXP_REPLACE(SUBSTRING(codigo FROM LENGTH(v_prefix) + 1), '[^0-9]', '', 'g'), '')::BIGINT),
    0
  ) + 1
  INTO v_next
  FROM public.gastos_ekklesia
  WHERE ong_id = p_ong_id
    AND codigo LIKE v_prefix || '%';
  RETURN v_prefix || LPAD(v_next::TEXT, 4, '0');
END;
$$;

REVOKE ALL ON FUNCTION public._ekklesia_next_gasto_codigo(UUID, DATE) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public._ekklesia_next_gasto_codigo(UUID, DATE) TO authenticated;

CREATE OR REPLACE FUNCTION public._ekklesia_reversar_asiento(
  p_ong_id UUID,
  p_asiento_id UUID,
  p_origen_id UUID,
  p_motivo TEXT,
  p_user_id UUID
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_orig public.asientos_contables%ROWTYPE;
  v_rev_id UUID;
  v_next_num BIGINT;
  v_rev_fecha DATE;
BEGIN
  SELECT * INTO v_orig
  FROM public.asientos_contables
  WHERE id = p_asiento_id
    AND ong_id = p_ong_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Asiento contable original no encontrado.'
      USING ERRCODE = '23514';
  END IF;

  IF v_orig.estado <> 'contabilizado' THEN
    RAISE EXCEPTION 'El asiento #% ya fue anulado anteriormente.', v_orig.numero_asiento
      USING ERRCODE = '23514';
  END IF;

  v_next_num := public._ekklesia_next_asiento_numero(p_ong_id);
  v_rev_fecha := GREATEST(CURRENT_DATE, v_orig.fecha);

  INSERT INTO public.asientos_contables (
    ong_id, numero_asiento, fecha, descripcion, tipo,
    origen_tipo, origen_id, asiento_reversa_id, estado, creado_por
  ) VALUES (
    p_ong_id,
    v_next_num,
    v_rev_fecha,
    'Reversa de asiento #' || v_orig.numero_asiento || ': ' || BTRIM(p_motivo),
    'reversa',
    'gasto_ekklesia',
    p_origen_id,
    v_orig.id,
    'contabilizado',
    p_user_id
  )
  RETURNING id INTO v_rev_id;

  INSERT INTO public.asientos_lineas (
    asiento_id, ong_id, cuenta_id, descripcion, debe, haber
  )
  SELECT
    v_rev_id,
    p_ong_id,
    al.cuenta_id,
    'Reversa: ' || COALESCE(al.descripcion, v_orig.descripcion),
    al.haber,
    al.debe
  FROM public.asientos_lineas al
  WHERE al.asiento_id = v_orig.id
    AND al.ong_id = p_ong_id;

  UPDATE public.asientos_contables
  SET estado = 'anulado'
  WHERE id = v_orig.id
    AND ong_id = p_ong_id;

  RETURN v_rev_id;
END;
$$;

REVOKE ALL ON FUNCTION public._ekklesia_reversar_asiento(UUID, UUID, UUID, TEXT, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public._ekklesia_reversar_asiento(UUID, UUID, UUID, TEXT, UUID) TO authenticated;

-- -----------------------------------------------------------------------------
-- 9. ATOMIC RPCs (SECURITY INVOKER)
-- -----------------------------------------------------------------------------

-- 9.1 registrar_gasto_ekklesia
CREATE OR REPLACE FUNCTION public.registrar_gasto_ekklesia(
  p_fecha_gasto DATE,
  p_descripcion TEXT,
  p_cuenta_gasto_id UUID,
  p_cuenta_contrapartida_id UUID,
  p_modalidad_pago TEXT,
  p_moneda_original TEXT,
  p_monto_original NUMERIC,
  p_tasa_bcv NUMERIC DEFAULT NULL,
  p_proveedor TEXT DEFAULT NULL,
  p_ministerio_o_fondo TEXT DEFAULT '',
  p_referencia_pago TEXT DEFAULT NULL,
  p_comprobante_url TEXT DEFAULT NULL,
  p_autorizar_sobregiro BOOLEAN DEFAULT FALSE,
  p_justificacion_sobregiro TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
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
  IF v_user_id IS NULL OR v_ong_id IS NULL
     OR v_role NOT IN ('admin_iglesia', 'tesorero', 'lider_ministerio') THEN
    RAISE EXCEPTION 'No autorizado para registrar gastos en Ekklesia.'
      USING ERRCODE = '42501';
  END IF;

  IF p_fecha_gasto IS NULL OR NULLIF(BTRIM(COALESCE(p_descripcion, '')), '') IS NULL THEN
    RAISE EXCEPTION 'La fecha y descripción del gasto son obligatorias.'
      USING ERRCODE = '22023';
  END IF;

  IF p_modalidad_pago NOT IN ('contado', 'por_pagar') THEN
    RAISE EXCEPTION 'Modalidad de pago inválida. Use contado o por_pagar.'
      USING ERRCODE = '22023';
  END IF;

  IF p_moneda_original NOT IN ('USD', 'VES') THEN
    RAISE EXCEPTION 'Moneda inválida. Use USD o VES.'
      USING ERRCODE = '22023';
  END IF;

  IF p_monto_original IS NULL OR p_monto_original <= 0 THEN
    RAISE EXCEPTION 'El monto del gasto debe ser mayor a cero.'
      USING ERRCODE = '22023';
  END IF;

  IF p_moneda_original = 'VES' THEN
    IF p_tasa_bcv IS NULL OR p_tasa_bcv <= 0 THEN
      RAISE EXCEPTION 'Debe indicar una tasa BCV válida (> 0) para gastos en VES.'
        USING ERRCODE = '22023';
    END IF;
    v_monto_usd := ROUND((p_monto_original / p_tasa_bcv)::NUMERIC, 2);
  ELSE
    v_monto_usd := ROUND(p_monto_original::NUMERIC, 2);
  END IF;

  IF v_monto_usd <= 0 THEN
    RAISE EXCEPTION 'El monto equivalente en USD debe ser mayor a cero.'
      USING ERRCODE = '22023';
  END IF;

  -- Validate expense account (5.x.x, imputable, active)
  SELECT * INTO v_cuenta_gasto
  FROM public.plan_cuentas_ekklesia
  WHERE id = p_cuenta_gasto_id
    AND ong_id = v_ong_id
    AND activa = TRUE;

  IF NOT FOUND OR v_cuenta_gasto.tipo <> 'gasto' OR NOT v_cuenta_gasto.es_imputable THEN
    RAISE EXCEPTION 'La cuenta de gasto seleccionada no es válida, no es imputable o está inactiva.'
      USING ERRCODE = '23514';
  END IF;

  -- Validate counterpart account (1.1.x for contado, 2.1.x for por_pagar)
  SELECT * INTO v_cuenta_contra
  FROM public.plan_cuentas_ekklesia
  WHERE id = p_cuenta_contrapartida_id
    AND ong_id = v_ong_id
    AND activa = TRUE;

  IF NOT FOUND OR NOT v_cuenta_contra.es_imputable THEN
    RAISE EXCEPTION 'La cuenta contrapartida seleccionada no es válida, no es imputable o está inactiva.'
      USING ERRCODE = '23514';
  END IF;

  IF p_modalidad_pago = 'contado'
     AND NOT (v_cuenta_contra.tipo = 'activo' AND v_cuenta_contra.codigo LIKE '1.1.%') THEN
    RAISE EXCEPTION 'Para gastos de contado, la contrapartida debe ser una cuenta de Activo Disponible (1.1.x).'
      USING ERRCODE = '23514';
  END IF;

  IF p_modalidad_pago = 'por_pagar'
     AND NOT (v_cuenta_contra.tipo = 'pasivo' AND v_cuenta_contra.codigo LIKE '2.1.%') THEN
    RAISE EXCEPTION 'Para gastos por pagar, la contrapartida debe ser una cuenta de Pasivo Corriente (2.1.x).'
      USING ERRCODE = '23514';
  END IF;

  v_codigo := public._ekklesia_next_gasto_codigo(v_ong_id, p_fecha_gasto);

  -- lider_ministerio submits for approval without accounting or budget impact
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
      'pendiente_aprobacion',
      FALSE, NULL, NULL,
      NULL, v_user_id
    )
    RETURNING * INTO v_gasto;

    RETURN jsonb_build_object(
      'gasto', to_jsonb(v_gasto),
      'asiento', NULL
    );
  END IF;

  -- Direct posting by tesorero / admin_iglesia: lock budget & check overdraft
  v_periodo_mes := TO_CHAR(p_fecha_gasto, 'YYYY-MM');
  v_periodo_anio := TO_CHAR(p_fecha_gasto, 'YYYY');

  SELECT * INTO v_presupuesto
  FROM public.presupuestos_ekklesia
  WHERE ong_id = v_ong_id
    AND cuenta_gasto_id = p_cuenta_gasto_id
    AND (
      (tipo_periodo = 'mensual' AND periodo = v_periodo_mes AND ministerio_o_fondo IN (v_ministerio, ''))
      OR (tipo_periodo = 'anual' AND periodo = v_periodo_anio AND ministerio_o_fondo IN (v_ministerio, ''))
    )
  ORDER BY
    CASE WHEN tipo_periodo = 'mensual' THEN 0 ELSE 1 END,
    CASE WHEN ministerio_o_fondo = v_ministerio THEN 0 ELSE 1 END
  LIMIT 1
  FOR UPDATE;

  v_presupuesto_found := FOUND;

  IF NOT v_presupuesto_found
     OR (v_presupuesto.monto_asignado - v_presupuesto.monto_ejecutado) < v_monto_usd
  THEN
    IF NOT COALESCE(p_autorizar_sobregiro, FALSE) OR v_justificacion IS NULL THEN
      RAISE EXCEPTION 'Sobregiro presupuestario detectado. Requiere autorización explícita y justificación obligatoria.'
        USING ERRCODE = '23514';
    END IF;
    v_en_sobregiro := TRUE;
  ELSE
    v_en_sobregiro := FALSE;
    v_justificacion := NULL;
  END IF;

  IF v_presupuesto_found THEN
    UPDATE public.presupuestos_ekklesia
    SET monto_ejecutado = monto_ejecutado + v_monto_usd
    WHERE id = v_presupuesto.id
      AND ong_id = v_ong_id;
  END IF;

  -- Create balanced double-entry journal entry
  INSERT INTO public.asientos_contables (
    ong_id, numero_asiento, fecha, descripcion, tipo,
    origen_tipo, origen_id, estado, creado_por
  ) VALUES (
    v_ong_id,
    public._ekklesia_next_asiento_numero(v_ong_id),
    p_fecha_gasto,
    v_codigo || ' — ' || BTRIM(p_descripcion),
    'gasto',
    'gasto_ekklesia',
    v_gasto_id,
    'contabilizado',
    v_user_id
  )
  RETURNING * INTO v_asiento;

  v_asiento_id := v_asiento.id;

  INSERT INTO public.asientos_lineas (asiento_id, ong_id, cuenta_id, descripcion, debe, haber)
  VALUES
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
    v_estado,
    v_en_sobregiro, v_justificacion,
    CASE WHEN v_presupuesto_found THEN v_presupuesto.id ELSE NULL END,
    v_asiento_id, v_user_id, v_user_id, TIMEZONE('utc'::text, NOW())
  )
  RETURNING * INTO v_gasto;

  RETURN jsonb_build_object(
    'gasto', to_jsonb(v_gasto),
    'asiento', to_jsonb(v_asiento)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.registrar_gasto_ekklesia(
  DATE, TEXT, UUID, UUID, TEXT, TEXT, NUMERIC, NUMERIC, TEXT, TEXT, TEXT, TEXT, BOOLEAN, TEXT
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.registrar_gasto_ekklesia(
  DATE, TEXT, UUID, UUID, TEXT, TEXT, NUMERIC, NUMERIC, TEXT, TEXT, TEXT, TEXT, BOOLEAN, TEXT
) TO authenticated;

-- 9.2 aprobar_gasto_ekklesia
CREATE OR REPLACE FUNCTION public.aprobar_gasto_ekklesia(
  p_gasto_id UUID,
  p_autorizar_sobregiro BOOLEAN DEFAULT FALSE,
  p_justificacion_sobregiro TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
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
  IF v_user_id IS NULL OR v_ong_id IS NULL OR v_role NOT IN ('admin_iglesia', 'tesorero') THEN
    RAISE EXCEPTION 'Solo el Tesorero o Administrador de Iglesia puede aprobar gastos.'
      USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_gasto
  FROM public.gastos_ekklesia
  WHERE id = p_gasto_id
    AND ong_id = v_ong_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Gasto no encontrado.'
      USING ERRCODE = '23514';
  END IF;

  IF v_gasto.estado <> 'pendiente_aprobacion' THEN
    RAISE EXCEPTION 'Solo se pueden aprobar gastos en estado pendiente_aprobacion (estado actual: %).',
      v_gasto.estado
      USING ERRCODE = '23514';
  END IF;

  v_periodo_mes := TO_CHAR(v_gasto.fecha_gasto, 'YYYY-MM');
  v_periodo_anio := TO_CHAR(v_gasto.fecha_gasto, 'YYYY');

  SELECT * INTO v_presupuesto
  FROM public.presupuestos_ekklesia
  WHERE ong_id = v_ong_id
    AND cuenta_gasto_id = v_gasto.cuenta_gasto_id
    AND (
      (tipo_periodo = 'mensual' AND periodo = v_periodo_mes AND ministerio_o_fondo IN (v_gasto.ministerio_o_fondo, ''))
      OR (tipo_periodo = 'anual' AND periodo = v_periodo_anio AND ministerio_o_fondo IN (v_gasto.ministerio_o_fondo, ''))
    )
  ORDER BY
    CASE WHEN tipo_periodo = 'mensual' THEN 0 ELSE 1 END,
    CASE WHEN ministerio_o_fondo = v_gasto.ministerio_o_fondo THEN 0 ELSE 1 END
  LIMIT 1
  FOR UPDATE;

  v_presupuesto_found := FOUND;

  IF NOT v_presupuesto_found
     OR (v_presupuesto.monto_asignado - v_presupuesto.monto_ejecutado) < v_gasto.monto_usd
  THEN
    IF NOT COALESCE(p_autorizar_sobregiro, FALSE) OR v_justificacion IS NULL THEN
      RAISE EXCEPTION 'Sobregiro presupuestario detectado. Requiere autorización explícita y justificación obligatoria.'
        USING ERRCODE = '23514';
    END IF;
    v_en_sobregiro := TRUE;
  ELSE
    v_en_sobregiro := FALSE;
    v_justificacion := NULL;
  END IF;

  IF v_presupuesto_found THEN
    UPDATE public.presupuestos_ekklesia
    SET monto_ejecutado = monto_ejecutado + v_gasto.monto_usd
    WHERE id = v_presupuesto.id
      AND ong_id = v_ong_id;
  END IF;

  INSERT INTO public.asientos_contables (
    ong_id, numero_asiento, fecha, descripcion, tipo,
    origen_tipo, origen_id, estado, creado_por
  ) VALUES (
    v_ong_id,
    public._ekklesia_next_asiento_numero(v_ong_id),
    v_gasto.fecha_gasto,
    COALESCE(v_gasto.codigo, 'GAS') || ' — ' || v_gasto.descripcion,
    'gasto',
    'gasto_ekklesia',
    v_gasto.id,
    'contabilizado',
    v_user_id
  )
  RETURNING * INTO v_asiento;

  INSERT INTO public.asientos_lineas (asiento_id, ong_id, cuenta_id, descripcion, debe, haber)
  VALUES
    (v_asiento.id, v_ong_id, v_gasto.cuenta_gasto_id, v_gasto.descripcion, v_gasto.monto_usd, 0.00),
    (v_asiento.id, v_ong_id, v_gasto.cuenta_contrapartida_id, v_gasto.descripcion, 0.00, v_gasto.monto_usd);

  v_estado := CASE WHEN v_gasto.modalidad_pago = 'contado' THEN 'contabilizado' ELSE 'pendiente_pago' END;

  UPDATE public.gastos_ekklesia
  SET estado = v_estado,
      en_sobregiro = v_en_sobregiro,
      justificacion_sobregiro = v_justificacion,
      presupuesto_id = CASE WHEN v_presupuesto_found THEN v_presupuesto.id ELSE NULL END,
      asiento_gasto_id = v_asiento.id,
      aprobado_por = v_user_id,
      aprobado_at = TIMEZONE('utc'::text, NOW())
  WHERE id = v_gasto.id
    AND ong_id = v_ong_id
  RETURNING * INTO v_gasto;

  RETURN jsonb_build_object(
    'gasto', to_jsonb(v_gasto),
    'asiento', to_jsonb(v_asiento)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.aprobar_gasto_ekklesia(UUID, BOOLEAN, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.aprobar_gasto_ekklesia(UUID, BOOLEAN, TEXT) TO authenticated;

-- 9.3 rechazar_gasto_ekklesia
CREATE OR REPLACE FUNCTION public.rechazar_gasto_ekklesia(
  p_gasto_id UUID,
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
  v_role TEXT := public.get_user_role()::TEXT;
  v_gasto public.gastos_ekklesia%ROWTYPE;
BEGIN
  IF v_user_id IS NULL OR v_ong_id IS NULL OR v_role NOT IN ('admin_iglesia', 'tesorero') THEN
    RAISE EXCEPTION 'Solo el Tesorero o Administrador de Iglesia puede rechazar gastos.'
      USING ERRCODE = '42501';
  END IF;

  IF NULLIF(BTRIM(COALESCE(p_motivo, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Debe indicar un motivo de rechazo.'
      USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_gasto
  FROM public.gastos_ekklesia
  WHERE id = p_gasto_id
    AND ong_id = v_ong_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Gasto no encontrado.'
      USING ERRCODE = '23514';
  END IF;

  IF v_gasto.estado <> 'pendiente_aprobacion' THEN
    RAISE EXCEPTION 'Solo se pueden rechazar gastos en estado pendiente_aprobacion.'
      USING ERRCODE = '23514';
  END IF;

  UPDATE public.gastos_ekklesia
  SET estado = 'rechazado',
      motivo_rechazo = BTRIM(p_motivo),
      aprobado_por = v_user_id,
      aprobado_at = TIMEZONE('utc'::text, NOW())
  WHERE id = v_gasto.id
    AND ong_id = v_ong_id
  RETURNING * INTO v_gasto;

  RETURN jsonb_build_object('gasto', to_jsonb(v_gasto));
END;
$$;

REVOKE ALL ON FUNCTION public.rechazar_gasto_ekklesia(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rechazar_gasto_ekklesia(UUID, TEXT) TO authenticated;

-- 9.4 pagar_gasto_ekklesia (with automatic FX gain 4.1.07 / loss 5.5.05 for VES CxP)
CREATE OR REPLACE FUNCTION public.pagar_gasto_ekklesia(
  p_gasto_id UUID,
  p_cuenta_banco_id UUID,
  p_fecha_pago DATE,
  p_tasa_bcv_pago NUMERIC DEFAULT NULL,
  p_referencia_pago TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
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
  IF v_user_id IS NULL OR v_ong_id IS NULL OR v_role NOT IN ('admin_iglesia', 'tesorero') THEN
    RAISE EXCEPTION 'Solo el Tesorero o Administrador de Iglesia puede registrar pagos de cuentas por pagar.'
      USING ERRCODE = '42501';
  END IF;

  IF p_fecha_pago IS NULL THEN
    RAISE EXCEPTION 'La fecha de pago es obligatoria.'
      USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_gasto
  FROM public.gastos_ekklesia
  WHERE id = p_gasto_id
    AND ong_id = v_ong_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Gasto no encontrado.'
      USING ERRCODE = '23514';
  END IF;

  IF v_gasto.modalidad_pago <> 'por_pagar' OR v_gasto.estado <> 'pendiente_pago' THEN
    RAISE EXCEPTION 'El gasto debe ser por pagar y encontrarse en estado pendiente_pago.'
      USING ERRCODE = '23514';
  END IF;

  SELECT * INTO v_cuenta_banco
  FROM public.plan_cuentas_ekklesia
  WHERE id = p_cuenta_banco_id
    AND ong_id = v_ong_id
    AND activa = TRUE;

  IF NOT FOUND
     OR NOT v_cuenta_banco.es_imputable
     OR v_cuenta_banco.tipo <> 'activo'
     OR v_cuenta_banco.codigo NOT LIKE '1.1.%'
  THEN
    RAISE EXCEPTION 'La cuenta de pago debe ser una cuenta imputable activa de Caja/Banco (1.1.x).'
      USING ERRCODE = '23514';
  END IF;

  IF v_gasto.moneda_original = 'VES' THEN
    v_tasa_pago := COALESCE(p_tasa_bcv_pago, v_gasto.tasa_bcv);
    IF v_tasa_pago IS NULL OR v_tasa_pago <= 0 THEN
      RAISE EXCEPTION 'Debe indicar una tasa BCV de pago válida (> 0) para cuentas por pagar en VES.'
        USING ERRCODE = '22023';
    END IF;
    v_monto_usd_pago := ROUND((v_gasto.monto_original / v_tasa_pago)::NUMERIC, 2);
  ELSE
    v_monto_usd_pago := v_gasto.monto_usd;
  END IF;

  IF v_monto_usd_pago <= 0 THEN
    RAISE EXCEPTION 'El monto equivalente de pago en USD debe ser mayor a cero.'
      USING ERRCODE = '22023';
  END IF;

  v_diff := v_monto_usd_pago - v_gasto.monto_usd;

  INSERT INTO public.asientos_contables (
    ong_id, numero_asiento, fecha, descripcion, tipo,
    origen_tipo, origen_id, estado, creado_por
  ) VALUES (
    v_ong_id,
    public._ekklesia_next_asiento_numero(v_ong_id),
    p_fecha_pago,
    'Pago CxP ' || COALESCE(v_gasto.codigo, '') || ' — ' || v_gasto.descripcion,
    'pago_cxp',
    'gasto_ekklesia',
    v_gasto.id,
    'contabilizado',
    v_user_id
  )
  RETURNING * INTO v_asiento_pago;

  IF v_diff = 0 THEN
    INSERT INTO public.asientos_lineas (asiento_id, ong_id, cuenta_id, descripcion, debe, haber)
    VALUES
      (v_asiento_pago.id, v_ong_id, v_gasto.cuenta_contrapartida_id, 'Cancelación CxP: ' || v_gasto.descripcion, v_gasto.monto_usd, 0.00),
      (v_asiento_pago.id, v_ong_id, p_cuenta_banco_id, 'Desembolso: ' || v_gasto.descripcion, 0.00, v_monto_usd_pago);

  ELSIF v_diff < 0 THEN
    -- Exchange gain (4.1.07): paid fewer USD than original liability
    SELECT id INTO v_cuenta_fx_id
    FROM public.plan_cuentas_ekklesia
    WHERE ong_id = v_ong_id AND codigo = '4.1.07' AND activa = TRUE;

    IF v_cuenta_fx_id IS NULL THEN
      RAISE EXCEPTION 'Cuenta 4.1.07 (Ganancia por Diferencial Cambiario) no encontrada en el plan de cuentas.'
        USING ERRCODE = '23514';
    END IF;

    INSERT INTO public.asientos_lineas (asiento_id, ong_id, cuenta_id, descripcion, debe, haber)
    VALUES
      (v_asiento_pago.id, v_ong_id, v_gasto.cuenta_contrapartida_id, 'Cancelación CxP: ' || v_gasto.descripcion, v_gasto.monto_usd, 0.00),
      (v_asiento_pago.id, v_ong_id, p_cuenta_banco_id, 'Desembolso: ' || v_gasto.descripcion, 0.00, v_monto_usd_pago),
      (v_asiento_pago.id, v_ong_id, v_cuenta_fx_id, 'Ganancia por diferencial cambiario', 0.00, ABS(v_diff));

  ELSE
    -- Exchange loss (5.5.05): paid more USD than original liability
    SELECT id INTO v_cuenta_fx_id
    FROM public.plan_cuentas_ekklesia
    WHERE ong_id = v_ong_id AND codigo = '5.5.05' AND activa = TRUE;

    IF v_cuenta_fx_id IS NULL THEN
      RAISE EXCEPTION 'Cuenta 5.5.05 (Pérdida por Diferencial Cambiario) no encontrada en el plan de cuentas.'
        USING ERRCODE = '23514';
    END IF;

    INSERT INTO public.asientos_lineas (asiento_id, ong_id, cuenta_id, descripcion, debe, haber)
    VALUES
      (v_asiento_pago.id, v_ong_id, v_gasto.cuenta_contrapartida_id, 'Cancelación CxP: ' || v_gasto.descripcion, v_gasto.monto_usd, 0.00),
      (v_asiento_pago.id, v_ong_id, v_cuenta_fx_id, 'Pérdida por diferencial cambiario', v_diff, 0.00),
      (v_asiento_pago.id, v_ong_id, p_cuenta_banco_id, 'Desembolso: ' || v_gasto.descripcion, 0.00, v_monto_usd_pago);
  END IF;

  UPDATE public.gastos_ekklesia
  SET estado = 'pagado',
      asiento_pago_id = v_asiento_pago.id,
      referencia_pago = COALESCE(NULLIF(BTRIM(COALESCE(p_referencia_pago, '')), ''), referencia_pago)
  WHERE id = v_gasto.id
    AND ong_id = v_ong_id
  RETURNING * INTO v_gasto;

  RETURN jsonb_build_object(
    'gasto', to_jsonb(v_gasto),
    'asiento_pago', to_jsonb(v_asiento_pago),
    'monto_usd_pago', v_monto_usd_pago,
    'diferencial_cambiario_usd', v_diff
  );
END;
$$;

REVOKE ALL ON FUNCTION public.pagar_gasto_ekklesia(UUID, UUID, DATE, NUMERIC, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pagar_gasto_ekklesia(UUID, UUID, DATE, NUMERIC, TEXT) TO authenticated;

-- 9.5 anular_gasto_ekklesia (contra-asiento(s) + atomic budget restoration)
CREATE OR REPLACE FUNCTION public.anular_gasto_ekklesia(
  p_gasto_id UUID,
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
  v_role TEXT := public.get_user_role()::TEXT;
  v_gasto public.gastos_ekklesia%ROWTYPE;
  v_rev_gasto_id UUID := NULL;
  v_rev_pago_id UUID := NULL;
BEGIN
  IF v_user_id IS NULL OR v_ong_id IS NULL OR v_role NOT IN ('admin_iglesia', 'tesorero') THEN
    RAISE EXCEPTION 'Solo el Tesorero o Administrador de Iglesia puede anular gastos contabilizados.'
      USING ERRCODE = '42501';
  END IF;

  IF NULLIF(BTRIM(COALESCE(p_motivo, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Debe indicar un motivo de anulación.'
      USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_gasto
  FROM public.gastos_ekklesia
  WHERE id = p_gasto_id
    AND ong_id = v_ong_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Gasto no encontrado.'
      USING ERRCODE = '23514';
  END IF;

  IF v_gasto.estado NOT IN ('contabilizado', 'pendiente_pago', 'pagado') THEN
    RAISE EXCEPTION 'No se puede anular un gasto en estado %.', v_gasto.estado
      USING ERRCODE = '23514';
  END IF;

  IF v_gasto.asiento_pago_id IS NOT NULL THEN
    v_rev_pago_id := public._ekklesia_reversar_asiento(
      v_ong_id, v_gasto.asiento_pago_id, v_gasto.id, p_motivo, v_user_id
    );
  END IF;

  IF v_gasto.asiento_gasto_id IS NOT NULL THEN
    v_rev_gasto_id := public._ekklesia_reversar_asiento(
      v_ong_id, v_gasto.asiento_gasto_id, v_gasto.id, p_motivo, v_user_id
    );
  END IF;

  IF v_gasto.presupuesto_id IS NOT NULL THEN
    PERFORM 1
    FROM public.presupuestos_ekklesia
    WHERE id = v_gasto.presupuesto_id
      AND ong_id = v_ong_id
    FOR UPDATE;

    UPDATE public.presupuestos_ekklesia
    SET monto_ejecutado = GREATEST(0.00, monto_ejecutado - v_gasto.monto_usd)
    WHERE id = v_gasto.presupuesto_id
      AND ong_id = v_ong_id;
  END IF;

  UPDATE public.gastos_ekklesia
  SET estado = 'anulado',
      motivo_anulacion = BTRIM(p_motivo),
      anulado_por = v_user_id,
      anulado_at = TIMEZONE('utc'::text, NOW())
  WHERE id = v_gasto.id
    AND ong_id = v_ong_id
  RETURNING * INTO v_gasto;

  RETURN jsonb_build_object(
    'gasto', to_jsonb(v_gasto),
    'asiento_reversa_gasto_id', v_rev_gasto_id,
    'asiento_reversa_pago_id', v_rev_pago_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.anular_gasto_ekklesia(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.anular_gasto_ekklesia(UUID, TEXT) TO authenticated;

RESET lock_timeout;
RESET statement_timeout;
