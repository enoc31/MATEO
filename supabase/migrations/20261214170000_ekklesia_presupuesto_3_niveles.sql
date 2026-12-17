-- =============================================================================
-- Presupuesto Jerárquico de 3 Niveles — MATEO Ekklesia
-- =============================================================================
-- Nivel 1: Agrupador (Ministerio, Departamento, Org. Auxiliar, Fondo Especial)
--          con enlace opcional a public.unidades del Organigrama.
-- Nivel 2: Partida dentro de Nivel 1 (define cuenta 5.x por defecto).
-- Nivel 3: Sub-partida dentro de Nivel 2 (hereda cuenta 5.x o elige subcuenta).
-- =============================================================================

SET lock_timeout = '5s';
SET statement_timeout = '30s';

-- -----------------------------------------------------------------------------
-- 1. Extender public.partidas_ekklesia con jerarquía de 3 niveles
-- -----------------------------------------------------------------------------
ALTER TABLE public.partidas_ekklesia
  ADD COLUMN IF NOT EXISTS nivel BIGINT NOT NULL DEFAULT 2,
  ADD COLUMN IF NOT EXISTS padre_id UUID,
  ADD COLUMN IF NOT EXISTS tipo_nivel1 TEXT,
  ADD COLUMN IF NOT EXISTS unidad_id UUID,
  ADD COLUMN IF NOT EXISTS orden BIGINT NOT NULL DEFAULT 0;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'partidas_ekklesia_nivel_check'
      AND conrelid = 'public.partidas_ekklesia'::regclass
  ) THEN
    ALTER TABLE public.partidas_ekklesia
      ADD CONSTRAINT partidas_ekklesia_nivel_check
      CHECK (nivel IN (1, 2, 3)) NOT VALID;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'partidas_ekklesia_tipo_nivel1_check'
      AND conrelid = 'public.partidas_ekklesia'::regclass
  ) THEN
    ALTER TABLE public.partidas_ekklesia
      ADD CONSTRAINT partidas_ekklesia_tipo_nivel1_check
      CHECK (
        tipo_nivel1 IS NULL
        OR tipo_nivel1 IN ('ministerio', 'departamento', 'org_auxiliar', 'fondo_especial')
      ) NOT VALID;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'partidas_ekklesia_padre_id_fkey'
      AND conrelid = 'public.partidas_ekklesia'::regclass
  ) THEN
    ALTER TABLE public.partidas_ekklesia
      ADD CONSTRAINT partidas_ekklesia_padre_id_fkey
      FOREIGN KEY (padre_id) REFERENCES public.partidas_ekklesia(id) ON DELETE RESTRICT NOT VALID;
  END IF;

  IF to_regclass('public.unidades') IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'partidas_ekklesia_unidad_id_fkey'
      AND conrelid = 'public.partidas_ekklesia'::regclass
  ) THEN
    ALTER TABLE public.partidas_ekklesia
      ADD CONSTRAINT partidas_ekklesia_unidad_id_fkey
      FOREIGN KEY (unidad_id) REFERENCES public.unidades(id) ON DELETE SET NULL NOT VALID;
  END IF;
END $$;

ALTER TABLE public.partidas_ekklesia VALIDATE CONSTRAINT partidas_ekklesia_nivel_check;
ALTER TABLE public.partidas_ekklesia VALIDATE CONSTRAINT partidas_ekklesia_tipo_nivel1_check;
ALTER TABLE public.partidas_ekklesia VALIDATE CONSTRAINT partidas_ekklesia_padre_id_fkey;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'partidas_ekklesia_unidad_id_fkey'
      AND conrelid = 'public.partidas_ekklesia'::regclass
  ) THEN
    ALTER TABLE public.partidas_ekklesia VALIDATE CONSTRAINT partidas_ekklesia_unidad_id_fkey;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_partidas_ekklesia_ong_nivel_padre
  ON public.partidas_ekklesia (ong_id, nivel, padre_id, orden, codigo);

