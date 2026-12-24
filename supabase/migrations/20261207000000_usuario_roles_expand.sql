-- =============================================================================
-- Varios Roles de sistema por Usuario — expand (ADR 0005, ticket #85)
--
-- Adds the role table beside the single role in usuarios_perfiles.rol. While the
-- single role exists, a trigger keeps the table as an exact mirror of it, so
-- nothing changes for users. Later tickets move every reader to has_role /
-- has_any_role and finally drop the single role (contract).
-- =============================================================================

SET lock_timeout = '5s';
SET statement_timeout = '30s';

CREATE TABLE IF NOT EXISTS public.usuario_roles (
  usuario_id UUID NOT NULL REFERENCES public.usuarios_perfiles(id) ON DELETE CASCADE,
  rol public.user_role NOT NULL,
  ong_id UUID REFERENCES public.ongs(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc'::text, NOW()),
  PRIMARY KEY (usuario_id, rol)
);

CREATE INDEX IF NOT EXISTS idx_usuario_roles_ong ON public.usuario_roles (ong_id);

-- Read-only for clients: during expand only the sync trigger writes roles.
ALTER TABLE public.usuario_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.usuario_roles FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.usuario_roles FROM anon, authenticated;
GRANT SELECT ON public.usuario_roles TO authenticated;

-- Mirror of the single role: exactly one row per Usuario, equal to rol and in
-- the Usuario's current tenant.
CREATE OR REPLACE FUNCTION public.sync_usuario_roles_from_perfil()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  DELETE FROM public.usuario_roles
  WHERE usuario_id = NEW.id
    AND rol <> NEW.rol;

  INSERT INTO public.usuario_roles (usuario_id, rol, ong_id)
  VALUES (NEW.id, NEW.rol, NEW.ong_id)
  ON CONFLICT (usuario_id, rol) DO UPDATE SET ong_id = EXCLUDED.ong_id;

  RETURN NEW;
END;
$$;

-- True when the authenticated Usuario holds at least one of the roles in their
-- current tenant. Role rows in any other tenant never count. An unknown role
-- name raises instead of silently returning false.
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
      AND ur.ong_id IS NOT DISTINCT FROM up.ong_id
      AND ur.rol = ANY (p_roles::public.user_role[])
  );
$$;

CREATE OR REPLACE FUNCTION public.has_role(p_rol TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.has_any_role(ARRAY[p_rol]);
$$;

-- has_role / has_any_role replace get_user_role() inside RLS policies, so they
-- keep its EXECUTE grant to PUBLIC: policies evaluated for anon (public
-- contribution forms) must be able to call them. Without auth.uid() they are
-- always false.

-- Each Usuario reads their own roles; the Administrador reads those of their
-- Iglesia u ONG. The tenant is always ANDed, never ORed with a role check. The
-- tenant comparison is NULL-safe so a super_admin without tenant still reads
-- their own row; the Administrador branch requires a real tenant.
DROP POLICY IF EXISTS "sel_usuario_roles_aislamiento" ON public.usuario_roles;
CREATE POLICY "sel_usuario_roles_aislamiento"
  ON public.usuario_roles
  FOR SELECT
  TO authenticated
  USING (
    ong_id IS NOT DISTINCT FROM public.get_user_ong_id()
    AND (
      usuario_id = auth.uid()
      OR (
        ong_id IS NOT NULL
        AND public.has_any_role(ARRAY['administrador', 'admin_iglesia'])
      )
    )
  );

DROP TRIGGER IF EXISTS trg_sync_usuario_roles ON public.usuarios_perfiles;
CREATE TRIGGER trg_sync_usuario_roles
  AFTER INSERT OR UPDATE OF rol, ong_id ON public.usuarios_perfiles
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_usuario_roles_from_perfil();

-- Copy the current single role of every existing Usuario (idempotent).
INSERT INTO public.usuario_roles (usuario_id, rol, ong_id)
SELECT up.id, up.rol, up.ong_id
FROM public.usuarios_perfiles up
ON CONFLICT (usuario_id, rol) DO UPDATE SET ong_id = EXCLUDED.ong_id;

RESET lock_timeout;
RESET statement_timeout;
