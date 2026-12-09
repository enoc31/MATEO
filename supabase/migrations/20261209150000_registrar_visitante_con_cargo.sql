-- =============================================================================
-- Registrar Visitante nuevo con Cargo (#98): when the Persona does not exist in
-- the Iglesia yet, the form of a Cargo registers her as Visitante and gives her
-- the Cargo in one step. One function, so either both are saved or nothing:
-- if the Cargo is refused, no Persona stays registered.
--
-- The Persona gets the minimum the directory asks for: nombre, apellido and
-- fecha de nacimiento. She enters as Visitante (the default of beneficiarios),
-- and trg_registrar_condicion keeps that first Condición with its author.
--
-- Until the Alcance (#102), only the Administrador and the Secretario do it.
-- =============================================================================
SET lock_timeout = '5s';
SET statement_timeout = '30s';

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
  v_persona_id TEXT;
BEGIN
  IF v_ong_id IS NULL OR NOT public.puede_editar_organigrama(v_ong_id) THEN
    RAISE EXCEPTION 'Solo el Administrador o el Secretario registran Visitantes con Cargo.'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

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

  INSERT INTO public.beneficiarios (ong_id, nombre, apellido, fecha_nacimiento, condicion)
  VALUES (v_ong_id, v_nombre, v_apellido, p_fecha_nacimiento, 'visitante')
  RETURNING id INTO v_persona_id;

  -- Any refusal of the Cargo rolls the new Persona back with it. For a new
  -- Persona, asignar_cargo always inserts the Cargo or raises: she has none yet.
  RETURN public.asignar_cargo(v_persona_id, p_unidad_id, p_cargo_id);
END;
$$;

COMMENT ON FUNCTION public.registrar_visitante_con_cargo(TEXT, TEXT, DATE, UUID, UUID) IS
  'Registers a new Persona as Visitante and gives her a Cargo, atomically (#98).';

REVOKE ALL ON FUNCTION public.registrar_visitante_con_cargo(TEXT, TEXT, DATE, UUID, UUID)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.registrar_visitante_con_cargo(TEXT, TEXT, DATE, UUID, UUID)
  TO authenticated;

RESET lock_timeout;
RESET statement_timeout;
