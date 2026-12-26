-- The second attempt undid everything it had already changed.
DO $$
BEGIN
  IF to_regprocedure('public.sync_usuario_roles_from_perfil()') IS NULL
     OR to_regprocedure('public.usuario_roles_conservan_uno()') IS NOT NULL THEN
    RAISE EXCEPTION 'the aborted migration left changes behind';
  END IF;
END $$;
DROP INDEX public.perfiles_por_rol;
DROP TRIGGER tr_sync_user_profile_to_auth_metadata ON public.usuarios_perfiles;
DROP FUNCTION public.sync_user_profile_to_auth_metadata();
DROP TRIGGER ver_fila ON public.usuarios_perfiles;
DROP FUNCTION public.ver_fila();
DROP FUNCTION public.perfil_entero();
DROP FUNCTION public.rol_entre_comentarios();
