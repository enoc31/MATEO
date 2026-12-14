-- =============================================================================
-- MATEO Ekklesia — Align terceros_ekklesia & tipos_gasto_ekklesia columns and
-- seed default catalogs for existing organizations.
-- Safe & Idempotent migration compatible with Postgres 17 & Squawk
-- =============================================================================

SET lock_timeout = '5s';
SET statement_timeout = '30s';

-- 1. Align public.terceros_ekklesia columns with frontend/API contract
ALTER TABLE public.terceros_ekklesia
  ADD COLUMN IF NOT EXISTS tipo TEXT DEFAULT 'proveedor',
  ADD COLUMN IF NOT EXISTS rif_o_cedula TEXT,
  ADD COLUMN IF NOT EXISTS email TEXT,
  ADD COLUMN IF NOT EXISTS direccion TEXT;

UPDATE public.terceros_ekklesia
SET rif_o_cedula = COALESCE(rif_o_cedula, rif_cedula),
    tipo = COALESCE(tipo, 'proveedor')
WHERE rif_o_cedula IS NULL OR tipo IS NULL;

-- 2. Align public.tipos_gasto_ekklesia columns with frontend/API contract
ALTER TABLE public.tipos_gasto_ekklesia
  ADD COLUMN IF NOT EXISTS codigo TEXT,
  ADD COLUMN IF NOT EXISTS partida_id UUID,
  ADD COLUMN IF NOT EXISTS requiere_autorizacion_especial BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS activa BOOLEAN DEFAULT TRUE;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'tipos_gasto_ekklesia_partida_id_fkey'
  ) THEN
    ALTER TABLE public.tipos_gasto_ekklesia
      ADD CONSTRAINT tipos_gasto_ekklesia_partida_id_fkey
      FOREIGN KEY (partida_id) REFERENCES public.partidas_ekklesia(id) ON DELETE RESTRICT NOT VALID;
  END IF;
END
$$;

ALTER TABLE public.tipos_gasto_ekklesia VALIDATE CONSTRAINT tipos_gasto_ekklesia_partida_id_fkey;

-- 3. Seed default plan de cuentas + partidas + tipos de gasto for existing organizations
DO $$
DECLARE
  v_ong RECORD;
BEGIN
  FOR v_ong IN SELECT id FROM public.ongs LOOP
    PERFORM public.seed_plan_cuentas_ekklesia(v_ong.id);
    PERFORM public.seed_catalogos_ekklesia_v2(v_ong.id);
  END LOOP;
END
$$;

-- 4. Backfill partida_id & activa from partida_default_id & activo
UPDATE public.tipos_gasto_ekklesia
SET partida_id = COALESCE(partida_id, partida_default_id),
    activa = COALESCE(activa, activo, TRUE),
    requiere_autorizacion_especial = COALESCE(requiere_autorizacion_especial, FALSE)
WHERE partida_id IS NULL OR activa IS NULL OR requiere_autorizacion_especial IS NULL;
