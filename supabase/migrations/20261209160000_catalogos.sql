-- =============================================================================
-- Catálogos del Organigrama (#100): the Administrador and the Secretario keep
-- the Tipos de unidad and the Cargos of their Iglesia. They already create,
-- rename, deactivate and mark them (RLS of #91 and #96); now they also:
--   * delete one that was never used. A Tipo de unidad any Unidad has, archived
--     or not, or a Cargo any assignment has, active or ended, is in use and is
--     not deleted: it is renamed or deactivated, so no history breaks;
--   * order a catalog, in one command, as a whole.
-- Deleting an Iglesia still deletes its catalogs with it.
-- =============================================================================
SET lock_timeout = '5s';
SET statement_timeout = '30s';

-- What is in use is not deleted, and the message says what can be done instead.
-- SECURITY DEFINER so it sees every Unidad and assignment, also those RLS hides.
CREATE OR REPLACE FUNCTION public.catalogo_en_uso_no_se_borra()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  -- Deleting the Iglesia deletes everything of hers, catalogs included.
  IF NOT EXISTS (SELECT 1 FROM public.ongs o WHERE o.id = OLD.ong_id) THEN
    RETURN OLD;
  END IF;

  IF TG_TABLE_NAME = 'tipos_unidad'
     AND EXISTS (SELECT 1 FROM public.unidades u WHERE u.tipo_unidad_id = OLD.id) THEN
    RAISE EXCEPTION
      'El Tipo de unidad «%» está en uso: no se puede borrar. Puedes renombrarlo o desactivarlo.',
      OLD.nombre
      USING ERRCODE = 'check_violation', HINT = 'organigrama';
  END IF;

  IF TG_TABLE_NAME = 'cargos'
     AND EXISTS (SELECT 1 FROM public.asignaciones_cargo a WHERE a.cargo_id = OLD.id) THEN
    RAISE EXCEPTION
      'El Cargo «%» está en uso: no se puede borrar. Puedes renombrarlo o desactivarlo.',
      OLD.nombre
      USING ERRCODE = 'check_violation', HINT = 'organigrama';
  END IF;

  RETURN OLD;
END;
$$;

REVOKE ALL ON FUNCTION public.catalogo_en_uso_no_se_borra() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_tipos_unidad_en_uso
BEFORE DELETE ON public.tipos_unidad
FOR EACH ROW
EXECUTE FUNCTION public.catalogo_en_uso_no_se_borra();

CREATE TRIGGER trg_cargos_en_uso
BEFORE DELETE ON public.cargos
FOR EACH ROW
EXECUTE FUNCTION public.catalogo_en_uso_no_se_borra();

GRANT DELETE ON public.tipos_unidad TO authenticated;
GRANT DELETE ON public.cargos TO authenticated;

CREATE POLICY tipos_unidad_delete ON public.tipos_unidad
FOR DELETE TO authenticated
USING (ong_id = public.get_user_ong_id() AND public.puede_editar_organigrama(ong_id));

CREATE POLICY cargos_delete ON public.cargos
FOR DELETE TO authenticated
USING (ong_id = public.get_user_ong_id() AND public.puede_editar_organigrama(ong_id));

-- Orders a whole catalog of the caller's Iglesia: p_ids holds each of its
-- Tipos de unidad ('tipos_unidad') or Cargos ('cargos') once, in the new order.
-- If the catalog changed since the screen read it, nothing is ordered.
CREATE OR REPLACE FUNCTION public.ordenar_catalogo(p_catalogo TEXT, p_ids UUID[])
RETURNS VOID
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_ong_id UUID := public.get_user_ong_id();
  v_actuales UUID[];
BEGIN
  IF v_ong_id IS NULL OR NOT public.puede_editar_organigrama(v_ong_id) THEN
    RAISE EXCEPTION 'Solo el Administrador o el Secretario ordenan los catálogos.'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- The rows are locked, so two orderings of one catalog wait for each other.
  IF p_catalogo = 'tipos_unidad' THEN
    SELECT array_agg(t.id ORDER BY t.id) INTO v_actuales
    FROM (SELECT id FROM public.tipos_unidad WHERE ong_id = v_ong_id FOR UPDATE) AS t;
  ELSIF p_catalogo = 'cargos' THEN
    SELECT array_agg(c.id ORDER BY c.id) INTO v_actuales
    FROM (SELECT id FROM public.cargos WHERE ong_id = v_ong_id FOR UPDATE) AS c;
  ELSE
    RAISE EXCEPTION 'No existe el catálogo «%».', p_catalogo
      USING ERRCODE = 'invalid_parameter_value';
  END IF;

  IF v_actuales IS DISTINCT FROM (SELECT array_agg(x ORDER BY x) FROM unnest(p_ids) AS x) THEN
    RAISE EXCEPTION 'El catálogo cambió mientras lo ordenabas. Recarga la página e inténtalo de nuevo.'
      USING ERRCODE = 'check_violation', HINT = 'organigrama';
  END IF;

  IF p_catalogo = 'tipos_unidad' THEN
    UPDATE public.tipos_unidad AS t
    SET orden = o.n
    FROM unnest(p_ids) WITH ORDINALITY AS o (id, n)
    WHERE t.id = o.id AND t.ong_id = v_ong_id AND t.orden IS DISTINCT FROM o.n;
  ELSE
    UPDATE public.cargos AS c
    SET orden = o.n
    FROM unnest(p_ids) WITH ORDINALITY AS o (id, n)
    WHERE c.id = o.id AND c.ong_id = v_ong_id AND c.orden IS DISTINCT FROM o.n;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.ordenar_catalogo(TEXT, UUID[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ordenar_catalogo(TEXT, UUID[]) TO authenticated;

RESET lock_timeout;
RESET statement_timeout;
