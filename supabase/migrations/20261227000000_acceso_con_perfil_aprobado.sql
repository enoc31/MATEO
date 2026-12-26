-- =============================================================================
-- Access requires an approved profile
-- =============================================================================
-- The functions every policy and command relies on answer only for a Usuario
-- whose profile is approved. Without approval there is no organization and no
-- role, whatever the roles stored for them.
--
-- Everyone still reads their own profile (sel_perfiles_aislamiento compares it
-- with auth.uid()), so the app can tell them that approval is pending.
--
-- service_role and migrations do not go through these functions.
-- =============================================================================

SET lock_timeout = '5s';
SET statement_timeout = '30s';

CREATE OR REPLACE FUNCTION public.get_user_ong_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT ong_id
  FROM public.usuarios_perfiles
  WHERE id = auth.uid()
    AND aprobado
  LIMIT 1;
$$;

-- has_role() and is_super_admin() ask this one.
CREATE OR REPLACE FUNCTION public.has_any_role(p_roles TEXT[])
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.usuario_roles ur
    JOIN public.usuarios_perfiles up ON up.id = ur.usuario_id
    WHERE ur.usuario_id = auth.uid()
      AND up.aprobado
      AND ur.ong_id IS NOT DISTINCT FROM up.ong_id
      AND ur.rol = ANY (p_roles::public.user_role[])
  );
$$;

-- Nothing in the base calls it any more (#89), but until it is dropped it
-- follows the same rule. Empty, not NULL: «NULL NOT IN (...)» is not true, and
-- an IF would go on.
-- squawk-ignore ban-drop-function
DROP FUNCTION IF EXISTS public.get_user_role();
CREATE OR REPLACE FUNCTION public.get_user_role()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    (SELECT rol::text FROM public.usuarios_perfiles WHERE id = auth.uid() AND aprobado),
    ''
  );
$$;

-- -----------------------------------------------------------------------------
-- Who runs these two commands
-- -----------------------------------------------------------------------------
-- Only the trigger that creates an organization runs seed_new_ong().
REVOKE ALL ON FUNCTION public.seed_new_ong(UUID) FROM PUBLIC, anon, authenticated;

-- The body stays as it is, under a name clients cannot call. The command asks
-- for the roles of the screen «Catálogo».
-- The command keeps its name and signature, created again just below.
-- squawk-ignore renaming-object
ALTER FUNCTION public.restore_default_undg_catalog() RENAME TO _restaurar_catalogo_undg;
REVOKE ALL ON FUNCTION public._restaurar_catalogo_undg() FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.restore_default_undg_catalog()
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Without a session it is the server or a migration: anon may not execute it.
  IF auth.uid() IS NOT NULL
    AND NOT public.has_any_role(ARRAY['administrador', 'admin_iglesia', 'director'])
  THEN
    RAISE EXCEPTION 'Solo el Administrador o el Director restauran el catálogo.'
      USING ERRCODE = '42501';
  END IF;
  PERFORM public._restaurar_catalogo_undg();
END;
$$;

REVOKE ALL ON FUNCTION public.restore_default_undg_catalog() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.restore_default_undg_catalog() TO authenticated, service_role;

RESET lock_timeout;
RESET statement_timeout;
