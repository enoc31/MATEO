-- =============================================================================
-- The platform gives the roles that belong to the type of organization
-- =============================================================================
-- fijar_acceso_usuario() refuses a role of an ONG in an Iglesia and the other
-- way round, as the commands of the Administrador already do.
-- =============================================================================

SET lock_timeout = '5s';
SET statement_timeout = '30s';

-- The lists of the app: EKKLESIA_ROLE_OPTIONS and ONG_ROLE_OPTIONS.
-- 'administrador' manages both types, and super_admin belongs to the platform.
-- Without an organization there is no type to match.
CREATE FUNCTION public.es_rol_de_organizacion(p_rol public.user_role, p_ong_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT p_ong_id IS NULL
    OR p_rol IN ('super_admin', 'administrador')
    OR CASE
      WHEN public.es_iglesia(p_ong_id) THEN public.es_rol_de_iglesia(p_rol)
      ELSE p_rol IN ('director', 'coordinador', 'auditor', 'auxiliar_campo', 'donante')
    END;
$$;

COMMENT ON FUNCTION public.es_rol_de_organizacion(public.user_role, UUID) IS
  'True for the roles the platform may give in that organization, by its type.';

-- As in 20261225020000, plus the type of organization.
CREATE OR REPLACE FUNCTION public.fijar_acceso_usuario(
  p_usuario_id UUID,
  p_roles public.user_role[],
  p_ong_id UUID DEFAULT NULL
)
RETURNS public.user_role[]
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ong_actual UUID;
  v_ong_id UUID;
  v_roles public.user_role[];
BEGIN
  IF NOT public.is_super_admin() AND auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Solo un super admin cambia los roles y la organización de un Usuario.'
      USING ERRCODE = '42501', HINT = 'roles';
  END IF;

  SELECT ong_id
  INTO v_ong_actual
  FROM public.usuarios_perfiles
  WHERE id = p_usuario_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No encontramos ese Usuario.'
      USING ERRCODE = 'P0002', HINT = 'roles';
  END IF;

  v_ong_id := COALESCE(p_ong_id, v_ong_actual);
  v_roles := ARRAY(
    SELECT DISTINCT r FROM unnest(p_roles) AS r WHERE r IS NOT NULL ORDER BY r
  );
  IF cardinality(v_roles) = 0 THEN
    RAISE EXCEPTION 'Un Usuario conserva siempre al menos un rol.'
      USING ERRCODE = '23514', HINT = 'roles';
  END IF;
  IF cardinality(v_roles) > 1 AND NOT public.es_iglesia(v_ong_id) THEN
    RAISE EXCEPTION 'En una ONG cada Usuario tiene un solo rol. Elige con cuál se queda.'
      USING ERRCODE = '23514', HINT = 'roles';
  END IF;

  -- A role already held in the same organization is kept, as in
  -- cambiar_roles_usuario().
  IF EXISTS (
    SELECT 1
    FROM unnest(v_roles) AS r
    WHERE NOT public.es_rol_de_organizacion(r, v_ong_id)
      AND NOT (
        v_ong_id IS NOT DISTINCT FROM v_ong_actual
        AND EXISTS (
          SELECT 1 FROM public.usuario_roles ur WHERE ur.usuario_id = p_usuario_id AND ur.rol = r
        )
      )
  ) THEN
    RAISE EXCEPTION 'Elige un rol que corresponda al tipo de organización.'
      USING ERRCODE = '22023', HINT = 'roles';
  END IF;

  -- First the roles, in the tenant the Usuario has now; then the move takes them.
  INSERT INTO public.usuario_roles (usuario_id, rol, ong_id)
  SELECT p_usuario_id, r, v_ong_actual
  FROM unnest(v_roles) AS r
  ON CONFLICT (usuario_id, rol) DO UPDATE SET ong_id = EXCLUDED.ong_id;

  DELETE FROM public.usuario_roles
  WHERE usuario_id = p_usuario_id
    AND NOT (rol = ANY (v_roles));

  IF v_ong_id IS DISTINCT FROM v_ong_actual THEN
    UPDATE public.usuarios_perfiles
    SET ong_id = v_ong_id
    WHERE id = p_usuario_id;
  END IF;

  RETURN v_roles;
END;
$$;

RESET lock_timeout;
RESET statement_timeout;
