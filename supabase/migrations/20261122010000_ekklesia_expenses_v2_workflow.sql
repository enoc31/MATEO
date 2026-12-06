-- =============================================================================
-- MATEO Ekklesia — Fase 1 v3: Flujo de Gastos, Órdenes de Pago, Tesorería,
-- Anticipos y Doble Firma
-- Compatible with PostgreSQL 16/17 & Squawk (idempotent, lock_timeout, BIGINT)
-- =============================================================================

SET lock_timeout = '5s';
SET statement_timeout = '30s';

-- -----------------------------------------------------------------------------
-- 1. EXTEND EXISTING TABLES (SAFE & IDEMPOTENT)
-- -----------------------------------------------------------------------------

-- 1.1 Extend asientos_contables.tipo for anticipos workflow
ALTER TABLE public.asientos_contables
  -- squawk-ignore ban-drop-constraint
  DROP CONSTRAINT IF EXISTS asientos_contables_tipo_check;

ALTER TABLE public.asientos_contables
  ADD CONSTRAINT asientos_contables_tipo_check
  CHECK (
    tipo IN (
      'gasto',
      'pago_cxp',
      'reversa',
      'manual',
      'anticipo',
      'aplicacion_anticipo',
      'devolucion_anticipo'
    )
  ) NOT VALID;

ALTER TABLE public.asientos_contables
  VALIDATE CONSTRAINT asientos_contables_tipo_check;

-- -----------------------------------------------------------------------------
-- 2. NEW CATALOG & CONFIGURATION TABLES
-- -----------------------------------------------------------------------------

-- 2.1 partidas_ekklesia
CREATE TABLE IF NOT EXISTS public.partidas_ekklesia (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ong_id UUID NOT NULL REFERENCES public.ongs(id) ON DELETE CASCADE,
  codigo TEXT NOT NULL,
  nombre TEXT NOT NULL,
  descripcion TEXT,
  activa BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc'::text, NOW()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc'::text, NOW()),
  CONSTRAINT partidas_ekklesia_ong_codigo_key UNIQUE (ong_id, codigo),
  CONSTRAINT partidas_ekklesia_ong_nombre_key UNIQUE (ong_id, nombre),
  CONSTRAINT partidas_ekklesia_codigo_len CHECK (char_length(btrim(codigo)) BETWEEN 1 AND 32),
  CONSTRAINT partidas_ekklesia_nombre_len CHECK (char_length(btrim(nombre)) BETWEEN 1 AND 120)
);

CREATE INDEX IF NOT EXISTS idx_partidas_ekklesia_ong_activa
  ON public.partidas_ekklesia (ong_id, activa, codigo);

-- 2.2 tipos_gasto_ekklesia
CREATE TABLE IF NOT EXISTS public.tipos_gasto_ekklesia (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ong_id UUID NOT NULL REFERENCES public.ongs(id) ON DELETE CASCADE,
  nombre TEXT NOT NULL,
  descripcion TEXT,
  cuenta_gasto_id UUID NOT NULL REFERENCES public.plan_cuentas_ekklesia(id) ON DELETE RESTRICT,
  partida_default_id UUID NOT NULL REFERENCES public.partidas_ekklesia(id) ON DELETE RESTRICT,
  activo BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc'::text, NOW()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc'::text, NOW()),
  CONSTRAINT tipos_gasto_ekklesia_ong_nombre_key UNIQUE (ong_id, nombre),
  CONSTRAINT tipos_gasto_ekklesia_nombre_len CHECK (char_length(btrim(nombre)) BETWEEN 1 AND 120)
);

CREATE INDEX IF NOT EXISTS idx_tipos_gasto_ekklesia_ong_activo
  ON public.tipos_gasto_ekklesia (ong_id, activo, nombre);

-- 2.3 terceros_ekklesia
CREATE TABLE IF NOT EXISTS public.terceros_ekklesia (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ong_id UUID NOT NULL REFERENCES public.ongs(id) ON DELETE CASCADE,
  nombre TEXT NOT NULL,
  rif_cedula TEXT,
  telefono TEXT,
  beneficiario_id TEXT REFERENCES public.beneficiarios(id) ON DELETE SET NULL,
  activo BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc'::text, NOW()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc'::text, NOW()),
  CONSTRAINT terceros_ekklesia_nombre_len CHECK (char_length(btrim(nombre)) BETWEEN 1 AND 160)
);

CREATE INDEX IF NOT EXISTS idx_terceros_ekklesia_ong_activo
  ON public.terceros_ekklesia (ong_id, activo, nombre);

CREATE INDEX IF NOT EXISTS idx_terceros_ekklesia_rif
  ON public.terceros_ekklesia (ong_id, rif_cedula)
  WHERE rif_cedula IS NOT NULL;

-- 2.4 cuentas_pago_ekklesia
CREATE TABLE IF NOT EXISTS public.cuentas_pago_ekklesia (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ong_id UUID NOT NULL REFERENCES public.ongs(id) ON DELETE CASCADE,
  nombre TEXT NOT NULL,
  tipo TEXT NOT NULL CHECK (tipo IN ('banco', 'caja')),
  medio_pago TEXT,
  moneda TEXT NOT NULL CHECK (moneda IN ('USD', 'VES')),
  cuenta_contable_id UUID NOT NULL REFERENCES public.plan_cuentas_ekklesia(id) ON DELETE RESTRICT,
  cuenta_receptora_id UUID REFERENCES public.cuentas_receptoras_iglesia(id) ON DELETE SET NULL,
  activa BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc'::text, NOW()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc'::text, NOW()),
  CONSTRAINT cuentas_pago_ekklesia_ong_nombre_key UNIQUE (ong_id, nombre),
  CONSTRAINT cuentas_pago_ekklesia_nombre_len CHECK (char_length(btrim(nombre)) BETWEEN 1 AND 160)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_cuentas_pago_ekklesia_receptora
  ON public.cuentas_pago_ekklesia (ong_id, cuenta_receptora_id)
  WHERE cuenta_receptora_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_cuentas_pago_ekklesia_ong_activa
  ON public.cuentas_pago_ekklesia (ong_id, activa, tipo);

-- 2.5 politica_firmas_ekklesia
CREATE TABLE IF NOT EXISTS public.politica_firmas_ekklesia (
  ong_id UUID PRIMARY KEY REFERENCES public.ongs(id) ON DELETE CASCADE,
  activa BOOLEAN NOT NULL DEFAULT FALSE,
  par_perfiles TEXT NOT NULL DEFAULT 'admin_tesorero' CHECK (
    par_perfiles IN ('admin_tesorero', 'admin_pastor', 'tesorero_pastor')
  ),
  modo TEXT NOT NULL DEFAULT 'advertir' CHECK (modo IN ('exigir', 'advertir')),
  monto_minimo_usd NUMERIC(15, 2) NOT NULL DEFAULT 0.00 CHECK (monto_minimo_usd >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc'::text, NOW()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc'::text, NOW())
);

-- -----------------------------------------------------------------------------
-- 3. EXTEND presupuestos_ekklesia (PARTIDAS + COMPROMETIDO)
-- -----------------------------------------------------------------------------
ALTER TABLE public.presupuestos_ekklesia
  ADD COLUMN IF NOT EXISTS partida_id UUID;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'presupuestos_ekklesia_partida_id_fkey'
  ) THEN
    ALTER TABLE public.presupuestos_ekklesia
      ADD CONSTRAINT presupuestos_ekklesia_partida_id_fkey
      FOREIGN KEY (partida_id) REFERENCES public.partidas_ekklesia(id) ON DELETE RESTRICT NOT VALID;
  END IF;
END
$$;

ALTER TABLE public.presupuestos_ekklesia
  VALIDATE CONSTRAINT presupuestos_ekklesia_partida_id_fkey;

ALTER TABLE public.presupuestos_ekklesia
  ADD COLUMN IF NOT EXISTS monto_comprometido NUMERIC(15, 2) NOT NULL DEFAULT 0.00;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'presupuestos_ekklesia_monto_comprometido_check'
  ) THEN
    ALTER TABLE public.presupuestos_ekklesia
      ADD CONSTRAINT presupuestos_ekklesia_monto_comprometido_check
      CHECK (monto_comprometido >= 0) NOT VALID;
  END IF;
END
$$;

ALTER TABLE public.presupuestos_ekklesia
  VALIDATE CONSTRAINT presupuestos_ekklesia_monto_comprometido_check;

ALTER TABLE public.presupuestos_ekklesia
  -- squawk-ignore ban-drop-not-null
  ALTER COLUMN cuenta_gasto_id DROP NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_presupuestos_ekklesia_partida_unique
  ON public.presupuestos_ekklesia (ong_id, partida_id, periodo, ministerio_o_fondo)
  WHERE partida_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_presupuestos_ekklesia_ong_partida_periodo
  ON public.presupuestos_ekklesia (ong_id, partida_id, periodo)
  WHERE partida_id IS NOT NULL;

-- -----------------------------------------------------------------------------
-- 4. WORKFLOW TABLES: DOCUMENTOS, SOLICITUDES, ÓRDENES DE PAGO, FIRMAS, PAGOS, ANTICIPOS
-- -----------------------------------------------------------------------------

-- 4.1 documentos_gasto
CREATE TABLE IF NOT EXISTS public.documentos_gasto (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ong_id UUID NOT NULL REFERENCES public.ongs(id) ON DELETE CASCADE,
  tipo TEXT NOT NULL CHECK (tipo IN ('factura', 'recibo', 'nota_entrega')),
  numero TEXT NOT NULL,
  fecha DATE NOT NULL,
  archivo_url TEXT NOT NULL,
  subido_por UUID REFERENCES public.usuarios_perfiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc'::text, NOW()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc'::text, NOW()),
  CONSTRAINT documentos_gasto_numero_len CHECK (char_length(btrim(numero)) BETWEEN 1 AND 80),
  CONSTRAINT documentos_gasto_archivo_len CHECK (char_length(btrim(archivo_url)) >= 1)
);

