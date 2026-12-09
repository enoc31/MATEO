-- =========================================================================
-- Usuario ↔ Persona (#101)
-- =========================================================================
-- Un Usuario puede vincularse con una Persona de su misma Iglesia: 0 o 1 en
-- cada lado. Es lo que después permite calcular el Alcance (ADR 0005).
--
-- - usuarios_perfiles.persona_id: único, y una llave foránea compuesta con
--   ong_id impide vincular con una Persona de otra Iglesia.
-- - Solo el Administrador vincula y desvincula: los comandos y un trigger que
--   cubre también las ediciones directas de la fila.
-- - «Dar acceso»: la invitación lleva la Persona; al aceptarla, la función de
--   aceptación (service_role) vincula al Usuario nuevo con ella.
-- =========================================================================

SET lock_timeout = '5s';
SET statement_timeout = '60s';

-- The target of the composite foreign keys: a Persona and its Iglesia.
CREATE UNIQUE INDEX beneficiarios_id_ong_idx ON public.beneficiarios (id, ong_id);
ALTER TABLE public.beneficiarios
  ADD CONSTRAINT beneficiarios_id_ong_unique UNIQUE USING INDEX beneficiarios_id_ong_idx;

-- -----------------------------------------------------------------------------
-- The link, on the Usuario (usuarios_perfiles)
-- -----------------------------------------------------------------------------
ALTER TABLE public.usuarios_perfiles ADD COLUMN persona_id TEXT;

COMMENT ON COLUMN public.usuarios_perfiles.persona_id IS
  'La Persona de su Iglesia con la que está vinculado el Usuario (#101), o null.';

CREATE UNIQUE INDEX usuarios_perfiles_persona_idx ON public.usuarios_perfiles (persona_id);
ALTER TABLE public.usuarios_perfiles
  ADD CONSTRAINT usuarios_perfiles_persona_unica UNIQUE USING INDEX usuarios_perfiles_persona_idx;

-- MATCH SIMPLE skips the check when ong_id is null, so a Usuario without an
-- Iglesia cannot be linked at all.
ALTER TABLE public.usuarios_perfiles
  ADD CONSTRAINT usuarios_perfiles_persona_con_iglesia
  CHECK (persona_id IS NULL OR ong_id IS NOT NULL) NOT VALID;
ALTER TABLE public.usuarios_perfiles VALIDATE CONSTRAINT usuarios_perfiles_persona_con_iglesia;

ALTER TABLE public.usuarios_perfiles
  ADD CONSTRAINT usuarios_perfiles_persona_misma_iglesia
  FOREIGN KEY (persona_id, ong_id) REFERENCES public.beneficiarios (id, ong_id)
  ON DELETE SET NULL (persona_id) NOT VALID;
ALTER TABLE public.usuarios_perfiles VALIDATE CONSTRAINT usuarios_perfiles_persona_misma_iglesia;

-- -----------------------------------------------------------------------------
-- The Persona an invitation from «Dar acceso» is for
-- -----------------------------------------------------------------------------
ALTER TABLE public.invitaciones ADD COLUMN persona_id TEXT;

COMMENT ON COLUMN public.invitaciones.persona_id IS
  'La Persona a la que se dio acceso (#101): al aceptar, el Usuario queda vinculado con ella.';

ALTER TABLE public.invitaciones
  ADD CONSTRAINT invitaciones_persona_misma_iglesia
  FOREIGN KEY (persona_id, ong_id) REFERENCES public.beneficiarios (id, ong_id)
  ON DELETE SET NULL (persona_id) NOT VALID;
ALTER TABLE public.invitaciones VALIDATE CONSTRAINT invitaciones_persona_misma_iglesia;

CREATE INDEX invitaciones_persona_idx ON public.invitaciones (persona_id)
  WHERE persona_id IS NOT NULL;

-- -----------------------------------------------------------------------------
-- Who links: the Administrador of an Iglesia
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.puede_gestionar_acceso(p_ong_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT public.has_any_role(ARRAY['admin_iglesia', 'administrador'])
     AND EXISTS (
       SELECT 1 FROM public.ongs o
       WHERE o.id = p_ong_id AND o.tipo_organizacion = 'ekklesia'
     );
$$;

COMMENT ON FUNCTION public.puede_gestionar_acceso(UUID) IS
  'Si el Usuario actual es Administrador de esa Iglesia: vincula Usuarios con Personas y les da acceso.';

REVOKE ALL ON FUNCTION public.puede_gestionar_acceso(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.puede_gestionar_acceso(UUID) TO authenticated;

-- Requests from the app (authenticated) change the link only as Administrador.
-- Migrations, service_role and SECURITY DEFINER functions are trusted.
CREATE OR REPLACE FUNCTION public.usuarios_perfiles_validar_persona()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  IF current_user NOT IN ('anon', 'authenticated') THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.persona_id IS NULL THEN
      RETURN NEW;
    END IF;
  ELSIF NEW.persona_id IS NOT DISTINCT FROM OLD.persona_id THEN
    RETURN NEW;
  END IF;

  -- Separate statements: anon may not execute puede_gestionar_acceso.
  IF current_user = 'anon' THEN
    RAISE EXCEPTION 'Solo el Administrador vincula un Usuario con una Persona.'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NOT public.puede_gestionar_acceso(COALESCE(NEW.ong_id, OLD.ong_id)) THEN
    RAISE EXCEPTION 'Solo el Administrador vincula un Usuario con una Persona.'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_validar_persona
BEFORE INSERT OR UPDATE OF persona_id ON public.usuarios_perfiles
FOR EACH ROW EXECUTE FUNCTION public.usuarios_perfiles_validar_persona();

-- A Usuario that changes Iglesia leaves its Persona behind.
CREATE OR REPLACE FUNCTION public.usuarios_perfiles_soltar_persona()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  IF NEW.ong_id IS DISTINCT FROM OLD.ong_id THEN
    NEW.persona_id := NULL;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_soltar_persona
BEFORE UPDATE OF ong_id ON public.usuarios_perfiles
FOR EACH ROW EXECUTE FUNCTION public.usuarios_perfiles_soltar_persona();

-- -----------------------------------------------------------------------------
-- Commands
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.vincular_usuario_persona(p_usuario_id UUID, p_persona_id TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_ong_id UUID := public.get_user_ong_id();
BEGIN
  IF NOT public.puede_gestionar_acceso(v_ong_id) THEN
    RAISE EXCEPTION 'Solo el Administrador vincula un Usuario con una Persona.'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.beneficiarios b WHERE b.id = p_persona_id AND b.ong_id = v_ong_id
  ) THEN
    RAISE EXCEPTION 'No encontramos a esa Persona en tu Iglesia.' USING ERRCODE = 'no_data_found';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.usuarios_perfiles u
    WHERE u.persona_id = p_persona_id AND u.id <> p_usuario_id
  ) THEN
    RAISE EXCEPTION 'Esa Persona ya está vinculada con otro Usuario.' USING ERRCODE = 'unique_violation';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.usuarios_perfiles u
    WHERE u.id = p_usuario_id AND u.persona_id IS NOT NULL AND u.persona_id <> p_persona_id
  ) THEN
    RAISE EXCEPTION 'Ese Usuario ya está vinculado con otra Persona. Desvincúlalo primero.'
      USING ERRCODE = 'unique_violation';
  END IF;

  UPDATE public.usuarios_perfiles u
  SET persona_id = p_persona_id, updated_at = now()
  WHERE u.id = p_usuario_id AND u.ong_id = v_ong_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No encontramos a ese Usuario en tu Iglesia.' USING ERRCODE = 'no_data_found';
  END IF;
END;
$$;

COMMENT ON FUNCTION public.vincular_usuario_persona(UUID, TEXT) IS
  'Vincula un Usuario de la Iglesia con una Persona de la misma Iglesia. Solo el Administrador.';

CREATE OR REPLACE FUNCTION public.desvincular_usuario_persona(p_persona_id TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_ong_id UUID := public.get_user_ong_id();
BEGIN
  IF NOT public.puede_gestionar_acceso(v_ong_id) THEN
    RAISE EXCEPTION 'Solo el Administrador desvincula un Usuario de una Persona.'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  UPDATE public.usuarios_perfiles u
  SET persona_id = NULL, updated_at = now()
  WHERE u.persona_id = p_persona_id AND u.ong_id = v_ong_id;
END;
$$;

COMMENT ON FUNCTION public.desvincular_usuario_persona(TEXT) IS
  'Quita el vínculo de la Persona con su Usuario, si lo tiene. Solo el Administrador.';

REVOKE ALL ON FUNCTION public.vincular_usuario_persona(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.desvincular_usuario_persona(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vincular_usuario_persona(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.desvincular_usuario_persona(TEXT) TO authenticated;

-- Called by the accept-invitation function once the Usuario exists. Links only
-- if the Persona is still free and the Usuario has none; otherwise the
-- Administrador links by hand.
CREATE OR REPLACE FUNCTION public.vincular_persona_de_invitacion(
  p_invitacion_id UUID,
  p_usuario_id UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_inv public.invitaciones%ROWTYPE;
BEGIN
  SELECT * INTO v_inv FROM public.invitaciones i
  WHERE i.id = p_invitacion_id AND i.estado = 'aceptada' AND i.persona_id IS NOT NULL;
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  IF EXISTS (SELECT 1 FROM public.usuarios_perfiles u WHERE u.persona_id = v_inv.persona_id) THEN
    RETURN false;
  END IF;

  UPDATE public.usuarios_perfiles u
  SET persona_id = v_inv.persona_id, updated_at = now()
  WHERE u.id = p_usuario_id AND u.ong_id = v_inv.ong_id AND u.persona_id IS NULL;
  RETURN FOUND;
END;
$$;

COMMENT ON FUNCTION public.vincular_persona_de_invitacion(UUID, UUID) IS
  'Al aceptar una invitación de «Dar acceso», vincula al Usuario nuevo con su Persona. Solo service_role.';

REVOKE ALL ON FUNCTION public.vincular_persona_de_invitacion(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.vincular_persona_de_invitacion(UUID, UUID) TO service_role;

-- -----------------------------------------------------------------------------
-- Invitations: the Administrador by any of its Roles de sistema
-- -----------------------------------------------------------------------------
-- «Dar acceso» and the link checks read every Rol de sistema (has_any_role);
-- the invitation policies still read only the first one.
DROP POLICY IF EXISTS "Administradores leen invitaciones de su ONG" ON public.invitaciones;
DROP POLICY IF EXISTS "Administradores crean invitaciones para su ONG" ON public.invitaciones;
DROP POLICY IF EXISTS "Administradores actualizan invitaciones de su ONG" ON public.invitaciones;
DROP POLICY IF EXISTS "Administradores eliminan invitaciones de su ONG" ON public.invitaciones;

CREATE POLICY "Administradores leen invitaciones de su ONG" ON public.invitaciones
FOR SELECT TO authenticated
USING (ong_id = public.get_user_ong_id() AND public.has_any_role(ARRAY['administrador', 'admin_iglesia']));

CREATE POLICY "Administradores crean invitaciones para su ONG" ON public.invitaciones
FOR INSERT TO authenticated
WITH CHECK (ong_id = public.get_user_ong_id() AND public.has_any_role(ARRAY['administrador', 'admin_iglesia']));

CREATE POLICY "Administradores actualizan invitaciones de su ONG" ON public.invitaciones
FOR UPDATE TO authenticated
USING (ong_id = public.get_user_ong_id() AND public.has_any_role(ARRAY['administrador', 'admin_iglesia']))
WITH CHECK (ong_id = public.get_user_ong_id() AND public.has_any_role(ARRAY['administrador', 'admin_iglesia']));

CREATE POLICY "Administradores eliminan invitaciones de su ONG" ON public.invitaciones
FOR DELETE TO authenticated
USING (ong_id = public.get_user_ong_id() AND public.has_any_role(ARRAY['administrador', 'admin_iglesia']));

RESET lock_timeout;
RESET statement_timeout;
