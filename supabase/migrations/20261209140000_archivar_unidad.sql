-- =============================================================================
-- Archivar Unidad (#97): the Administrador and the Secretario archive a Unidad;
-- it is never deleted. Archiving a Unidad, by the command or by any update of
-- archivada_at:
--   * is refused while the Unidad has active sub-Unidades (the root never is
--     archived: unidades_raiz_no_archivada);
--   * ends today every active Cargo of the Unidad, by whoever archives it;
--   * keeps when and by whom (archivada_at, archivada_por: unidades_validar).
-- Archiving is final: an archived Unidad is not made active again nor dated
-- again, so none of its sub-Unidades comes back below an archived Unidad.
--
-- Nothing new may land in a Unidad while it is being archived: a sub-Unidad
-- added, a Unidad moved below it or a Cargo given there would stay active in an
-- archived Unidad. So archiving, adding a sub-Unidad and giving a Cargo wait
-- for each other, with the same lock per Iglesia that moving already takes
-- (#94). Each validation reads after the lock, so it sees what the other one
-- committed.
-- =============================================================================
SET lock_timeout = '5s';
SET statement_timeout = '30s';

-- One change at a time in an Iglesia's Organigrama: held until the transaction ends.
CREATE OR REPLACE FUNCTION public.organigrama_en_orden()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('organigrama:' || NEW.ong_id::text, 0));
  RETURN NEW;
END;
$$;

COMMENT ON FUNCTION public.organigrama_en_orden() IS
  'Waits for any other change of the same Iglesia''s Organigrama: archiving, moving, adding.';

-- BEFORE ROW triggers fire in alphabetical order: these run before the
-- validation triggers (trg_unidades_validar, trg_asignaciones_cargo_validar).
DROP TRIGGER IF EXISTS trg_unidades_alta_en_orden ON public.unidades;
CREATE TRIGGER trg_unidades_alta_en_orden
BEFORE INSERT ON public.unidades
FOR EACH ROW EXECUTE FUNCTION public.organigrama_en_orden();

DROP TRIGGER IF EXISTS trg_asignaciones_cargo_en_orden ON public.asignaciones_cargo;
CREATE TRIGGER trg_asignaciones_cargo_en_orden
BEFORE INSERT ON public.asignaciones_cargo
FOR EACH ROW EXECUTE FUNCTION public.organigrama_en_orden();

-- Archiving: no active sub-Unidades, and its active Cargos end today.
CREATE OR REPLACE FUNCTION public.unidades_archivar()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_activas INT;
BEGIN
  IF OLD.archivada_at IS NOT NULL THEN
    RAISE EXCEPTION 'Una Unidad archivada sigue archivada: no se reactiva ni cambia la fecha de su archivo.'
      USING ERRCODE = 'check_violation', HINT = 'organigrama';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('organigrama:' || NEW.ong_id::text, 0));

  SELECT count(*) INTO v_activas
  FROM public.unidades s
  WHERE s.unidad_superior_id = NEW.id AND s.archivada_at IS NULL;
  IF v_activas > 0 THEN
    RAISE EXCEPTION 'No se puede archivar «%» mientras tenga sub-Unidades activas: archívalas o muévelas primero.', NEW.nombre
      USING ERRCODE = 'check_violation', HINT = 'organigrama';
  END IF;

  -- As the caller: RLS lets only the Administrador and the Secretario end
  -- Cargos, and asignaciones_cargo_validar keeps today and who ended them.
  UPDATE public.asignaciones_cargo
  SET hasta = public.hoy_en_la_iglesia()
  WHERE unidad_id = NEW.id AND ong_id = NEW.ong_id AND hasta IS NULL;

  RETURN NEW;
END;
$$;

COMMENT ON FUNCTION public.unidades_archivar() IS
  'Archiving is final; it is refused while the Unidad has active sub-Unidades, and ends its active Cargos today (#97).';

