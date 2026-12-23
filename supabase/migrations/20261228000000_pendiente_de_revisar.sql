-- =============================================================================
-- «Pendiente de revisar» (#104)
-- =============================================================================
-- What the Administrador and the Secretario need to work through the list:
-- - lideres_sin_alcance(): the Pastores and Líderes de ministerio who lead no
--   Unidad, because their Usuario has no Persona or she has no active Cargo de
--   liderazgo.
-- - marcar_pendientes_revisados(): takes cases of the transition off the list.
--
-- The cases themselves are already read through pendientes_revision_select
-- (#95). Both functions follow the same rule, puede_gestionar_condicion().
-- =============================================================================

SET lock_timeout = '5s';
SET statement_timeout = '30s';

-- SECURITY DEFINER: a Secretario does not read the roles of other Usuarios
-- (usuario_roles), and this gives them only these ones. The Iglesia comes from
-- the session. An Alcance belongs to a role, so a Tesorero who is also a Líder
-- is here too while they lead no Unidad.
CREATE FUNCTION public.lideres_sin_alcance()
RETURNS TABLE (
  usuario_id UUID,
  nombre TEXT,
  email TEXT,
  roles TEXT[],
  persona_id TEXT,
  persona_nombre TEXT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    p.id,
    p.nombre_completo::text,
    p.email::text,
    r.roles,
    b.id::text,
    NULLIF(btrim(concat_ws(' ', b.nombre, b.apellido)), '')
  FROM public.usuarios_perfiles p
  CROSS JOIN LATERAL (
    SELECT array_agg(ur.rol::text ORDER BY ur.rol::text) AS roles
    FROM public.usuario_roles ur
    WHERE ur.usuario_id = p.id
      AND ur.ong_id = p.ong_id
      AND ur.rol::text IN ('pastor', 'lider_ministerio')
  ) r
  LEFT JOIN public.beneficiarios b ON b.id = p.persona_id AND b.ong_id = p.ong_id
  WHERE p.ong_id = public.get_user_ong_id()
    AND public.puede_gestionar_condicion(p.ong_id)
    AND p.aprobado
    AND r.roles IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM public.asignaciones_cargo a
      JOIN public.cargos c ON c.id = a.cargo_id AND c.ong_id = a.ong_id
      WHERE a.persona_id = p.persona_id
        AND a.ong_id = p.ong_id
        AND a.hasta IS NULL
        AND c.es_liderazgo
    )
  ORDER BY p.nombre_completo, p.id;
$$;

COMMENT ON FUNCTION public.lideres_sin_alcance() IS
  'Pastores and Líderes de ministerio of the Iglesia who lead no Unidad (#104). Only for its Administrador and Secretario.';

-- SECURITY DEFINER: nobody writes pendientes_revision from the app, so who
-- reviewed a case, and when, is always what happened.
--
-- p_casos: [{"id": …, "datos": …}], each case with the datos_anteriores that
-- were on screen. A case keeps its id when its data changes, so the id alone
-- would close something nobody saw.
CREATE FUNCTION public.marcar_pendientes_revisados(p_casos JSONB)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_ong_id UUID := public.get_user_ong_id();
BEGIN
  IF v_ong_id IS NULL OR public.puede_gestionar_condicion(v_ong_id) IS NOT TRUE THEN
    RAISE EXCEPTION 'Solo el Administrador o el Secretario revisan los casos pendientes.'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Locked before comparing, so the data cannot change in between.
  PERFORM 1
  FROM public.pendientes_revision p
  WHERE p.ong_id = v_ong_id
    AND p.id IN (SELECT visto.id FROM jsonb_to_recordset(p_casos) AS visto (id UUID))
  ORDER BY p.id
  FOR UPDATE;

  IF EXISTS (
    SELECT 1 FROM jsonb_to_recordset(p_casos) AS visto (id UUID)
    WHERE NOT EXISTS (
      SELECT 1 FROM public.pendientes_revision p
      WHERE p.id = visto.id AND p.ong_id = v_ong_id
    )
  ) THEN
    RAISE EXCEPTION 'No encontramos ese caso en tu Iglesia.' USING ERRCODE = 'no_data_found';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(p_casos) AS visto (id UUID, datos JSONB)
    JOIN public.pendientes_revision p ON p.id = visto.id AND p.ong_id = v_ong_id
    WHERE p.datos_anteriores IS DISTINCT FROM visto.datos
  ) THEN
    RAISE EXCEPTION 'El caso cambió desde que abriste la lista. Revisa sus datos antes de marcarlo.'
      USING ERRCODE = 'object_not_in_prerequisite_state';
  END IF;

  -- A case someone else already reviewed keeps its author and its date.
  UPDATE public.pendientes_revision p
  SET revisado_at = now(), revisado_por = auth.uid()
  WHERE p.id IN (SELECT visto.id FROM jsonb_to_recordset(p_casos) AS visto (id UUID))
    AND p.ong_id = v_ong_id
    AND p.revisado_at IS NULL;
END;
$$;

COMMENT ON FUNCTION public.marcar_pendientes_revisados(JSONB) IS
  'Marks cases of «Pendiente de revisar» as reviewed by the current Usuario, if they are still as shown (#104).';

REVOKE ALL ON FUNCTION public.lideres_sin_alcance() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.marcar_pendientes_revisados(JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lideres_sin_alcance() TO authenticated;
GRANT EXECUTE ON FUNCTION public.marcar_pendientes_revisados(JSONB) TO authenticated;

RESET lock_timeout;
RESET statement_timeout;
