-- =============================================================================
-- Cargos (#96): the catalog of Cargos and who serves where
-- =============================================================================
-- Every Iglesia has a catalog of Cargos (name, whether it is of leadership,
-- order and active) and the assignments of its Personas to its Unidades:
-- Persona, Unidad, Cargo, desde, hasta, creado_por and terminado_por.
--
-- Rules, here so they hold for every client (the Organización module repeats
-- them for the screen and for Modo Demostración):
-- - A Persona has at most one active Cargo per Unidad (partial unique index).
--   Assigning another one replaces it: the current one ends today and the new
--   one starts, in one transaction (asignar_cargo).
-- - An Inactiva Persona and an archived Unidad take no new Cargos, and only an
--   active Cargo of the catalog is given.
-- - Assignments are never deleted. Ending one keeps the date and its author.
-- - When a Persona becomes Inactiva, all their active Cargos end that day,
--   with whoever changed the Condición as their author.
--
-- Access until the Alcance exists (#102): any Usuario of the Iglesia reads the
-- catalog and the assignments of leadership; the other assignments only the
-- global roles. Only the Administrador and the Secretario write.
-- =============================================================================

SET lock_timeout = '5s';
SET statement_timeout = '60s';

CREATE TABLE public.cargos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ong_id UUID NOT NULL REFERENCES public.ongs(id) ON DELETE CASCADE,
  nombre TEXT NOT NULL,
  es_liderazgo BOOLEAN NOT NULL DEFAULT false,
  orden BIGINT NOT NULL DEFAULT 0,
  activo BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT cargos_nombre_valido
    CHECK (btrim(nombre) <> '' AND char_length(nombre) <= 60),
  CONSTRAINT cargos_nombre_unico UNIQUE (ong_id, nombre),
  -- Lets an assignment reference a Cargo of its own Iglesia only.
  CONSTRAINT cargos_id_ong_unico UNIQUE (id, ong_id)
);

COMMENT ON TABLE public.cargos IS
  'Cargos of an Iglesia (#96): Pastor, Líder, Diácono… Renamed or deactivated, never deleted.';

CREATE TABLE public.asignaciones_cargo (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ong_id UUID NOT NULL REFERENCES public.ongs(id) ON DELETE CASCADE,
  persona_id TEXT NOT NULL REFERENCES public.beneficiarios(id) ON DELETE CASCADE,
  unidad_id UUID NOT NULL,
  cargo_id UUID NOT NULL,
  desde DATE NOT NULL DEFAULT current_date,
  hasta DATE,
  -- Set by trg_asignaciones_cargo_validar from the session, never by the client.
  creado_por UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  terminado_por UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT asignaciones_cargo_fechas CHECK (hasta IS NULL OR hasta >= desde),
  CONSTRAINT asignaciones_cargo_unidad_misma_iglesia
    FOREIGN KEY (unidad_id, ong_id) REFERENCES public.unidades (id, ong_id),
  CONSTRAINT asignaciones_cargo_cargo_misma_iglesia
    FOREIGN KEY (cargo_id, ong_id) REFERENCES public.cargos (id, ong_id)
);

COMMENT ON TABLE public.asignaciones_cargo IS
  'Who serves where (#96): one row per Cargo a Persona has had in a Unidad. Never deleted.';

-- At most one active Cargo per Persona and Unidad.
CREATE UNIQUE INDEX asignaciones_cargo_una_activa
  ON public.asignaciones_cargo (persona_id, unidad_id) WHERE hasta IS NULL;
CREATE INDEX asignaciones_cargo_ong_idx ON public.asignaciones_cargo (ong_id);
CREATE INDEX asignaciones_cargo_unidad_idx ON public.asignaciones_cargo (unidad_id, ong_id);
CREATE INDEX asignaciones_cargo_cargo_idx ON public.asignaciones_cargo (cargo_id, ong_id);

-- -----------------------------------------------------------------------------
-- The rules of an assignment
-- -----------------------------------------------------------------------------
-- A new assignment starts today, by whoever is signed in. An existing one only
-- ends: today, by whoever ends it. Trusted server code (service role, the
-- migrations) may set its own dates.
CREATE OR REPLACE FUNCTION public.asignaciones_cargo_validar()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  -- current_user is the caller's role only because this function is SECURITY
  -- INVOKER: app requests arrive as authenticated or anon.
  v_app BOOLEAN := current_user IN ('authenticated', 'anon');
  v_condicion public.condicion_membresia;
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.creado_por := auth.uid();
    NEW.terminado_por := NULL;
    NEW.hasta := NULL;
    IF v_app THEN
      NEW.desde := current_date;
    END IF;

    SELECT b.condicion INTO v_condicion
    FROM public.beneficiarios b
    WHERE b.id = NEW.persona_id AND b.ong_id = NEW.ong_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'No encontramos a esa Persona en tu Iglesia.'
        USING ERRCODE = 'no_data_found', HINT = 'organigrama';
    END IF;
    IF v_condicion = 'inactivo' THEN
      RAISE EXCEPTION 'Una Persona Inactiva no recibe Cargos nuevos.'
        USING ERRCODE = 'check_violation', HINT = 'organigrama';
    END IF;
    IF EXISTS (
      SELECT 1 FROM public.unidades u WHERE u.id = NEW.unidad_id AND u.archivada_at IS NOT NULL
    ) THEN
      RAISE EXCEPTION 'Una Unidad archivada no admite Cargos nuevos.'
        USING ERRCODE = 'check_violation', HINT = 'organigrama';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.cargos c WHERE c.id = NEW.cargo_id AND c.activo) THEN
      RAISE EXCEPTION 'Elige un Cargo activo del catálogo.'
        USING ERRCODE = 'check_violation', HINT = 'organigrama';
    END IF;
    RETURN NEW;
  END IF;

  IF OLD.hasta IS NOT NULL
    OR NEW.hasta IS NULL
    OR NEW.ong_id <> OLD.ong_id
    OR NEW.persona_id <> OLD.persona_id
    OR NEW.unidad_id <> OLD.unidad_id
    OR NEW.cargo_id <> OLD.cargo_id
    OR NEW.desde <> OLD.desde
    OR NEW.creado_por IS DISTINCT FROM OLD.creado_por
  THEN
    RAISE EXCEPTION 'Un Cargo asignado no cambia: se termina y se asigna otro.'
      USING ERRCODE = 'check_violation', HINT = 'organigrama';
  END IF;
  NEW.terminado_por := auth.uid();
  IF v_app THEN
    NEW.hasta := current_date;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_asignaciones_cargo_validar
