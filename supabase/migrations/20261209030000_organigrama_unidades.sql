-- =============================================================================
-- Organigrama de la Iglesia (#91): Unidades and Tipos de unidad
-- =============================================================================
-- Every Iglesia has one tree of Unidades. The root carries the Iglesia's name
-- and has no Tipo de unidad (the app shows it as «Iglesia»); every other
-- Unidad has a Tipo and a Unidad superior of the same Iglesia.
--
-- Template: when an Iglesia is created (and as backfill for the existing
-- ones) it gets its root and the Tipos Ministerio, Consejo and Comité. The
-- root follows the Iglesia's name.
--
-- RLS: any Usuario of the Iglesia reads; only its Administrador (Administrador
-- de Iglesia or Administrador General) and its Secretario write, with
-- has_any_role. Every policy ties the row to the Usuario's tenant with AND.
-- Nothing is deleted: Unidades are archived and Tipos deactivated.
-- =============================================================================

SET lock_timeout = '5s';
SET statement_timeout = '60s';

CREATE TABLE public.tipos_unidad (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ong_id UUID NOT NULL REFERENCES public.ongs(id) ON DELETE CASCADE,
  nombre TEXT NOT NULL,
  orden BIGINT NOT NULL DEFAULT 0,
  activo BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT tipos_unidad_nombre_valido
    CHECK (btrim(nombre) <> '' AND char_length(nombre) <= 60),
  CONSTRAINT tipos_unidad_nombre_unico UNIQUE (ong_id, nombre),
  -- Lets a Unidad reference a Tipo of its own Iglesia only.
  CONSTRAINT tipos_unidad_id_ong_unico UNIQUE (id, ong_id)
);

COMMENT ON TABLE public.tipos_unidad IS
  'Tipos de unidad of an Iglesia (#91): Ministerio, Consejo, Comité and its own.';

CREATE TABLE public.unidades (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ong_id UUID NOT NULL REFERENCES public.ongs(id) ON DELETE CASCADE,
  nombre TEXT NOT NULL,
  tipo_unidad_id UUID,
  unidad_superior_id UUID,
  archivada_at TIMESTAMPTZ,
  -- Set by trg_unidades_validar from the session, never by the client.
  archivada_por UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT unidades_nombre_valido
    CHECK (btrim(nombre) <> '' AND char_length(nombre) <= 120),
  -- The Tipo and the Unidad superior are null only in the root.
  CONSTRAINT unidades_raiz_sin_tipo
    CHECK ((unidad_superior_id IS NULL) = (tipo_unidad_id IS NULL)),
  CONSTRAINT unidades_raiz_no_archivada
    CHECK (unidad_superior_id IS NOT NULL OR archivada_at IS NULL),
  CONSTRAINT unidades_id_ong_unico UNIQUE (id, ong_id),
  CONSTRAINT unidades_tipo_misma_iglesia
    FOREIGN KEY (tipo_unidad_id, ong_id) REFERENCES public.tipos_unidad (id, ong_id),
  CONSTRAINT unidades_superior_misma_iglesia
    FOREIGN KEY (unidad_superior_id, ong_id) REFERENCES public.unidades (id, ong_id)
);

COMMENT ON TABLE public.unidades IS
  'Unidades of an Iglesia''s Organigrama (#91). One root per Iglesia; archived, never deleted.';

-- One root per Iglesia.
CREATE UNIQUE INDEX unidades_una_raiz_por_iglesia
  ON public.unidades (ong_id) WHERE unidad_superior_id IS NULL;
CREATE INDEX unidades_ong_idx ON public.unidades (ong_id);
CREATE INDEX unidades_superior_idx ON public.unidades (unidad_superior_id, ong_id);
CREATE INDEX unidades_tipo_idx ON public.unidades (tipo_unidad_id, ong_id);

-- The root's name: the Iglesia's, fitted to unidades_nombre_valido, since
-- ongs.nombre has no length limit and creating an Iglesia must never fail here.
CREATE OR REPLACE FUNCTION public._organigrama_nombre_raiz(p_nombre TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT COALESCE(NULLIF(btrim(left(btrim(p_nombre), 120)), ''), 'Iglesia');
$$;

-- -----------------------------------------------------------------------------
-- Structure rules the CHECKs cannot express: the root does not move and keeps
-- the Iglesia's name, a Unidad never ends up inside itself, and archiving
-- records who did it.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.unidades_validar()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD.unidad_superior_id IS NULL AND NEW.unidad_superior_id IS NOT NULL THEN
      RAISE EXCEPTION 'La raíz de la Iglesia no se mueve.'
        USING ERRCODE = 'check_violation';
    END IF;

    -- The root is renamed only by renaming the Iglesia (trg_organigrama_plantilla).
    IF OLD.unidad_superior_id IS NULL
       AND NEW.nombre IS DISTINCT FROM OLD.nombre
       AND NEW.nombre IS DISTINCT FROM (
         SELECT public._organigrama_nombre_raiz(o.nombre) FROM public.ongs o WHERE o.id = NEW.ong_id
       )
    THEN
      RAISE EXCEPTION 'La raíz lleva el nombre de la Iglesia: cámbialo en el Perfil de la Iglesia.'
        USING ERRCODE = 'check_violation';
    END IF;

    IF NEW.unidad_superior_id IS DISTINCT FROM OLD.unidad_superior_id
       AND NEW.unidad_superior_id IS NOT NULL
       AND EXISTS (
         WITH RECURSIVE ancestros AS (
           SELECT u.id, u.unidad_superior_id
           FROM public.unidades u
           WHERE u.id = NEW.unidad_superior_id
           UNION
           SELECT u.id, u.unidad_superior_id
           FROM public.unidades u
           JOIN ancestros a ON u.id = a.unidad_superior_id
         )
         SELECT 1 FROM ancestros WHERE id = NEW.id
       ) THEN
      RAISE EXCEPTION 'Una Unidad no puede quedar dentro de sí misma ni de sus sub-unidades.'
        USING ERRCODE = 'check_violation';
    END IF;

    IF NEW.archivada_at IS NOT DISTINCT FROM OLD.archivada_at THEN
      NEW.archivada_por := OLD.archivada_por;
      RETURN NEW;
    END IF;
  END IF;

  NEW.archivada_por := CASE WHEN NEW.archivada_at IS NULL THEN NULL ELSE auth.uid() END;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_unidades_validar
BEFORE INSERT OR UPDATE ON public.unidades
FOR EACH ROW EXECUTE FUNCTION public.unidades_validar();

-- -----------------------------------------------------------------------------
-- Template: the root and the Tipos de unidad of an Iglesia. Idempotent.
-- Internal: only the trigger on ongs and this migration run it.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._organigrama_plantilla(p_ong_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.tipos_unidad (ong_id, nombre, orden)
  VALUES
    (p_ong_id, 'Ministerio', 1),
    (p_ong_id, 'Consejo', 2),
    (p_ong_id, 'Comité', 3)
  ON CONFLICT (ong_id, nombre) DO NOTHING;

  INSERT INTO public.unidades (ong_id, nombre)
  SELECT o.id, public._organigrama_nombre_raiz(o.nombre)
  FROM public.ongs o
  WHERE o.id = p_ong_id
  ON CONFLICT (ong_id) WHERE unidad_superior_id IS NULL DO NOTHING;
END;
$$;

REVOKE ALL ON FUNCTION public._organigrama_plantilla(UUID) FROM PUBLIC, anon, authenticated;

-- Runs as its owner: an Iglesia may be created by a Usuario who cannot write
-- the Organigrama yet (for example, while registering).
CREATE OR REPLACE FUNCTION public.organigrama_sincronizar_iglesia()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public._organigrama_plantilla(NEW.id);

  UPDATE public.unidades
  SET nombre = public._organigrama_nombre_raiz(NEW.nombre)
  WHERE ong_id = NEW.id
    AND unidad_superior_id IS NULL
    AND nombre IS DISTINCT FROM public._organigrama_nombre_raiz(NEW.nombre);

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.organigrama_sincronizar_iglesia() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_organigrama_plantilla
AFTER INSERT OR UPDATE OF tipo_organizacion, nombre ON public.ongs
FOR EACH ROW
WHEN (NEW.tipo_organizacion = 'ekklesia')
EXECUTE FUNCTION public.organigrama_sincronizar_iglesia();

-- Backfill: every existing Iglesia gets its template.
SELECT public._organigrama_plantilla(o.id)
FROM public.ongs o
WHERE o.tipo_organizacion = 'ekklesia';

-- -----------------------------------------------------------------------------
-- RLS
-- -----------------------------------------------------------------------------
-- Who may change the Organigrama of an Iglesia (not of an ONG).
CREATE OR REPLACE FUNCTION public.puede_editar_organigrama(p_ong_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'secretario'])
    AND EXISTS (
      SELECT 1 FROM public.ongs o
      WHERE o.id = p_ong_id AND o.tipo_organizacion = 'ekklesia'
    );
$$;

REVOKE ALL ON FUNCTION public.puede_editar_organigrama(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.puede_editar_organigrama(UUID) TO authenticated;

ALTER TABLE public.tipos_unidad ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.unidades ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.tipos_unidad FROM anon, authenticated;
REVOKE ALL ON public.unidades FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.tipos_unidad TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.unidades TO authenticated;

CREATE POLICY tipos_unidad_select ON public.tipos_unidad
FOR SELECT TO authenticated
USING (ong_id = public.get_user_ong_id());

CREATE POLICY tipos_unidad_insert ON public.tipos_unidad
FOR INSERT TO authenticated
WITH CHECK (ong_id = public.get_user_ong_id() AND public.puede_editar_organigrama(ong_id));

CREATE POLICY tipos_unidad_update ON public.tipos_unidad
FOR UPDATE TO authenticated
USING (ong_id = public.get_user_ong_id() AND public.puede_editar_organigrama(ong_id))
WITH CHECK (ong_id = public.get_user_ong_id() AND public.puede_editar_organigrama(ong_id));

CREATE POLICY unidades_select ON public.unidades
FOR SELECT TO authenticated
USING (ong_id = public.get_user_ong_id());

CREATE POLICY unidades_insert ON public.unidades
FOR INSERT TO authenticated
WITH CHECK (ong_id = public.get_user_ong_id() AND public.puede_editar_organigrama(ong_id));

CREATE POLICY unidades_update ON public.unidades
FOR UPDATE TO authenticated
USING (ong_id = public.get_user_ong_id() AND public.puede_editar_organigrama(ong_id))
WITH CHECK (ong_id = public.get_user_ong_id() AND public.puede_editar_organigrama(ong_id));

RESET lock_timeout;
RESET statement_timeout;
