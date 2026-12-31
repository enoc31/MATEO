-- Minimal Supabase-like schema with Personas from before the Condición (#95),
-- with the mixed state in tipo_donacion[1] and a cargo_eclesiastico.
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
CREATE TABLE auth.users (id uuid PRIMARY KEY);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULL::uuid $$;
CREATE FUNCTION public.get_user_ong_id() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULL::uuid $$;
CREATE FUNCTION public.has_any_role(p_roles text[]) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;

CREATE TABLE public.ongs (id uuid PRIMARY KEY, nombre text NOT NULL, tipo_organizacion text);
CREATE TABLE public.beneficiarios (
  id text PRIMARY KEY,
  jornada_id text,
  nombre text NOT NULL,
  apellido text NOT NULL,
  cedula text,
  sexo text,
  fecha_nacimiento date,
  tipo_donacion text[] DEFAULT '{}',
  direccion text,
  telefono text,
  email text,
  redes_sociales text,
  foto_url text,
  foto_cedula_url text,
  bautizado boolean DEFAULT false,
  grado_instruccion text,
  enfermedad text,
  fecha_membresia date,
  cargo_eclesiastico text DEFAULT 'MIEMBRO GENERAL',
  areas_ministeriales text[],
  ong_id uuid NOT NULL REFERENCES public.ongs(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE VIEW public.v_miembros_ekklesia AS
  SELECT id, cargo_eclesiastico FROM public.beneficiarios WHERE cargo_eclesiastico IS NOT NULL;

INSERT INTO public.ongs (id, nombre, tipo_organizacion) VALUES
  ('a1000000-0000-0000-0000-000000000105', 'Iglesia A', 'ekklesia'),
  ('b1000000-0000-0000-0000-000000000105', 'Iglesia B', 'ekklesia'),
  ('c1000000-0000-0000-0000-000000000105', 'ONG C', 'ong');

INSERT INTO public.beneficiarios
  (id, nombre, apellido, ong_id, tipo_donacion, cargo_eclesiastico, bautizado, created_at) VALUES
  ('a1', 'Ana', 'Visita', 'a1000000-0000-0000-0000-000000000105', '{En Visita,Ekklesia}', 'MIEMBRO GENERAL', false, '2025-01-01'),
  ('a2', 'Beto', 'Inactivo', 'a1000000-0000-0000-0000-000000000105', '{Inactivo}', 'MIEMBRO GENERAL', false, '2025-02-01'),
  ('a3', 'Carla', 'Bautizada', 'a1000000-0000-0000-0000-000000000105', '{Bautizado}', 'MIEMBRO GENERAL', false, '2025-03-01'),
  ('a4', 'Dario', 'Activo', 'a1000000-0000-0000-0000-000000000105', '{Activo}', 'PASTOR / OBISPO O SIMILAR', true, '2025-04-01'),
  ('a5', 'Elena', 'Lider', 'a1000000-0000-0000-0000-000000000105', '{Líder}', 'MIEMBRO GENERAL', NULL, '2025-05-01'),
  ('a6', 'Fito', 'SinDato', 'a1000000-0000-0000-0000-000000000105', '{}', NULL, false, '2025-06-01'),
  ('a7', 'Gaby', 'Diaconisa', 'a1000000-0000-0000-0000-000000000105', '{En Visita}', 'DIÁCONO / ANCIANO O SIMILAR', false, '2025-07-01'),
  ('b1', 'Hugo', 'DeB', 'b1000000-0000-0000-0000-000000000105', '{Activo}', 'MIEMBRO GENERAL', false, '2025-08-01');
