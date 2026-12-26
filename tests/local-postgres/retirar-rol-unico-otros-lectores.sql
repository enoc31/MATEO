-- The first attempt changed nothing. Someone gives a2 their role, and now the
-- column still has a reader that PostgreSQL knows of, besides the trigger of
-- database/patch_sync_profile_to_auth_trigger.sql, which it does not.
INSERT INTO public.usuario_roles (usuario_id, rol, ong_id)
SELECT id, rol, ong_id FROM public.usuarios_perfiles WHERE email = 'a2@example.test';
CREATE INDEX perfiles_por_rol ON public.usuarios_perfiles (rol);
