-- =============================================================================
-- Who writes the financial records and the jornadas
-- =============================================================================
-- One policy per operation, with the roles that the app asks for in the screen
-- of that operation. Reading stays as it was: the whole organization.
--
-- Commands that are SECURITY DEFINER and service_role do not go through these
-- policies. reconcile_financial_record() and the triggers that keep the
-- executed and committed amounts of presupuestos write as their caller, so the
-- roles that reconcile, audit expenses and approve requisitions are included.
--
-- The role is asked in a subquery: once per statement, not once per row.
-- =============================================================================

SET lock_timeout = '5s';
SET statement_timeout = '30s';

-- The roles of «Crear Proyecto».
CREATE FUNCTION public.puede_gestionar_proyectos()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT public.has_any_role(ARRAY['administrador', 'admin_iglesia', 'director']);
$$;

COMMENT ON FUNCTION public.puede_gestionar_proyectos() IS
  'If the current Usuario creates projects and donors in their organization.';

-- The roles of the screen «Presupuestos», which opens «Asistente Presupuesto».
CREATE FUNCTION public.puede_presupuestar()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT public.has_any_role(ARRAY[
    'administrador', 'admin_iglesia', 'tesorero', 'pastor', 'auditor_iglesia', 'auditor', 'director'
  ]);
$$;

COMMENT ON FUNCTION public.puede_presupuestar() IS
  'If the current Usuario saves the budget of a project of their organization.';

REVOKE ALL ON FUNCTION public.puede_gestionar_proyectos() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.puede_presupuestar() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.puede_gestionar_proyectos() TO authenticated;
GRANT EXECUTE ON FUNCTION public.puede_presupuestar() TO authenticated;

-- -----------------------------------------------------------------------------
-- transacciones_bancarias
-- -----------------------------------------------------------------------------
-- Import a statement and reconcile. The app deletes none: whoever manages finance.
DROP POLICY "aislamiento_ong_transacciones" ON public.transacciones_bancarias;

CREATE POLICY transacciones_bancarias_select ON public.transacciones_bancarias
FOR SELECT TO authenticated
USING (ong_id = public.get_user_ong_id());

CREATE POLICY transacciones_bancarias_insert ON public.transacciones_bancarias
FOR INSERT TO authenticated
WITH CHECK (
  ong_id = public.get_user_ong_id()
  AND (SELECT public.has_any_role(ARRAY[
    'administrador', 'admin_iglesia', 'tesorero', 'auditor_iglesia', 'director'
  ]))
);

CREATE POLICY transacciones_bancarias_update ON public.transacciones_bancarias
FOR UPDATE TO authenticated
USING (
  ong_id = public.get_user_ong_id()
  AND (SELECT public.has_any_role(ARRAY[
    'administrador', 'admin_iglesia', 'tesorero', 'auditor_iglesia', 'director'
  ]))
)
WITH CHECK (ong_id = public.get_user_ong_id());

CREATE POLICY transacciones_bancarias_delete ON public.transacciones_bancarias
FOR DELETE TO authenticated
USING (
  ong_id = public.get_user_ong_id()
  AND (SELECT public.has_any_role(ARRAY[
    'administrador', 'admin_iglesia', 'tesorero', 'director'
  ]))
);

-- -----------------------------------------------------------------------------
-- donantes
-- -----------------------------------------------------------------------------
-- They are registered with a project. The app neither edits nor deletes them.
DROP POLICY "aislamiento_ong_donantes" ON public.donantes;

CREATE POLICY donantes_select ON public.donantes
FOR SELECT TO authenticated
USING (ong_id = public.get_user_ong_id());

CREATE POLICY donantes_insert ON public.donantes
FOR INSERT TO authenticated
WITH CHECK (
  ong_id = public.get_user_ong_id()
  AND (SELECT public.puede_gestionar_proyectos())
);

CREATE POLICY donantes_update ON public.donantes
FOR UPDATE TO authenticated
USING (
  ong_id = public.get_user_ong_id()
  AND (SELECT public.puede_gestionar_proyectos())
)
WITH CHECK (ong_id = public.get_user_ong_id());

CREATE POLICY donantes_delete ON public.donantes
FOR DELETE TO authenticated
USING (
  ong_id = public.get_user_ong_id()
  AND (SELECT public.puede_gestionar_proyectos())
);

-- -----------------------------------------------------------------------------
-- proyectos
-- -----------------------------------------------------------------------------
-- «Asistente Presupuesto» also saves the indirect costs of the project.
DROP POLICY "aislamiento_ong_proyectos" ON public.proyectos;

CREATE POLICY proyectos_select ON public.proyectos
FOR SELECT TO authenticated
USING (ong_id = public.get_user_ong_id());

CREATE POLICY proyectos_insert ON public.proyectos
FOR INSERT TO authenticated
WITH CHECK (
  ong_id = public.get_user_ong_id()
  AND (SELECT public.puede_gestionar_proyectos())
);

CREATE POLICY proyectos_update ON public.proyectos
FOR UPDATE TO authenticated
USING (
  ong_id = public.get_user_ong_id()
  AND (SELECT public.puede_presupuestar())
)
WITH CHECK (ong_id = public.get_user_ong_id());

CREATE POLICY proyectos_delete ON public.proyectos
FOR DELETE TO authenticated
USING (
  ong_id = public.get_user_ong_id()
  AND (SELECT public.puede_gestionar_proyectos())
);

