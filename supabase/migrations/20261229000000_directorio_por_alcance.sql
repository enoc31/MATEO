-- =============================================================================
-- The directory follows the Alcance (#103)
-- =============================================================================
-- A row of beneficiarios is the whole file of a Persona, and RLS filters rows,
-- not columns. So whoever may not see all of it reads no row at all:
-- - Administrador, Secretario, Tesorero and Auditor: every Persona, as before.
-- - Pastor: the Personas with an active Cargo in the Alcance of that role.
-- - Líder de ministerio: no row. tarjetas_de_personas() gives them the basic
--   card of the Personas with an active Cargo in their Alcance.
-- - An ONG has no Alcance: it reads its Personas as before.
--
-- What everyone in the Iglesia still reads has its own function, with only the
-- columns it needs: buscar_personas_iglesia() to give a Cargo, and
-- personas_con_cargo() to name who serves in the Organigrama.
--
-- What a scoped role reads always comes from alcance_de_rol(), one role at a
-- time: the union of the roles never opens a file.
-- =============================================================================

SET lock_timeout = '5s';
SET statement_timeout = '30s';

-- The same list as PERSONA_READ_ROLES in the app. The roles of an ONG are here
-- because a Usuario may keep one when the organization becomes an Iglesia.
CREATE FUNCTION public.lee_todas_las_personas()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT NOT public.es_iglesia(public.get_user_ong_id())
    OR public.has_any_role(ARRAY[
      'admin_iglesia', 'administrador', 'secretario', 'tesorero', 'auditor_iglesia',
      'director', 'coordinador', 'auxiliar_campo', 'auditor', 'super_admin'
    ]);
$$;

COMMENT ON FUNCTION public.lee_todas_las_personas() IS
  'If the current Usuario reads the whole file of every Persona of their organization (#103).';

-- SECURITY DEFINER: the policies of beneficiarios ask it, and it must not
-- depend on what the caller reads of asignaciones_cargo. The Usuario and the
-- Iglesia come from the session.
CREATE FUNCTION public.personas_en_alcance(p_rol TEXT)
RETURNS SETOF TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT DISTINCT a.persona_id
  FROM public.asignaciones_cargo a
  WHERE a.ong_id = public.get_user_ong_id()
    AND a.hasta IS NULL
    AND a.unidad_id IN (SELECT public.alcance_de_rol(p_rol));
$$;

COMMENT ON FUNCTION public.personas_en_alcance(TEXT) IS
  'Personas with an active Cargo in the Alcance of one Rol de sistema of the current Usuario (#103).';

REVOKE ALL ON FUNCTION public.lee_todas_las_personas() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.personas_en_alcance(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lee_todas_las_personas() TO authenticated;
GRANT EXECUTE ON FUNCTION public.personas_en_alcance(TEXT) TO authenticated;

-- -----------------------------------------------------------------------------
-- Who reads and changes the whole file
-- -----------------------------------------------------------------------------
-- The subselects are not correlated: they run once per query.
ALTER POLICY beneficiarios_select ON public.beneficiarios
USING (
  ong_id = public.get_user_ong_id()
  AND (
    (SELECT public.lee_todas_las_personas())
    OR id IN (SELECT public.personas_en_alcance('pastor'))
  )
);

-- Who edits and deletes stays as in 20261227100000, among the Personas they
-- read. It is said here too because PostgreSQL does not ask the SELECT policy
-- for an UPDATE or a DELETE that reads no column.
ALTER POLICY beneficiarios_update ON public.beneficiarios
USING (
  ong_id = public.get_user_ong_id()
  AND (SELECT public.puede_gestionar_personas())
  AND (
    (SELECT public.lee_todas_las_personas())
    OR id IN (SELECT public.personas_en_alcance('pastor'))
  )
);

ALTER POLICY beneficiarios_delete ON public.beneficiarios
USING (
  ong_id = public.get_user_ong_id()
  AND (SELECT public.puede_gestionar_personas())
  AND (
    (SELECT public.lee_todas_las_personas())
    OR id IN (SELECT public.personas_en_alcance('pastor'))
  )
  AND (
    (SELECT public.has_any_role(ARRAY['administrador', 'admin_iglesia', 'secretario']))
    OR NOT public.persona_con_historial(id)
  )
);

-- -----------------------------------------------------------------------------
-- The basic card, for a Líder de ministerio
-- -----------------------------------------------------------------------------
-- Her Cargos are read from asignaciones_cargo, which already follows the Alcance.
CREATE FUNCTION public.tarjetas_de_personas()
RETURNS TABLE (
  id TEXT,
  nombre TEXT,
  apellido TEXT,
  foto_url TEXT,
  telefono TEXT,
  email TEXT,
  condicion public.condicion_membresia
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT b.id, b.nombre, b.apellido, b.foto_url, b.telefono, b.email, b.condicion
  FROM public.beneficiarios b
  WHERE b.ong_id = public.get_user_ong_id()
    AND b.id IN (SELECT public.personas_en_alcance('lider_ministerio'));
$$;

COMMENT ON FUNCTION public.tarjetas_de_personas() IS
  'Basic card of the Personas in the Alcance of a Líder de ministerio: never the cédula, the address nor the health data (#103).';

-- -----------------------------------------------------------------------------
-- The names in the Organigrama
-- -----------------------------------------------------------------------------
-- The Personas of the Cargos the caller reads (the rule of
-- asignaciones_cargo_select): the active ones or, with a Unidad, all those of
-- its history. Outside the Alcance, only the name and the photo of who leads.
CREATE FUNCTION public.personas_con_cargo(p_unidad_id UUID DEFAULT NULL)
RETURNS TABLE (
  id TEXT,
  nombre TEXT,
  foto_url TEXT,
  condicion public.condicion_membresia
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH alcance AS MATERIALIZED (
    SELECT public.alcance_de_lectura() AS unidad_id
  ),
  leidas AS (
    SELECT
      a.persona_id,
      a.ong_id,
      bool_or(a.hasta IS NULL AND a.unidad_id IN (SELECT alcance.unidad_id FROM alcance)) AS dentro
    FROM public.asignaciones_cargo a
    JOIN public.cargos c ON c.id = a.cargo_id AND c.ong_id = a.ong_id
    WHERE a.ong_id = public.get_user_ong_id()
      AND (SELECT public.es_usuario_de_iglesia())
      AND (a.unidad_id = p_unidad_id OR (p_unidad_id IS NULL AND a.hasta IS NULL))
      AND (
        a.unidad_id IN (SELECT alcance.unidad_id FROM alcance)
        OR (a.hasta IS NULL AND c.es_liderazgo)
      )
    GROUP BY a.persona_id, a.ong_id
  )
  SELECT
    b.id,
    btrim(concat_ws(' ', b.nombre, b.apellido)),
    b.foto_url,
    CASE WHEN l.dentro THEN b.condicion END
  FROM leidas l
  JOIN public.beneficiarios b ON b.id = l.persona_id AND b.ong_id = l.ong_id;
$$;

COMMENT ON FUNCTION public.personas_con_cargo(UUID) IS
  'Name and photo of the Personas whose Cargos the current Usuario reads; the Condición only in their Alcance (#103).';

-- -----------------------------------------------------------------------------
-- Deleting a jornada touches its Personas
-- -----------------------------------------------------------------------------
-- RLS skips the ones the caller may not change, without an error. The app asks
-- first, so a jornada is not deleted leaving some of them behind: unlinking
-- them follows beneficiarios_update, and deleting them beneficiarios_delete.
-- Whoever deletes a jornada (jornadas_delete) always manages Personas.
CREATE FUNCTION public.jornada_con_personas_sin_acceso(p_jornada_id TEXT, p_eliminarlas BOOLEAN)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.beneficiarios b
    WHERE b.jornada_id = p_jornada_id
      AND b.ong_id = public.get_user_ong_id()
      AND (
        NOT (
          (SELECT public.lee_todas_las_personas())
          OR b.id IN (SELECT public.personas_en_alcance('pastor'))
        )
        OR (
          p_eliminarlas
          AND NOT (SELECT public.has_any_role(ARRAY['administrador', 'admin_iglesia', 'secretario']))
          AND public.persona_con_historial(b.id)
        )
      )
  );
$$;

COMMENT ON FUNCTION public.jornada_con_personas_sin_acceso(TEXT, BOOLEAN) IS
  'If a jornada has Personas the current Usuario cannot unlink or, with p_eliminarlas, delete (#103).';

REVOKE ALL ON FUNCTION public.tarjetas_de_personas() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.personas_con_cargo(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.jornada_con_personas_sin_acceso(TEXT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.tarjetas_de_personas() TO authenticated;
GRANT EXECUTE ON FUNCTION public.personas_con_cargo(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.jornada_con_personas_sin_acceso(TEXT, BOOLEAN) TO authenticated;

RESET lock_timeout;
RESET statement_timeout;