CREATE INDEX IF NOT EXISTS idx_documentos_gasto_ong_fecha
  ON public.documentos_gasto (ong_id, fecha DESC);

-- 4.2 solicitudes_gasto_ekklesia
CREATE TABLE IF NOT EXISTS public.solicitudes_gasto_ekklesia (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ong_id UUID NOT NULL REFERENCES public.ongs(id) ON DELETE CASCADE,
  codigo TEXT NOT NULL,
  fecha_gasto DATE NOT NULL,
  descripcion TEXT NOT NULL,
  tipo_gasto_id UUID NOT NULL REFERENCES public.tipos_gasto_ekklesia(id) ON DELETE RESTRICT,
  partida_id UUID NOT NULL REFERENCES public.partidas_ekklesia(id) ON DELETE RESTRICT,
  tercero_id UUID NOT NULL REFERENCES public.terceros_ekklesia(id) ON DELETE RESTRICT,
  documento_id UUID NOT NULL REFERENCES public.documentos_gasto(id) ON DELETE RESTRICT,
  ministerio_o_fondo TEXT NOT NULL DEFAULT '',
  moneda_original TEXT NOT NULL CHECK (moneda_original IN ('USD', 'VES')),
  monto_original NUMERIC(15, 2) NOT NULL CHECK (monto_original > 0),
  tasa_bcv NUMERIC(14, 4) CHECK (tasa_bcv IS NULL OR tasa_bcv > 0),
  monto_usd NUMERIC(15, 2) NOT NULL CHECK (monto_usd > 0),
  estado TEXT NOT NULL DEFAULT 'solicitada' CHECK (
    estado IN ('solicitada', 'pendiente_firmas', 'aprobada', 'rechazada', 'anulada')
  ),
  solicitante_id UUID REFERENCES public.usuarios_perfiles(id) ON DELETE SET NULL,
  aprobado_por UUID REFERENCES public.usuarios_perfiles(id) ON DELETE SET NULL,
  aprobado_at TIMESTAMPTZ,
  motivo_rechazo TEXT,
  orden_pago_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc'::text, NOW()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc'::text, NOW()),
  CONSTRAINT solicitudes_gasto_ekklesia_ong_codigo_key UNIQUE (ong_id, codigo)
);

CREATE INDEX IF NOT EXISTS idx_solicitudes_gasto_ekklesia_ong_estado
  ON public.solicitudes_gasto_ekklesia (ong_id, estado, fecha_gasto DESC);

CREATE INDEX IF NOT EXISTS idx_solicitudes_gasto_ekklesia_solicitante
  ON public.solicitudes_gasto_ekklesia (ong_id, solicitante_id);

-- 4.3 ordenes_pago_ekklesia
CREATE TABLE IF NOT EXISTS public.ordenes_pago_ekklesia (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ong_id UUID NOT NULL REFERENCES public.ongs(id) ON DELETE CASCADE,
  numero_op TEXT NOT NULL,
  fecha_emision DATE NOT NULL,
  fecha_gasto DATE NOT NULL,
  descripcion TEXT NOT NULL,
  tipo_gasto_id UUID NOT NULL REFERENCES public.tipos_gasto_ekklesia(id) ON DELETE RESTRICT,
  cuenta_gasto_id UUID NOT NULL REFERENCES public.plan_cuentas_ekklesia(id) ON DELETE RESTRICT,
  cuenta_cxp_id UUID NOT NULL REFERENCES public.plan_cuentas_ekklesia(id) ON DELETE RESTRICT,
  partida_id UUID NOT NULL REFERENCES public.partidas_ekklesia(id) ON DELETE RESTRICT,
  tercero_id UUID NOT NULL REFERENCES public.terceros_ekklesia(id) ON DELETE RESTRICT,
  documento_id UUID NOT NULL REFERENCES public.documentos_gasto(id) ON DELETE RESTRICT,
  solicitud_id UUID REFERENCES public.solicitudes_gasto_ekklesia(id) ON DELETE SET NULL,
  gasto_id UUID REFERENCES public.gastos_ekklesia(id) ON DELETE SET NULL,
  ministerio_o_fondo TEXT NOT NULL DEFAULT '',
  moneda_original TEXT NOT NULL CHECK (moneda_original IN ('USD', 'VES')),
  monto_original NUMERIC(15, 2) NOT NULL CHECK (monto_original > 0),
  tasa_bcv NUMERIC(14, 4) CHECK (tasa_bcv IS NULL OR tasa_bcv > 0),
  monto_usd NUMERIC(15, 2) NOT NULL CHECK (monto_usd > 0),
  monto_pagado_usd NUMERIC(15, 2) NOT NULL DEFAULT 0.00 CHECK (monto_pagado_usd >= 0),
  estado TEXT NOT NULL DEFAULT 'emitida' CHECK (
    estado IN ('emitida', 'parcialmente_pagada', 'pagada', 'anulada')
  ),
  sin_segunda_firma BOOLEAN NOT NULL DEFAULT FALSE,
  presupuesto_id UUID REFERENCES public.presupuestos_ekklesia(id) ON DELETE SET NULL,
  asiento_compromiso_id UUID REFERENCES public.asientos_contables(id) ON DELETE RESTRICT,
  en_sobregiro BOOLEAN NOT NULL DEFAULT FALSE,
  justificacion_sobregiro TEXT,
  emitida_por UUID REFERENCES public.usuarios_perfiles(id) ON DELETE SET NULL,
  anulada_por UUID REFERENCES public.usuarios_perfiles(id) ON DELETE SET NULL,
  anulada_at TIMESTAMPTZ,
  motivo_anulacion TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc'::text, NOW()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc'::text, NOW()),
  CONSTRAINT ordenes_pago_ekklesia_ong_numero_key UNIQUE (ong_id, numero_op)
);

CREATE INDEX IF NOT EXISTS idx_ordenes_pago_ekklesia_ong_estado
  ON public.ordenes_pago_ekklesia (ong_id, estado, fecha_emision DESC);

CREATE INDEX IF NOT EXISTS idx_ordenes_pago_ekklesia_tercero
  ON public.ordenes_pago_ekklesia (ong_id, tercero_id, estado);

-- 4.4 Extend gastos_ekklesia
ALTER TABLE public.gastos_ekklesia
  ADD COLUMN IF NOT EXISTS tipo_gasto_id UUID;

ALTER TABLE public.gastos_ekklesia
  ADD COLUMN IF NOT EXISTS partida_id UUID;

ALTER TABLE public.gastos_ekklesia
  ADD COLUMN IF NOT EXISTS tercero_id UUID;

ALTER TABLE public.gastos_ekklesia
  ADD COLUMN IF NOT EXISTS documento_id UUID;

ALTER TABLE public.gastos_ekklesia
  ADD COLUMN IF NOT EXISTS orden_pago_id UUID;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'gastos_ekklesia_tipo_gasto_id_fkey') THEN
    ALTER TABLE public.gastos_ekklesia
      ADD CONSTRAINT gastos_ekklesia_tipo_gasto_id_fkey
      FOREIGN KEY (tipo_gasto_id) REFERENCES public.tipos_gasto_ekklesia(id) ON DELETE RESTRICT NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'gastos_ekklesia_partida_id_fkey') THEN
    ALTER TABLE public.gastos_ekklesia
      ADD CONSTRAINT gastos_ekklesia_partida_id_fkey
      FOREIGN KEY (partida_id) REFERENCES public.partidas_ekklesia(id) ON DELETE RESTRICT NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'gastos_ekklesia_tercero_id_fkey') THEN
    ALTER TABLE public.gastos_ekklesia
      ADD CONSTRAINT gastos_ekklesia_tercero_id_fkey
      FOREIGN KEY (tercero_id) REFERENCES public.terceros_ekklesia(id) ON DELETE RESTRICT NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'gastos_ekklesia_documento_id_fkey') THEN
    ALTER TABLE public.gastos_ekklesia
      ADD CONSTRAINT gastos_ekklesia_documento_id_fkey
      FOREIGN KEY (documento_id) REFERENCES public.documentos_gasto(id) ON DELETE RESTRICT NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'gastos_ekklesia_orden_pago_id_fkey') THEN
    ALTER TABLE public.gastos_ekklesia
      ADD CONSTRAINT gastos_ekklesia_orden_pago_id_fkey
      FOREIGN KEY (orden_pago_id) REFERENCES public.ordenes_pago_ekklesia(id) ON DELETE SET NULL NOT VALID;
  END IF;
END
$$;

ALTER TABLE public.gastos_ekklesia VALIDATE CONSTRAINT gastos_ekklesia_tipo_gasto_id_fkey;
ALTER TABLE public.gastos_ekklesia VALIDATE CONSTRAINT gastos_ekklesia_partida_id_fkey;
ALTER TABLE public.gastos_ekklesia VALIDATE CONSTRAINT gastos_ekklesia_tercero_id_fkey;
ALTER TABLE public.gastos_ekklesia VALIDATE CONSTRAINT gastos_ekklesia_documento_id_fkey;
ALTER TABLE public.gastos_ekklesia VALIDATE CONSTRAINT gastos_ekklesia_orden_pago_id_fkey;

ALTER TABLE public.gastos_ekklesia
  ADD COLUMN IF NOT EXISTS monto_pagado_usd NUMERIC(15, 2) NOT NULL DEFAULT 0.00;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'gastos_ekklesia_monto_pagado_usd_check'
  ) THEN
    ALTER TABLE public.gastos_ekklesia
      ADD CONSTRAINT gastos_ekklesia_monto_pagado_usd_check
      CHECK (monto_pagado_usd >= 0) NOT VALID;
  END IF;
