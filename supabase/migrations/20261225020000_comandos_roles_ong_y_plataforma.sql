-- =============================================================================
-- Retirar el rol único (#89, ADR 0005), 3 of 3: the missing writers
--
-- An ONG and the platform changed roles by writing usuarios_perfiles.rol. Now:
-- - cambiar_rol_usuario_ong: the Administrador of an ONG leaves one of its
--   Usuarios with exactly one role.
-- - fijar_acceso_usuario: the platform (super_admin, and the edge functions with
--   the service role) sets the roles of a Usuario, and their tenant, at once.
--
-- Both are SECURITY DEFINER with their own checks: usuario_roles gets no new
-- write policy, so an ONG's rows still cannot be written any other way.
-- =============================================================================

SET lock_timeout = '5s';
SET statement_timeout = '30s';

CREATE OR REPLACE FUNCTION public.cambiar_rol_usuario_ong(
  p_usuario_id UUID,
  p_rol public.user_role
)
RETURNS public.user_role[]
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ong_id UUID;
BEGIN
  IF NOT public.has_any_role(ARRAY['administrador', 'admin_iglesia']) THEN
    RAISE EXCEPTION 'Solo el Administrador de la ONG cambia el rol de un Usuario.'
      USING ERRCODE = '42501', HINT = 'roles';
  END IF;

  SELECT ong_id
  INTO v_ong_id
  FROM public.usuarios_perfiles
  WHERE id = p_usuario_id
    AND ong_id = public.get_user_ong_id()
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No encontramos ese Usuario en tu organización.'
      USING ERRCODE = 'P0002', HINT = 'roles';
  END IF;

  IF public.es_iglesia(v_ong_id) THEN
    RAISE EXCEPTION 'En una Iglesia los roles se cambian con «Cambiar roles».'
      USING ERRCODE = '23514', HINT = 'roles';
  END IF;

  -- The same list as ONG_ROLE_OPTIONS in the app.
  IF p_rol IS NULL OR p_rol NOT IN (
    'administrador', 'director', 'coordinador', 'auditor', 'auxiliar_campo', 'donante'
  ) THEN
    RAISE EXCEPTION 'Elige un rol de la ONG.'
      USING ERRCODE = '22023', HINT = 'roles';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.usuario_roles ur
    WHERE ur.usuario_id = p_usuario_id AND ur.rol = 'super_admin'::public.user_role
  ) THEN
    RAISE EXCEPTION 'Solo un super admin puede otorgar o quitar el rol de super admin.'
      USING ERRCODE = '42501', HINT = 'roles';
  END IF;

  INSERT INTO public.usuario_roles (usuario_id, rol, ong_id)
  VALUES (p_usuario_id, p_rol, v_ong_id)
  ON CONFLICT (usuario_id, rol) DO UPDATE SET ong_id = EXCLUDED.ong_id;

  DELETE FROM public.usuario_roles
  WHERE usuario_id = p_usuario_id
    AND rol <> p_rol;

  RETURN ARRAY[p_rol];
END;
$$;

REVOKE ALL ON FUNCTION public.cambiar_rol_usuario_ong(UUID, public.user_role) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cambiar_rol_usuario_ong(UUID, public.user_role) TO authenticated;

COMMENT ON FUNCTION public.cambiar_rol_usuario_ong(UUID, public.user_role) IS
  'The Administrador of an ONG leaves one of its Usuarios with exactly this role (#89).';

-- p_ong_id NULL leaves the Usuario in their current tenant.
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

REVOKE ALL ON FUNCTION public.fijar_acceso_usuario(UUID, public.user_role[], UUID)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fijar_acceso_usuario(UUID, public.user_role[], UUID)
  TO authenticated, service_role;

COMMENT ON FUNCTION public.fijar_acceso_usuario(UUID, public.user_role[], UUID) IS
  'The platform leaves a Usuario with exactly these roles, in this tenant (#89).';

RESET lock_timeout;
RESET statement_timeout;