BEFORE INSERT OR UPDATE ON public.asignaciones_cargo
FOR EACH ROW EXECUTE FUNCTION public.asignaciones_cargo_validar();

-- -----------------------------------------------------------------------------
-- A Persona who becomes Inactiva leaves all their Cargos that day
-- -----------------------------------------------------------------------------
-- SECURITY DEFINER so every active Cargo ends, also those RLS would hide from
-- whoever changes the Condición; terminado_por still comes from the session.
CREATE OR REPLACE FUNCTION public.terminar_cargos_de_inactivo()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.asignaciones_cargo
  SET hasta = current_date
  WHERE persona_id = NEW.id
    AND hasta IS NULL;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.terminar_cargos_de_inactivo() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_terminar_cargos_de_inactivo
AFTER UPDATE OF condicion ON public.beneficiarios
FOR EACH ROW
WHEN (NEW.condicion = 'inactivo' AND OLD.condicion IS DISTINCT FROM 'inactivo')
EXECUTE FUNCTION public.terminar_cargos_de_inactivo();

-- -----------------------------------------------------------------------------
-- Template: the Cargos of an Iglesia. Idempotent; renamed ones are not redone.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._cargos_plantilla(p_ong_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.cargos WHERE ong_id = p_ong_id) THEN
    RETURN;
  END IF;
  INSERT INTO public.cargos (ong_id, nombre, es_liderazgo, orden)
  VALUES
    (p_ong_id, 'Pastor', true, 1),
    (p_ong_id, 'Copastor', true, 2),
    (p_ong_id, 'Líder', true, 3),
    (p_ong_id, 'Colíder', true, 4),
    (p_ong_id, 'Anciano', false, 5),
    (p_ong_id, 'Diácono', false, 6),
    (p_ong_id, 'Miembro', false, 7);
END;
$$;

REVOKE ALL ON FUNCTION public._cargos_plantilla(UUID) FROM PUBLIC, anon, authenticated;

-- Runs as its owner, like the Organigrama's template: an Iglesia may be created
-- by a Usuario who cannot write its catalogs yet.
CREATE OR REPLACE FUNCTION public.cargos_plantilla_iglesia()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public._cargos_plantilla(NEW.id);
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.cargos_plantilla_iglesia() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_cargos_plantilla
AFTER INSERT OR UPDATE OF tipo_organizacion ON public.ongs
FOR EACH ROW
WHEN (NEW.tipo_organizacion = 'ekklesia')
EXECUTE FUNCTION public.cargos_plantilla_iglesia();

