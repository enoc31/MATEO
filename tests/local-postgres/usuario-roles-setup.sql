-- Minimal Supabase-like schema with Usuarios that exist before the role table.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon NOLOGIN;
  END IF;
END
$$;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
CREATE TYPE public.user_role AS ENUM (
  'administrador', 'coordinador', 'super_admin', 'admin_iglesia', 'tesorero', 'pastor', 'secretario'
);
CREATE TABLE public.ongs (id uuid PRIMARY KEY, nombre text NOT NULL);
CREATE TABLE public.usuarios_perfiles (
  id uuid PRIMARY KEY,
  rol public.user_role NOT NULL DEFAULT 'coordinador',
  ong_id uuid REFERENCES public.ongs(id) ON DELETE CASCADE
);
CREATE FUNCTION public.get_user_ong_id() RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER AS $$
  SELECT ong_id FROM public.usuarios_perfiles WHERE id = auth.uid()
$$;
GRANT USAGE ON SCHEMA public, auth TO authenticated;

INSERT INTO public.ongs (id, nombre) VALUES
  ('a0000000-0000-0000-0000-000000000085', 'Iglesia A'),
  ('b0000000-0000-0000-0000-000000000085', 'ONG B');
INSERT INTO public.usuarios_perfiles (id, rol, ong_id) VALUES
  ('a1000000-0000-0000-0000-000000000085', 'admin_iglesia', 'a0000000-0000-0000-0000-000000000085'),
  ('a2000000-0000-0000-0000-000000000085', 'tesorero', 'a0000000-0000-0000-0000-000000000085'),
  ('b1000000-0000-0000-0000-000000000085', 'administrador', 'b0000000-0000-0000-0000-000000000085'),
  ('c1000000-0000-0000-0000-000000000085', 'super_admin', NULL);