-- -----------------------------------------------------------------------------
-- presupuestos
-- -----------------------------------------------------------------------------
DROP POLICY "aislamiento_ong_presupuestos" ON public.presupuestos;

CREATE POLICY presupuestos_select ON public.presupuestos
FOR SELECT TO authenticated
USING (ong_id = public.get_user_ong_id());

CREATE POLICY presupuestos_insert ON public.presupuestos
FOR INSERT TO authenticated
WITH CHECK (
  ong_id = public.get_user_ong_id()
  AND (SELECT public.puede_presupuestar())
);

CREATE POLICY presupuestos_update ON public.presupuestos
FOR UPDATE TO authenticated
USING (
  ong_id = public.get_user_ong_id()
  AND (SELECT public.puede_presupuestar())
)
WITH CHECK (ong_id = public.get_user_ong_id());

CREATE POLICY presupuestos_delete ON public.presupuestos
FOR DELETE TO authenticated
USING (
  ong_id = public.get_user_ong_id()
  AND (SELECT public.puede_gestionar_proyectos())
);

-- -----------------------------------------------------------------------------
-- proyectos_partidas
-- -----------------------------------------------------------------------------
-- «Asistente Presupuesto» replaces the partidas of the project: deletes and inserts.
DROP POLICY "aislamiento_ong_proyectos_partidas" ON public.proyectos_partidas;

CREATE POLICY proyectos_partidas_select ON public.proyectos_partidas
FOR SELECT TO authenticated
USING (ong_id = public.get_user_ong_id());

CREATE POLICY proyectos_partidas_insert ON public.proyectos_partidas
FOR INSERT TO authenticated
WITH CHECK (
  ong_id = public.get_user_ong_id()
  AND (SELECT public.puede_presupuestar())
);

CREATE POLICY proyectos_partidas_update ON public.proyectos_partidas
FOR UPDATE TO authenticated
USING (
  ong_id = public.get_user_ong_id()
  AND (SELECT public.puede_gestionar_proyectos())
)
WITH CHECK (ong_id = public.get_user_ong_id());

CREATE POLICY proyectos_partidas_delete ON public.proyectos_partidas
FOR DELETE TO authenticated
USING (
  ong_id = public.get_user_ong_id()
  AND (SELECT public.puede_presupuestar())
);

-- -----------------------------------------------------------------------------
-- documentos_adjuntos
-- -----------------------------------------------------------------------------
-- Whoever uploads a file registers it as their own.
DROP POLICY "aislamiento_ong_documentos" ON public.documentos_adjuntos;

CREATE POLICY documentos_adjuntos_select ON public.documentos_adjuntos
FOR SELECT TO authenticated
USING (ong_id = public.get_user_ong_id());

CREATE POLICY documentos_adjuntos_insert ON public.documentos_adjuntos
FOR INSERT TO authenticated
WITH CHECK (
  ong_id = public.get_user_ong_id()
  AND usuario_id = (SELECT auth.uid())
  AND (SELECT public.has_any_role(ARRAY[
    'administrador', 'admin_iglesia', 'tesorero', 'pastor', 'secretario', 'lider_ministerio', 'director', 'coordinador', 'auxiliar_campo'
  ]))
);

CREATE POLICY documentos_adjuntos_update ON public.documentos_adjuntos
FOR UPDATE TO authenticated
USING (
  ong_id = public.get_user_ong_id()
  AND (SELECT public.has_any_role(ARRAY[
    'administrador', 'admin_iglesia', 'tesorero', 'director'
  ]))
)
WITH CHECK (ong_id = public.get_user_ong_id());

CREATE POLICY documentos_adjuntos_delete ON public.documentos_adjuntos
FOR DELETE TO authenticated
USING (
  ong_id = public.get_user_ong_id()
  AND (SELECT public.has_any_role(ARRAY[
    'administrador', 'admin_iglesia', 'tesorero', 'director'
  ]))
);

-- -----------------------------------------------------------------------------
-- jornadas
-- -----------------------------------------------------------------------------
-- Registering the first Persona of an organization creates its general jornada.
DROP POLICY "aislamiento_ong_jornadas" ON public.jornadas;

CREATE POLICY jornadas_select ON public.jornadas
FOR SELECT TO authenticated
USING (ong_id = public.get_user_ong_id());

CREATE POLICY jornadas_insert ON public.jornadas
FOR INSERT TO authenticated
WITH CHECK (
  ong_id = public.get_user_ong_id()
  AND (SELECT public.has_any_role(ARRAY[
    'administrador', 'admin_iglesia', 'tesorero', 'pastor', 'secretario', 'director', 'coordinador', 'auxiliar_campo'
  ]))
);

CREATE POLICY jornadas_update ON public.jornadas
FOR UPDATE TO authenticated
USING (
  ong_id = public.get_user_ong_id()
  AND (SELECT public.has_any_role(ARRAY[
    'administrador', 'admin_iglesia', 'pastor', 'director', 'coordinador'
  ]))
)
WITH CHECK (ong_id = public.get_user_ong_id());

CREATE POLICY jornadas_delete ON public.jornadas
FOR DELETE TO authenticated
USING (
  ong_id = public.get_user_ong_id()
  AND (SELECT public.has_any_role(ARRAY[
    'administrador', 'admin_iglesia', 'pastor', 'director', 'coordinador'
  ]))
);

RESET lock_timeout;
RESET statement_timeout;