END
$$;

ALTER TABLE public.gastos_ekklesia
  VALIDATE CONSTRAINT gastos_ekklesia_monto_pagado_usd_check;

ALTER TABLE public.gastos_ekklesia
  -- squawk-ignore ban-drop-not-null
  ALTER COLUMN modalidad_pago DROP NOT NULL;

ALTER TABLE public.gastos_ekklesia
  -- squawk-ignore ban-drop-not-null
  ALTER COLUMN cuenta_contrapartida_id DROP NOT NULL;

ALTER TABLE public.gastos_ekklesia
  -- squawk-ignore ban-drop-constraint
  DROP CONSTRAINT IF EXISTS gastos_ekklesia_estado_check;

ALTER TABLE public.gastos_ekklesia
  ADD CONSTRAINT gastos_ekklesia_estado_check CHECK (
    estado IN (
      'pendiente_aprobacion',
      'pendiente_firmas',
      'contabilizado',
      'pendiente_pago',
      'parcialmente_pagado',
      'pagado',
      'rechazado',
      'anulado'
    )
  ) NOT VALID;

ALTER TABLE public.gastos_ekklesia
  VALIDATE CONSTRAINT gastos_ekklesia_estado_check;

-- 4.5 firmas_gasto
CREATE TABLE IF NOT EXISTS public.firmas_gasto (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ong_id UUID NOT NULL REFERENCES public.ongs(id) ON DELETE CASCADE,
  entidad_tipo TEXT NOT NULL CHECK (entidad_tipo IN ('gasto_directo', 'solicitud', 'orden_pago')),
  entidad_id UUID NOT NULL,
  orden_pago_id UUID REFERENCES public.ordenes_pago_ekklesia(id) ON DELETE SET NULL,
  firmante_id UUID NOT NULL REFERENCES public.usuarios_perfiles(id) ON DELETE RESTRICT,
  perfil_firmante TEXT NOT NULL,
  orden_firma BIGINT NOT NULL CHECK (orden_firma IN (1, 2)),
  firmado_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc'::text, NOW()),
  CONSTRAINT firmas_gasto_unique_signer UNIQUE (ong_id, entidad_tipo, entidad_id, firmante_id),
  CONSTRAINT firmas_gasto_unique_order UNIQUE (ong_id, entidad_tipo, entidad_id, orden_firma)
);

CREATE INDEX IF NOT EXISTS idx_firmas_gasto_entidad
  ON public.firmas_gasto (ong_id, entidad_tipo, entidad_id);

CREATE INDEX IF NOT EXISTS idx_firmas_gasto_op
  ON public.firmas_gasto (ong_id, orden_pago_id)
  WHERE orden_pago_id IS NOT NULL;

-- 4.6 pagos_ekklesia
CREATE TABLE IF NOT EXISTS public.pagos_ekklesia (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ong_id UUID NOT NULL REFERENCES public.ongs(id) ON DELETE CASCADE,
  codigo TEXT NOT NULL,
  fecha_pago DATE NOT NULL,
  tercero_id UUID NOT NULL REFERENCES public.terceros_ekklesia(id) ON DELETE RESTRICT,
  cuenta_pago_id UUID NOT NULL REFERENCES public.cuentas_pago_ekklesia(id) ON DELETE RESTRICT,
  moneda_pago TEXT NOT NULL CHECK (moneda_pago IN ('USD', 'VES')),
  monto_pagado_moneda NUMERIC(15, 2) NOT NULL CHECK (monto_pagado_moneda > 0),
  tasa_bcv_pago NUMERIC(14, 4) CHECK (tasa_bcv_pago IS NULL OR tasa_bcv_pago > 0),
  monto_pagado_usd NUMERIC(15, 2) NOT NULL CHECK (monto_pagado_usd > 0),
  diferencial_cambiario_usd NUMERIC(15, 2) NOT NULL DEFAULT 0.00,
  referencia_bancaria TEXT,
  comprobante_caja TEXT,
  estado TEXT NOT NULL DEFAULT 'ejecutado' CHECK (estado IN ('ejecutado', 'reversado')),
  asiento_pago_id UUID REFERENCES public.asientos_contables(id) ON DELETE RESTRICT,
  asiento_reversa_id UUID REFERENCES public.asientos_contables(id) ON DELETE RESTRICT,
  ejecutado_por UUID REFERENCES public.usuarios_perfiles(id) ON DELETE SET NULL,
  reversado_por UUID REFERENCES public.usuarios_perfiles(id) ON DELETE SET NULL,
  reversado_at TIMESTAMPTZ,
  motivo_reversa TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc'::text, NOW()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc'::text, NOW()),
  CONSTRAINT pagos_ekklesia_ong_codigo_key UNIQUE (ong_id, codigo)
);

-- Unique bank reference per payment account regardless of estado (reversed refs stay blocked)
CREATE UNIQUE INDEX IF NOT EXISTS idx_pagos_ekklesia_ref_bancaria_unica
  ON public.pagos_ekklesia (ong_id, cuenta_pago_id, referencia_bancaria)
  WHERE referencia_bancaria IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_pagos_ekklesia_ong_fecha
  ON public.pagos_ekklesia (ong_id, fecha_pago DESC, estado);

-- 4.7 pagos_aplicaciones
CREATE TABLE IF NOT EXISTS public.pagos_aplicaciones (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ong_id UUID NOT NULL REFERENCES public.ongs(id) ON DELETE CASCADE,
  pago_id UUID NOT NULL REFERENCES public.pagos_ekklesia(id) ON DELETE CASCADE,
  orden_pago_id UUID NOT NULL REFERENCES public.ordenes_pago_ekklesia(id) ON DELETE RESTRICT,
  monto_aplicado_usd NUMERIC(15, 2) NOT NULL CHECK (monto_aplicado_usd > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc'::text, NOW()),
  CONSTRAINT pagos_aplicaciones_unique_pair UNIQUE (pago_id, orden_pago_id)
);

CREATE INDEX IF NOT EXISTS idx_pagos_aplicaciones_op
  ON public.pagos_aplicaciones (ong_id, orden_pago_id);

-- 4.8 anticipos_ekklesia
CREATE TABLE IF NOT EXISTS public.anticipos_ekklesia (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ong_id UUID NOT NULL REFERENCES public.ongs(id) ON DELETE CASCADE,
  codigo TEXT NOT NULL,
  fecha DATE NOT NULL,
  descripcion TEXT NOT NULL,
  tercero_id UUID NOT NULL REFERENCES public.terceros_ekklesia(id) ON DELETE RESTRICT,
  partida_id UUID NOT NULL REFERENCES public.partidas_ekklesia(id) ON DELETE RESTRICT,
  presupuesto_id UUID REFERENCES public.presupuestos_ekklesia(id) ON DELETE SET NULL,
  cuenta_pago_id UUID NOT NULL REFERENCES public.cuentas_pago_ekklesia(id) ON DELETE RESTRICT,
  moneda_original TEXT NOT NULL CHECK (moneda_original IN ('USD', 'VES')),
  monto_original NUMERIC(15, 2) NOT NULL CHECK (monto_original > 0),
  tasa_bcv NUMERIC(14, 4) CHECK (tasa_bcv IS NULL OR tasa_bcv > 0),
  monto_usd NUMERIC(15, 2) NOT NULL CHECK (monto_usd > 0),
  monto_aplicado_usd NUMERIC(15, 2) NOT NULL DEFAULT 0.00 CHECK (monto_aplicado_usd >= 0),
  monto_devuelto_usd NUMERIC(15, 2) NOT NULL DEFAULT 0.00 CHECK (monto_devuelto_usd >= 0),
  referencia_bancaria TEXT,
  comprobante_caja TEXT,
  asiento_anticipo_id UUID REFERENCES public.asientos_contables(id) ON DELETE RESTRICT,
  asiento_devolucion_id UUID REFERENCES public.asientos_contables(id) ON DELETE RESTRICT,
  cuenta_devolucion_id UUID REFERENCES public.cuentas_pago_ekklesia(id) ON DELETE RESTRICT,
  referencia_devolucion TEXT,
  comprobante_devolucion TEXT,
  estado TEXT NOT NULL DEFAULT 'activo' CHECK (estado IN ('activo', 'aplicado_total', 'devuelto')),
  en_sobregiro BOOLEAN NOT NULL DEFAULT FALSE,
  justificacion_sobregiro TEXT,
  creado_por UUID REFERENCES public.usuarios_perfiles(id) ON DELETE SET NULL,
  devuelto_por UUID REFERENCES public.usuarios_perfiles(id) ON DELETE SET NULL,
  devuelto_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc'::text, NOW()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc'::text, NOW()),
  CONSTRAINT anticipos_ekklesia_ong_codigo_key UNIQUE (ong_id, codigo),
  CONSTRAINT anticipos_ekklesia_saldo_check CHECK (monto_aplicado_usd + monto_devuelto_usd <= monto_usd)
);

CREATE INDEX IF NOT EXISTS idx_anticipos_ekklesia_ong_estado
  ON public.anticipos_ekklesia (ong_id, estado, tercero_id);

-- 4.9 anticipos_aplicaciones
CREATE TABLE IF NOT EXISTS public.anticipos_aplicaciones (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ong_id UUID NOT NULL REFERENCES public.ongs(id) ON DELETE CASCADE,
  anticipo_id UUID NOT NULL REFERENCES public.anticipos_ekklesia(id) ON DELETE RESTRICT,
  orden_pago_id UUID NOT NULL REFERENCES public.ordenes_pago_ekklesia(id) ON DELETE RESTRICT,
  monto_aplicado_usd NUMERIC(15, 2) NOT NULL CHECK (monto_aplicado_usd > 0),
  asiento_aplicacion_id UUID REFERENCES public.asientos_contables(id) ON DELETE RESTRICT,
  aplicado_por UUID REFERENCES public.usuarios_perfiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc'::text, NOW())
);

