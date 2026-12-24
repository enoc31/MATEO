-- =============================================================================
-- Retirar el rol único (#89, ADR 0005), 2 of 3: usuario_roles is the source
--
-- - The commands and the sign-up write the role table only.
-- - A Usuario moved to another tenant keeps their roles there.
-- - While usuarios_perfiles.rol exists it follows the table: when the role it
--   names goes, it takes the first one left. Writing it still leaves the
--   Usuario with exactly that role, for the code already deployed.
-- =============================================================================

SET lock_timeout = '5s';
SET statement_timeout = '30s';

-- -----------------------------------------------------------------------------
-- Compatibility: writing the single role (dropped with the column)
-- -----------------------------------------------------------------------------
-- A write that takes nothing away:
-- - the same role written again (profile upserts write every column);
-- - the Usuario switching their own single role to a role they already hold;
-- - the column catching up with the table after its role was removed there.
CREATE OR REPLACE FUNCTION public.sync_usuario_roles_from_perfil()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.rol = OLD.rol THEN
      RETURN NEW;
    END IF;

    IF NEW.ong_id IS NOT DISTINCT FROM OLD.ong_id
      AND EXISTS (
        SELECT 1
        FROM public.usuario_roles
        WHERE usuario_id = NEW.id AND rol = NEW.rol AND ong_id IS NOT DISTINCT FROM NEW.ong_id
      )
      AND (
        NEW.id = auth.uid()
        OR NOT EXISTS (
          SELECT 1 FROM public.usuario_roles WHERE usuario_id = NEW.id AND rol = OLD.rol
        )
      )
    THEN
      RETURN NEW;
    END IF;
  END IF;

  INSERT INTO public.usuario_roles (usuario_id, rol, ong_id)
  VALUES (NEW.id, NEW.rol, NEW.ong_id)
  ON CONFLICT (usuario_id, rol) DO UPDATE SET ong_id = EXCLUDED.ong_id;

  DELETE FROM public.usuario_roles
  WHERE usuario_id = NEW.id
    AND rol <> NEW.rol;

  RETURN NEW;
END;
$$;

-- -----------------------------------------------------------------------------
-- The roles follow the Usuario to their new tenant
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.usuario_roles_mover_tenant()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.ong_id IS NOT DISTINCT FROM OLD.ong_id THEN
    RETURN NULL;
  END IF;

  UPDATE public.usuario_roles
  SET ong_id = NEW.ong_id
  WHERE usuario_id = NEW.id
    AND ong_id IS NOT DISTINCT FROM OLD.ong_id;

  -- A role left in any other tenant would come back to life on a later move.
  DELETE FROM public.usuario_roles
  WHERE usuario_id = NEW.id
    AND ong_id IS DISTINCT FROM NEW.ong_id;

  IF NOT public.es_iglesia(NEW.ong_id)
    AND (SELECT COUNT(*) FROM public.usuario_roles WHERE usuario_id = NEW.id) > 1
  THEN
    RAISE EXCEPTION 'En una ONG cada Usuario tiene un solo rol. Elige con cuál se queda.'
      USING ERRCODE = '23514', HINT = 'roles';
  END IF;

  RETURN NULL;
END;
$$;

-- Its name sorts after trg_sync_usuario_roles: a single role written together
-- with the tenant is applied first.
DROP TRIGGER IF EXISTS trg_usuario_roles_mover_tenant ON public.usuarios_perfiles;
CREATE TRIGGER trg_usuario_roles_mover_tenant
  AFTER UPDATE OF ong_id ON public.usuarios_perfiles
  FOR EACH ROW
  EXECUTE FUNCTION public.usuario_roles_mover_tenant();

-- -----------------------------------------------------------------------------
-- At least one role
-- -----------------------------------------------------------------------------
-- The trigger that calls it (trg_usuario_roles_conservan_rol_unico) runs when
-- the transaction ends, so a change of roles can remove and add in any order.
CREATE OR REPLACE FUNCTION public.usuario_roles_conservan_rol_unico()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_rol public.user_role;
BEGIN
  -- One change at a time per Usuario: two deletes at once, each seeing the role
  -- the other one removes, would leave them without any.
  PERFORM 1 FROM public.usuarios_perfiles WHERE id = OLD.usuario_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT ur.rol
  INTO v_rol
  FROM public.usuario_roles ur
  JOIN public.usuarios_perfiles p ON p.id = ur.usuario_id
  WHERE ur.usuario_id = OLD.usuario_id
    AND ur.ong_id IS NOT DISTINCT FROM p.ong_id
  ORDER BY ur.rol
  LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Un Usuario conserva siempre al menos un rol.'
      USING ERRCODE = '23514', HINT = 'roles';
  END IF;

  -- Compatibility: the column names a role the Usuario still holds.
  UPDATE public.usuarios_perfiles p
  SET rol = v_rol
  WHERE p.id = OLD.usuario_id
    AND NOT EXISTS (
      SELECT 1 FROM public.usuario_roles ur WHERE ur.usuario_id = p.id AND ur.rol = p.rol
    );

  RETURN NULL;
END;
$$;

-- -----------------------------------------------------------------------------
-- Sign-up: the initial role goes to the table
-- -----------------------------------------------------------------------------
-- Same behaviour as before: the metadata never decides the role, everyone
-- starts as an unapproved coordinador. Until the column is dropped its default
-- must be that same role, or the Usuario would start with two.
ALTER TABLE public.usuarios_perfiles ALTER COLUMN rol SET DEFAULT 'coordinador'::public.user_role;

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_base_ong_id UUID := '11111111-1111-1111-1111-111111111111'::uuid;
  v_target_ong_id UUID;
  v_raw_ong_id TEXT;
BEGIN
  v_raw_ong_id := NULLIF(BTRIM(NEW.raw_user_meta_data->>'ong_id'), '');

  IF v_raw_ong_id IS NOT NULL
     AND v_raw_ong_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    SELECT o.id
    INTO v_target_ong_id
    FROM public.ongs o
    WHERE o.id = v_raw_ong_id::uuid
    LIMIT 1;
  END IF;

  IF v_target_ong_id IS NULL THEN
    SELECT o.id
    INTO v_target_ong_id
    FROM public.ongs o
    WHERE o.id = v_base_ong_id
    LIMIT 1;
  END IF;

  INSERT INTO public.usuarios_perfiles (id, email, nombre_completo, aprobado, ong_id)
  VALUES (
    NEW.id,
    COALESCE(NEW.email, ''),
    COALESCE(NULLIF(BTRIM(NEW.raw_user_meta_data->>'nombre_completo'), ''), 'Nuevo Usuario'),
    FALSE,
    v_target_ong_id
  )
  ON CONFLICT (id) DO NOTHING;

  IF FOUND THEN
    INSERT INTO public.usuario_roles (usuario_id, rol, ong_id)
    VALUES (NEW.id, 'coordinador'::public.user_role, v_target_ong_id)
    ON CONFLICT (usuario_id, rol) DO NOTHING;
  END IF;

  RETURN NEW;
END;
$$;

-- -----------------------------------------------------------------------------
-- cambiar_roles_usuario: the same command, on the table only
-- -----------------------------------------------------------------------------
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
  v_ong_id UUID;
  v_roles public.user_role[];
  v_resultado public.user_role[];
BEGIN
  IF NOT public.has_any_role(ARRAY['administrador', 'admin_iglesia']) THEN
    RAISE EXCEPTION 'Solo el Administrador de la Iglesia cambia los roles de un Usuario.'
      USING ERRCODE = '42501', HINT = 'roles';
  END IF;

  SELECT ong_id
  INTO v_ong_id
  FROM public.usuarios_perfiles
  WHERE id = p_usuario_id
    AND ong_id = public.get_user_ong_id()
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No encontramos ese Usuario en tu Iglesia.'
      USING ERRCODE = 'P0002', HINT = 'roles';
  END IF;

  IF NOT public.es_iglesia(v_ong_id) THEN
    RAISE EXCEPTION 'En una ONG cada Usuario tiene un solo rol.'
      USING ERRCODE = '23514', HINT = 'roles';
  END IF;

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
  IF p_usuario_id = auth.uid() AND EXISTS (
    SELECT 1
    FROM public.usuario_roles ur
    WHERE ur.usuario_id = p_usuario_id
      AND ur.rol IN ('administrador', 'admin_iglesia')
      AND NOT (ur.rol = ANY (v_roles))
  ) THEN
    RAISE EXCEPTION 'No puedes quitarte el rol de Administrador: pídeselo a otro Administrador.'
      USING ERRCODE = '42501', HINT = 'roles';
  END IF;

  INSERT INTO public.usuario_roles (usuario_id, rol, ong_id)
  SELECT p_usuario_id, r, v_ong_id
  FROM unnest(v_roles) AS r
  WHERE NOT EXISTS (
    SELECT 1 FROM public.usuario_roles ur WHERE ur.usuario_id = p_usuario_id AND ur.rol = r
  );

  DELETE FROM public.usuario_roles
  WHERE usuario_id = p_usuario_id
    AND NOT (rol = ANY (v_roles));

  v_resultado := ARRAY(
    SELECT ur.rol FROM public.usuario_roles ur WHERE ur.usuario_id = p_usuario_id ORDER BY ur.rol
  );
  IF v_resultado IS DISTINCT FROM v_roles THEN
    RAISE EXCEPTION 'Ese Usuario tiene un rol que no es de la Iglesia y no se puede quitar aquí.'
      USING ERRCODE = '42501', HINT = 'roles';
  END IF;
  RETURN v_resultado;
END;
$$;

RESET lock_timeout;
RESET statement_timeout;
