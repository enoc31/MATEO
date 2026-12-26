-- =============================================================================
-- Alcance (#102, ADR 0005): the Unidades each Rol de sistema of a Usuario acts on
-- =============================================================================
-- - Administrador, Secretario, Tesorero and Auditor: every Unidad of the Iglesia.
-- - Pastor and Líder de ministerio: the Unidades where the Persona linked with
--   the Usuario has an active Cargo de liderazgo, and every Unidad below them.
--
-- The Alcance belongs to a role, not to the Usuario. Whoever is Tesorero and
-- Líder reads the whole Iglesia and writes only below the Unidades they lead,
-- so there are two questions, and no policy mixes them:
-- - alcance_de_lectura(): the union of all their roles.
-- - alcance_de_escritura(): only the roles that give and end Cargos, each one in
--   its own Alcance (20261224010000).
--
-- These functions are SECURITY DEFINER because the policy of
-- asignaciones_cargo uses them and they read asignaciones_cargo: as the caller,
-- RLS would call itself. So each one takes the Usuario and the Iglesia from the
-- session, never from an argument. The policies still AND the tenant outside.
-- =============================================================================
SET lock_timeout = '5s';
SET statement_timeout = '30s';

-- Where the caller's Persona has an active Cargo de liderazgo. The app reads it
-- too, and works out the Unidades below with the Organigrama it already has.
CREATE FUNCTION public.unidades_lideradas()
RETURNS SETOF UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT DISTINCT a.unidad_id
  FROM public.usuarios_perfiles p
  JOIN public.asignaciones_cargo a ON a.persona_id = p.persona_id AND a.ong_id = p.ong_id
  JOIN public.cargos c ON c.id = a.cargo_id AND c.ong_id = a.ong_id
  WHERE p.id = auth.uid()
    AND p.ong_id = public.get_user_ong_id()
    AND a.hasta IS NULL
    AND c.es_liderazgo;
$$;

COMMENT ON FUNCTION public.unidades_lideradas() IS
  'Unidades where the Persona of the current Usuario has an active Cargo de liderazgo (#102).';

-- The Alcance of one Rol de sistema of the caller; nothing if they do not hold it.
CREATE FUNCTION public.alcance_de_rol(p_rol TEXT)
RETURNS SETOF UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH RECURSIVE rama AS (
    SELECT u.id
    FROM public.unidades u
    WHERE u.ong_id = public.get_user_ong_id()
      AND p_rol IN ('pastor', 'lider_ministerio')
      AND public.has_role(p_rol)
      AND u.id IN (SELECT public.unidades_lideradas())
    UNION
    SELECT h.id
    FROM public.unidades h
    JOIN rama r ON h.unidad_superior_id = r.id
    WHERE h.ong_id = public.get_user_ong_id()
  )
  SELECT rama.id FROM rama
  UNION
  SELECT u.id
  FROM public.unidades u
  WHERE u.ong_id = public.get_user_ong_id()
    AND p_rol IN ('admin_iglesia', 'administrador', 'secretario', 'tesorero', 'auditor_iglesia')
    AND public.has_role(p_rol);
$$;

COMMENT ON FUNCTION public.alcance_de_rol(TEXT) IS
  'Alcance of one Rol de sistema of the current Usuario, archived Unidades included (#102).';

-- What the caller reads: the union of their roles, archived Unidades included.
CREATE FUNCTION public.alcance_de_lectura()
RETURNS SETOF UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT DISTINCT alcance.unidad_id
  FROM unnest(ARRAY[
    'admin_iglesia', 'administrador', 'secretario', 'tesorero', 'auditor_iglesia',
    'pastor', 'lider_ministerio'
  ]) AS r (rol)
  CROSS JOIN LATERAL public.alcance_de_rol(r.rol) AS alcance (unidad_id);
$$;

COMMENT ON FUNCTION public.alcance_de_lectura() IS
  'Unidades whose integrantes and history the current Usuario reads: the union of their roles (#102).';

REVOKE ALL ON FUNCTION public.unidades_lideradas() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.alcance_de_rol(TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.alcance_de_lectura() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.unidades_lideradas() TO authenticated;
GRANT EXECUTE ON FUNCTION public.alcance_de_rol(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.alcance_de_lectura() TO authenticated;

-- Everyone in the Iglesia sees who leads each Unidad today. The other
-- assignments, and the history, are read only within the Alcance. The
-- subselect is not correlated, so the Alcance is computed once per query.
DROP POLICY asignaciones_cargo_select ON public.asignaciones_cargo;
CREATE POLICY asignaciones_cargo_select ON public.asignaciones_cargo
FOR SELECT TO authenticated
USING (
  ong_id = public.get_user_ong_id()
  AND (
    unidad_id IN (SELECT public.alcance_de_lectura())
    OR (
      hasta IS NULL
      AND EXISTS (
        SELECT 1 FROM public.cargos c
        WHERE c.id = asignaciones_cargo.cargo_id AND c.es_liderazgo
      )
    )
  )
);

-- The Alcance replaces it. Only the old policy used it, no client calls it.
-- squawk-ignore ban-drop-function
DROP FUNCTION public.lee_todas_las_asignaciones();

RESET lock_timeout;
RESET statement_timeout;
