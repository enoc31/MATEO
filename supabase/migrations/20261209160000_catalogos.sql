-- =============================================================================
-- Catálogos del Organigrama (#100): the Administrador and the Secretario keep
-- the Tipos de unidad and the Cargos of their Iglesia. They already create,
-- rename, deactivate and mark them (RLS of #91 and #96); now:
--   * they delete one that was never used. A Tipo de unidad any Unidad has,
--     archived or not, or a Cargo any assignment has, active or ended, is in
--     use and is not deleted: it is renamed or deactivated, so no history
--     breaks;
--   * they order a catalog, in one command, as a whole, and only from the
--     order they saw: an order someone saved meanwhile is not undone;
--   * two elements of a catalog may not share a name, whatever its case or
--     accents («Comité» and «comite»);
--   * renaming the Iglesia no longer brings back a template Tipo de unidad
--     she renamed or deleted: the template seeds only an Iglesia without any.
-- Deleting an Iglesia still deletes her catalogs with her.
-- =============================================================================
SET lock_timeout = '5s';
SET statement_timeout = '30s';

-- The template of the Organigrama (#91) runs again on every rename of the
-- Iglesia, for her root's name: the Tipos de unidad are seeded only once.
CREATE OR REPLACE FUNCTION public._organigrama_plantilla(p_ong_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.tipos_unidad WHERE ong_id = p_ong_id) THEN
    INSERT INTO public.tipos_unidad (ong_id, nombre, orden)
    VALUES
      (p_ong_id, 'Ministerio', 1),
      (p_ong_id, 'Consejo', 2),
      (p_ong_id, 'Comité', 3)
    ON CONFLICT (ong_id, nombre) DO NOTHING;
  END IF;

  INSERT INTO public.unidades (ong_id, nombre)
  SELECT o.id, public._organigrama_nombre_raiz(o.nombre)
  FROM public.ongs o
  WHERE o.id = p_ong_id
  ON CONFLICT (ong_id) WHERE unidad_superior_id IS NULL DO NOTHING;
END;
$$;

REVOKE ALL ON FUNCTION public._organigrama_plantilla(UUID) FROM PUBLIC, anon, authenticated;

-- One name per element of a catalog, whatever its case or accents. The
-- expression is the one the search of Personas uses (#96).
CREATE UNIQUE INDEX tipos_unidad_nombre_normalizado_unico
ON public.tipos_unidad (ong_id, translate(lower(btrim(nombre)), 'áéíóúüñ', 'aeiouun'));

CREATE UNIQUE INDEX cargos_nombre_normalizado_unico
ON public.cargos (ong_id, translate(lower(btrim(nombre)), 'áéíóúüñ', 'aeiouun'));

COMMENT ON TABLE public.tipos_unidad IS
  'Tipos de unidad of an Iglesia (#91): Ministerio, Consejo, Comité and its own. In use, renamed or deactivated; deleted only if never used (#100).';
COMMENT ON TABLE public.cargos IS
  'Cargos of an Iglesia (#96): Pastor, Líder, Diácono… In use, renamed or deactivated; deleted only if never used (#100).';

-- What is in use is not deleted, and the message says what can be done instead.
-- SECURITY DEFINER so it sees every Unidad and assignment, also those RLS hides.
-- (The foreign keys refuse it too, with a message for no one.)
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

-- Orders a whole catalog of the caller's Iglesia, 'tipos_unidad' or 'cargos'.
-- p_ids holds each of its elements once, in the new order; p_orden_visto, at
-- the same positions, the orden each one had on the screen. If the catalog or
-- its order changed since the screen read them, nothing is ordered.
CREATE OR REPLACE FUNCTION public.ordenar_catalogo(
  p_catalogo TEXT,
  p_ids UUID[],
  p_orden_visto BIGINT[]
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_ong_id UUID := public.get_user_ong_id();
  v_ids UUID[];
  v_ordenes BIGINT[];
  v_ids_vistos UUID[];
  v_ordenes_vistos BIGINT[];
BEGIN
  IF v_ong_id IS NULL OR NOT public.puede_editar_organigrama(v_ong_id) THEN
    RAISE EXCEPTION 'Solo el Administrador o el Secretario ordenan los catálogos.'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- The rows are locked in one order, so two orderings of a catalog wait for
  -- each other; NO KEY, so nobody giving a Tipo or a Cargo waits.
  IF p_catalogo = 'tipos_unidad' THEN
    SELECT array_agg(t.id ORDER BY t.id), array_agg(t.orden ORDER BY t.id)
    INTO v_ids, v_ordenes
    FROM (
      SELECT id, orden FROM public.tipos_unidad
      WHERE ong_id = v_ong_id ORDER BY id FOR NO KEY UPDATE
    ) AS t;
  ELSIF p_catalogo = 'cargos' THEN
    SELECT array_agg(c.id ORDER BY c.id), array_agg(c.orden ORDER BY c.id)
    INTO v_ids, v_ordenes
    FROM (
      SELECT id, orden FROM public.cargos
      WHERE ong_id = v_ong_id ORDER BY id FOR NO KEY UPDATE
    ) AS c;
  ELSE
    RAISE EXCEPTION 'No existe el catálogo «%».', p_catalogo
      USING ERRCODE = 'invalid_parameter_value';
  END IF;

  SELECT array_agg(v.id ORDER BY v.id), array_agg(v.orden ORDER BY v.id)
  INTO v_ids_vistos, v_ordenes_vistos
  FROM unnest(p_ids, p_orden_visto) AS v (id, orden);

  IF cardinality(p_ids) IS DISTINCT FROM cardinality(p_orden_visto)
     OR v_ids IS DISTINCT FROM v_ids_vistos
     OR v_ordenes IS DISTINCT FROM v_ordenes_vistos THEN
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

REVOKE ALL ON FUNCTION public.ordenar_catalogo(TEXT, UUID[], BIGINT[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ordenar_catalogo(TEXT, UUID[], BIGINT[]) TO authenticated;

RESET lock_timeout;
RESET statement_timeout;
