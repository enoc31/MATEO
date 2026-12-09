-- =============================================================================
-- Detalle de Unidad (#93): adding a sub-Unidad, renaming a Unidad and changing
-- its Tipo de unidad. RLS already lets only the Administrador and the
-- Secretario write (#91); this adds the structure rules of those commands:
-- an archived Unidad admits no new sub-Unidades, and a Unidad takes only an
-- active Tipo de unidad.
--
-- Every rule of the Organigrama raises check_violation with HINT 'organigrama':
-- the app shows those messages as they are, and a generic one for the rest.
-- =============================================================================
SET lock_timeout = '5s';
SET statement_timeout = '30s';

CREATE OR REPLACE FUNCTION public.unidades_validar()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  -- A new sub-Unidad, or a Unidad that moves, never lands below an archived Unidad.
  IF NEW.unidad_superior_id IS NOT NULL
     AND (TG_OP = 'INSERT' OR NEW.unidad_superior_id IS DISTINCT FROM OLD.unidad_superior_id)
     AND EXISTS (
       SELECT 1 FROM public.unidades s
       WHERE s.id = NEW.unidad_superior_id AND s.archivada_at IS NOT NULL
     ) THEN
    RAISE EXCEPTION 'Una Unidad archivada no admite sub-Unidades nuevas.'
      USING ERRCODE = 'check_violation', HINT = 'organigrama';
  END IF;

  -- A Unidad takes only an active Tipo de unidad. One it already has may stay
  -- after the Tipo is deactivated. (These checks see only the caller's Iglesia;
  -- RLS and the foreign keys refuse the rest.)
  IF NEW.tipo_unidad_id IS NOT NULL
     AND (TG_OP = 'INSERT' OR NEW.tipo_unidad_id IS DISTINCT FROM OLD.tipo_unidad_id)
     AND EXISTS (
       SELECT 1 FROM public.tipos_unidad t
       WHERE t.id = NEW.tipo_unidad_id AND NOT t.activo
     ) THEN
    RAISE EXCEPTION 'Elige un Tipo de unidad activo.'
      USING ERRCODE = 'check_violation', HINT = 'organigrama';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.unidad_superior_id IS NULL AND NEW.unidad_superior_id IS NOT NULL THEN
      RAISE EXCEPTION 'La raíz de la Iglesia no se mueve.'
        USING ERRCODE = 'check_violation', HINT = 'organigrama';
    END IF;

    -- The root is renamed only by renaming the Iglesia (trg_organigrama_plantilla).
    IF OLD.unidad_superior_id IS NULL
       AND NEW.nombre IS DISTINCT FROM OLD.nombre
       AND NEW.nombre IS DISTINCT FROM (
         SELECT public._organigrama_nombre_raiz(o.nombre) FROM public.ongs o WHERE o.id = NEW.ong_id
       )
    THEN
      RAISE EXCEPTION 'La raíz lleva el nombre de la Iglesia: cámbialo en el Perfil de la Iglesia.'
        USING ERRCODE = 'check_violation', HINT = 'organigrama';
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
        USING ERRCODE = 'check_violation', HINT = 'organigrama';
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

RESET lock_timeout;
RESET statement_timeout;
