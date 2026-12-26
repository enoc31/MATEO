-- =============================================================================
-- Retire cargo_eclesiastico and the mixed state (#105)
-- =============================================================================
-- Contract step of the Condición transition (#95). The directory shows the
-- Condición and the Cargos of the Organigrama (#99), so the old column goes.
--
-- Before dropping it, every cargo other than «MIEMBRO GENERAL» that
-- «Pendiente de revisar» does not have yet is copied there (#104 shows it), and
-- the migration aborts if any would be lost.
--
-- Deploy the app that no longer uses the column BEFORE this migration: the
-- previous app still writes it when a Persona is edited.
--
-- It also aborts, and names what it found, if anything but the objects of these
-- migrations uses the column: a database may have older policies, indexes or
-- functions. Nothing is dropped with CASCADE.
--
-- One DO block, so the lock, the copy, the checks and the drops happen together
-- or not at all. Running it again does nothing: the column is already gone.
-- =============================================================================

SET lock_timeout = '5s';
SET statement_timeout = '60s';

DO $$
DECLARE
  v_columna SMALLINT;
  v_usos TEXT;
  v_sin_guardar INTEGER;
BEGIN
  SELECT a.attnum INTO v_columna
  FROM pg_attribute a
  WHERE a.attrelid = 'public.beneficiarios'::regclass
    AND a.attname = 'cargo_eclesiastico' AND NOT a.attisdropped;
  IF NOT FOUND THEN
    RETURN;
  END IF;

  -- With row security, this would copy only the rows it can see: fail instead.
  SET LOCAL row_security = off;

  -- Nobody may write a cargo between the copy and the drop.
  LOCK TABLE public.beneficiarios IN ACCESS EXCLUSIVE MODE;

  -- DROP COLUMN takes indexes and constraints along without a word, and does not
  -- know what the body of a function names. So both are looked up here.
  SELECT string_agg(u.uso, '; ' ORDER BY u.uso) INTO v_usos
  FROM (
    SELECT pg_describe_object(d.classid, d.objid, d.objsubid) AS uso
    FROM pg_depend d
    WHERE d.refclassid = 'pg_class'::regclass
      AND d.refobjid = 'public.beneficiarios'::regclass
      AND d.refobjsubid = v_columna
      -- Its default, its index and the view, which is recreated below.
      AND NOT (d.classid = 'pg_attrdef'::regclass AND d.objid IN (
        SELECT ad.oid FROM pg_attrdef ad
        WHERE ad.adrelid = 'public.beneficiarios'::regclass AND ad.adnum = v_columna))
      AND NOT (d.classid = 'pg_class'::regclass AND d.objid IN (
        SELECT i.indexrelid FROM pg_index i
        WHERE i.indexrelid = to_regclass('public.idx_beneficiarios_cargo_eclesiastico')
          AND i.indnatts = 1))
      AND NOT (d.classid = 'pg_rewrite'::regclass AND d.objid IN (
        SELECT w.oid FROM pg_rewrite w
        WHERE w.ev_class = to_regclass('public.v_miembros_ekklesia')))
    UNION
    SELECT 'function ' || p.oid::regprocedure::text
    FROM pg_proc p
    WHERE p.prosrc ILIKE '%cargo_eclesiastico%'
      AND p.oid IS DISTINCT FROM to_regprocedure('public._condicion_transicion(uuid)')
  ) u;
  IF v_usos IS NOT NULL THEN
    RAISE EXCEPTION 'No se retira cargo_eclesiastico: todavía lo usan: %', v_usos;
  END IF;

  -- The last cargo of each Persona. The app also kept a copy inside the META:
  -- tag of tipo_donacion, the only one when the column was not available to it.
  CREATE TEMP TABLE _cargos_por_guardar ON COMMIT DROP AS
  SELECT c.persona_id, c.ong_id, c.estado, c.cargo
  FROM (
    SELECT
      b.id AS persona_id,
      b.ong_id,
      CASE
        WHEN b.tipo_donacion[1] IN ('Activo', 'Bautizado', 'En Visita', 'Líder', 'Inactivo')
          THEN b.tipo_donacion[1]
      END AS estado,
      COALESCE(
        NULLIF(NULLIF(btrim(b.cargo_eclesiastico), ''), 'MIEMBRO GENERAL'),
        NULLIF(NULLIF(btrim(m.cargo), ''), 'MIEMBRO GENERAL')
      ) AS cargo
    FROM public.beneficiarios b
    LEFT JOIN LATERAL (
      -- A pattern, not a cast: a malformed tag must not stop the migration.
      SELECT substring(t.tag FROM '"cargo_eclesiastico"\s*:\s*"([^"]*)"') AS cargo
      FROM unnest(b.tipo_donacion) WITH ORDINALITY AS t (tag, orden)
      WHERE t.tag LIKE 'META:%'
      ORDER BY t.orden
      LIMIT 1
    ) m ON true
  ) c
  WHERE c.cargo IS NOT NULL;

  -- A Persona whose cargo changed after #95 keeps both: the last one, and the
  -- one saved then as cargo_eclesiastico_previo. The case is open again.
  INSERT INTO public.pendientes_revision AS p (ong_id, persona_id, motivo, datos_anteriores)
  SELECT g.ong_id, g.persona_id, 'asignar_cargo',
    jsonb_build_object('estado', g.estado, 'cargo_eclesiastico', g.cargo)
  FROM _cargos_por_guardar g
  ON CONFLICT (persona_id, motivo) DO UPDATE
  SET
    datos_anteriores = p.datos_anteriores
      || jsonb_build_object('cargo_eclesiastico', EXCLUDED.datos_anteriores -> 'cargo_eclesiastico')
      || CASE
           WHEN p.datos_anteriores ->> 'cargo_eclesiastico' IS NULL THEN '{}'::jsonb
           ELSE jsonb_build_object(
             'cargo_eclesiastico_previo', p.datos_anteriores -> 'cargo_eclesiastico')
         END,
    revisado_at = NULL,
    revisado_por = NULL
  WHERE p.datos_anteriores ->> 'cargo_eclesiastico'
    IS DISTINCT FROM EXCLUDED.datos_anteriores ->> 'cargo_eclesiastico';

  SELECT count(*) INTO v_sin_guardar
  FROM _cargos_por_guardar g
  WHERE NOT EXISTS (
    SELECT 1 FROM public.pendientes_revision p
    WHERE p.persona_id = g.persona_id
      AND p.ong_id = g.ong_id
      AND p.motivo = 'asignar_cargo'
      AND p.datos_anteriores ->> 'cargo_eclesiastico' = g.cargo
  );
  IF v_sin_guardar > 0 THEN
    RAISE EXCEPTION
      'No se retira cargo_eclesiastico: % cargos no quedaron en pendientes_revision.', v_sin_guardar;
  END IF;

  DROP TABLE _cargos_por_guardar;

  -- The view lists the column. It named as members every row with the column's
  -- default: now, every Persona of an Iglesia.
  DROP VIEW IF EXISTS public.v_miembros_ekklesia;
  -- Drops idx_beneficiarios_cargo_eclesiastico too.
  ALTER TABLE public.beneficiarios DROP COLUMN cargo_eclesiastico;

  CREATE VIEW public.v_miembros_ekklesia
  WITH (security_invoker = true) AS
  SELECT
    b.id,
    b.ong_id,
    b.jornada_id,
    b.nombre,
    b.apellido,
    b.cedula,
    b.sexo,
    b.fecha_nacimiento,
    b.direccion,
    b.telefono,
    b.email,
    b.redes_sociales,
    b.foto_url,
    b.foto_cedula_url,
    b.bautizado,
    b.grado_instruccion,
    b.enfermedad,
    b.fecha_membresia,
    b.areas_ministeriales,
    b.created_at
  FROM public.beneficiarios b
  WHERE EXISTS (
    SELECT 1 FROM public.ongs o
    WHERE o.id = b.ong_id AND o.tipo_organizacion = 'ekklesia'
  );

  -- The transition of #95 ran in its own migration, and reads what is gone.
  -- Internal: no client could ever run it.
  DROP FUNCTION IF EXISTS public._condicion_transicion(UUID);
END;
$$;

COMMENT ON COLUMN public.pendientes_revision.datos_anteriores IS
  'What the Persona had before (#95, #105): estado, cargo_eclesiastico and, when it changed after the transition, cargo_eclesiastico_previo.';

NOTIFY pgrst, 'reload schema';

RESET lock_timeout;
RESET statement_timeout;
