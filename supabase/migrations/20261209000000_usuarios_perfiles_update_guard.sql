-- =============================================================================
-- Profile edits from the app stay inside the Usuario's tenant
-- =============================================================================
-- upd_perfiles_aislamiento decides which rows a Usuario may edit, but not
-- which values they may write. A profile edit made from the app must not:
-- - move a profile to another Iglesia or ONG (ong_id), or
-- - grant or remove the platform super admin role.
--
-- Only the super admin does that from the app (SaaS panel). Trusted server code
-- is not affected: the service role and SECURITY DEFINER functions run as
-- other database roles, so the guard lets them through.
--
-- This is a trigger rather than a change to the policy, so it holds whatever
-- later migrations do to the policy's expressions (see ADR 0005, #86).
-- =============================================================================

SET lock_timeout = '5s';
SET statement_timeout = '30s';

CREATE OR REPLACE FUNCTION public.guard_usuarios_perfiles_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  -- current_user is the caller's role only because this function is SECURITY
  -- INVOKER: app requests arrive as authenticated or anon.
  IF current_user NOT IN ('authenticated', 'anon') OR public.is_super_admin() THEN
    RETURN NEW;
  END IF;

  IF NEW.ong_id IS DISTINCT FROM OLD.ong_id THEN
    RAISE EXCEPTION 'Solo un super admin puede cambiar la organización de un Usuario.'
      USING ERRCODE = '42501';
  END IF;

  IF (NEW.rol = 'super_admin'::public.user_role) IS DISTINCT FROM (OLD.rol = 'super_admin'::public.user_role) THEN
    RAISE EXCEPTION 'Solo un super admin puede otorgar o quitar el rol de super admin.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_usuarios_perfiles_update ON public.usuarios_perfiles;
CREATE TRIGGER trg_guard_usuarios_perfiles_update
  BEFORE UPDATE OF ong_id, rol ON public.usuarios_perfiles
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_usuarios_perfiles_update();

RESET lock_timeout;
RESET statement_timeout;
