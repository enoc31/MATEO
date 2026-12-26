-- =============================================================================
-- Retirar el rol único (#89, ADR 0005): usuario_roles is the only source
--
-- Drops usuarios_perfiles.rol, the triggers that kept it in step with
-- usuario_roles, and get_user_role().
--
-- BEFORE applying it: publish by hand the edge functions create-user,
-- accept-invitation, delete-user, notify-invitation and notify-registration.
-- Their versions from before usuario_roles read or write the column.
--
-- It changes no role. If an approved profile would lose its role, or anything
-- unexpected still uses the column, it stops and nothing changes.
-- =============================================================================

SET lock_timeout = '5s';
SET statement_timeout = '30s';

-- -----------------------------------------------------------------------------
-- Nobody loses a role
-- -----------------------------------------------------------------------------
-- The locks last until the migration ends, so no role changes after the check.
DO $$
DECLARE
  v_perfiles BIGINT;
BEGIN
  LOCK TABLE public.usuarios_perfiles IN ACCESS EXCLUSIVE MODE;
  LOCK TABLE public.usuario_roles IN SHARE ROW EXCLUSIVE MODE;

  SELECT COUNT(*)
  INTO v_perfiles
  FROM public.usuarios_perfiles p
  WHERE p.aprobado
    AND NOT EXISTS (
      SELECT 1
      FROM public.usuario_roles ur
      WHERE ur.usuario_id = p.id
        AND ur.rol = p.rol
        AND ur.ong_id IS NOT DISTINCT FROM p.ong_id
    );
  IF v_perfiles > 0 THEN
    RAISE EXCEPTION 'No se retira el rol único: % perfil(es) aprobado(s) perderían su rol, porque no está en usuario_roles para su organización.', v_perfiles
      USING HINT = 'Revisa cada caso y asigna el rol que corresponda antes de repetir la migración.';
  END IF;
END;
$$;

-- -----------------------------------------------------------------------------
-- What still names the column
-- -----------------------------------------------------------------------------
-- A Usuario edits their own profile while they are approved and hold a role:
-- has_any_role() answers false without approval, as it did for the single role.
ALTER POLICY "upd_perfiles_aislamiento" ON public.usuarios_perfiles
  WITH CHECK (
    public.is_super_admin()
    OR (
      ong_id = public.get_user_ong_id()
      AND public.has_any_role(ARRAY['administrador', 'admin_iglesia'])
    )
    OR (
      auth.uid() = id
      AND public.has_any_role(enum_range(NULL::public.user_role)::text[])
    )
  );

-- As in 20261227010000, without the single role. Who gives or takes away
-- super_admin is decided where usuario_roles is written.
CREATE OR REPLACE FUNCTION public.guard_usuarios_perfiles_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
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

  IF NEW.aprobado IS DISTINCT FROM OLD.aprobado
    AND (
      NOT public.has_any_role(ARRAY['administrador', 'admin_iglesia'])
      OR EXISTS (
        SELECT 1
        FROM public.usuario_roles ur
        WHERE ur.usuario_id = OLD.id AND ur.rol = 'super_admin'::public.user_role
      )
    )
  THEN
    RAISE EXCEPTION 'Solo un Administrador aprueba o suspende a un Usuario de su organización.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER trg_guard_usuarios_perfiles_update ON public.usuarios_perfiles;
CREATE TRIGGER trg_guard_usuarios_perfiles_update
  BEFORE UPDATE OF ong_id, aprobado ON public.usuarios_perfiles
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_usuarios_perfiles_update();

-- The column no longer writes the table...
DROP TRIGGER trg_sync_usuario_roles ON public.usuarios_perfiles;
-- squawk-ignore ban-drop-function
DROP FUNCTION public.sync_usuario_roles_from_perfil();

-- ...nor the table the column. A Usuario still keeps at least one role.
CREATE FUNCTION public.usuario_roles_conservan_uno()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- One change at a time per Usuario: two deletes at once, each seeing the role
  -- the other one removes, would leave them without any.
  PERFORM 1 FROM public.usuarios_perfiles WHERE id = OLD.usuario_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.usuario_roles ur
    JOIN public.usuarios_perfiles p ON p.id = ur.usuario_id
    WHERE ur.usuario_id = OLD.usuario_id
      AND ur.ong_id IS NOT DISTINCT FROM p.ong_id
  ) THEN
    RAISE EXCEPTION 'Un Usuario conserva siempre al menos un rol.'
      USING ERRCODE = '23514', HINT = 'roles';
  END IF;

  RETURN NULL;
