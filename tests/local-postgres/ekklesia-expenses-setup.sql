-- =============================================================================
-- Local PostgreSQL test fixture setup for MATEO Ekklesia Expenses & Accounting
-- =============================================================================

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN;
  END IF;
END
$$;

CREATE SCHEMA IF NOT EXISTS auth;

CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;

CREATE OR REPLACE FUNCTION public.get_user_ong_id() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('app.tenant_id', true), '')::uuid
$$;

CREATE OR REPLACE FUNCTION public.get_user_role() RETURNS text LANGUAGE sql STABLE AS $$
  SELECT COALESCE(NULLIF(current_setting('app.user_role', true), ''), 'tesorero')
$$;

CREATE OR REPLACE FUNCTION public.is_super_admin() RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT COALESCE(NULLIF(current_setting('app.user_role', true), ''), '') = 'super_admin'
$$;

-- One role per Usuario here: the role-set checks (ADR 0005) answer from the same setting.
CREATE OR REPLACE FUNCTION public.has_any_role(p_roles text[]) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT public.get_user_role() = ANY (p_roles)
$$;

CREATE OR REPLACE FUNCTION public.has_role(p_rol text) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT public.has_any_role(ARRAY[p_rol])
$$;

CREATE TABLE IF NOT EXISTS public.ongs (
  id UUID PRIMARY KEY,
  nombre TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.usuarios_perfiles (
  id UUID PRIMARY KEY,
  ong_id UUID NOT NULL REFERENCES public.ongs(id) ON DELETE CASCADE,
  rol TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.cuentas_receptoras_iglesia (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ong_id UUID NOT NULL REFERENCES public.ongs(id) ON DELETE CASCADE,
  tipo TEXT NOT NULL CHECK (tipo IN ('transferencia', 'pago_movil')),
  banco TEXT NOT NULL,
  tipo_fondo TEXT NOT NULL DEFAULT 'General',
  activa BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc'::text, NOW())
);

CREATE TABLE IF NOT EXISTS public.beneficiarios (
  id TEXT PRIMARY KEY,
  ong_id UUID NOT NULL REFERENCES public.ongs(id) ON DELETE CASCADE
);

GRANT USAGE ON SCHEMA public, auth TO authenticated;
GRANT SELECT ON public.ongs, public.usuarios_perfiles, public.cuentas_receptoras_iglesia, public.beneficiarios TO authenticated;