DROP TRIGGER IF EXISTS trg_unidades_archivar ON public.unidades;
CREATE TRIGGER trg_unidades_archivar
BEFORE UPDATE OF archivada_at ON public.unidades
FOR EACH ROW
WHEN (OLD.archivada_at IS DISTINCT FROM NEW.archivada_at)
EXECUTE FUNCTION public.unidades_archivar();

-- asignar_cargo takes the Iglesia's lock first, instead of one per Persona and
-- Unidad: it ends a Cargo before giving the new one, and archiving ends Cargos
-- holding that lock, so taking it later could leave the two waiting for each other.
CREATE OR REPLACE FUNCTION public.asignar_cargo(
  p_persona_id TEXT,
  p_unidad_id UUID,
  p_cargo_id UUID
)
RETURNS public.asignaciones_cargo
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_ong_id UUID := public.get_user_ong_id();
  v_actual public.asignaciones_cargo;
  v_nueva public.asignaciones_cargo;
BEGIN
  IF v_ong_id IS NULL OR NOT public.puede_editar_organigrama(v_ong_id) THEN
    RAISE EXCEPTION 'Solo el Administrador o el Secretario asignan Cargos.'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- One change at a time in the Iglesia's Organigrama: whoever comes second
  -- sees the Cargo the first one gave, and replaces it.
  PERFORM pg_advisory_xact_lock(hashtextextended('organigrama:' || v_ong_id::text, 0));

  SELECT * INTO v_actual
  FROM public.asignaciones_cargo
  WHERE persona_id = p_persona_id
    AND unidad_id = p_unidad_id
    AND ong_id = v_ong_id
    AND hasta IS NULL;

  IF FOUND AND v_actual.cargo_id = p_cargo_id THEN
    RETURN v_actual;
  END IF;
  IF FOUND THEN
    UPDATE public.asignaciones_cargo SET hasta = public.hoy_en_la_iglesia() WHERE id = v_actual.id;
  END IF;

  INSERT INTO public.asignaciones_cargo (ong_id, persona_id, unidad_id, cargo_id)
  VALUES (v_ong_id, p_persona_id, p_unidad_id, p_cargo_id)
  RETURNING * INTO v_nueva;
  RETURN v_nueva;
END;
$$;

-- The command of the app: archives the Unidad and returns it as it is now.
CREATE OR REPLACE FUNCTION public.archivar_unidad(p_unidad_id UUID)
RETURNS public.unidades
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_unidad public.unidades;
  v_archivada public.unidades;
BEGIN
  -- RLS shows only the caller's Iglesia: a Unidad of another one is not found.
  SELECT * INTO v_unidad FROM public.unidades WHERE id = p_unidad_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No encontramos esa Unidad en el Organigrama de tu Iglesia.'
      USING ERRCODE = 'no_data_found', HINT = 'organigrama';
  END IF;
  IF NOT public.puede_editar_organigrama(v_unidad.ong_id) THEN
    RAISE EXCEPTION 'Solo el Administrador o el Secretario archivan Unidades.'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF v_unidad.unidad_superior_id IS NULL THEN
    RAISE EXCEPTION 'La raíz del Organigrama no se archiva.'
      USING ERRCODE = 'check_violation', HINT = 'organigrama';
  END IF;

  UPDATE public.unidades
  SET archivada_at = now()
  WHERE id = p_unidad_id AND archivada_at IS NULL
  RETURNING * INTO v_archivada;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Esa Unidad ya está archivada.'
      USING ERRCODE = 'check_violation', HINT = 'organigrama';
  END IF;

  RETURN v_archivada;
END;
$$;

COMMENT ON FUNCTION public.archivar_unidad(UUID) IS
  'Archives a Unidad without active sub-Unidades and ends its active Cargos today (#97).';

REVOKE ALL ON FUNCTION public.archivar_unidad(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.archivar_unidad(UUID) TO authenticated;

RESET statement_timeout;
RESET lock_timeout;