CREATE INDEX IF NOT EXISTS idx_anticipos_aplicaciones_anticipo
  ON public.anticipos_aplicaciones (ong_id, anticipo_id);

CREATE INDEX IF NOT EXISTS idx_anticipos_aplicaciones_op
  ON public.anticipos_aplicaciones (ong_id, orden_pago_id);

-- -----------------------------------------------------------------------------
-- 5. UPDATED_AT TRIGGERS FOR NEW TABLES
-- -----------------------------------------------------------------------------
DROP TRIGGER IF EXISTS trg_partidas_ekklesia_updated_at ON public.partidas_ekklesia;
CREATE TRIGGER trg_partidas_ekklesia_updated_at
  BEFORE UPDATE ON public.partidas_ekklesia FOR EACH ROW EXECUTE FUNCTION public.ekklesia_touch_updated_at();

DROP TRIGGER IF EXISTS trg_tipos_gasto_ekklesia_updated_at ON public.tipos_gasto_ekklesia;
CREATE TRIGGER trg_tipos_gasto_ekklesia_updated_at
  BEFORE UPDATE ON public.tipos_gasto_ekklesia FOR EACH ROW EXECUTE FUNCTION public.ekklesia_touch_updated_at();

DROP TRIGGER IF EXISTS trg_terceros_ekklesia_updated_at ON public.terceros_ekklesia;
CREATE TRIGGER trg_terceros_ekklesia_updated_at
  BEFORE UPDATE ON public.terceros_ekklesia FOR EACH ROW EXECUTE FUNCTION public.ekklesia_touch_updated_at();

DROP TRIGGER IF EXISTS trg_cuentas_pago_ekklesia_updated_at ON public.cuentas_pago_ekklesia;
CREATE TRIGGER trg_cuentas_pago_ekklesia_updated_at
  BEFORE UPDATE ON public.cuentas_pago_ekklesia FOR EACH ROW EXECUTE FUNCTION public.ekklesia_touch_updated_at();

DROP TRIGGER IF EXISTS trg_politica_firmas_ekklesia_updated_at ON public.politica_firmas_ekklesia;
CREATE TRIGGER trg_politica_firmas_ekklesia_updated_at
  BEFORE UPDATE ON public.politica_firmas_ekklesia FOR EACH ROW EXECUTE FUNCTION public.ekklesia_touch_updated_at();

DROP TRIGGER IF EXISTS trg_documentos_gasto_updated_at ON public.documentos_gasto;
CREATE TRIGGER trg_documentos_gasto_updated_at
  BEFORE UPDATE ON public.documentos_gasto FOR EACH ROW EXECUTE FUNCTION public.ekklesia_touch_updated_at();

DROP TRIGGER IF EXISTS trg_solicitudes_gasto_ekklesia_updated_at ON public.solicitudes_gasto_ekklesia;
CREATE TRIGGER trg_solicitudes_gasto_ekklesia_updated_at
  BEFORE UPDATE ON public.solicitudes_gasto_ekklesia FOR EACH ROW EXECUTE FUNCTION public.ekklesia_touch_updated_at();

DROP TRIGGER IF EXISTS trg_ordenes_pago_ekklesia_updated_at ON public.ordenes_pago_ekklesia;
CREATE TRIGGER trg_ordenes_pago_ekklesia_updated_at
  BEFORE UPDATE ON public.ordenes_pago_ekklesia FOR EACH ROW EXECUTE FUNCTION public.ekklesia_touch_updated_at();

DROP TRIGGER IF EXISTS trg_pagos_ekklesia_updated_at ON public.pagos_ekklesia;
CREATE TRIGGER trg_pagos_ekklesia_updated_at
  BEFORE UPDATE ON public.pagos_ekklesia FOR EACH ROW EXECUTE FUNCTION public.ekklesia_touch_updated_at();

DROP TRIGGER IF EXISTS trg_anticipos_ekklesia_updated_at ON public.anticipos_ekklesia;
CREATE TRIGGER trg_anticipos_ekklesia_updated_at
  BEFORE UPDATE ON public.anticipos_ekklesia FOR EACH ROW EXECUTE FUNCTION public.ekklesia_touch_updated_at();

-- -----------------------------------------------------------------------------
-- 6. ROW LEVEL SECURITY & GRANTS
-- -----------------------------------------------------------------------------
ALTER TABLE public.partidas_ekklesia ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tipos_gasto_ekklesia ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.terceros_ekklesia ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cuentas_pago_ekklesia ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.politica_firmas_ekklesia ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.documentos_gasto ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.solicitudes_gasto_ekklesia ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ordenes_pago_ekklesia ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.firmas_gasto ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pagos_ekklesia ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pagos_aplicaciones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.anticipos_ekklesia ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.anticipos_aplicaciones ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.partidas_ekklesia TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.tipos_gasto_ekklesia TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.terceros_ekklesia TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.cuentas_pago_ekklesia TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.politica_firmas_ekklesia TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.documentos_gasto TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.solicitudes_gasto_ekklesia TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.ordenes_pago_ekklesia TO authenticated;
GRANT SELECT, INSERT ON public.firmas_gasto TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.pagos_ekklesia TO authenticated;
GRANT SELECT, INSERT ON public.pagos_aplicaciones TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.anticipos_ekklesia TO authenticated;
GRANT SELECT, INSERT ON public.anticipos_aplicaciones TO authenticated;

-- 6.1 Catalogs RLS (partidas, tipos_gasto, terceros, cuentas_pago, politica_firmas)
DROP POLICY IF EXISTS "partidas_ekklesia_select" ON public.partidas_ekklesia;
CREATE POLICY "partidas_ekklesia_select" ON public.partidas_ekklesia FOR SELECT TO authenticated
  USING (public.is_super_admin() OR (ong_id = public.get_user_ong_id() AND public.get_user_role()::text IN ('admin_iglesia','administrador','tesorero','lider_ministerio','pastor','auditor_iglesia','auditor')));
DROP POLICY IF EXISTS "partidas_ekklesia_write" ON public.partidas_ekklesia;
CREATE POLICY "partidas_ekklesia_write" ON public.partidas_ekklesia FOR ALL TO authenticated
  USING (public.is_super_admin() OR (ong_id = public.get_user_ong_id() AND public.get_user_role()::text IN ('admin_iglesia','administrador','tesorero')))
  WITH CHECK (public.is_super_admin() OR (ong_id = public.get_user_ong_id() AND public.get_user_role()::text IN ('admin_iglesia','administrador','tesorero')));

DROP POLICY IF EXISTS "tipos_gasto_ekklesia_select" ON public.tipos_gasto_ekklesia;
CREATE POLICY "tipos_gasto_ekklesia_select" ON public.tipos_gasto_ekklesia FOR SELECT TO authenticated
  USING (public.is_super_admin() OR (ong_id = public.get_user_ong_id() AND public.get_user_role()::text IN ('admin_iglesia','administrador','tesorero','lider_ministerio','pastor','auditor_iglesia','auditor')));
DROP POLICY IF EXISTS "tipos_gasto_ekklesia_write" ON public.tipos_gasto_ekklesia;
CREATE POLICY "tipos_gasto_ekklesia_write" ON public.tipos_gasto_ekklesia FOR ALL TO authenticated
  USING (public.is_super_admin() OR (ong_id = public.get_user_ong_id() AND public.get_user_role()::text IN ('admin_iglesia','administrador','tesorero')))
  WITH CHECK (public.is_super_admin() OR (ong_id = public.get_user_ong_id() AND public.get_user_role()::text IN ('admin_iglesia','administrador','tesorero')));

DROP POLICY IF EXISTS "terceros_ekklesia_select" ON public.terceros_ekklesia;
CREATE POLICY "terceros_ekklesia_select" ON public.terceros_ekklesia FOR SELECT TO authenticated
  USING (public.is_super_admin() OR (ong_id = public.get_user_ong_id() AND public.get_user_role()::text IN ('admin_iglesia','administrador','tesorero','lider_ministerio','pastor','auditor_iglesia','auditor')));
DROP POLICY IF EXISTS "terceros_ekklesia_insert" ON public.terceros_ekklesia;
CREATE POLICY "terceros_ekklesia_insert" ON public.terceros_ekklesia FOR INSERT TO authenticated
  WITH CHECK (public.is_super_admin() OR (ong_id = public.get_user_ong_id() AND public.get_user_role()::text IN ('admin_iglesia','administrador','tesorero','lider_ministerio')));
DROP POLICY IF EXISTS "terceros_ekklesia_update_delete" ON public.terceros_ekklesia;
CREATE POLICY "terceros_ekklesia_update_delete" ON public.terceros_ekklesia FOR UPDATE TO authenticated
  USING (public.is_super_admin() OR (ong_id = public.get_user_ong_id() AND public.get_user_role()::text IN ('admin_iglesia','administrador','tesorero')))
  WITH CHECK (public.is_super_admin() OR (ong_id = public.get_user_ong_id() AND public.get_user_role()::text IN ('admin_iglesia','administrador','tesorero')));
DROP POLICY IF EXISTS "terceros_ekklesia_delete" ON public.terceros_ekklesia;
CREATE POLICY "terceros_ekklesia_delete" ON public.terceros_ekklesia FOR DELETE TO authenticated
  USING (public.is_super_admin() OR (ong_id = public.get_user_ong_id() AND public.get_user_role()::text IN ('admin_iglesia','administrador','tesorero')));