-- Backfill: every existing Iglesia gets its Cargos.
SELECT public._cargos_plantilla(o.id)
FROM public.ongs o
WHERE o.tipo_organizacion = 'ekklesia';

-- -----------------------------------------------------------------------------
-- RLS
-- -----------------------------------------------------------------------------
-- The roles that read every assignment of their Iglesia until the Alcance
-- exists (#102). Pastor and Líder de ministerio read those of leadership.
CREATE OR REPLACE FUNCTION public.lee_todas_las_asignaciones()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT public.has_any_role(
    ARRAY['admin_iglesia', 'administrador', 'secretario', 'tesorero', 'auditor_iglesia']
  );
$$;

REVOKE ALL ON FUNCTION public.lee_todas_las_asignaciones() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lee_todas_las_asignaciones() TO authenticated;

-- Any Usuario of an Iglesia, by any of its Roles de sistema.
CREATE OR REPLACE FUNCTION public.es_usuario_de_iglesia()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT public.has_any_role(ARRAY[
      'admin_iglesia', 'administrador', 'secretario', 'pastor', 'lider_ministerio',
      'tesorero', 'auditor_iglesia'
    ])
    AND EXISTS (
      SELECT 1 FROM public.ongs o
      WHERE o.id = public.get_user_ong_id() AND o.tipo_organizacion = 'ekklesia'
    );
$$;

REVOKE ALL ON FUNCTION public.es_usuario_de_iglesia() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.es_usuario_de_iglesia() TO authenticated;

ALTER TABLE public.cargos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.asignaciones_cargo ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.cargos FROM anon, authenticated;
REVOKE ALL ON public.asignaciones_cargo FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.cargos TO authenticated;
-- Never DELETE: an assignment ends, it is not erased.
GRANT SELECT, INSERT, UPDATE ON public.asignaciones_cargo TO authenticated;

CREATE POLICY cargos_select ON public.cargos
FOR SELECT TO authenticated
USING (ong_id = public.get_user_ong_id());

CREATE POLICY cargos_insert ON public.cargos
FOR INSERT TO authenticated
WITH CHECK (ong_id = public.get_user_ong_id() AND public.puede_editar_organigrama(ong_id));

CREATE POLICY cargos_update ON public.cargos
FOR UPDATE TO authenticated
USING (ong_id = public.get_user_ong_id() AND public.puede_editar_organigrama(ong_id))
WITH CHECK (ong_id = public.get_user_ong_id() AND public.puede_editar_organigrama(ong_id));

CREATE POLICY asignaciones_cargo_select ON public.asignaciones_cargo
FOR SELECT TO authenticated
USING (
  ong_id = public.get_user_ong_id()
  AND (
    public.lee_todas_las_asignaciones()
    OR EXISTS (
      SELECT 1 FROM public.cargos c
      WHERE c.id = asignaciones_cargo.cargo_id AND c.es_liderazgo
    )
  )
);

CREATE POLICY asignaciones_cargo_insert ON public.asignaciones_cargo
FOR INSERT TO authenticated
WITH CHECK (ong_id = public.get_user_ong_id() AND public.puede_editar_organigrama(ong_id));

CREATE POLICY asignaciones_cargo_update ON public.asignaciones_cargo
FOR UPDATE TO authenticated
USING (ong_id = public.get_user_ong_id() AND public.puede_editar_organigrama(ong_id))
WITH CHECK (ong_id = public.get_user_ong_id() AND public.puede_editar_organigrama(ong_id));

-- How many Personas have an active Cargo in each Unidad of the Iglesia. Every
-- Usuario of the Iglesia gets the numbers, also when RLS hides the Cargos that
-- are not of leadership from them: how many, never who.
CREATE OR REPLACE FUNCTION public.personas_con_cargo_por_unidad()
RETURNS TABLE (unidad_id UUID, personas INTEGER)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT a.unidad_id, count(*)::INTEGER
  FROM public.asignaciones_cargo a
  WHERE a.ong_id = public.get_user_ong_id()
    AND a.hasta IS NULL
    AND public.es_usuario_de_iglesia()
  GROUP BY a.unidad_id;
$$;

REVOKE ALL ON FUNCTION public.personas_con_cargo_por_unidad() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.personas_con_cargo_por_unidad() TO authenticated;

-- -----------------------------------------------------------------------------
-- Commands
-- -----------------------------------------------------------------------------
-- Gives a Persona a Cargo in a Unidad. If they already have an active Cargo
-- there, it ends today and the new one starts; if anything fails, nothing
-- changes. The same Cargo again changes nothing. SECURITY INVOKER: RLS applies.
CREATE OR REPLACE FUNCTION public.asignar_cargo(
  p_persona_id TEXT,
  p_unidad_id UUID,
  p_cargo_id UUID
)
RETURNS public.asignaciones_cargo
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_ong_id UUID := public.get_user_ong_id();
  v_actual public.asignaciones_cargo;
  v_nueva public.asignaciones_cargo;
BEGIN
  IF v_ong_id IS NULL OR NOT public.puede_editar_organigrama(v_ong_id) THEN
    RAISE EXCEPTION 'Solo el Administrador o el Secretario asignan Cargos.'
      USING ERRCODE = 'insufficient_privilege', HINT = 'organigrama';
  END IF;

  -- One assignment at a time per Persona and Unidad: whoever comes second sees
  -- the Cargo the first one gave, and replaces it.
  PERFORM pg_advisory_xact_lock(
    hashtextextended('asignar_cargo:' || p_persona_id || ':' || p_unidad_id::text, 0)
  );

  SELECT * INTO v_actual
  FROM public.asignaciones_cargo
  WHERE persona_id = p_persona_id
    AND unidad_id = p_unidad_id
    AND ong_id = v_ong_id
    AND hasta IS NULL;

  IF FOUND AND v_actual.cargo_id = p_cargo_id THEN
    RETURN v_actual;
  END IF;
  IF FOUND THEN
    UPDATE public.asignaciones_cargo SET hasta = current_date WHERE id = v_actual.id;
  END IF;

  INSERT INTO public.asignaciones_cargo (ong_id, persona_id, unidad_id, cargo_id)
  VALUES (v_ong_id, p_persona_id, p_unidad_id, p_cargo_id)
  RETURNING * INTO v_nueva;
  RETURN v_nueva;
END;
$$;

REVOKE ALL ON FUNCTION public.asignar_cargo(TEXT, UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.asignar_cargo(TEXT, UUID, UUID) TO authenticated;

-- Ends an active Cargo today, by whoever ends it.
CREATE OR REPLACE FUNCTION public.terminar_cargo(p_asignacion_id UUID)
RETURNS public.asignaciones_cargo
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_ong_id UUID := public.get_user_ong_id();
  v_terminada public.asignaciones_cargo;
BEGIN
  IF v_ong_id IS NULL OR NOT public.puede_editar_organigrama(v_ong_id) THEN
    RAISE EXCEPTION 'Solo el Administrador o el Secretario terminan Cargos.'
      USING ERRCODE = 'insufficient_privilege', HINT = 'organigrama';
  END IF;

  UPDATE public.asignaciones_cargo
  SET hasta = current_date
  WHERE id = p_asignacion_id
    AND ong_id = v_ong_id
    AND hasta IS NULL
  RETURNING * INTO v_terminada;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Ese Cargo ya terminó o no es de tu Iglesia.'
      USING ERRCODE = 'no_data_found', HINT = 'organigrama';
  END IF;
  RETURN v_terminada;
END;
$$;

REVOKE ALL ON FUNCTION public.terminar_cargo(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.terminar_cargo(UUID) TO authenticated;

-- The search to give a Cargo: Personas of the whole Iglesia, never the
-- Inactivas, and only their id, name and Condición. SECURITY DEFINER so it
-- stays Iglesia-wide when the directory narrows to the Alcance (#103).
CREATE OR REPLACE FUNCTION public.buscar_personas_iglesia(p_texto TEXT)
RETURNS TABLE (id TEXT, nombre TEXT, condicion public.condicion_membresia)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT b.id, btrim(b.nombre || ' ' || b.apellido), b.condicion
  FROM public.beneficiarios b
  WHERE b.ong_id = public.get_user_ong_id()
    AND public.es_usuario_de_iglesia()
    AND b.condicion <> 'inactivo'
    AND char_length(btrim(coalesce(p_texto, ''))) >= 2
    -- Case and accents do not matter: «perez» finds «Pérez».
    AND translate(lower(b.nombre || ' ' || b.apellido), 'áéíóúüñ', 'aeiouun') LIKE
      '%' || translate(lower(
        replace(replace(replace(btrim(p_texto), '\', '\\'), '%', '\%'), '_', '\_')
      ), 'áéíóúüñ', 'aeiouun') || '%'
  ORDER BY b.nombre, b.apellido, b.id
  LIMIT 20;
$$;

REVOKE ALL ON FUNCTION public.buscar_personas_iglesia(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.buscar_personas_iglesia(TEXT) TO authenticated;

RESET lock_timeout;
RESET statement_timeout;
