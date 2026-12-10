-- =============================================================================
-- Etiquetas de Rol de sistema por Iglesia (#90)
-- =============================================================================
-- An Iglesia may rename any Rol de sistema (for example, Pastor as «Obispo»)
-- without changing what the role can do. Each own label is one row per Iglesia
-- and role; without a row the app shows the default label. ONGs have no such
-- option: only the Roles de sistema of an Iglesia have labels (not the
-- platform role, nor the roles of an ONG).
--
-- RLS: any Usuario of the Iglesia reads its labels; only its Administrador
-- (Administrador de Iglesia or Administrador General) writes them. Every
-- policy ties the row to the Usuario's tenant with AND.
-- =============================================================================

SET lock_timeout = '5s';
SET statement_timeout = '30s';

CREATE TABLE public.etiquetas_rol_iglesia (
  ong_id UUID NOT NULL REFERENCES public.ongs(id) ON DELETE CASCADE,
  rol public.user_role NOT NULL,
  etiqueta TEXT NOT NULL,
  -- Set by trg_etiquetas_rol_iglesia_sellar, never by the client.
  actualizado_por UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (ong_id, rol),
  CONSTRAINT etiquetas_rol_iglesia_etiqueta_valida
    CHECK (btrim(etiqueta) <> '' AND char_length(etiqueta) <= 60),
  CONSTRAINT etiquetas_rol_iglesia_rol_de_iglesia
    CHECK (rol IN (
      'admin_iglesia'::public.user_role, 'tesorero', 'pastor',
      'lider_ministerio', 'auditor_iglesia', 'secretario'
    ))
);

COMMENT ON TABLE public.etiquetas_rol_iglesia IS
  'Own label of a Rol de sistema in an Iglesia (#90). Without a row, the default label applies.';

-- Who changed a label last, and when, comes from the session, not the client.
CREATE OR REPLACE FUNCTION public.etiquetas_rol_iglesia_sellar()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  NEW.etiqueta := btrim(NEW.etiqueta);
  NEW.actualizado_por := auth.uid();
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_etiquetas_rol_iglesia_sellar
BEFORE INSERT OR UPDATE ON public.etiquetas_rol_iglesia
FOR EACH ROW EXECUTE FUNCTION public.etiquetas_rol_iglesia_sellar();

ALTER TABLE public.etiquetas_rol_iglesia ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.etiquetas_rol_iglesia FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.etiquetas_rol_iglesia TO authenticated;

CREATE POLICY etiquetas_rol_iglesia_select
ON public.etiquetas_rol_iglesia
FOR SELECT
TO authenticated
USING (ong_id = public.get_user_ong_id());

-- Writes: the Iglesia's Administrador, and only for an Iglesia (not an ONG).
CREATE POLICY etiquetas_rol_iglesia_insert
ON public.etiquetas_rol_iglesia
FOR INSERT
TO authenticated
WITH CHECK (
  ong_id = public.get_user_ong_id()
  AND public.has_any_role(ARRAY['admin_iglesia', 'administrador'])
  AND EXISTS (
    SELECT 1 FROM public.ongs o
    WHERE o.id = etiquetas_rol_iglesia.ong_id AND o.tipo_organizacion = 'ekklesia'
  )
);

CREATE POLICY etiquetas_rol_iglesia_update
ON public.etiquetas_rol_iglesia
FOR UPDATE
TO authenticated
USING (
  ong_id = public.get_user_ong_id()
  AND public.has_any_role(ARRAY['admin_iglesia', 'administrador'])
)
WITH CHECK (
  ong_id = public.get_user_ong_id()
  AND public.has_any_role(ARRAY['admin_iglesia', 'administrador'])
  AND EXISTS (
    SELECT 1 FROM public.ongs o
    WHERE o.id = etiquetas_rol_iglesia.ong_id AND o.tipo_organizacion = 'ekklesia'
  )
);

CREATE POLICY etiquetas_rol_iglesia_delete
ON public.etiquetas_rol_iglesia
FOR DELETE
TO authenticated
USING (
  ong_id = public.get_user_ong_id()
  AND public.has_any_role(ARRAY['admin_iglesia', 'administrador'])
);

RESET lock_timeout;
RESET statement_timeout;
