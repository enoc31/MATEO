-- =============================================================================
-- Retirar el rol único (#89, ADR 0005), 1 of 3: the base reads usuario_roles
--
-- The last readers of usuarios_perfiles.rol move to the role table: the
-- platform administrator check and the guard over profile edits. The column,
-- its compatibility triggers and get_user_role() stay until nothing deployed
-- uses them; a later migration drops them.
-- =============================================================================

SET lock_timeout = '5s';
SET statement_timeout = '30s';

-- Nobody loses access when the table becomes the source: a Usuario without any
-- role in their current tenant gets there the one their profile has.
INSERT INTO public.usuario_roles (usuario_id, rol, ong_id)
SELECT p.id, p.rol, p.ong_id
FROM public.usuarios_perfiles p
WHERE NOT EXISTS (
  SELECT 1
  FROM public.usuario_roles ur
  WHERE ur.usuario_id = p.id AND ur.ong_id IS NOT DISTINCT FROM p.ong_id
)
ON CONFLICT (usuario_id, rol) DO UPDATE SET ong_id = EXCLUDED.ong_id;

CREATE OR REPLACE FUNCTION public.is_super_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.has_role('super_admin');
$$;

-- The platform panel lists the Usuarios of every tenant with their roles.
ALTER POLICY "sel_usuario_roles_aislamiento" ON public.usuario_roles
  USING (
    public.is_super_admin()
    OR (
      ong_id IS NOT DISTINCT FROM public.get_user_ong_id()
      AND (
        usuario_id = auth.uid()
        OR (
          ong_id IS NOT NULL
          AND public.has_any_role(ARRAY['administrador', 'admin_iglesia'])
        )
      )
    )
  );

-- The edge functions read the table with the service role.
GRANT SELECT ON public.usuario_roles TO service_role;

-- While the single role can still be written, writing it replaces the roles of
-- the Usuario. So the guard looks at every role they hold, not only at the
-- single one.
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

  IF NEW.rol IS DISTINCT FROM OLD.rol
    AND (
      NEW.rol = 'super_admin'::public.user_role
      OR EXISTS (
        SELECT 1
        FROM public.usuario_roles ur
        WHERE ur.usuario_id = OLD.id AND ur.rol = 'super_admin'::public.user_role
      )
    )
  THEN
    RAISE EXCEPTION 'Solo un super admin puede otorgar o quitar el rol de super admin.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

RESET lock_timeout;
RESET statement_timeout;
