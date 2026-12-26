-- Which roles write the financial records and the jornadas, by operation.
BEGIN;

SELECT plan(18);

INSERT INTO public.ongs (id, nombre, tipo_organizacion) VALUES
  ('a1000000-0000-0000-0000-000000000272', 'Iglesia A finanzas', 'ekklesia'),
  ('b1000000-0000-0000-0000-000000000272', 'ONG B finanzas', 'ong'),
  ('c1000000-0000-0000-0000-000000000272', 'ONG C finanzas', 'ong');

-- What each role does in each table: i(nsert) u(pdate) d(elete), - is nothing.
-- banco: transacciones_bancarias · partidas: proyectos_partidas · docs: documentos_adjuntos
CREATE TEMP TABLE quien ON COMMIT DROP AS
SELECT
  ('a2000000-0000-0000-0272-' || lpad((row_number() OVER ())::text, 12, '0'))::uuid AS id,
  CASE WHEN v.rol IN ('administrador', 'director', 'coordinador', 'auxiliar_campo', 'auditor', 'donante')
    THEN 'b1000000-0000-0000-0000-000000000272'::uuid
    ELSE 'a1000000-0000-0000-0000-000000000272'::uuid
  END AS ong_id,
  v.*
FROM (VALUES
  --                   banco  donantes proyectos presup. partidas docs   jornadas
  ('administrador',    'iud', 'iud',   'iud',    'iud',  'iud',   'iud', 'iud'),
  ('admin_iglesia',    'iud', 'iud',   'iud',    'iud',  'iud',   'iud', 'iud'),
  ('director',         'iud', 'iud',   'iud',    'iud',  'iud',   'iud', 'iud'),
  ('tesorero',         'iud', '-',     'u',      'iu',   'id',    'iud', 'i'),
  ('pastor',           '-',   '-',     'u',      'iu',   'id',    'i',   'iud'),
  ('auditor_iglesia',  'iu',  '-',     'u',      'iu',   'id',    '-',   '-'),
  ('auditor',          '-',   '-',     'u',      'iu',   'id',    '-',   '-'),
  ('coordinador',      '-',   '-',     '-',      '-',    '-',     'i',   'iud'),
  ('secretario',       '-',   '-',     '-',      '-',    '-',     'i',   'i'),
  ('auxiliar_campo',   '-',   '-',     '-',      '-',    '-',     'i',   'i'),
  ('lider_ministerio', '-',   '-',     '-',      '-',    '-',     'i',   '-'),
  ('donante',          '-',   '-',     '-',      '-',    '-',     '-',   '-')
) AS v (rol, banco, donantes, proyectos, presupuestos, partidas, docs, jornadas);

INSERT INTO auth.users (id, email) SELECT id, 'finanzas-' || rol || '@example.test' FROM quien;
UPDATE public.usuarios_perfiles p
SET ong_id = q.ong_id, aprobado = true
FROM quien q WHERE p.id = q.id;
UPDATE public.usuario_roles ur SET rol = q.rol::public.user_role
FROM quien q WHERE ur.usuario_id = q.id;

-- A row of each table in each organization, with the id of the organization.
INSERT INTO public.categorias_gasto (id, ong_id, nombre) SELECT id, id, 'Categoría 272' FROM public.ongs WHERE id::text LIKE '%272';
INSERT INTO public.partidas_gasto (id, ong_id, categoria_id, codigo, nombre)
SELECT o.id, o.id, o.id, 'P272', 'Partida' FROM public.ongs o WHERE o.id::text LIKE '%272'
UNION ALL
SELECT overlay(o.id::text PLACING '9' FROM 2 FOR 1)::uuid, o.id, o.id, 'Q272', 'Otra' FROM public.ongs o WHERE o.id::text LIKE '%272';
INSERT INTO public.donantes (id, ong_id, nombre, tipo) SELECT id, id, 'Fila', 'nacional' FROM public.ongs WHERE id::text LIKE '%272';
INSERT INTO public.proyectos (id, ong_id, nombre) SELECT id, id, 'Fila' FROM public.ongs WHERE id::text LIKE '%272';
INSERT INTO public.proyectos_partidas (proyecto_id, partida_id, ong_id) SELECT id, id, id FROM public.ongs WHERE id::text LIKE '%272';
INSERT INTO public.presupuestos (id, ong_id, proyecto_id, partida_id, monto_asignado, periodo)
SELECT id, id, id, id, 100, '2026-ANUAL' FROM public.ongs WHERE id::text LIKE '%272';
INSERT INTO public.transacciones_bancarias (id, ong_id, fecha, descripcion, monto)
SELECT id, id, '2026-01-01', 'Fila', 10 FROM public.ongs WHERE id::text LIKE '%272';
INSERT INTO public.jornadas (id, ong_id, nombre, fecha, activa) SELECT id::text, id, 'Fila', '2026-01-01', true FROM public.ongs WHERE id::text LIKE '%272';
INSERT INTO public.documentos_adjuntos (id, ong_id, usuario_id, url_archivo_gcs, tipo_documento)
SELECT DISTINCT ON (ong_id) ong_id, ong_id, id, 'https://example.test/a', 'OTRO' FROM quien ORDER BY ong_id, rol;

