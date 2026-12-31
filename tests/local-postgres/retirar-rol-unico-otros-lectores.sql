-- The first attempt changed nothing. Someone gives a2 their role, and now the
-- column still has a reader that PostgreSQL knows of. It does not know of the
-- others: these ones and database/patch_sync_profile_to_auth_trigger.sql.
INSERT INTO public.usuario_roles (usuario_id, rol, ong_id)
SELECT id, rol, ong_id FROM public.usuarios_perfiles WHERE email = 'a2@example.test';
CREATE INDEX perfiles_por_rol ON public.usuarios_perfiles (rol);

-- The read is between two comments.
CREATE FUNCTION public.rol_entre_comentarios() RETURNS TEXT LANGUAGE plpgsql AS $$
DECLARE
  v_rol TEXT;
BEGIN
  /* one */ SELECT p.rol INTO v_rol FROM public.usuarios_perfiles p LIMIT 1; /* two **/
  RETURN v_rol;
END $$;

-- The whole row, without naming the column in the statement.
CREATE FUNCTION public.perfil_entero() RETURNS TEXT LANGUAGE plpgsql AS $$
DECLARE
  v_perfil public.usuarios_perfiles%ROWTYPE;
BEGIN
  SELECT * INTO v_perfil FROM public.usuarios_perfiles LIMIT 1;
  RETURN v_perfil.rol;
END $$;

-- A trigger nobody expects, which only passes the row on.
CREATE FUNCTION public.ver_fila() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  PERFORM to_jsonb(NEW);
  RETURN NEW;
END $$;
CREATE TRIGGER ver_fila BEFORE UPDATE ON public.usuarios_perfiles
  FOR EACH ROW EXECUTE FUNCTION public.ver_fila();

-- This one is not a reader: it only mentions the function in a comment.
CREATE FUNCTION public.solo_la_cita() RETURNS INTEGER LANGUAGE plpgsql AS $$
BEGIN
  /* It used to call get_user_role() */
  RETURN 1;
END $$;
