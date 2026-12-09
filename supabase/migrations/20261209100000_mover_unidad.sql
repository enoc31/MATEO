-- =============================================================================
-- Mover Unidad (#94): the Administrador and the Secretario move a Unidad below
-- another one, and its whole branch moves with it (each Unidad keeps its
-- unidad_superior_id). unidades_validar already refuses moving the root, a
-- destination that is archived and a destination inside the Unidad's own
-- branch (#91, #93).
--
-- Two moves at the same time could each pass that cycle check and still close
-- a cycle together (A below B while B goes below A). A move therefore waits for
-- any other move of the same Iglesia first, whatever path it comes from.
-- =============================================================================
SET lock_timeout = '5s';
SET statement_timeout = '30s';

CREATE OR REPLACE FUNCTION public.unidades_movimiento_en_orden()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  IF NEW.unidad_superior_id IS DISTINCT FROM OLD.unidad_superior_id THEN
    -- Held until the transaction ends. The cycle check that follows reads with
    -- a new snapshot, so it sees the move that held the lock before.
    PERFORM pg_advisory_xact_lock(hashtextextended('organigrama:' || NEW.ong_id::text, 0));
  END IF;
  RETURN NEW;
END;
$$;

COMMENT ON FUNCTION public.unidades_movimiento_en_orden() IS
  'One move of Unidades at a time per Iglesia, so that two moves cannot close a cycle.';

-- BEFORE ROW triggers fire in alphabetical order: trg_unidades_movimiento_en_orden
-- runs before trg_unidades_validar, which checks the cycle.
DROP TRIGGER IF EXISTS trg_unidades_movimiento_en_orden ON public.unidades;
CREATE TRIGGER trg_unidades_movimiento_en_orden
BEFORE UPDATE OF unidad_superior_id ON public.unidades
FOR EACH ROW EXECUTE FUNCTION public.unidades_movimiento_en_orden();

-- The command of the app: moves the Unidad and returns it as it is now.
CREATE OR REPLACE FUNCTION public.mover_unidad(p_unidad_id uuid, p_destino_id uuid)
RETURNS public.unidades
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_ong_id uuid;
  v_movida public.unidades;
BEGIN
  -- RLS shows only the caller's Iglesia: a Unidad of another one is not found.
  SELECT ong_id INTO v_ong_id FROM public.unidades WHERE id = p_unidad_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No encontramos esa Unidad en el Organigrama de tu Iglesia.'
      USING ERRCODE = 'no_data_found', HINT = 'organigrama';
  END IF;

  IF p_destino_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.unidades WHERE id = p_destino_id AND ong_id = v_ong_id
  ) THEN
    RAISE EXCEPTION 'Elige una Unidad superior del Organigrama de tu Iglesia.'
      USING ERRCODE = 'check_violation', HINT = 'organigrama';
  END IF;

  UPDATE public.unidades
  SET unidad_superior_id = p_destino_id
  WHERE id = p_unidad_id
  RETURNING * INTO v_movida;

  -- RLS lets only the Administrador and the Secretario change a Unidad.
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Solo el Administrador o el Secretario cambian las Unidades del Organigrama.'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  RETURN v_movida;
END;
$$;

COMMENT ON FUNCTION public.mover_unidad(uuid, uuid) IS
  'Moves a Unidad, with its branch, below another Unidad of the same Iglesia (#94).';

REVOKE ALL ON FUNCTION public.mover_unidad(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mover_unidad(uuid, uuid) TO authenticated;

RESET statement_timeout;
RESET lock_timeout;