-- What the current Usuario manages with the rows of p_ong. Every attempt is undone.
CREATE FUNCTION pg_temp.logra(p_ong uuid, p_alta text, p_cambio text, p_baja text) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE
  v_orden text;
  v_filas integer;
  v_letra text;
  v_logra text := '';
BEGIN
  FOR v_letra, v_orden IN VALUES ('i', p_alta), ('u', p_cambio), ('d', p_baja) LOOP
    BEGIN
      EXECUTE v_orden USING p_ong;
      GET DIAGNOSTICS v_filas = ROW_COUNT;
      RAISE EXCEPTION USING ERRCODE = 'P0272', MESSAGE = v_filas::text;
    EXCEPTION
      WHEN insufficient_privilege THEN NULL;
      WHEN SQLSTATE 'P0272' THEN
        IF SQLERRM = '1' THEN v_logra := v_logra || v_letra; END IF;
    END;
  END LOOP;
  RETURN COALESCE(NULLIF(v_logra, ''), '-');
END;
$$;

CREATE FUNCTION pg_temp.todo(p_id uuid, p_ong uuid) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', p_id::text, true);
  RETURN concat_ws(' ',
    pg_temp.logra(p_ong,
      $q$INSERT INTO public.transacciones_bancarias (ong_id, fecha, descripcion, monto) VALUES ($1, '2026-01-01', 'Alta', 5)$q$,
      $q$UPDATE public.transacciones_bancarias SET estado = 'conciliado' WHERE id = $1$q$,
      'DELETE FROM public.transacciones_bancarias WHERE id = $1'),
    pg_temp.logra(p_ong,
      $q$INSERT INTO public.donantes (ong_id, nombre, tipo) VALUES ($1, 'Alta', 'nacional')$q$,
      $q$UPDATE public.donantes SET nombre = 'Cambio' WHERE id = $1$q$,
      'DELETE FROM public.donantes WHERE id = $1'),
    pg_temp.logra(p_ong,
      $q$INSERT INTO public.proyectos (ong_id, nombre) VALUES ($1, 'Alta')$q$,
      'UPDATE public.proyectos SET overhead_porcentaje = 5 WHERE id = $1',
      'DELETE FROM public.proyectos WHERE id = $1'),
    pg_temp.logra(p_ong,
      $q$INSERT INTO public.presupuestos (ong_id, proyecto_id, partida_id, monto_asignado, periodo) VALUES ($1, $1, $1, 5, '2027-ANUAL')$q$,
      'UPDATE public.presupuestos SET monto_asignado = 7 WHERE id = $1',
      'DELETE FROM public.presupuestos WHERE id = $1'),
    pg_temp.logra(p_ong,
      $q$INSERT INTO public.proyectos_partidas (ong_id, proyecto_id, partida_id) VALUES ($1, $1, overlay($1::text PLACING '9' FROM 2 FOR 1)::uuid)$q$,
      'UPDATE public.proyectos_partidas SET ong_id = $1 WHERE proyecto_id = $1',
      'DELETE FROM public.proyectos_partidas WHERE proyecto_id = $1'),
    pg_temp.logra(p_ong,
      $q$INSERT INTO public.documentos_adjuntos (ong_id, usuario_id, url_archivo_gcs, tipo_documento) VALUES ($1, auth.uid(), 'https://example.test/b', 'COMPROBANTE')$q$,
      $q$UPDATE public.documentos_adjuntos SET estado_revision = 'LISTO' WHERE id = $1$q$,
      'DELETE FROM public.documentos_adjuntos WHERE id = $1'),
    pg_temp.logra(p_ong,
      $q$INSERT INTO public.jornadas (id, ong_id, nombre, fecha) VALUES ('j272', $1, 'Alta', '2026-01-01')$q$,
      'UPDATE public.jornadas SET activa = false WHERE id = $1::text',
      'DELETE FROM public.jornadas WHERE id = $1::text')
  );
