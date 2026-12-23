-- =============================================================================
-- Who approves a Usuario, and how a sign-up starts
-- =============================================================================
-- - An Administrador approves and suspends the Usuarios of their organization;
--   the platform, anyone. Only the platform approves or suspends a super_admin.
-- - Nobody changes the approval of their own profile, so an organization and
--   the platform always keep at least whoever suspends.
-- - Whoever signs up waits for approval in the base organization. Another
--   organization is given by the server (invitations, «Crear usuario») or by
--   the platform, never by the metadata of the account.
-- =============================================================================

SET lock_timeout = '5s';
SET statement_timeout = '30s';

-- As in 20261225000000, plus the approval. Without an approved profile
-- upd_perfiles_aislamiento already refuses every change, also to one's own row.
CREATE OR REPLACE FUNCTION public.guard_usuarios_perfiles_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_es_super_admin BOOLEAN;
BEGIN
  -- current_user is the caller's role only because this function is SECURITY
  -- INVOKER: app requests arrive as authenticated or anon.
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;

  IF NEW.aprobado IS DISTINCT FROM OLD.aprobado AND OLD.id = auth.uid() THEN
    RAISE EXCEPTION 'Nadie aprueba ni suspende su propio acceso.'
      USING ERRCODE = '42501';
  END IF;

  IF public.is_super_admin() THEN
    RETURN NEW;
  END IF;

  IF NEW.ong_id IS DISTINCT FROM OLD.ong_id THEN
    RAISE EXCEPTION 'Solo un super admin puede cambiar la organización de un Usuario.'
      USING ERRCODE = '42501';
  END IF;

  v_es_super_admin := EXISTS (
    SELECT 1
    FROM public.usuario_roles ur
    WHERE ur.usuario_id = OLD.id AND ur.rol = 'super_admin'::public.user_role
  );

  IF NEW.rol IS DISTINCT FROM OLD.rol
    AND (NEW.rol = 'super_admin'::public.user_role OR v_es_super_admin)
  THEN
    RAISE EXCEPTION 'Solo un super admin puede otorgar o quitar el rol de super admin.'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.aprobado IS DISTINCT FROM OLD.aprobado
    AND (
      v_es_super_admin
      OR NOT public.has_any_role(ARRAY['administrador', 'admin_iglesia'])
    )
  THEN
    RAISE EXCEPTION 'Solo un Administrador aprueba o suspende a un Usuario de su organización.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_usuarios_perfiles_update ON public.usuarios_perfiles;
CREATE TRIGGER trg_guard_usuarios_perfiles_update
  BEFORE UPDATE OF ong_id, rol, aprobado ON public.usuarios_perfiles
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_usuarios_perfiles_update();

-- As in 20261225010000, but only the name comes from the metadata.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  -- NULL where the base organization does not exist.
  v_ong_id UUID := (
    SELECT o.id FROM public.ongs o WHERE o.id = '11111111-1111-1111-1111-111111111111'::uuid
  );
BEGIN
  INSERT INTO public.usuarios_perfiles (id, email, nombre_completo, aprobado, ong_id)
  VALUES (
    NEW.id,
    COALESCE(NEW.email, ''),
    COALESCE(NULLIF(BTRIM(NEW.raw_user_meta_data->>'nombre_completo'), ''), 'Nuevo Usuario'),
    FALSE,
    v_ong_id
  )
  ON CONFLICT (id) DO NOTHING;

  IF FOUND THEN
    INSERT INTO public.usuario_roles (usuario_id, rol, ong_id)
    VALUES (NEW.id, 'coordinador'::public.user_role, v_ong_id)
    ON CONFLICT (usuario_id, rol) DO NOTHING;
  END IF;

  RETURN NEW;
END;
$$;

RESET lock_timeout;
RESET statement_timeout;
