-- =============================================================================
-- Condición de membresía (#95)
-- =============================================================================
-- Every Persona of an Iglesia (a row of beneficiarios) has exactly one
-- Condición: Visitante, Congregante, Miembro formal or Inactivo, with the
-- motivo when Inactivo. Bautizado stays its own column.
--
-- Expand step: the mixed state (first element of tipo_donacion) and
-- cargo_eclesiastico stay as they are until #105. The transition maps the
-- mixed state to a Condición and leaves every ambiguous case, with a copy of
-- the previous data, in «Pendiente de revisar» (#104 shows that list).
--
-- Only the Administrador and the Secretario change the Condición, and every
-- change is kept in condicion_historial: since when and who did it.
-- =============================================================================

SET lock_timeout = '5s';
SET statement_timeout = '60s';

CREATE TYPE public.condicion_membresia AS ENUM (
  'visitante',
  'congregante',
  'miembro_formal',
  'inactivo'
);

CREATE TYPE public.motivo_inactividad AS ENUM (
  'trasladado',
  'fallecido',
  'apartado',
  'otro'
);

-- A new Persona enters as Visitante unless an Administrador or a Secretario
-- says otherwise (trg_validar_condicion). ONG rows keep the default and never
-- show it.
ALTER TABLE public.beneficiarios
  ADD COLUMN condicion public.condicion_membresia NOT NULL DEFAULT 'visitante',
  ADD COLUMN motivo_inactividad public.motivo_inactividad;

-- Every row has the new defaults, so the check can be validated at once.
ALTER TABLE public.beneficiarios
  ADD CONSTRAINT beneficiarios_motivo_si_inactivo
  CHECK ((condicion = 'inactivo') = (motivo_inactividad IS NOT NULL)) NOT VALID;
ALTER TABLE public.beneficiarios
  VALIDATE CONSTRAINT beneficiarios_motivo_si_inactivo;

COMMENT ON COLUMN public.beneficiarios.condicion IS
  'Condición de membresía of an Iglesia''s Persona (#95). Changed only through cambiar_condicion.';

-- -----------------------------------------------------------------------------
-- History: one row per Condición a Persona has had, newest last.
-- -----------------------------------------------------------------------------
CREATE TABLE public.condicion_historial (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ong_id UUID NOT NULL REFERENCES public.ongs(id) ON DELETE CASCADE,
  persona_id TEXT NOT NULL REFERENCES public.beneficiarios(id) ON DELETE CASCADE,
  condicion public.condicion_membresia NOT NULL,
  motivo_inactividad public.motivo_inactividad,
  desde TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- Null when the data transition or a public registration set it.
  autor UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  CONSTRAINT condicion_historial_motivo_si_inactivo
    CHECK ((condicion = 'inactivo') = (motivo_inactividad IS NOT NULL))
);

COMMENT ON TABLE public.condicion_historial IS
  'Every Condición of an Iglesia''s Persona (#95). Written only by trg_registrar_condicion.';

CREATE INDEX condicion_historial_persona_idx ON public.condicion_historial (persona_id, desde);
CREATE INDEX condicion_historial_ong_idx ON public.condicion_historial (ong_id);

-- -----------------------------------------------------------------------------
-- «Pendiente de revisar»: cases of the transition a person has to look at.
-- -----------------------------------------------------------------------------
CREATE TABLE public.pendientes_revision (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ong_id UUID NOT NULL REFERENCES public.ongs(id) ON DELETE CASCADE,
  persona_id TEXT NOT NULL REFERENCES public.beneficiarios(id) ON DELETE CASCADE,
  motivo TEXT NOT NULL,
  -- A copy of what the Persona had before: the mixed state («estado») and
  -- cargo_eclesiastico, unless it was the default «MIEMBRO GENERAL».
  datos_anteriores JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  revisado_at TIMESTAMPTZ,
  revisado_por UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  -- confirmar_condicion: the mixed state did not say the Condición for sure.
  -- confirmar_motivo_inactividad: Inactivo got the motivo «otro».
  -- asignar_cargo: a real previous cargo, to give as a Cargo by hand.
  CONSTRAINT pendientes_revision_motivo_valido CHECK (
    motivo IN ('confirmar_condicion', 'confirmar_motivo_inactividad', 'asignar_cargo')
  ),
  CONSTRAINT pendientes_revision_una_por_motivo UNIQUE (persona_id, motivo)
);

COMMENT ON TABLE public.pendientes_revision IS
  'Ambiguous cases of the Condición transition (#95), resolved in «Pendiente de revisar» (#104).';

CREATE INDEX pendientes_revision_ong_idx ON public.pendientes_revision (ong_id);

-- -----------------------------------------------------------------------------
-- Who may give or change a Condición: the Administrador and the Secretario of
-- an Iglesia (not of an ONG).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.puede_gestionar_condicion(p_ong_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT public.has_any_role(ARRAY['admin_iglesia', 'administrador', 'secretario'])
    AND EXISTS (
      SELECT 1 FROM public.ongs o
      WHERE o.id = p_ong_id AND o.tipo_organizacion = 'ekklesia'
    );
$$;

REVOKE ALL ON FUNCTION public.puede_gestionar_condicion(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.puede_gestionar_condicion(UUID) TO authenticated;

-- Requests from the app (anon, authenticated) may only add Visitantes and never
-- change a Condición, unless they come from an Administrador or a Secretario.
-- Migrations and internal functions run as other roles and are trusted.
CREATE OR REPLACE FUNCTION public.beneficiarios_validar_condicion()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  IF current_user NOT IN ('anon', 'authenticated') THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.condicion = 'visitante' AND NEW.motivo_inactividad IS NULL THEN
      RETURN NEW;
    END IF;
  ELSIF (NEW.condicion, NEW.motivo_inactividad)
        IS NOT DISTINCT FROM (OLD.condicion, OLD.motivo_inactividad) THEN
    RETURN NEW;
  END IF;

  -- Separate statements: anon (public registration form) may not execute
  -- puede_gestionar_condicion, and never gives a Condición anyway.
  IF current_user = 'anon' THEN
    RAISE EXCEPTION 'Solo el Administrador o el Secretario dan o cambian la Condición.'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NOT public.puede_gestionar_condicion(NEW.ong_id) THEN
    RAISE EXCEPTION 'Solo el Administrador o el Secretario dan o cambian la Condición.'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  RETURN NEW;
END;
$$;

-- Named after trg_set_ong_id, which fills ong_id first (triggers run by name).
CREATE TRIGGER trg_validar_condicion
BEFORE INSERT OR UPDATE OF condicion, motivo_inactividad ON public.beneficiarios
FOR EACH ROW EXECUTE FUNCTION public.beneficiarios_validar_condicion();

-- Keeps the history of every Persona of an Iglesia. Runs as its owner: the
-- history accepts no writes from the app.
CREATE OR REPLACE FUNCTION public.beneficiarios_registrar_condicion()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND (NEW.condicion, NEW.motivo_inactividad)
         IS NOT DISTINCT FROM (OLD.condicion, OLD.motivo_inactividad) THEN
    RETURN NULL;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.ongs o
    WHERE o.id = NEW.ong_id AND o.tipo_organizacion = 'ekklesia'
  ) THEN
    INSERT INTO public.condicion_historial (ong_id, persona_id, condicion, motivo_inactividad, autor)
    VALUES (NEW.ong_id, NEW.id, NEW.condicion, NEW.motivo_inactividad, auth.uid());
  END IF;

  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.beneficiarios_registrar_condicion() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_registrar_condicion
AFTER INSERT OR UPDATE OF condicion, motivo_inactividad ON public.beneficiarios
FOR EACH ROW EXECUTE FUNCTION public.beneficiarios_registrar_condicion();

-- -----------------------------------------------------------------------------
-- Command: change the Condición of a Persona. One statement, so the change and
-- its history row (trg_registrar_condicion) commit together. Runs as the
-- caller, so RLS keeps applying.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.cambiar_condicion(
  p_persona_id TEXT,
  p_condicion public.condicion_membresia,
  p_motivo public.motivo_inactividad DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_ong_id UUID := public.get_user_ong_id();
BEGIN
  IF NOT public.puede_gestionar_condicion(v_ong_id) THEN
    RAISE EXCEPTION 'Solo el Administrador o el Secretario cambian la Condición.'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_condicion = 'inactivo' AND p_motivo IS NULL THEN
    RAISE EXCEPTION 'Indica por qué la Persona queda Inactiva.'
      USING ERRCODE = 'check_violation';
  END IF;
  IF p_condicion <> 'inactivo' AND p_motivo IS NOT NULL THEN
    RAISE EXCEPTION 'El motivo solo se indica cuando la Persona queda Inactiva.'
      USING ERRCODE = 'check_violation';
  END IF;

  UPDATE public.beneficiarios
  SET condicion = p_condicion, motivo_inactividad = p_motivo
  WHERE id = p_persona_id AND ong_id = v_ong_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No encontramos a esa Persona en tu Iglesia.'
      USING ERRCODE = 'no_data_found';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.cambiar_condicion(TEXT, public.condicion_membresia, public.motivo_inactividad)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cambiar_condicion(TEXT, public.condicion_membresia, public.motivo_inactividad)
  TO authenticated;

-- -----------------------------------------------------------------------------
-- Transition of one Iglesia, following the spec's table:
--   En Visita → Visitante                      (no review)
--   Inactivo  → Inactivo, motivo «otro»        (review, to confirm the motivo)
--   Bautizado → Congregante, bautizado = true  (review)
--   Activo, Líder or no data → Congregante     (review)
-- A cargo_eclesiastico other than «MIEMBRO GENERAL» also needs a review, to
-- assign the real Cargo by hand. Only Personas without history are touched,
-- so it can run again. Internal: only this migration and its tests run it.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._condicion_transicion(p_ong_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  -- The previous data of each Persona without history, side by side, read
  -- before anything changes: unnest(v_ids, v_estados, v_cargos) gives it back.
  v_ids TEXT[];
  v_estados TEXT[];
  v_cargos TEXT[];
BEGIN
  SELECT
    COALESCE(array_agg(b.id ORDER BY b.id), '{}'),
    COALESCE(array_agg(
      CASE
        WHEN b.tipo_donacion[1] IN ('Activo', 'Bautizado', 'En Visita', 'Líder', 'Inactivo')
          THEN b.tipo_donacion[1]
      END ORDER BY b.id), '{}'),
    COALESCE(array_agg(
      NULLIF(NULLIF(btrim(b.cargo_eclesiastico), ''), 'MIEMBRO GENERAL') ORDER BY b.id), '{}')
  INTO v_ids, v_estados, v_cargos
  FROM public.beneficiarios b
  WHERE b.ong_id = p_ong_id
    AND NOT EXISTS (SELECT 1 FROM public.condicion_historial h WHERE h.persona_id = b.id);

  -- trg_registrar_condicion records the Personas whose Condición changes.
  UPDATE public.beneficiarios b
  SET
    condicion = CASE a.estado
      WHEN 'En Visita' THEN 'visitante'::public.condicion_membresia
      WHEN 'Inactivo' THEN 'inactivo'::public.condicion_membresia
      ELSE 'congregante'::public.condicion_membresia
    END,
    motivo_inactividad = CASE
      WHEN a.estado = 'Inactivo' THEN 'otro'::public.motivo_inactividad
    END,
    bautizado = CASE WHEN a.estado = 'Bautizado' THEN true ELSE b.bautizado END
  FROM unnest(v_ids, v_estados, v_cargos) AS a (id, estado, cargo)
  WHERE b.id = a.id;

  -- The rest (Visitantes that already were) start their history here.
  INSERT INTO public.condicion_historial (ong_id, persona_id, condicion, motivo_inactividad)
  SELECT b.ong_id, b.id, b.condicion, b.motivo_inactividad
  FROM public.beneficiarios b
  WHERE b.id = ANY (v_ids)
    AND NOT EXISTS (SELECT 1 FROM public.condicion_historial h WHERE h.persona_id = b.id);

  -- The previous data does not say since when: the history starts when the
  -- Persona was registered, as in Modo Demostración.
  UPDATE public.condicion_historial h
  SET desde = COALESCE(b.created_at, h.desde)
  FROM public.beneficiarios b
  WHERE b.id = h.persona_id AND h.persona_id = ANY (v_ids);

  -- One record per thing to review, each with the whole previous data.
  INSERT INTO public.pendientes_revision (ong_id, persona_id, motivo, datos_anteriores)
  SELECT p_ong_id, a.id, r.motivo,
    jsonb_build_object('estado', a.estado)
      || CASE WHEN a.cargo IS NULL THEN '{}'::jsonb
              ELSE jsonb_build_object('cargo_eclesiastico', a.cargo) END
  FROM unnest(v_ids, v_estados, v_cargos) AS a (id, estado, cargo)
  CROSS JOIN LATERAL (
    VALUES
      (CASE
         WHEN a.estado = 'Inactivo' THEN 'confirmar_motivo_inactividad'
         WHEN a.estado IS DISTINCT FROM 'En Visita' THEN 'confirmar_condicion'
       END),
      (CASE WHEN a.cargo IS NOT NULL THEN 'asignar_cargo' END)
  ) AS r (motivo)
  WHERE r.motivo IS NOT NULL
  ON CONFLICT (persona_id, motivo) DO NOTHING;
END;
$$;

REVOKE ALL ON FUNCTION public._condicion_transicion(UUID) FROM PUBLIC, anon, authenticated;

SELECT public._condicion_transicion(o.id)
FROM public.ongs o
WHERE o.tipo_organizacion = 'ekklesia';

-- -----------------------------------------------------------------------------
-- RLS: the history and the review list are read by the Iglesia's
-- Administrador and Secretario. Nobody writes them from the app.
-- -----------------------------------------------------------------------------
ALTER TABLE public.condicion_historial ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pendientes_revision ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.condicion_historial FROM anon, authenticated;
REVOKE ALL ON public.pendientes_revision FROM anon, authenticated;
GRANT SELECT ON public.condicion_historial TO authenticated;
GRANT SELECT ON public.pendientes_revision TO authenticated;

CREATE POLICY condicion_historial_select ON public.condicion_historial
  FOR SELECT TO authenticated
  USING (ong_id = public.get_user_ong_id() AND public.puede_gestionar_condicion(ong_id));

CREATE POLICY pendientes_revision_select ON public.pendientes_revision
  FOR SELECT TO authenticated
  USING (ong_id = public.get_user_ong_id() AND public.puede_gestionar_condicion(ong_id));

RESET lock_timeout;
RESET statement_timeout;
