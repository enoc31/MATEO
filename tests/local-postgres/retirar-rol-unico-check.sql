-- Nobody won nor lost a role, and a profile is still edited, moved and approved.
UPDATE public.usuarios_perfiles SET aprobado = true WHERE email = 'a2@example.test';
DO $$
DECLARE
  v_roles text;
BEGIN
  SELECT string_agg(left(usuario_id::text, 2) || ' ' || rol, ', ' ORDER BY usuario_id, rol)
  INTO v_roles FROM public.usuario_roles;
  IF v_roles IS DISTINCT FROM 'a1 admin_iglesia, a1 tesorero, a2 admin_iglesia' THEN
    RAISE EXCEPTION 'the roles are not the ones there were: %', v_roles;
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'usuarios_perfiles' AND column_name = 'rol'
  ) THEN
    RAISE EXCEPTION 'the single role is still there';
  END IF;
END $$;
