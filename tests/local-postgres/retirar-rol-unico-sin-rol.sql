-- a1 Administrador and Tesorero · a2 approved, without the role of their profile in the
-- table · a3 the same, but not approved
INSERT INTO public.ongs (id, nombre, tipo_organizacion) VALUES
  ('a0000000-0000-0000-0000-000000000089', 'Iglesia A', 'ekklesia');
INSERT INTO auth.users (id, email) VALUES
  ('a1000000-0000-0000-0000-000000000089', 'a1@example.test'),
  ('a2000000-0000-0000-0000-000000000089', 'a2@example.test'),
  ('a3000000-0000-0000-0000-000000000089', 'a3@example.test');
UPDATE public.usuarios_perfiles
SET ong_id = 'a0000000-0000-0000-0000-000000000089', rol = 'admin_iglesia',
  aprobado = (email <> 'a3@example.test');
INSERT INTO public.usuario_roles (usuario_id, rol, ong_id) VALUES
  ('a1000000-0000-0000-0000-000000000089', 'tesorero', 'a0000000-0000-0000-0000-000000000089');

-- The triggers would not allow this; a change made by hand could have left it.
SET session_replication_role = replica;
DELETE FROM public.usuario_roles WHERE usuario_id <> 'a1000000-0000-0000-0000-000000000089';
