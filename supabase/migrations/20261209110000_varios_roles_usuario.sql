-- =============================================================================
-- Varios Roles de sistema por Usuario — el Administrador los escribe (#88)
--
-- usuario_roles becomes the source of truth for an Iglesia (ADR 0005):
-- - The Administrador of an Iglesia adds and removes Roles de sistema of its
--   Usuarios with cambiar_roles_usuario(). RLS lets nobody else write the
--   table, and only the roles of an Iglesia.
-- - A Usuario always keeps at least one role. While the single role
--   usuarios_perfiles.rol exists, it stays one of them.
-- - An ONG keeps exactly one role per Usuario: the table stays a mirror of
--   usuarios_perfiles.rol there.
-- =============================================================================

SET lock_timeout = '5s';
SET statement_timeout = '30s';

-- The Roles de sistema an Iglesia gives. The legacy 'administrador' may be
-- kept or removed where it is already held, never given.
CREATE OR REPLACE FUNCTION public.es_rol_de_iglesia(p_rol public.user_role)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT p_rol IN (
    'admin_iglesia', 'tesorero', 'pastor', 'lider_ministerio', 'auditor_iglesia', 'secretario'
  );
$$;

COMMENT ON FUNCTION public.es_rol_de_iglesia(public.user_role) IS
  'True for the Roles de sistema an Administrador gives in an Iglesia.';

-- -----------------------------------------------------------------------------
-- The single role follows the role table instead of erasing it
-- -----------------------------------------------------------------------------
-- In an Iglesia, writing usuarios_perfiles.rol no longer wipes the other roles:
-- - a role the Usuario already holds becomes the single role and nothing is
--   removed (switching the main role among one's own roles);
-- - a role the Usuario does not hold replaces the old single role, which is
--   what every single-role writer (approval, invitations, the platform panel)
--   means by it.
-- A new profile, a move to another tenant and every ONG keep the exact mirror.
CREATE OR REPLACE FUNCTION public.sync_usuario_roles_from_perfil()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ya_lo_tenia BOOLEAN;
BEGIN
  SELECT EXISTS (
    SELECT 1
    FROM public.usuario_roles
    WHERE usuario_id = NEW.id
      AND rol = NEW.rol
      AND ong_id IS NOT DISTINCT FROM NEW.ong_id
  )
  INTO v_ya_lo_tenia;

  INSERT INTO public.usuario_roles (usuario_id, rol, ong_id)
  VALUES (NEW.id, NEW.rol, NEW.ong_id)
  ON CONFLICT (usuario_id, rol) DO UPDATE SET ong_id = EXCLUDED.ong_id;

  IF TG_OP = 'INSERT'
    OR NEW.ong_id IS DISTINCT FROM OLD.ong_id
    OR NOT EXISTS (
      SELECT 1 FROM public.ongs o WHERE o.id = NEW.ong_id AND o.tipo_organizacion = 'ekklesia'
    )
  THEN
    DELETE FROM public.usuario_roles
    WHERE usuario_id = NEW.id
      AND rol <> NEW.rol;
  ELSIF OLD.rol IS DISTINCT FROM NEW.rol AND NOT v_ya_lo_tenia THEN
    DELETE FROM public.usuario_roles
    WHERE usuario_id = NEW.id
      AND rol = OLD.rol;
  END IF;

  RETURN NEW;
END;
$$;

-- -----------------------------------------------------------------------------
-- At least one role, and the single role among them
-- -----------------------------------------------------------------------------
-- Checked when the transaction ends, so a change of roles can remove and add
-- in any order. When the profile itself is gone there is nothing to keep.
CREATE OR REPLACE FUNCTION public.usuario_roles_conservan_rol_unico()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.usuarios_perfiles p
    WHERE p.id = OLD.usuario_id
      AND NOT EXISTS (
        SELECT 1 FROM public.usuario_roles r WHERE r.usuario_id = p.id AND r.rol = p.rol
      )
  ) THEN
    RAISE EXCEPTION 'Un Usuario conserva siempre al menos un rol, y entre ellos su rol principal.'
      USING ERRCODE = '23514', HINT = 'roles';
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_usuario_roles_conservan_rol_unico ON public.usuario_roles;
CREATE CONSTRAINT TRIGGER trg_usuario_roles_conservan_rol_unico
  AFTER DELETE ON public.usuario_roles
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  EXECUTE FUNCTION public.usuario_roles_conservan_rol_unico();

-- -----------------------------------------------------------------------------
-- RLS: only the Administrador of an Iglesia writes its roles
-- -----------------------------------------------------------------------------
-- The tenant is always ANDed with the role check (ADR 0005). Rows of an ONG are
-- never writable here: there the single role is the only way to change it.
GRANT INSERT, DELETE ON public.usuario_roles TO authenticated;

DROP POLICY IF EXISTS "ins_usuario_roles_administrador" ON public.usuario_roles;
CREATE POLICY "ins_usuario_roles_administrador"
  ON public.usuario_roles
  FOR INSERT
  TO authenticated
  WITH CHECK (
    usuario_roles.ong_id = public.get_user_ong_id()
    AND public.has_any_role(ARRAY['administrador', 'admin_iglesia'])
    AND public.es_rol_de_iglesia(usuario_roles.rol)
    AND EXISTS (
      SELECT 1
      FROM public.ongs o
      WHERE o.id = usuario_roles.ong_id
        AND o.tipo_organizacion = 'ekklesia'
    )
    AND EXISTS (
      SELECT 1
      FROM public.usuarios_perfiles p
      WHERE p.id = usuario_roles.usuario_id
        AND p.ong_id = usuario_roles.ong_id
    )
  );

DROP POLICY IF EXISTS "del_usuario_roles_administrador" ON public.usuario_roles;
CREATE POLICY "del_usuario_roles_administrador"
  ON public.usuario_roles
  FOR DELETE
  TO authenticated
  USING (
    usuario_roles.ong_id = public.get_user_ong_id()
    AND public.has_any_role(ARRAY['administrador', 'admin_iglesia'])
    AND (
      public.es_rol_de_iglesia(usuario_roles.rol)
      OR usuario_roles.rol = 'administrador'::public.user_role
    )
    AND EXISTS (
      SELECT 1
      FROM public.ongs o
      WHERE o.id = usuario_roles.ong_id
        AND o.tipo_organizacion = 'ekklesia'
    )
  );

-- -----------------------------------------------------------------------------
-- cambiar_roles_usuario: the whole set at once
-- -----------------------------------------------------------------------------
-- Leaves the Usuario with exactly these roles. SECURITY INVOKER: RLS on
-- usuario_roles and usuarios_perfiles decides every write; the checks here only
-- give a clear message first. Returns the roles the Usuario ends up with.
CREATE OR REPLACE FUNCTION public.cambiar_roles_usuario(
  p_usuario_id UUID,
  p_roles public.user_role[]
)
RETURNS public.user_role[]
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_perfil public.usuarios_perfiles;
  v_roles public.user_role[];
  v_resultado public.user_role[];
  v_filas INTEGER;
BEGIN
  IF NOT public.has_any_role(ARRAY['administrador', 'admin_iglesia']) THEN
    RAISE EXCEPTION 'Solo el Administrador de la Iglesia cambia los roles de un Usuario.'
      USING ERRCODE = '42501', HINT = 'roles';
  END IF;

  SELECT *
  INTO v_perfil
  FROM public.usuarios_perfiles
  WHERE id = p_usuario_id
    AND ong_id = public.get_user_ong_id()
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No encontramos ese Usuario en tu Iglesia.'
      USING ERRCODE = 'P0002', HINT = 'roles';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.ongs o WHERE o.id = v_perfil.ong_id AND o.tipo_organizacion = 'ekklesia'
  ) THEN
    RAISE EXCEPTION 'En una ONG cada Usuario tiene un solo rol.'
      USING ERRCODE = '23514', HINT = 'roles';
  END IF;

  -- Distinct, in the order of the enum: the first one becomes the single role
  -- when the current one goes.
  v_roles := ARRAY(
    SELECT DISTINCT r FROM unnest(p_roles) AS r WHERE r IS NOT NULL ORDER BY r
  );
  IF cardinality(v_roles) = 0 THEN
    RAISE EXCEPTION 'Un Usuario conserva siempre al menos un rol.'
      USING ERRCODE = '23514', HINT = 'roles';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM unnest(v_roles) AS r
    WHERE NOT public.es_rol_de_iglesia(r)
      AND NOT EXISTS (
        SELECT 1 FROM public.usuario_roles ur WHERE ur.usuario_id = p_usuario_id AND ur.rol = r
      )
  ) THEN
    RAISE EXCEPTION 'Elige solo roles de la Iglesia.'
      USING ERRCODE = '22023', HINT = 'roles';
  END IF;

  -- Add first, then move the single role, then remove: the Usuario never
  -- stands without the roles they keep.
  INSERT INTO public.usuario_roles (usuario_id, rol, ong_id)
  SELECT p_usuario_id, r, v_perfil.ong_id
  FROM unnest(v_roles) AS r
  WHERE NOT EXISTS (
    SELECT 1 FROM public.usuario_roles ur WHERE ur.usuario_id = p_usuario_id AND ur.rol = r
  );

  IF NOT (v_perfil.rol = ANY (v_roles)) THEN
    UPDATE public.usuarios_perfiles
    SET rol = v_roles[1]
    WHERE id = p_usuario_id;
    GET DIAGNOSTICS v_filas = ROW_COUNT;
    IF v_filas = 0 THEN
      RAISE EXCEPTION 'Solo el Administrador de la Iglesia cambia los roles de un Usuario.'
        USING ERRCODE = '42501', HINT = 'roles';
    END IF;
  END IF;

  DELETE FROM public.usuario_roles
  WHERE usuario_id = p_usuario_id
    AND NOT (rol = ANY (v_roles));

  v_resultado := ARRAY(
    SELECT ur.rol FROM public.usuario_roles ur WHERE ur.usuario_id = p_usuario_id ORDER BY ur.rol
  );
  IF v_resultado IS DISTINCT FROM v_roles THEN
    RAISE EXCEPTION 'Solo el Administrador de la Iglesia cambia los roles de un Usuario.'
      USING ERRCODE = '42501', HINT = 'roles';
  END IF;
  RETURN v_resultado;
END;
$$;

REVOKE ALL ON FUNCTION public.cambiar_roles_usuario(UUID, public.user_role[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cambiar_roles_usuario(UUID, public.user_role[]) TO authenticated;

COMMENT ON FUNCTION public.cambiar_roles_usuario(UUID, public.user_role[]) IS
  'The Administrador of an Iglesia leaves a Usuario with exactly these Roles de sistema (#88).';

RESET lock_timeout;
RESET statement_timeout;