DROP POLICY IF EXISTS "cuentas_pago_ekklesia_select" ON public.cuentas_pago_ekklesia;
CREATE POLICY "cuentas_pago_ekklesia_select" ON public.cuentas_pago_ekklesia FOR SELECT TO authenticated
  USING (public.is_super_admin() OR (ong_id = public.get_user_ong_id() AND public.get_user_role()::text IN ('admin_iglesia','administrador','tesorero','pastor','auditor_iglesia','auditor')));
DROP POLICY IF EXISTS "cuentas_pago_ekklesia_write" ON public.cuentas_pago_ekklesia;
CREATE POLICY "cuentas_pago_ekklesia_write" ON public.cuentas_pago_ekklesia FOR ALL TO authenticated
  USING (public.is_super_admin() OR (ong_id = public.get_user_ong_id() AND public.get_user_role()::text IN ('admin_iglesia','administrador','tesorero')))
  WITH CHECK (public.is_super_admin() OR (ong_id = public.get_user_ong_id() AND public.get_user_role()::text IN ('admin_iglesia','administrador','tesorero')));

DROP POLICY IF EXISTS "politica_firmas_ekklesia_select" ON public.politica_firmas_ekklesia;
CREATE POLICY "politica_firmas_ekklesia_select" ON public.politica_firmas_ekklesia FOR SELECT TO authenticated
  USING (public.is_super_admin() OR (ong_id = public.get_user_ong_id() AND public.get_user_role()::text IN ('admin_iglesia','administrador','tesorero','lider_ministerio','pastor','auditor_iglesia','auditor')));
DROP POLICY IF EXISTS "politica_firmas_ekklesia_write" ON public.politica_firmas_ekklesia;
CREATE POLICY "politica_firmas_ekklesia_write" ON public.politica_firmas_ekklesia FOR ALL TO authenticated
  USING (public.is_super_admin() OR (ong_id = public.get_user_ong_id() AND public.get_user_role()::text IN ('admin_iglesia','administrador','tesorero')))
  WITH CHECK (public.is_super_admin() OR (ong_id = public.get_user_ong_id() AND public.get_user_role()::text IN ('admin_iglesia','administrador','tesorero')));

-- 6.2 documentos_gasto RLS
DROP POLICY IF EXISTS "documentos_gasto_select" ON public.documentos_gasto;
CREATE POLICY "documentos_gasto_select" ON public.documentos_gasto FOR SELECT TO authenticated
  USING (
    public.is_super_admin() OR (
      ong_id = public.get_user_ong_id() AND (
        public.get_user_role()::text IN ('admin_iglesia','administrador','tesorero','pastor','auditor_iglesia','auditor')
        OR (public.get_user_role()::text = 'lider_ministerio' AND subido_por = auth.uid())
      )
    )
  );
DROP POLICY IF EXISTS "documentos_gasto_insert" ON public.documentos_gasto;
CREATE POLICY "documentos_gasto_insert" ON public.documentos_gasto FOR INSERT TO authenticated
  WITH CHECK (public.is_super_admin() OR (ong_id = public.get_user_ong_id() AND public.get_user_role()::text IN ('admin_iglesia','administrador','tesorero','lider_ministerio')));
DROP POLICY IF EXISTS "documentos_gasto_update" ON public.documentos_gasto;
CREATE POLICY "documentos_gasto_update" ON public.documentos_gasto FOR UPDATE TO authenticated
  USING (public.is_super_admin() OR (ong_id = public.get_user_ong_id() AND public.get_user_role()::text IN ('admin_iglesia','administrador','tesorero')))
  WITH CHECK (public.is_super_admin() OR (ong_id = public.get_user_ong_id() AND public.get_user_role()::text IN ('admin_iglesia','administrador','tesorero')));

-- 6.3 solicitudes_gasto_ekklesia RLS
DROP POLICY IF EXISTS "solicitudes_gasto_ekklesia_select" ON public.solicitudes_gasto_ekklesia;
CREATE POLICY "solicitudes_gasto_ekklesia_select" ON public.solicitudes_gasto_ekklesia FOR SELECT TO authenticated
  USING (
    public.is_super_admin() OR (
      ong_id = public.get_user_ong_id() AND (
        public.get_user_role()::text IN ('admin_iglesia','administrador','tesorero','pastor','auditor_iglesia','auditor')
        OR (public.get_user_role()::text = 'lider_ministerio' AND solicitante_id = auth.uid())
      )
    )
  );
DROP POLICY IF EXISTS "solicitudes_gasto_ekklesia_insert" ON public.solicitudes_gasto_ekklesia;
CREATE POLICY "solicitudes_gasto_ekklesia_insert" ON public.solicitudes_gasto_ekklesia FOR INSERT TO authenticated
  WITH CHECK (
    public.is_super_admin() OR (
      ong_id = public.get_user_ong_id() AND (
        public.get_user_role()::text IN ('admin_iglesia','administrador','tesorero')
        OR (public.get_user_role()::text = 'lider_ministerio' AND solicitante_id = auth.uid() AND estado = 'solicitada')
      )
    )
  );
DROP POLICY IF EXISTS "solicitudes_gasto_ekklesia_update" ON public.solicitudes_gasto_ekklesia;
CREATE POLICY "solicitudes_gasto_ekklesia_update" ON public.solicitudes_gasto_ekklesia FOR UPDATE TO authenticated
  USING (
    public.is_super_admin() OR (
      ong_id = public.get_user_ong_id() AND (
        public.get_user_role()::text IN ('admin_iglesia','administrador','tesorero')
        OR (public.get_user_role()::text = 'pastor' AND EXISTS (
          SELECT 1 FROM public.politica_firmas_ekklesia pf
          WHERE pf.ong_id = solicitudes_gasto_ekklesia.ong_id AND pf.activa = TRUE AND pf.par_perfiles IN ('admin_pastor','tesorero_pastor')
        ))
      )
    )
  )
  WITH CHECK (
    public.is_super_admin() OR (
      ong_id = public.get_user_ong_id() AND (
        public.get_user_role()::text IN ('admin_iglesia','administrador','tesorero')
        OR (public.get_user_role()::text = 'pastor' AND EXISTS (
          SELECT 1 FROM public.politica_firmas_ekklesia pf
          WHERE pf.ong_id = solicitudes_gasto_ekklesia.ong_id AND pf.activa = TRUE AND pf.par_perfiles IN ('admin_pastor','tesorero_pastor')
        ))
      )
    )
  );

-- 6.4 ordenes_pago_ekklesia RLS
DROP POLICY IF EXISTS "ordenes_pago_ekklesia_select" ON public.ordenes_pago_ekklesia;
CREATE POLICY "ordenes_pago_ekklesia_select" ON public.ordenes_pago_ekklesia FOR SELECT TO authenticated
  USING (
    public.is_super_admin() OR (
      ong_id = public.get_user_ong_id() AND (
        public.get_user_role()::text IN ('admin_iglesia','administrador','tesorero','pastor','auditor_iglesia','auditor')
        OR (public.get_user_role()::text = 'lider_ministerio' AND EXISTS (
          SELECT 1 FROM public.solicitudes_gasto_ekklesia s
          WHERE s.id = ordenes_pago_ekklesia.solicitud_id AND s.solicitante_id = auth.uid()
        ))
      )
    )
  );
DROP POLICY IF EXISTS "ordenes_pago_ekklesia_insert" ON public.ordenes_pago_ekklesia;
CREATE POLICY "ordenes_pago_ekklesia_insert" ON public.ordenes_pago_ekklesia FOR INSERT TO authenticated
  WITH CHECK (
    public.is_super_admin() OR (
      ong_id = public.get_user_ong_id() AND (
        public.get_user_role()::text IN ('admin_iglesia','administrador','tesorero')
        OR (public.get_user_role()::text = 'pastor' AND EXISTS (
          SELECT 1 FROM public.politica_firmas_ekklesia pf
          WHERE pf.ong_id = ordenes_pago_ekklesia.ong_id AND pf.activa = TRUE AND pf.par_perfiles IN ('admin_pastor','tesorero_pastor')
        ))
      )
    )
  );
DROP POLICY IF EXISTS "ordenes_pago_ekklesia_update" ON public.ordenes_pago_ekklesia;
CREATE POLICY "ordenes_pago_ekklesia_update" ON public.ordenes_pago_ekklesia FOR UPDATE TO authenticated
  USING (
    public.is_super_admin() OR (
      ong_id = public.get_user_ong_id() AND (
        public.get_user_role()::text IN ('admin_iglesia','administrador','tesorero')
        OR (public.get_user_role()::text = 'pastor' AND EXISTS (
          SELECT 1 FROM public.politica_firmas_ekklesia pf
          WHERE pf.ong_id = ordenes_pago_ekklesia.ong_id AND pf.activa = TRUE AND pf.par_perfiles IN ('admin_pastor','tesorero_pastor')
        ))
      )
    )
  )
  WITH CHECK (
    public.is_super_admin() OR (
      ong_id = public.get_user_ong_id() AND (
        public.get_user_role()::text IN ('admin_iglesia','administrador','tesorero')
        OR (public.get_user_role()::text = 'pastor' AND EXISTS (
          SELECT 1 FROM public.politica_firmas_ekklesia pf
          WHERE pf.ong_id = ordenes_pago_ekklesia.ong_id AND pf.activa = TRUE AND pf.par_perfiles IN ('admin_pastor','tesorero_pastor')
        ))
      )
    )
  );

-- 6.5 firmas_gasto RLS
DROP POLICY IF EXISTS "firmas_gasto_select" ON public.firmas_gasto;
CREATE POLICY "firmas_gasto_select" ON public.firmas_gasto FOR SELECT TO authenticated
  USING (public.is_super_admin() OR (ong_id = public.get_user_ong_id() AND public.get_user_role()::text IN ('admin_iglesia','administrador','tesorero','pastor','auditor_iglesia','auditor')));
