-- The subscription of an organization (plan, estado, trial_ends_at) belongs
-- to the platform: the super administrador or the server changes it. Whoever
-- edits the organization's profile keeps changing every other field.

SET lock_timeout = '5s';
SET statement_timeout = '30s';

CREATE OR REPLACE FUNCTION public.ongs_proteger_suscripcion()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  -- current_user is the caller's role: an end user is 'authenticated'; the
  -- server, migrations and SECURITY DEFINER functions run as another role.
  IF (
       NEW.plan IS DISTINCT FROM OLD.plan
       OR NEW.estado IS DISTINCT FROM OLD.estado
       OR NEW.trial_ends_at IS DISTINCT FROM OLD.trial_ends_at
     )
     AND current_user IN ('authenticated', 'anon')
     AND NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Solo la administración de la plataforma cambia el plan de una organización.'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END;
$$;

COMMENT ON FUNCTION public.ongs_proteger_suscripcion() IS
  'Keeps plan, estado and trial_ends_at of ongs under the control of the platform.';

DROP TRIGGER IF EXISTS trg_ongs_proteger_suscripcion ON public.ongs;
CREATE TRIGGER trg_ongs_proteger_suscripcion
BEFORE UPDATE OF plan, estado, trial_ends_at ON public.ongs
FOR EACH ROW
EXECUTE FUNCTION public.ongs_proteger_suscripcion();

RESET statement_timeout;
RESET lock_timeout;
