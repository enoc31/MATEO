-- =============================================================================
-- Who writes Personas
-- =============================================================================
-- One policy per operation on beneficiarios. Reading stays as it was: the
-- whole organization (#103 will narrow it).
--
-- - Register and edit: the roles of the screen «Miembros».
-- - Líder de ministerio: registers a Visitante, because
--   registrar_visitante_con_cargo() writes as its caller. Nothing else.
-- - Delete: the roles of «Miembros» too, but a Persona who has or had a Cargo,
--   or whose Condición has changed, only by whoever manages Cargos and
--   Condiciones: deleting her deletes that history.
-- - The public form (/registro) also works with a session open.
--
-- The role is asked in a subquery: once per statement, not once per row.
-- =============================================================================

SET lock_timeout = '5s';
SET statement_timeout = '30s';

-- The same list as MEMBER_MANAGE_ROLES in the app.
CREATE FUNCTION public.puede_gestionar_personas()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT public.has_any_role(ARRAY[
    'administrador', 'admin_iglesia', 'tesorero', 'pastor', 'secretario',
    'director', 'coordinador', 'auxiliar_campo'
  ]);
$$;

COMMENT ON FUNCTION public.puede_gestionar_personas() IS
  'If the current Usuario registers, edits and deletes Personas of their organization.';

-- SECURITY DEFINER: whoever deletes may not read every Cargo nor the history.
-- Registering a Persona already writes her first Condición, so one entry is
-- not a change.
CREATE FUNCTION public.persona_con_historial(p_persona_id TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.asignaciones_cargo a
    WHERE a.persona_id = p_persona_id AND a.ong_id = public.get_user_ong_id()
  ) OR (
    SELECT count(*) > 1 FROM public.condicion_historial h
    WHERE h.persona_id = p_persona_id AND h.ong_id = public.get_user_ong_id()
  );
$$;

COMMENT ON FUNCTION public.persona_con_historial(TEXT) IS
  'If a Persona of the current organization has or had a Cargo, or changed her Condición.';

REVOKE ALL ON FUNCTION public.puede_gestionar_personas() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.persona_con_historial(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.puede_gestionar_personas() TO authenticated;
GRANT EXECUTE ON FUNCTION public.persona_con_historial(TEXT) TO authenticated;

DROP POLICY "aislamiento_ong_beneficiarios" ON public.beneficiarios;

CREATE POLICY beneficiarios_select ON public.beneficiarios
FOR SELECT TO authenticated
USING (ong_id = public.get_user_ong_id());

CREATE POLICY beneficiarios_insert ON public.beneficiarios
FOR INSERT TO authenticated
WITH CHECK (
  ong_id = public.get_user_ong_id()
  AND (
    (SELECT public.puede_gestionar_personas())
    OR (
      (SELECT public.has_role('lider_ministerio'))
      AND public.es_iglesia(ong_id)
      AND condicion = 'visitante'
    )
  )
);

CREATE POLICY beneficiarios_update ON public.beneficiarios
FOR UPDATE TO authenticated
USING (ong_id = public.get_user_ong_id() AND (SELECT public.puede_gestionar_personas()))
WITH CHECK (ong_id = public.get_user_ong_id() AND (SELECT public.puede_gestionar_personas()));

CREATE POLICY beneficiarios_delete ON public.beneficiarios
FOR DELETE TO authenticated
USING (
  ong_id = public.get_user_ong_id()
  AND (SELECT public.puede_gestionar_personas())
  AND (
    (SELECT public.has_any_role(ARRAY['administrador', 'admin_iglesia', 'secretario']))
    OR NOT public.persona_con_historial(id)
  )
);

-- Whoever has a session registers in the active jornadas of their organization,
-- the ones they can read.
ALTER POLICY beneficiarios_anon_insert ON public.beneficiarios TO anon, authenticated;

RESET lock_timeout;
RESET statement_timeout;