-- -----------------------------------------------------------------------------
-- 2. Trigger de validación jerárquica y herencia de cuenta 5.x (Nivel 2 -> 3)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._ekklesia_validar_jerarquia_partida()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_parent public.partidas_ekklesia%ROWTYPE;
BEGIN
  IF NEW.padre_id IS NOT NULL AND NEW.padre_id = NEW.id THEN
    RAISE EXCEPTION 'Una partida no puede ser padre de sí misma.' USING ERRCODE = '23514';
  END IF;

  IF NEW.nivel = 1 THEN
    IF NEW.padre_id IS NOT NULL THEN
      RAISE EXCEPTION 'Un agrupador de Nivel 1 no puede tener padre.' USING ERRCODE = '23514';
    END IF;
    NEW.tipo_nivel1 := COALESCE(NEW.tipo_nivel1, 'departamento');
    NEW.cuenta_gasto_id := NULL;
    RETURN NEW;
  END IF;

  -- Nivel 2 y Nivel 3 no llevan metadatos de Nivel 1
  NEW.tipo_nivel1 := NULL;
  NEW.unidad_id := NULL;

  IF NEW.padre_id IS NOT NULL THEN
    SELECT * INTO v_parent
    FROM public.partidas_ekklesia
    WHERE id = NEW.padre_id AND ong_id = NEW.ong_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'La partida padre no existe en esta organización.' USING ERRCODE = '23514';
    END IF;

    IF NEW.nivel = 2 AND v_parent.nivel <> 1 THEN
      RAISE EXCEPTION 'Una Partida (Nivel 2) debe pertenecer a un agrupador de Nivel 1.' USING ERRCODE = '23514';
    END IF;

    IF NEW.nivel = 3 AND v_parent.nivel <> 2 THEN
      RAISE EXCEPTION 'Una Sub-partida (Nivel 3) debe pertenecer a una Partida de Nivel 2.' USING ERRCODE = '23514';
    END IF;

    IF NEW.nivel = 3 AND NEW.cuenta_gasto_id IS NULL THEN
      NEW.cuenta_gasto_id := v_parent.cuenta_gasto_id;
    END IF;
  ELSIF NEW.nivel = 3 THEN
    RAISE EXCEPTION 'Una Sub-partida (Nivel 3) requiere obligatoriamente una Partida padre de Nivel 2.' USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_partidas_ekklesia_jerarquia ON public.partidas_ekklesia;
CREATE TRIGGER trg_partidas_ekklesia_jerarquia
  BEFORE INSERT OR UPDATE ON public.partidas_ekklesia
  FOR EACH ROW
  EXECUTE FUNCTION public._ekklesia_validar_jerarquia_partida();

-- -----------------------------------------------------------------------------
-- 3. Migrar partidas existentes como Nivel 2 bajo Nivel 1 'Operación General'
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  v_ong RECORD;
  v_root_id UUID;
BEGIN
  FOR v_ong IN
    SELECT DISTINCT ong_id
    FROM public.partidas_ekklesia
    WHERE nivel = 2 AND padre_id IS NULL
  LOOP
    SELECT id INTO v_root_id
    FROM public.partidas_ekklesia
    WHERE ong_id = v_ong.ong_id
      AND nivel = 1
      AND codigo = 'N1-01'
    LIMIT 1;

    IF v_root_id IS NULL THEN
      INSERT INTO public.partidas_ekklesia (
        ong_id, codigo, nombre, descripcion, nivel, padre_id,
        tipo_nivel1, regla_sobregiro, activa, orden
      ) VALUES (
        v_ong.ong_id,
        'N1-01',
        'Operación General',
        'Agrupador inicial de partidas presupuestarias (editable por Tesorero o Administrador)',
        1,
        NULL,
        'departamento',
        'heredar',
        TRUE,
        1
      )
      RETURNING id INTO v_root_id;
    END IF;

    UPDATE public.partidas_ekklesia
    SET padre_id = v_root_id
    WHERE ong_id = v_ong.ong_id
      AND nivel = 2
      AND padre_id IS NULL;
  END LOOP;
END $$;
