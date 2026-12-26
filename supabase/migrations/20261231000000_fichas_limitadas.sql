-- =============================================================================
-- Tesorero and Auditor read the file of a Persona without her address nor her
-- health data (story 56 of #83)
-- =============================================================================
-- As in 20261229000000: a row of beneficiarios is the whole file and RLS filters
-- rows, so whoever may not see all of it reads no row of the table. In an
-- Iglesia:
-- - Administrador and Secretario: every whole file, as before.
-- - Pastor: the whole files of their Alcance, as before.
-- - Tesorero and Auditor: fichas_limitadas, every Persona with direccion and
--   enfermedad empty. They read and edit there. If they are also Pastor, the
--   Personas of that Alcance come whole.
-- An ONG reads and writes the table as before.
--
-- The address and the health data are also in the META tag that the app keeps
-- in tipo_donacion.
-- =============================================================================

SET lock_timeout = '5s';
SET statement_timeout = '30s';

-- Ensure huella_url exists on older remote schemas before leer_fichas_limitadas() selects it.
ALTER TABLE public.beneficiarios ADD COLUMN IF NOT EXISTS huella_url TEXT;

-- As in 20261229000000, without tesorero, auditor_iglesia and auditor. The
-- policies of beneficiarios ask it. The same list as FICHA_COMPLETA_ROLES in
-- the app.
CREATE OR REPLACE FUNCTION public.lee_todas_las_personas()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT NOT public.es_iglesia(public.get_user_ong_id())
    OR public.has_any_role(ARRAY[
      'admin_iglesia', 'administrador', 'secretario',
      'director', 'coordinador', 'auxiliar_campo', 'super_admin'
    ]);
$$;

-- The same list as FICHA_LIMITADA_ROLES in the app. 'auditor' is the Auditor of
-- an ONG that became an Iglesia.
CREATE FUNCTION public.lee_fichas_limitadas()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT public.es_iglesia(public.get_user_ong_id())
    AND public.has_any_role(ARRAY['tesorero', 'auditor_iglesia', 'auditor']);
$$;

COMMENT ON FUNCTION public.lee_fichas_limitadas() IS
  'If the current Usuario reads every Persona of their Iglesia in fichas_limitadas.';

-- Older files have the photo of the cédula only in the META tag, the one datum
-- there that this reader sees and that may lack its column.
CREATE FUNCTION public.foto_cedula_en_etiquetas(p_etiquetas TEXT[])
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT CASE
    WHEN pg_catalog.pg_input_is_valid(substr(e.etiqueta, 6), 'jsonb')
      THEN substr(e.etiqueta, 6)::jsonb ->> 'foto_cedula_url'
  END
  FROM unnest(p_etiquetas) AS e (etiqueta)
  WHERE e.etiqueta LIKE 'META:{%'
  LIMIT 1;
$$;

-- SECURITY DEFINER: its reader reads no row of the table. The Usuario and the
-- Iglesia come from the session.
CREATE FUNCTION public.leer_fichas_limitadas()
RETURNS TABLE (
  id TEXT,
  ong_id UUID,
  jornada_id TEXT,
  nombre TEXT,
  apellido TEXT,
  cedula TEXT,
  sexo TEXT,
  fecha_nacimiento DATE,
  tipo_donacion TEXT[],
  url_firma TEXT,
  ip_captura TEXT,
  huella_url TEXT,
  direccion TEXT,
  telefono TEXT,
  email TEXT,
  redes_sociales TEXT,
  foto_url TEXT,
  foto_cedula_url TEXT,
  bautizado BOOLEAN,
  grado_instruccion TEXT,
  enfermedad TEXT,
  fecha_membresia DATE,
  areas_ministeriales TEXT[],
  condicion public.condicion_membresia,
  motivo_inactividad public.motivo_inactividad,
  created_at TIMESTAMPTZ,
  lee_datos_sensibles BOOLEAN
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    b.id, b.ong_id, b.jornada_id, b.nombre, b.apellido, b.cedula, b.sexo, b.fecha_nacimiento,
    CASE
      WHEN s.lee OR b.tipo_donacion IS NULL THEN b.tipo_donacion
      ELSE ARRAY(
        SELECT e.etiqueta FROM unnest(b.tipo_donacion) WITH ORDINALITY AS e (etiqueta, orden)
        WHERE e.etiqueta NOT LIKE 'META:%'
        ORDER BY e.orden
      )
    END,
    b.url_firma, b.ip_captura, b.huella_url,
    CASE WHEN s.lee THEN b.direccion END,
    b.telefono, b.email, b.redes_sociales, b.foto_url,
    CASE
      WHEN b.foto_cedula_url IS NOT NULL THEN b.foto_cedula_url
      WHEN b.tipo_donacion::text LIKE '%foto_cedula_url%http%' THEN public.foto_cedula_en_etiquetas(b.tipo_donacion)
    END,
    b.bautizado, b.grado_instruccion,
    CASE WHEN s.lee THEN b.enfermedad END,
    b.fecha_membresia, b.areas_ministeriales, b.condicion, b.motivo_inactividad, b.created_at,
    s.lee
  FROM public.beneficiarios b
  CROSS JOIN LATERAL (
    -- Who reads her whole file, as in beneficiarios_select.
    SELECT (SELECT public.lee_todas_las_personas())
      OR b.id IN (SELECT public.personas_en_alcance('pastor')) AS lee
  ) s
  WHERE b.ong_id = public.get_user_ong_id()
    AND (SELECT public.lee_fichas_limitadas());
$$;

CREATE VIEW public.fichas_limitadas
WITH (security_invoker = true) AS
SELECT * FROM public.leer_fichas_limitadas();

COMMENT ON VIEW public.fichas_limitadas IS
  'The Personas of an Iglesia for its Tesorero and Auditor: address and health data only where lee_datos_sensibles.';

-- -----------------------------------------------------------------------------
-- Editing and deleting
-- -----------------------------------------------------------------------------
-- The rules of beneficiarios_update and beneficiarios_delete for these roles.
-- Whoever may not is skipped, as RLS does. Changing a datum that they do not
-- read, or that has its own command, is an error.
CREATE FUNCTION public.escribir_ficha_limitada()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_editables TEXT[] := ARRAY[
    'jornada_id', 'nombre', 'apellido', 'cedula', 'sexo', 'fecha_nacimiento', 'telefono', 'email',
    'redes_sociales', 'foto_url', 'foto_cedula_url', 'bautizado', 'grado_instruccion',
    'fecha_membresia', 'areas_ministeriales'
  ];
BEGIN
  IF NOT public.puede_gestionar_personas() THEN
    RETURN NULL;
  END IF;

  IF TG_OP = 'DELETE' THEN
    DELETE FROM public.beneficiarios b
    WHERE b.id = OLD.id
      AND b.ong_id = public.get_user_ong_id()
      AND NOT public.persona_con_historial(b.id);
    IF NOT FOUND THEN
      RETURN NULL;
    END IF;
    RETURN OLD;
  END IF;

  IF OLD.lee_datos_sensibles THEN
    v_editables := v_editables || ARRAY['direccion', 'enfermedad'];
  END IF;
  IF (to_jsonb(NEW) - v_editables) IS DISTINCT FROM (to_jsonb(OLD) - v_editables) THEN
    RAISE EXCEPTION 'Tu Rol de sistema no puede cambiar ese dato de la Persona.'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Only what changes, over the current value: OLD is what this edit read, and
  -- another one may have been saved since. The check above leaves the address and
  -- the health data unchanged for whoever does not read them.
  UPDATE public.beneficiarios b
  SET
    jornada_id = CASE WHEN NEW.jornada_id IS DISTINCT FROM OLD.jornada_id THEN NEW.jornada_id ELSE b.jornada_id END,
    nombre = CASE WHEN NEW.nombre IS DISTINCT FROM OLD.nombre THEN NEW.nombre ELSE b.nombre END,
    apellido = CASE WHEN NEW.apellido IS DISTINCT FROM OLD.apellido THEN NEW.apellido ELSE b.apellido END,
    cedula = CASE WHEN NEW.cedula IS DISTINCT FROM OLD.cedula THEN NEW.cedula ELSE b.cedula END,
    sexo = CASE WHEN NEW.sexo IS DISTINCT FROM OLD.sexo THEN NEW.sexo ELSE b.sexo END,
    fecha_nacimiento = CASE WHEN NEW.fecha_nacimiento IS DISTINCT FROM OLD.fecha_nacimiento THEN NEW.fecha_nacimiento ELSE b.fecha_nacimiento END,
    telefono = CASE WHEN NEW.telefono IS DISTINCT FROM OLD.telefono THEN NEW.telefono ELSE b.telefono END,
    email = CASE WHEN NEW.email IS DISTINCT FROM OLD.email THEN NEW.email ELSE b.email END,
    redes_sociales = CASE WHEN NEW.redes_sociales IS DISTINCT FROM OLD.redes_sociales THEN NEW.redes_sociales ELSE b.redes_sociales END,
    foto_url = CASE WHEN NEW.foto_url IS DISTINCT FROM OLD.foto_url THEN NEW.foto_url ELSE b.foto_url END,
    foto_cedula_url = CASE WHEN NEW.foto_cedula_url IS DISTINCT FROM OLD.foto_cedula_url THEN NEW.foto_cedula_url ELSE b.foto_cedula_url END,
    bautizado = CASE WHEN NEW.bautizado IS DISTINCT FROM OLD.bautizado THEN NEW.bautizado ELSE b.bautizado END,
    grado_instruccion = CASE WHEN NEW.grado_instruccion IS DISTINCT FROM OLD.grado_instruccion THEN NEW.grado_instruccion ELSE b.grado_instruccion END,
    fecha_membresia = CASE WHEN NEW.fecha_membresia IS DISTINCT FROM OLD.fecha_membresia THEN NEW.fecha_membresia ELSE b.fecha_membresia END,
    areas_ministeriales = CASE WHEN NEW.areas_ministeriales IS DISTINCT FROM OLD.areas_ministeriales THEN NEW.areas_ministeriales ELSE b.areas_ministeriales END,
    direccion = CASE WHEN NEW.direccion IS DISTINCT FROM OLD.direccion THEN NEW.direccion ELSE b.direccion END,
    enfermedad = CASE WHEN NEW.enfermedad IS DISTINCT FROM OLD.enfermedad THEN NEW.enfermedad ELSE b.enfermedad END
  WHERE b.id = OLD.id AND b.ong_id = public.get_user_ong_id();
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  -- The app reads the photo of the cédula from the META tag.
  IF NEW.foto_cedula_url IS DISTINCT FROM OLD.foto_cedula_url THEN
    UPDATE public.beneficiarios b
    SET tipo_donacion = ARRAY(
      SELECT CASE
        WHEN e.etiqueta LIKE 'META:{%' AND pg_catalog.pg_input_is_valid(substr(e.etiqueta, 6), 'jsonb') THEN
          'META:' || (substr(e.etiqueta, 6)::jsonb || jsonb_build_object('foto_cedula_url', NEW.foto_cedula_url))::text
        ELSE e.etiqueta
      END
      FROM unnest(b.tipo_donacion) WITH ORDINALITY AS e (etiqueta, orden)
      ORDER BY e.orden
    )
    WHERE b.id = OLD.id AND b.tipo_donacion IS NOT NULL;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_escribir_ficha_limitada
INSTEAD OF UPDATE OR DELETE ON public.fichas_limitadas
FOR EACH ROW EXECUTE FUNCTION public.escribir_ficha_limitada();

REVOKE ALL ON FUNCTION public.lee_fichas_limitadas() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.foto_cedula_en_etiquetas(TEXT[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.leer_fichas_limitadas() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.escribir_ficha_limitada() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.fichas_limitadas FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lee_fichas_limitadas() TO authenticated;
GRANT EXECUTE ON FUNCTION public.leer_fichas_limitadas() TO authenticated;
GRANT SELECT, UPDATE, DELETE ON public.fichas_limitadas TO authenticated;

-- -----------------------------------------------------------------------------
-- What already read the table as its caller
-- -----------------------------------------------------------------------------
-- As in 20261230000000, with the Personas of either source. The approval calls
-- it as the owner of the table and gets both: UNION leaves each Persona once.
CREATE OR REPLACE FUNCTION public.personas_de_aportes(p_ong_id UUID DEFAULT NULL)
RETURNS TABLE (reporte_id UUID, miembro_id TEXT)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  WITH reportes AS MATERIALIZED (
    SELECT r.id, r.ong_id, limpia.cedula, regexp_replace(limpia.cedula, '[^0-9]', '', 'g') AS digitos
    FROM public.reportes_aportes r
    CROSS JOIN LATERAL (
      SELECT upper(regexp_replace(r.cedula_aportante, '[^0-9A-Za-z]', '', 'g')) AS cedula
    ) limpia
    WHERE r.estado = 'pendiente'
      AND NOT r.es_anonimo
      AND r.miembro_id IS NULL
      AND (p_ong_id IS NULL OR r.ong_id = p_ong_id)
      AND length(limpia.cedula) >= 4
  ),
  personas AS (
    SELECT b.id, b.ong_id, b.created_at, b.cedula FROM public.beneficiarios b
    UNION
    SELECT f.id, f.ong_id, f.created_at, f.cedula FROM public.fichas_limitadas f
  ),
  fichas AS MATERIALIZED (
    SELECT b.id, b.ong_id, b.created_at, limpia.cedula,
      regexp_replace(limpia.cedula, '[^0-9]', '', 'g') AS digitos,
      limpia.cedula ~ '[A-Z]' AS con_letra
    FROM personas b
    CROSS JOIN LATERAL (
      SELECT upper(regexp_replace(b.cedula, '[^0-9A-Za-z]', '', 'g')) AS cedula
    ) limpia
    WHERE p_ong_id IS NULL OR b.ong_id = p_ong_id
  ),
  posibles AS (
    SELECT r.id AS reporte_id, f.id AS miembro_id, f.con_letra, f.created_at,
      count(*) FILTER (WHERE NOT f.con_letra) OVER (PARTITION BY r.id) AS sin_letra
    FROM reportes r
    JOIN fichas f ON f.ong_id = r.ong_id AND f.digitos = r.digitos
    WHERE r.digitos <> ''
      AND (f.cedula = r.cedula OR NOT f.con_letra)
  )
  SELECT DISTINCT ON (p.reporte_id) p.reporte_id, p.miembro_id
  FROM posibles p
  WHERE p.con_letra OR p.sin_letra = 1
  ORDER BY p.reporte_id, p.con_letra DESC, p.created_at DESC, p.miembro_id;
$$;

-- As in 20261229000000, with the Personas that are unlinked or deleted in
-- fichas_limitadas.
CREATE OR REPLACE FUNCTION public.jornada_con_personas_sin_acceso(p_jornada_id TEXT, p_eliminarlas BOOLEAN)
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
          OR (SELECT public.lee_fichas_limitadas())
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

RESET lock_timeout;
RESET statement_timeout;
