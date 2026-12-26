-- =============================================================================
-- Alcance (#102): who gives and ends Cargos, and where
-- =============================================================================
-- - Administrador and Secretario: every Cargo, in the whole Iglesia, as before.
-- - Pastor and Líder de ministerio: the Cargos that are not of leadership, in the
--   Unidades of the Alcance of that role that are not archived. They also
--   register a Visitante with one. They never give, replace or end a Cargo de
--   liderazgo, because it gives Alcance.
-- - Tesorero and Auditor: none.
--
-- The policies say it for whoever writes straight through the API; the commands
-- say it too, with a message for the Usuario.
--
-- The commands no longer need the caller to read the Persona in beneficiarios:
-- a Líder gives a Cargo to someone outside their Alcance, and a new Visitante
-- has no Cargo yet when she is registered (#103 narrows who reads each Persona).
-- =============================================================================
SET lock_timeout = '5s';
SET statement_timeout = '30s';

-- Archived Unidades are read, never written.
CREATE FUNCTION public.alcance_de_escritura()
RETURNS SETOF UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT DISTINCT u.id
  FROM unnest(ARRAY[
    'admin_iglesia', 'administrador', 'secretario', 'pastor', 'lider_ministerio'
  ]) AS r (rol)
  CROSS JOIN LATERAL public.alcance_de_rol(r.rol) AS alcance (unidad_id)
  JOIN public.unidades u ON u.id = alcance.unidad_id
  WHERE u.archivada_at IS NULL;
$$;

COMMENT ON FUNCTION public.alcance_de_escritura() IS
  'Unidades where the current Usuario gives and ends Cargos: only the roles that may, each in its Alcance (#102).';

REVOKE ALL ON FUNCTION public.alcance_de_escritura() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.alcance_de_escritura() TO authenticated;

DROP POLICY asignaciones_cargo_insert ON public.asignaciones_cargo;
CREATE POLICY asignaciones_cargo_insert ON public.asignaciones_cargo
FOR INSERT TO authenticated
WITH CHECK (
  ong_id = public.get_user_ong_id()
  AND (
    public.puede_editar_organigrama(ong_id)
    OR (
      unidad_id IN (SELECT public.alcance_de_escritura())
      AND EXISTS (
        SELECT 1 FROM public.cargos c
        WHERE c.id = asignaciones_cargo.cargo_id AND NOT c.es_liderazgo
      )
    )
  )
);

DROP POLICY asignaciones_cargo_update ON public.asignaciones_cargo;
-- Without WITH CHECK, the row as it is left must meet USING too.
CREATE POLICY asignaciones_cargo_update ON public.asignaciones_cargo
FOR UPDATE TO authenticated
USING (
  ong_id = public.get_user_ong_id()
  AND (
    public.puede_editar_organigrama(ong_id)
    OR (
      unidad_id IN (SELECT public.alcance_de_escritura())
      AND EXISTS (
        SELECT 1 FROM public.cargos c
        WHERE c.id = asignaciones_cargo.cargo_id AND NOT c.es_liderazgo
      )
    )
  )
);

-- -----------------------------------------------------------------------------
-- The Persona of a new assignment, also when the caller may not read her
-- -----------------------------------------------------------------------------
-- Only the Condición, and only of the caller's Iglesia: no more than what
-- buscar_personas_iglesia already gives them.
CREATE FUNCTION public.condicion_para_cargo(p_persona_id TEXT)
RETURNS public.condicion_membresia
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT b.condicion
  FROM public.beneficiarios b
  WHERE b.id = p_persona_id
    AND b.ong_id = public.get_user_ong_id()
    AND public.es_usuario_de_iglesia();
$$;

REVOKE ALL ON FUNCTION public.condicion_para_cargo(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.condicion_para_cargo(TEXT) TO authenticated;

-- As in 20261209120000, but the app's requests ask condicion_para_cargo.
CREATE OR REPLACE FUNCTION public.asignaciones_cargo_validar()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  -- current_user is the caller's role only because this function is SECURITY
  -- INVOKER: app requests arrive as authenticated or anon.
  v_app BOOLEAN := current_user IN ('authenticated', 'anon');
  v_condicion public.condicion_membresia;
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.creado_por := auth.uid();
    NEW.terminado_por := NULL;
    NEW.hasta := NULL;
    IF v_app THEN
      NEW.desde := public.hoy_en_la_iglesia();
      v_condicion := public.condicion_para_cargo(NEW.persona_id);
    ELSE
      SELECT b.condicion INTO v_condicion
      FROM public.beneficiarios b
      WHERE b.id = NEW.persona_id AND b.ong_id = NEW.ong_id;
    END IF;

    -- beneficiarios.condicion is never null: null is a Persona not found.
    IF v_condicion IS NULL THEN
      RAISE EXCEPTION 'No encontramos a esa Persona en tu Iglesia.'
        USING ERRCODE = 'no_data_found', HINT = 'organigrama';
    END IF;
    IF v_condicion = 'inactivo' THEN
      RAISE EXCEPTION 'Una Persona Inactiva no recibe Cargos nuevos.'
        USING ERRCODE = 'check_violation', HINT = 'organigrama';
    END IF;
    IF EXISTS (
      SELECT 1 FROM public.unidades u WHERE u.id = NEW.unidad_id AND u.archivada_at IS NOT NULL
    ) THEN
      RAISE EXCEPTION 'Una Unidad archivada no admite Cargos nuevos.'
        USING ERRCODE = 'check_violation', HINT = 'organigrama';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.cargos c WHERE c.id = NEW.cargo_id AND c.activo) THEN
      RAISE EXCEPTION 'Elige un Cargo activo del catálogo.'
        USING ERRCODE = 'check_violation', HINT = 'organigrama';
    END IF;
    RETURN NEW;
  END IF;

  IF OLD.hasta IS NOT NULL
    OR NEW.hasta IS NULL
    OR NEW.ong_id <> OLD.ong_id
    OR NEW.persona_id <> OLD.persona_id
    OR NEW.unidad_id <> OLD.unidad_id
    OR NEW.cargo_id <> OLD.cargo_id
    OR NEW.desde <> OLD.desde
    OR NEW.creado_por IS DISTINCT FROM OLD.creado_por
  THEN
    RAISE EXCEPTION 'Un Cargo asignado no cambia: se termina y se asigna otro.'
      USING ERRCODE = 'check_violation', HINT = 'organigrama';
  END IF;
  NEW.terminado_por := auth.uid();
  IF v_app THEN
    NEW.hasta := public.hoy_en_la_iglesia();
  END IF;
  RETURN NEW;
END;
$$;

-- -----------------------------------------------------------------------------
-- Commands
-- -----------------------------------------------------------------------------
-- Raises, with the message the Usuario sees, unless the caller may give or end
-- that Cargo in that Unidad. The policies above remain the ones that decide.
CREATE FUNCTION public.exigir_alcance_para_cargo(p_unidad_id UUID, p_cargo_id UUID)
RETURNS VOID
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_ong_id UUID := public.get_user_ong_id();
BEGIN
  IF v_ong_id IS NOT NULL AND public.puede_editar_organigrama(v_ong_id) THEN
    RETURN;
  END IF;
  IF v_ong_id IS NULL OR NOT public.has_any_role(ARRAY['pastor', 'lider_ministerio']) THEN
    RAISE EXCEPTION 'Tu Rol de sistema no permite asignar ni terminar Cargos.'
      USING ERRCODE = 'insufficient_privilege', HINT = 'organigrama';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.unidades u WHERE u.id = p_unidad_id AND u.archivada_at IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'Una Unidad archivada no admite Cargos nuevos.'
      USING ERRCODE = 'check_violation', HINT = 'organigrama';
  END IF;
  IF p_unidad_id IS NULL
     OR p_unidad_id NOT IN (SELECT public.alcance_de_escritura()) THEN
    RAISE EXCEPTION 'Esa Unidad está fuera de tu Alcance.'
      USING ERRCODE = 'insufficient_privilege', HINT = 'organigrama';
  END IF;
  IF EXISTS (SELECT 1 FROM public.cargos c WHERE c.id = p_cargo_id AND c.es_liderazgo) THEN
    RAISE EXCEPTION 'Solo Administración asigna, reemplaza o termina Cargos de liderazgo.'
      USING ERRCODE = 'insufficient_privilege', HINT = 'organigrama';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.exigir_alcance_para_cargo(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.exigir_alcance_para_cargo(UUID, UUID) TO authenticated;

-- As in 20261209140000 (one change at a time per Iglesia), within the Alcance.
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
  PERFORM public.exigir_alcance_para_cargo(p_unidad_id, p_cargo_id);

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
    -- Replacing a Cargo ends it. Without this, RLS would skip a Cargo de
    -- liderazgo in silence and the new one would clash with it.
    PERFORM public.exigir_alcance_para_cargo(v_actual.unidad_id, v_actual.cargo_id);
    UPDATE public.asignaciones_cargo SET hasta = public.hoy_en_la_iglesia() WHERE id = v_actual.id;
  END IF;

  INSERT INTO public.asignaciones_cargo (ong_id, persona_id, unidad_id, cargo_id)
  VALUES (v_ong_id, p_persona_id, p_unidad_id, p_cargo_id)
  RETURNING * INTO v_nueva;
  RETURN v_nueva;
END;
$$;

-- As in 20261209120000, within the Alcance.
CREATE OR REPLACE FUNCTION public.terminar_cargo(p_asignacion_id UUID)
RETURNS public.asignaciones_cargo
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_ong_id UUID := public.get_user_ong_id();
  v_actual public.asignaciones_cargo;
  v_terminada public.asignaciones_cargo;
BEGIN
  -- RLS shows only what the caller may read: the rest is not found.
  SELECT * INTO v_actual
  FROM public.asignaciones_cargo
  WHERE id = p_asignacion_id AND ong_id = v_ong_id AND hasta IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Ese Cargo ya terminó o no es de tu Iglesia.'
      USING ERRCODE = 'no_data_found', HINT = 'organigrama';
  END IF;
  PERFORM public.exigir_alcance_para_cargo(v_actual.unidad_id, v_actual.cargo_id);

  UPDATE public.asignaciones_cargo
  SET hasta = public.hoy_en_la_iglesia()
  WHERE id = p_asignacion_id
    AND ong_id = v_ong_id
    AND hasta IS NULL
  RETURNING * INTO v_terminada;
  -- Someone else ended it meanwhile.
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Ese Cargo ya terminó o no es de tu Iglesia.'
      USING ERRCODE = 'no_data_found', HINT = 'organigrama';
  END IF;
  RETURN v_terminada;
END;
$$;

-- As in 20261209150000, within the Alcance. The id is chosen here: RETURNING
-- would need the caller to read a Persona who has no Cargo yet.
CREATE OR REPLACE FUNCTION public.registrar_visitante_con_cargo(
  p_nombre TEXT,
  p_apellido TEXT,
  p_fecha_nacimiento DATE,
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
  -- Blanks at the ends, also tabs and no-break spaces, as the app trims them.
  v_blancos CONSTANT TEXT := E' \t\r\n' || chr(160);
  v_nombre TEXT := btrim(p_nombre, v_blancos);
  v_apellido TEXT := btrim(p_apellido, v_blancos);
  v_persona_id CONSTANT TEXT := gen_random_uuid()::text;
BEGIN
  PERFORM public.exigir_alcance_para_cargo(p_unidad_id, p_cargo_id);

  IF coalesce(v_nombre, '') = '' OR coalesce(v_apellido, '') = '' THEN
    RAISE EXCEPTION 'Escribe el nombre y el apellido del Visitante.'
      USING ERRCODE = 'check_violation', HINT = 'organigrama';
  END IF;
  IF p_fecha_nacimiento IS NULL THEN
    RAISE EXCEPTION 'Escribe la fecha de nacimiento del Visitante.'
      USING ERRCODE = 'check_violation', HINT = 'organigrama';
  END IF;
  IF p_fecha_nacimiento > public.hoy_en_la_iglesia() THEN
    RAISE EXCEPTION 'La fecha de nacimiento no puede ser futura.'
      USING ERRCODE = 'check_violation', HINT = 'organigrama';
  END IF;

  INSERT INTO public.beneficiarios (id, ong_id, nombre, apellido, fecha_nacimiento, condicion)
  VALUES (v_persona_id, v_ong_id, v_nombre, v_apellido, p_fecha_nacimiento, 'visitante');

  -- Any refusal of the Cargo rolls the new Persona back with it. For a new
  -- Persona, asignar_cargo always inserts the Cargo or raises: she has none yet.
  RETURN public.asignar_cargo(v_persona_id, p_unidad_id, p_cargo_id);
END;
$$;

RESET lock_timeout;
RESET statement_timeout;