DROP POLICY IF EXISTS "firmas_gasto_insert" ON public.firmas_gasto;
CREATE POLICY "firmas_gasto_insert" ON public.firmas_gasto FOR INSERT TO authenticated
  WITH CHECK (public.is_super_admin() OR (ong_id = public.get_user_ong_id() AND public.get_user_role()::text IN ('admin_iglesia','administrador','tesorero','pastor')));

-- 6.6 pagos_ekklesia & pagos_aplicaciones RLS
DROP POLICY IF EXISTS "pagos_ekklesia_select" ON public.pagos_ekklesia;
CREATE POLICY "pagos_ekklesia_select" ON public.pagos_ekklesia FOR SELECT TO authenticated
  USING (public.is_super_admin() OR (ong_id = public.get_user_ong_id() AND public.get_user_role()::text IN ('admin_iglesia','administrador','tesorero','pastor','auditor_iglesia','auditor')));
DROP POLICY IF EXISTS "pagos_ekklesia_write" ON public.pagos_ekklesia;
CREATE POLICY "pagos_ekklesia_write" ON public.pagos_ekklesia FOR ALL TO authenticated
  USING (public.is_super_admin() OR (ong_id = public.get_user_ong_id() AND public.get_user_role()::text IN ('admin_iglesia','administrador','tesorero')))
  WITH CHECK (public.is_super_admin() OR (ong_id = public.get_user_ong_id() AND public.get_user_role()::text IN ('admin_iglesia','administrador','tesorero')));

DROP POLICY IF EXISTS "pagos_aplicaciones_select" ON public.pagos_aplicaciones;
CREATE POLICY "pagos_aplicaciones_select" ON public.pagos_aplicaciones FOR SELECT TO authenticated
  USING (public.is_super_admin() OR (ong_id = public.get_user_ong_id() AND public.get_user_role()::text IN ('admin_iglesia','administrador','tesorero','pastor','auditor_iglesia','auditor')));
DROP POLICY IF EXISTS "pagos_aplicaciones_insert" ON public.pagos_aplicaciones;
CREATE POLICY "pagos_aplicaciones_insert" ON public.pagos_aplicaciones FOR INSERT TO authenticated
  WITH CHECK (public.is_super_admin() OR (ong_id = public.get_user_ong_id() AND public.get_user_role()::text IN ('admin_iglesia','administrador','tesorero')));

-- 6.7 anticipos_ekklesia & anticipos_aplicaciones RLS
DROP POLICY IF EXISTS "anticipos_ekklesia_select" ON public.anticipos_ekklesia;
CREATE POLICY "anticipos_ekklesia_select" ON public.anticipos_ekklesia FOR SELECT TO authenticated
  USING (public.is_super_admin() OR (ong_id = public.get_user_ong_id() AND public.get_user_role()::text IN ('admin_iglesia','administrador','tesorero','pastor','auditor_iglesia','auditor')));
DROP POLICY IF EXISTS "anticipos_ekklesia_write" ON public.anticipos_ekklesia;
CREATE POLICY "anticipos_ekklesia_write" ON public.anticipos_ekklesia FOR ALL TO authenticated
  USING (public.is_super_admin() OR (ong_id = public.get_user_ong_id() AND public.get_user_role()::text IN ('admin_iglesia','administrador','tesorero')))
  WITH CHECK (public.is_super_admin() OR (ong_id = public.get_user_ong_id() AND public.get_user_role()::text IN ('admin_iglesia','administrador','tesorero')));

DROP POLICY IF EXISTS "anticipos_aplicaciones_select" ON public.anticipos_aplicaciones;
CREATE POLICY "anticipos_aplicaciones_select" ON public.anticipos_aplicaciones FOR SELECT TO authenticated
  USING (public.is_super_admin() OR (ong_id = public.get_user_ong_id() AND public.get_user_role()::text IN ('admin_iglesia','administrador','tesorero','pastor','auditor_iglesia','auditor')));
DROP POLICY IF EXISTS "anticipos_aplicaciones_insert" ON public.anticipos_aplicaciones;
CREATE POLICY "anticipos_aplicaciones_insert" ON public.anticipos_aplicaciones FOR INSERT TO authenticated
  WITH CHECK (public.is_super_admin() OR (ong_id = public.get_user_ong_id() AND public.get_user_role()::text IN ('admin_iglesia','administrador','tesorero')));

-- 6.8 Allow pastor in presupuestos/asientos/gastos ONLY when pastor is part of active signature policy (SECURITY INVOKER 2nd-signature OP emission)
DROP POLICY IF EXISTS "presupuestos_ekklesia_pastor_firma_update" ON public.presupuestos_ekklesia;
CREATE POLICY "presupuestos_ekklesia_pastor_firma_update" ON public.presupuestos_ekklesia FOR UPDATE TO authenticated
  USING (
    ong_id = public.get_user_ong_id() AND public.get_user_role()::text = 'pastor'
    AND EXISTS (SELECT 1 FROM public.politica_firmas_ekklesia pf WHERE pf.ong_id = presupuestos_ekklesia.ong_id AND pf.activa = TRUE AND pf.par_perfiles IN ('admin_pastor','tesorero_pastor'))
  )
  WITH CHECK (
    ong_id = public.get_user_ong_id() AND public.get_user_role()::text = 'pastor'
    AND EXISTS (SELECT 1 FROM public.politica_firmas_ekklesia pf WHERE pf.ong_id = presupuestos_ekklesia.ong_id AND pf.activa = TRUE AND pf.par_perfiles IN ('admin_pastor','tesorero_pastor'))
  );

DROP POLICY IF EXISTS "asientos_contables_pastor_firma_insert" ON public.asientos_contables;
CREATE POLICY "asientos_contables_pastor_firma_insert" ON public.asientos_contables FOR INSERT TO authenticated
  WITH CHECK (
    ong_id = public.get_user_ong_id() AND public.get_user_role()::text = 'pastor'
    AND EXISTS (SELECT 1 FROM public.politica_firmas_ekklesia pf WHERE pf.ong_id = asientos_contables.ong_id AND pf.activa = TRUE AND pf.par_perfiles IN ('admin_pastor','tesorero_pastor'))
  );

DROP POLICY IF EXISTS "asientos_lineas_pastor_firma_insert" ON public.asientos_lineas;
CREATE POLICY "asientos_lineas_pastor_firma_insert" ON public.asientos_lineas FOR INSERT TO authenticated
  WITH CHECK (
    ong_id = public.get_user_ong_id() AND public.get_user_role()::text = 'pastor'
    AND EXISTS (SELECT 1 FROM public.politica_firmas_ekklesia pf WHERE pf.ong_id = asientos_lineas.ong_id AND pf.activa = TRUE AND pf.par_perfiles IN ('admin_pastor','tesorero_pastor'))
  );

DROP POLICY IF EXISTS "gastos_ekklesia_pastor_firma_update" ON public.gastos_ekklesia;
CREATE POLICY "gastos_ekklesia_pastor_firma_update" ON public.gastos_ekklesia FOR UPDATE TO authenticated
  USING (
    ong_id = public.get_user_ong_id() AND public.get_user_role()::text = 'pastor'
    AND EXISTS (SELECT 1 FROM public.politica_firmas_ekklesia pf WHERE pf.ong_id = gastos_ekklesia.ong_id AND pf.activa = TRUE AND pf.par_perfiles IN ('admin_pastor','tesorero_pastor'))
  )
  WITH CHECK (
    ong_id = public.get_user_ong_id() AND public.get_user_role()::text = 'pastor'
    AND EXISTS (SELECT 1 FROM public.politica_firmas_ekklesia pf WHERE pf.ong_id = gastos_ekklesia.ong_id AND pf.activa = TRUE AND pf.par_perfiles IN ('admin_pastor','tesorero_pastor'))
  );