END;
$$;
GRANT SELECT ON quien TO authenticated;

SET LOCAL ROLE authenticated;
SELECT is(
  pg_temp.todo(id, ong_id),
  concat_ws(' ', banco, donantes, proyectos, presupuestos, partidas, docs, jornadas),
  rol
) FROM quien;

SELECT is(
  pg_temp.todo(id, 'c1000000-0000-0000-0000-000000000272'), '- - - - - - -',
  'Nobody writes in another organization'
) FROM quien WHERE rol = 'administrador';

SELECT set_config('request.jwt.claim.sub', id::text, true) FROM quien WHERE rol = 'donante';
SELECT is(
  (SELECT count(*)::int FROM public.transacciones_bancarias) + (SELECT count(*)::int FROM public.donantes)
    + (SELECT count(*)::int FROM public.proyectos) + (SELECT count(*)::int FROM public.presupuestos)
    + (SELECT count(*)::int FROM public.proyectos_partidas) + (SELECT count(*)::int FROM public.documentos_adjuntos)
    + (SELECT count(*)::int FROM public.jornadas),
  7, 'Whoever does not write still reads their organization'
);

SELECT set_config('request.jwt.claim.sub', id::text, true) FROM quien WHERE rol = 'coordinador';
SELECT throws_ok(
  format($$INSERT INTO public.documentos_adjuntos (ong_id, usuario_id, url_archivo_gcs, tipo_documento)
    VALUES ('b1000000-0000-0000-0000-000000000272', %L, 'https://example.test/c', 'OTRO')$$, id),
  '42501', NULL, 'A file is registered by whoever uploads it'
) FROM quien WHERE rol = 'director';

-- ---------------------------------------------------------------------------
-- What writes as its caller: the triggers of presupuestos and the reconciliation
-- ---------------------------------------------------------------------------
RESET ROLE;
INSERT INTO public.comprobantes_gasto (id, ong_id, proyecto_id, partida_id, solicitante_id, monto, descripcion, fecha_gasto, estado)
SELECT 'b1000000-0000-0000-0000-000000000272', ong_id, ong_id, ong_id, id, 30, 'Gasto', '2026-01-01', 'pendiente_revision'
FROM quien WHERE rol = 'coordinador';
INSERT INTO public.donaciones (id, ong_id, monto, fecha, donante)
VALUES ('a1000000-0000-0000-0000-000000000272', 'a1000000-0000-0000-0000-000000000272', 10, '2026-01-01', 'Aporte');

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', id::text, true) FROM quien WHERE rol = 'auditor';
UPDATE public.comprobantes_gasto SET estado = 'aprobado' WHERE id = 'b1000000-0000-0000-0000-000000000272';
SELECT is(
  (SELECT monto_ejecutado FROM public.presupuestos WHERE id = 'b1000000-0000-0000-0000-000000000272'), 30.00,
  'An expense the Auditor approves counts in its presupuesto'
);

SELECT set_config('request.jwt.claim.sub', id::text, true) FROM quien WHERE rol = 'tesorero';
SELECT lives_ok(
  $$SELECT public.reconcile_financial_record('donation', 'a1000000-0000-0000-0000-000000000272', 'a1000000-0000-0000-0000-000000000272')$$,
  'The Tesorero reconciles'
);

-- The public form
RESET ROLE;
SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claim.sub', '', true);
SELECT lives_ok(
  $$INSERT INTO public.beneficiarios (nombre, apellido, jornada_id, ong_id)
    VALUES ('Ana', 'Paz', 'b1000000-0000-0000-0000-000000000272', 'b1000000-0000-0000-0000-000000000272')$$,
  'The public form registers in an active jornada'
);

SELECT * FROM finish();
ROLLBACK;
