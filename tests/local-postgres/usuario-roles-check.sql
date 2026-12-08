-- Every Usuario that existed before the migration has exactly one role row,
-- equal to their single role and in their tenant, even after the migration
-- runs twice.
DO $$
DECLARE
  v_mismatches integer;
BEGIN
  SELECT count(*) INTO v_mismatches
  FROM public.usuarios_perfiles up
  WHERE (
    SELECT count(*) FROM public.usuario_roles ur WHERE ur.usuario_id = up.id
  ) <> 1
  OR NOT EXISTS (
    SELECT 1
    FROM public.usuario_roles ur
    WHERE ur.usuario_id = up.id
      AND ur.rol = up.rol
      AND ur.ong_id IS NOT DISTINCT FROM up.ong_id
  );

  IF v_mismatches <> 0 THEN
    RAISE EXCEPTION 'backfill left % Usuarios without exactly their single role', v_mismatches;
  END IF;

  IF (SELECT count(*) FROM public.usuarios_perfiles) = 0 THEN
    RAISE EXCEPTION 'fixture has no pre-existing Usuarios to backfill';
  END IF;

  IF (SELECT count(*) FROM public.usuario_roles)
     <> (SELECT count(*) FROM public.usuarios_perfiles) THEN
    RAISE EXCEPTION 'backfill left role rows that belong to no Usuario role';
  END IF;
END $$;