-- -----------------------------------------------------------------------------
-- 7. INTERNAL HELPERS (SECURITY INVOKER)
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public._ekklesia_canonical_perfil(p_role TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT CASE p_role
    WHEN 'admin_iglesia' THEN 'admin'
    WHEN 'administrador' THEN 'admin'
    WHEN 'super_admin' THEN 'admin'
    WHEN 'tesorero' THEN 'tesorero'
    WHEN 'pastor' THEN 'pastor'
    ELSE NULL
  END;
$$;

REVOKE ALL ON FUNCTION public._ekklesia_canonical_perfil(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public._ekklesia_canonical_perfil(TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public._ekklesia_perfil_in_par(p_perfil TEXT, p_par TEXT)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT CASE p_par
    WHEN 'admin_tesorero' THEN p_perfil IN ('admin', 'tesorero')
    WHEN 'admin_pastor' THEN p_perfil IN ('admin', 'pastor')
    WHEN 'tesorero_pastor' THEN p_perfil IN ('tesorero', 'pastor')
    ELSE FALSE
  END;
$$;

REVOKE ALL ON FUNCTION public._ekklesia_perfil_in_par(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public._ekklesia_perfil_in_par(TEXT, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public._ekklesia_next_solicitud_codigo(p_ong_id UUID, p_fecha DATE)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_year TEXT := TO_CHAR(p_fecha, 'YYYY');
  v_prefix TEXT := 'SOL-' || v_year || '-';
  v_next BIGINT;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('ekklesia_sol_' || p_ong_id::TEXT || '_' || v_year));
  SELECT COALESCE(
    MAX(NULLIF(REGEXP_REPLACE(SUBSTRING(codigo FROM LENGTH(v_prefix) + 1), '[^0-9]', '', 'g'), '')::BIGINT),
    0
  ) + 1
  INTO v_next
  FROM public.solicitudes_gasto_ekklesia
  WHERE ong_id = p_ong_id AND codigo LIKE v_prefix || '%';
  RETURN v_prefix || LPAD(v_next::TEXT, 5, '0');
END;
$$;

REVOKE ALL ON FUNCTION public._ekklesia_next_solicitud_codigo(UUID, DATE) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public._ekklesia_next_solicitud_codigo(UUID, DATE) TO authenticated;

CREATE OR REPLACE FUNCTION public._ekklesia_next_op_numero(p_ong_id UUID, p_fecha DATE)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_year TEXT := TO_CHAR(p_fecha, 'YYYY');
  v_prefix TEXT := 'OP-' || v_year || '-';
  v_next BIGINT;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('ekklesia_op_' || p_ong_id::TEXT || '_' || v_year));
  SELECT COALESCE(
    MAX(NULLIF(REGEXP_REPLACE(SUBSTRING(numero_op FROM LENGTH(v_prefix) + 1), '[^0-9]', '', 'g'), '')::BIGINT),
    0
  ) + 1
  INTO v_next
  FROM public.ordenes_pago_ekklesia
  WHERE ong_id = p_ong_id AND numero_op LIKE v_prefix || '%';
  RETURN v_prefix || LPAD(v_next::TEXT, 5, '0');
END;
$$;

REVOKE ALL ON FUNCTION public._ekklesia_next_op_numero(UUID, DATE) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public._ekklesia_next_op_numero(UUID, DATE) TO authenticated;

CREATE OR REPLACE FUNCTION public._ekklesia_next_pago_codigo(p_ong_id UUID, p_fecha DATE)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_year TEXT := TO_CHAR(p_fecha, 'YYYY');
  v_prefix TEXT := 'PAG-' || v_year || '-';
  v_next BIGINT;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('ekklesia_pag_' || p_ong_id::TEXT || '_' || v_year));
  SELECT COALESCE(
    MAX(NULLIF(REGEXP_REPLACE(SUBSTRING(codigo FROM LENGTH(v_prefix) + 1), '[^0-9]', '', 'g'), '')::BIGINT),
    0
  ) + 1
  INTO v_next
  FROM public.pagos_ekklesia
  WHERE ong_id = p_ong_id AND codigo LIKE v_prefix || '%';
  RETURN v_prefix || LPAD(v_next::TEXT, 5, '0');
END;
$$;

REVOKE ALL ON FUNCTION public._ekklesia_next_pago_codigo(UUID, DATE) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public._ekklesia_next_pago_codigo(UUID, DATE) TO authenticated;

CREATE OR REPLACE FUNCTION public._ekklesia_next_anticipo_codigo(p_ong_id UUID, p_fecha DATE)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_year TEXT := TO_CHAR(p_fecha, 'YYYY');
  v_prefix TEXT := 'ANT-' || v_year || '-';
  v_next BIGINT;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('ekklesia_ant_' || p_ong_id::TEXT || '_' || v_year));
  SELECT COALESCE(
    MAX(NULLIF(REGEXP_REPLACE(SUBSTRING(codigo FROM LENGTH(v_prefix) + 1), '[^0-9]', '', 'g'), '')::BIGINT),
    0
  ) + 1
  INTO v_next
  FROM public.anticipos_ekklesia
  WHERE ong_id = p_ong_id AND codigo LIKE v_prefix || '%';
  RETURN v_prefix || LPAD(v_next::TEXT, 5, '0');
END;
$$;

REVOKE ALL ON FUNCTION public._ekklesia_next_anticipo_codigo(UUID, DATE) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public._ekklesia_next_anticipo_codigo(UUID, DATE) TO authenticated;

CREATE OR REPLACE FUNCTION public._ekklesia_reversar_asiento_v2(
  p_ong_id UUID,
  p_asiento_id UUID,
  p_origen_tipo TEXT,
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
  WHERE id = p_asiento_id AND ong_id = p_ong_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Asiento contable original no encontrado.' USING ERRCODE = '23514';
  END IF;
  IF v_orig.estado <> 'contabilizado' THEN
    RAISE EXCEPTION 'El asiento #% ya fue anulado anteriormente.', v_orig.numero_asiento USING ERRCODE = '23514';
  END IF;

  v_next_num := public._ekklesia_next_asiento_numero(p_ong_id);
  v_rev_fecha := GREATEST(CURRENT_DATE, v_orig.fecha);

  INSERT INTO public.asientos_contables (
    ong_id, numero_asiento, fecha, descripcion, tipo,
    origen_tipo, origen_id, asiento_reversa_id, estado, creado_por
  ) VALUES (
    p_ong_id, v_next_num, v_rev_fecha,
    'Reversa de asiento #' || v_orig.numero_asiento || ': ' || BTRIM(p_motivo),
    'reversa', p_origen_tipo, p_origen_id, v_orig.id, 'contabilizado', p_user_id
  )
  RETURNING id INTO v_rev_id;

  INSERT INTO public.asientos_lineas (asiento_id, ong_id, cuenta_id, descripcion, debe, haber)
  SELECT v_rev_id, p_ong_id, al.cuenta_id, 'Reversa: ' || COALESCE(al.descripcion, v_orig.descripcion), al.haber, al.debe
  FROM public.asientos_lineas al
  WHERE al.asiento_id = v_orig.id AND al.ong_id = p_ong_id;

  UPDATE public.asientos_contables
  SET estado = 'anulado'
  WHERE id = v_orig.id AND ong_id = p_ong_id;

  RETURN v_rev_id;
END;
$$;

REVOKE ALL ON FUNCTION public._ekklesia_reversar_asiento_v2(UUID, UUID, TEXT, UUID, TEXT, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public._ekklesia_reversar_asiento_v2(UUID, UUID, TEXT, UUID, TEXT, UUID) TO authenticated;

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
  v_found BOOLEAN := FALSE;
  v_disponible NUMERIC(15, 2) := 0.00;
  v_just TEXT := NULLIF(BTRIM(COALESCE(p_justificacion, '')), '');
  v_min TEXT := COALESCE(BTRIM(p_ministerio), '');
BEGIN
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
-- 8. RPC: seed_catalogos_ekklesia_v2
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.seed_catalogos_ekklesia_v2(p_ong_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_user_role TEXT;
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
    v_user_role := public.get_user_role()::text;
    v_user_ong := public.get_user_ong_id();
    IF NOT public.is_super_admin()
       AND NOT (v_user_ong = p_ong_id AND v_user_role IN ('admin_iglesia', 'administrador', 'tesorero')) THEN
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
$$;

REVOKE ALL ON FUNCTION public.seed_catalogos_ekklesia_v2(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.seed_catalogos_ekklesia_v2(UUID) TO authenticated;

-- -----------------------------------------------------------------------------
-- 9. RPC: solicitar_gasto_lider_v2
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.solicitar_gasto_lider_v2(
  p_fecha_gasto DATE,
  p_descripcion TEXT,
  p_tipo_gasto_id UUID,
  p_tercero_id UUID,
  p_moneda_original TEXT,
  p_monto_original NUMERIC,
  p_doc_tipo TEXT,
  p_doc_numero TEXT,
  p_doc_fecha DATE,
  p_doc_archivo_url TEXT,
  p_partida_id UUID DEFAULT NULL,
  p_tasa_bcv NUMERIC DEFAULT NULL,
  p_ministerio_o_fondo TEXT DEFAULT ''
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
     OR v_role NOT IN ('lider_ministerio', 'admin_iglesia', 'administrador', 'tesorero', 'super_admin') THEN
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
$$;

REVOKE ALL ON FUNCTION public.solicitar_gasto_lider_v2(DATE, TEXT, UUID, UUID, TEXT, NUMERIC, TEXT, TEXT, DATE, TEXT, UUID, NUMERIC, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.solicitar_gasto_lider_v2(DATE, TEXT, UUID, UUID, TEXT, NUMERIC, TEXT, TEXT, DATE, TEXT, UUID, NUMERIC, TEXT) TO authenticated;

-- -----------------------------------------------------------------------------
-- 10. RPC: ejecutar_pago_op_v2
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ejecutar_pago_op_v2(
  p_fecha_pago DATE,
  p_cuenta_pago_id UUID,
  p_aplicaciones JSONB,
  p_tasa_bcv_pago NUMERIC DEFAULT NULL,
  p_referencia_bancaria TEXT DEFAULT NULL,
  p_comprobante_caja TEXT DEFAULT NULL,
  p_monto_pagado_moneda NUMERIC DEFAULT NULL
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
     OR v_role NOT IN ('admin_iglesia', 'administrador', 'tesorero', 'super_admin') THEN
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
$$;

REVOKE ALL ON FUNCTION public.ejecutar_pago_op_v2(DATE, UUID, JSONB, NUMERIC, TEXT, TEXT, NUMERIC) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ejecutar_pago_op_v2(DATE, UUID, JSONB, NUMERIC, TEXT, TEXT, NUMERIC) TO authenticated;

-- -----------------------------------------------------------------------------
-- 11. RPC: registrar_gasto_directo_v2
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.registrar_gasto_directo_v2(
  p_fecha_gasto DATE,
  p_descripcion TEXT,
  p_tipo_gasto_id UUID,
  p_tercero_id UUID,
  p_moneda_original TEXT,
  p_monto_original NUMERIC,
  p_doc_tipo TEXT,
  p_doc_numero TEXT,
  p_doc_fecha DATE,
  p_doc_archivo_url TEXT,
  p_partida_id UUID DEFAULT NULL,
  p_tasa_bcv NUMERIC DEFAULT NULL,
  p_ministerio_o_fondo TEXT DEFAULT '',
  p_pagar_ahora BOOLEAN DEFAULT FALSE,
  p_cuenta_pago_id UUID DEFAULT NULL,
  p_referencia_bancaria TEXT DEFAULT NULL,
  p_comprobante_caja TEXT DEFAULT NULL,
  p_tasa_bcv_pago NUMERIC DEFAULT NULL,
  p_fecha_pago DATE DEFAULT NULL,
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
  v_perfil TEXT := public._ekklesia_canonical_perfil(v_role);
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
     OR v_role NOT IN ('admin_iglesia', 'administrador', 'tesorero', 'super_admin') THEN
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
$$;

REVOKE ALL ON FUNCTION public.registrar_gasto_directo_v2(DATE, TEXT, UUID, UUID, TEXT, NUMERIC, TEXT, TEXT, DATE, TEXT, UUID, NUMERIC, TEXT, BOOLEAN, UUID, TEXT, TEXT, NUMERIC, DATE, BOOLEAN, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.registrar_gasto_directo_v2(DATE, TEXT, UUID, UUID, TEXT, NUMERIC, TEXT, TEXT, DATE, TEXT, UUID, NUMERIC, TEXT, BOOLEAN, UUID, TEXT, TEXT, NUMERIC, DATE, BOOLEAN, TEXT) TO authenticated;

-- -----------------------------------------------------------------------------
-- 12. RPCs: emitir_op_solicitud_v2 & rechazar_solicitud_v2
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.emitir_op_solicitud_v2(
  p_solicitud_id UUID,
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
  v_perfil TEXT := public._ekklesia_canonical_perfil(v_role);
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
     OR v_role NOT IN ('admin_iglesia', 'administrador', 'tesorero', 'super_admin') THEN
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
$$;

REVOKE ALL ON FUNCTION public.emitir_op_solicitud_v2(UUID, BOOLEAN, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.emitir_op_solicitud_v2(UUID, BOOLEAN, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.rechazar_solicitud_v2(p_solicitud_id UUID, p_motivo TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_ong_id UUID := public.get_user_ong_id();
  v_role TEXT := public.get_user_role()::TEXT;
  v_sol public.solicitudes_gasto_ekklesia%ROWTYPE;
BEGIN
  IF v_ong_id IS NULL AND public.is_super_admin() THEN
    SELECT ong_id INTO v_ong_id FROM public.solicitudes_gasto_ekklesia WHERE id = p_solicitud_id;
  END IF;
  IF v_user_id IS NULL OR v_ong_id IS NULL
     OR v_role NOT IN ('admin_iglesia', 'administrador', 'tesorero', 'super_admin') THEN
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
$$;

REVOKE ALL ON FUNCTION public.rechazar_solicitud_v2(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rechazar_solicitud_v2(UUID, TEXT) TO authenticated;

-- -----------------------------------------------------------------------------
-- 13. RPC: firmar_gasto_v2
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.firmar_gasto_v2(
  p_entidad_tipo TEXT,
  p_entidad_id UUID,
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
  v_perfil TEXT := public._ekklesia_canonical_perfil(v_role);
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

  IF v_user_id IS NULL OR v_ong_id IS NULL OR v_perfil IS NULL THEN
    RAISE EXCEPTION 'No autorizado para firmar documentos de gasto.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_politica FROM public.politica_firmas_ekklesia WHERE ong_id = v_ong_id;
  IF NOT FOUND OR NOT v_politica.activa THEN
    RAISE EXCEPTION 'La política de doble firma no está activa para esta iglesia.' USING ERRCODE = '23514';
  END IF;

  IF NOT public._ekklesia_perfil_in_par(v_perfil, v_politica.par_perfiles) THEN
    RAISE EXCEPTION 'Su perfil (%) no pertenece al par de firmantes configurado (%).',
      v_perfil, v_politica.par_perfiles USING ERRCODE = '42501';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.firmas_gasto
    WHERE ong_id = v_ong_id AND entidad_tipo = p_entidad_tipo AND entidad_id = p_entidad_id AND firmante_id = v_user_id
  ) THEN
    RAISE EXCEPTION 'El mismo usuario no puede firmar dos veces el mismo gasto.' USING ERRCODE = '23514';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.firmas_gasto
    WHERE ong_id = v_ong_id AND entidad_tipo = p_entidad_tipo AND entidad_id = p_entidad_id AND perfil_firmante = v_perfil
  ) THEN
    RAISE EXCEPTION 'Ya existe una firma registrada para el perfil %.', v_perfil USING ERRCODE = '23514';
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
$$;

REVOKE ALL ON FUNCTION public.firmar_gasto_v2(TEXT, UUID, BOOLEAN, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.firmar_gasto_v2(TEXT, UUID, BOOLEAN, TEXT) TO authenticated;

-- -----------------------------------------------------------------------------
-- 14. RPC: reversar_pago_v2
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.reversar_pago_v2(p_pago_id UUID, p_motivo TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_ong_id UUID := public.get_user_ong_id();
  v_role TEXT := public.get_user_role()::TEXT;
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
     OR v_role NOT IN ('admin_iglesia', 'administrador', 'tesorero', 'super_admin') THEN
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
$$;

REVOKE ALL ON FUNCTION public.reversar_pago_v2(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.reversar_pago_v2(UUID, TEXT) TO authenticated;

-- -----------------------------------------------------------------------------
-- 15. RPCs: crear_anticipo_v2, aplicar_anticipo_v2, devolver_anticipo_v2
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.crear_anticipo_v2(
  p_fecha DATE,
  p_descripcion TEXT,
  p_tercero_id UUID,
  p_partida_id UUID,
  p_cuenta_pago_id UUID,
  p_moneda_original TEXT,
  p_monto_original NUMERIC,
  p_tasa_bcv NUMERIC DEFAULT NULL,
  p_ministerio_o_fondo TEXT DEFAULT '',
  p_referencia_bancaria TEXT DEFAULT NULL,
  p_comprobante_caja TEXT DEFAULT NULL,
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
     OR v_role NOT IN ('admin_iglesia', 'administrador', 'tesorero', 'super_admin') THEN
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
$$;

REVOKE ALL ON FUNCTION public.crear_anticipo_v2(DATE, TEXT, UUID, UUID, UUID, TEXT, NUMERIC, NUMERIC, TEXT, TEXT, TEXT, BOOLEAN, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.crear_anticipo_v2(DATE, TEXT, UUID, UUID, UUID, TEXT, NUMERIC, NUMERIC, TEXT, TEXT, TEXT, BOOLEAN, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.aplicar_anticipo_v2(
  p_anticipo_id UUID,
  p_fecha DATE,
  p_aplicaciones JSONB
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
     OR v_role NOT IN ('admin_iglesia', 'administrador', 'tesorero', 'super_admin') THEN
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
$$;

REVOKE ALL ON FUNCTION public.aplicar_anticipo_v2(UUID, DATE, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.aplicar_anticipo_v2(UUID, DATE, JSONB) TO authenticated;

CREATE OR REPLACE FUNCTION public.devolver_anticipo_v2(
  p_anticipo_id UUID,
  p_fecha DATE,
  p_cuenta_pago_id UUID,
  p_referencia_bancaria TEXT DEFAULT NULL,
  p_comprobante_caja TEXT DEFAULT NULL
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
     OR v_role NOT IN ('admin_iglesia', 'administrador', 'super_admin') THEN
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
$$;

REVOKE ALL ON FUNCTION public.devolver_anticipo_v2(UUID, DATE, UUID, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.devolver_anticipo_v2(UUID, DATE, UUID, TEXT, TEXT) TO authenticated;

-- -----------------------------------------------------------------------------
-- 16. RPCs: corregir_gasto_v2 & editar_datos_no_contables_gasto_v2
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.corregir_gasto_v2(p_orden_pago_id UUID, p_motivo TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_ong_id UUID := public.get_user_ong_id();
  v_role TEXT := public.get_user_role()::TEXT;
  v_op public.ordenes_pago_ekklesia%ROWTYPE;
  v_doc public.documentos_gasto%ROWTYPE;
  v_rev_id UUID := NULL;
BEGIN
  IF v_ong_id IS NULL AND public.is_super_admin() THEN
    SELECT ong_id INTO v_ong_id FROM public.ordenes_pago_ekklesia WHERE id = p_orden_pago_id;
  END IF;
  IF v_user_id IS NULL OR v_ong_id IS NULL
     OR v_role NOT IN ('admin_iglesia', 'administrador', 'tesorero', 'super_admin') THEN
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
$$;

REVOKE ALL ON FUNCTION public.corregir_gasto_v2(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.corregir_gasto_v2(UUID, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.editar_datos_no_contables_gasto_v2(
  p_orden_pago_id UUID,
  p_descripcion TEXT DEFAULT NULL,
  p_doc_archivo_url TEXT DEFAULT NULL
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
  v_op public.ordenes_pago_ekklesia%ROWTYPE;
  v_doc public.documentos_gasto%ROWTYPE;
  v_desc TEXT := NULLIF(BTRIM(COALESCE(p_descripcion, '')), '');
  v_url TEXT := NULLIF(BTRIM(COALESCE(p_doc_archivo_url, '')), '');
BEGIN
  IF v_ong_id IS NULL AND public.is_super_admin() THEN
    SELECT ong_id INTO v_ong_id FROM public.ordenes_pago_ekklesia WHERE id = p_orden_pago_id;
  END IF;
  IF v_user_id IS NULL OR v_ong_id IS NULL
     OR v_role NOT IN ('admin_iglesia', 'administrador', 'tesorero', 'super_admin') THEN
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
$$;

REVOKE ALL ON FUNCTION public.editar_datos_no_contables_gasto_v2(UUID, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.editar_datos_no_contables_gasto_v2(UUID, TEXT, TEXT) TO authenticated;

RESET lock_timeout;
RESET statement_timeout;