END;
$$;

DROP TRIGGER trg_usuario_roles_conservan_rol_unico ON public.usuario_roles;
-- squawk-ignore ban-drop-function
DROP FUNCTION public.usuario_roles_conservan_rol_unico();
CREATE CONSTRAINT TRIGGER trg_usuario_roles_conservan_uno
  AFTER DELETE ON public.usuario_roles
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  EXECUTE FUNCTION public.usuario_roles_conservan_uno();

-- -----------------------------------------------------------------------------
-- Nothing unexpected uses what is dropped
-- -----------------------------------------------------------------------------
-- DROP COLUMN takes indexes and constraints with it without a word, and
-- PostgreSQL does not know what the body of a function reads: a trigger with
-- NEW.rol would only fail on the next edit of a profile. So look for both, and
-- accept no trigger on these tables but the known ones, whatever it reads.
--
-- What it cannot see: SQL that a function builds as text, and a whole row
-- passed on under the name of its table, as in to_jsonb(p).
DO $$
DECLARE
  v_objetos TEXT;
BEGIN
  WITH columna AS (
    SELECT attrelid, attnum
    FROM pg_attribute
    WHERE attrelid = 'public.usuarios_perfiles'::regclass AND attname = 'rol'
  ),
  dependientes AS (
    SELECT pg_describe_object(d.classid, d.objid, d.objsubid) AS objeto
    FROM pg_depend d
    LEFT JOIN columna c ON d.refobjid = c.attrelid AND d.refobjsubid = c.attnum
    WHERE (
        (d.refclassid = 'pg_class'::regclass AND c.attnum IS NOT NULL)
        OR (
          d.refclassid = 'pg_proc'::regclass
          AND d.refobjid = 'public.get_user_role()'::regprocedure
        )
      )
      -- The default and NOT NULL are part of the column.
      AND d.classid <> 'pg_attrdef'::regclass
      AND NOT EXISTS (
        SELECT 1 FROM pg_constraint k
        WHERE d.classid = 'pg_constraint'::regclass AND k.oid = d.objid AND k.contype = 'n'
      )
  ),
  disparadores AS (
    SELECT pg_describe_object('pg_trigger'::regclass, t.oid, 0) AS objeto
    FROM pg_trigger t
    JOIN pg_class c ON c.oid = t.tgrelid
    JOIN pg_proc p ON p.oid = t.tgfoid
    WHERE t.tgrelid IN ('public.usuarios_perfiles'::regclass, 'public.usuario_roles'::regclass)
      AND NOT t.tgisinternal
      AND (c.relname::text, t.tgname::text, p.pronamespace::regnamespace || '.' || p.proname) NOT IN (
        ('usuarios_perfiles', 'trg_guard_usuarios_perfiles_update', 'public.guard_usuarios_perfiles_update'),
        ('usuarios_perfiles', 'trg_soltar_persona', 'public.usuarios_perfiles_soltar_persona'),
        ('usuarios_perfiles', 'trg_usuario_roles_mover_tenant', 'public.usuario_roles_mover_tenant'),
        ('usuarios_perfiles', 'trg_validar_persona', 'public.usuarios_perfiles_validar_persona'),
        ('usuario_roles', 'trg_usuario_roles_conservan_uno', 'public.usuario_roles_conservan_uno')
      )
  ),
  funciones AS (
    SELECT
      p.oid,
      c.cuerpo,
      -- Without texts, which may say «rol» in a message, nor quoted names, and
      -- with single spaces.
      regexp_replace(
        replace(regexp_replace(c.cuerpo, '''(?:[^'']|'''')*''', ' ', 'g'), '"', ''),
        '\s+', ' ', 'g'
      ) AS codigo
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    -- Without comments. A text is kept as it is: it may contain «--».
    CROSS JOIN LATERAL (
      SELECT regexp_replace(
        p.prosrc,
        '(''(?:[^'']|'''')*'')|--[^\n]*|/\*(?:[^*]|\*+[^*/])*\*+/',
        '\1 ',
        'g'
      ) AS cuerpo
    ) AS c
    WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')
      AND p.oid <> 'public.get_user_role()'::regprocedure
  ),
  lectoras AS (
    SELECT 'function ' || f.oid::regprocedure::text AS objeto
    FROM funciones f
    WHERE f.cuerpo ~* '\mget_user_role\s*\('
      OR (
        f.codigo ~* '\m(new|old)\.rol\M'
        AND EXISTS (
          SELECT 1 FROM pg_trigger t
          WHERE t.tgfoid = f.oid AND t.tgrelid = 'public.usuarios_perfiles'::regclass
        )
      )
      OR f.codigo ~* '\musuarios_perfiles\.rol\M'
      -- The table under another name: usuarios_perfiles up ... up.rol
      OR EXISTS (
        SELECT 1
        FROM regexp_matches(f.codigo, '\musuarios_perfiles\s+(?:as\s+)?(\w+)', 'gi') AS alias
        WHERE f.codigo ~* ('\m' || alias[1] || '\.rol\M')
      )
      -- A statement on the profiles alone that says «rol».
      OR EXISTS (
        SELECT 1
        FROM regexp_split_to_table(f.codigo, ';') AS sentencia
        WHERE sentencia ~* '\musuarios_perfiles\M'
          AND sentencia !~* '\musuario_roles\M'
          AND sentencia ~* '(?<![.\w])rol\M'
      )
      -- The whole row, whose «rol» may be read later: SELECT *, p.*
      OR EXISTS (
        SELECT 1
        FROM regexp_split_to_table(f.codigo, ';') AS sentencia
        WHERE sentencia ~* '\musuarios_perfiles\M'
          AND sentencia ~* '(\m(select|distinct|returning)|,)\s*\*|\w\.\*'
      )
      -- A variable with the shape of the row.
      OR f.codigo ~* '\musuarios_perfiles\s*%\s*rowtype'
      OR f.codigo ~* '(?<!\m(from|join|into|update|only|using))\s(public\.)?usuarios_perfiles\s*(;|:=|\mdefault\M)'
  )
  SELECT string_agg(o.objeto, '; ' ORDER BY o.objeto)
  INTO v_objetos
  FROM (
    SELECT objeto FROM dependientes
    UNION SELECT objeto FROM disparadores
    UNION SELECT objeto FROM lectoras
  ) AS o;

  IF v_objetos IS NOT NULL THEN
    RAISE EXCEPTION 'No se retira el rol único: lo usan, o podrían usarlo, objetos que esta migración no conoce: %', v_objetos
      USING HINT = 'Pásalos a usuario_roles, o bórralos si ya no hacen falta, antes de repetir la migración.';
  END IF;
END;
$$;

-- -----------------------------------------------------------------------------
-- The single role
-- -----------------------------------------------------------------------------
-- squawk-ignore ban-drop-function
DROP FUNCTION public.get_user_role();
-- The app and the edge functions stopped using it in the previous release.
-- squawk-ignore ban-drop-column
ALTER TABLE public.usuarios_perfiles DROP COLUMN rol;

COMMENT ON TABLE public.usuario_roles IS
  'The Roles de sistema of each Usuario in their organization: the only source of roles (ADR 0005).';

RESET lock_timeout;
RESET statement_timeout;
