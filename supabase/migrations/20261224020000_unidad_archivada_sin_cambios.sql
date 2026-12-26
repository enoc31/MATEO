-- =============================================================================
-- An archived Unidad is read, never edited (#102): besides taking no new Cargos
-- nor sub-Unidades, it keeps its name, its Tipo de unidad and its place in the
-- Organigrama. The rule is on the table, so it holds for the commands of the
-- app and for a direct write.
--
-- It looks only at what an edit changes: archiving (archivada_at) is untouched,
-- and an archived Unidad still moves along with the branch it hangs from,
-- because its own unidad_superior_id stays the same.
-- =============================================================================
SET lock_timeout = '5s';
SET statement_timeout = '30s';

CREATE OR REPLACE FUNCTION public.unidades_archivada_sin_cambios()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'Una Unidad archivada no se edita: conserva su nombre, su Tipo y su lugar.'
    USING ERRCODE = 'check_violation', HINT = 'organigrama';
END;
$$;

COMMENT ON FUNCTION public.unidades_archivada_sin_cambios() IS
  'Refuses to rename, retype or move an archived Unidad (#102).';

-- BEFORE ROW triggers fire in alphabetical order: this one comes before
-- trg_unidades_validar, so an archived Unidad is told why, whatever the change.
DROP TRIGGER IF EXISTS trg_unidades_archivada_sin_cambios ON public.unidades;
CREATE TRIGGER trg_unidades_archivada_sin_cambios
BEFORE UPDATE OF nombre, tipo_unidad_id, unidad_superior_id ON public.unidades
FOR EACH ROW
WHEN (
  OLD.archivada_at IS NOT NULL
  AND (
    NEW.nombre IS DISTINCT FROM OLD.nombre
    OR NEW.tipo_unidad_id IS DISTINCT FROM OLD.tipo_unidad_id
    OR NEW.unidad_superior_id IS DISTINCT FROM OLD.unidad_superior_id
  )
)
EXECUTE FUNCTION public.unidades_archivada_sin_cambios();

RESET statement_timeout;
RESET lock_timeout;
