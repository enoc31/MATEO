-- Convención (#92, ADR 0006): the Administrador registers the name and the
-- contact of the Convención in the Perfil de la Iglesia. Every Usuario of the
-- Iglesia reads it; nobody else changes it.
BEGIN;

SELECT plan(13);

SELECT has_column('public', 'ongs', 'convencion_nombre', 'An Iglesia has the name of its Convención');
SELECT has_column('public', 'ongs', 'convencion_contacto', 'An Iglesia has the contact of its Convención');

INSERT INTO public.ongs (id, nombre, tipo_organizacion) VALUES
  ('c1000000-0000-0000-0000-000000000092', 'Iglesia Convención', 'ekklesia'),
  ('c2000000-0000-0000-0000-000000000092', 'Otra Iglesia', 'ekklesia');

-- f2 Administrador · f3 Secretario · f4 Pastor · f5 Administrador of the other Iglesia
INSERT INTO auth.users (id, email) VALUES
  ('f2000000-0000-0000-0000-000000000092', 'convencion-admin@example.test'),
  ('f3000000-0000-0000-0000-000000000092', 'convencion-secretario@example.test'),
  ('f4000000-0000-0000-0000-000000000092', 'convencion-pastor@example.test'),
  ('f5000000-0000-0000-0000-000000000092', 'convencion-otra@example.test');

CREATE TEMP TABLE quien AS SELECT * FROM (VALUES
  ('f2000000-0000-0000-0000-000000000092'::uuid, 'c1000000-0000-0000-0000-000000000092'::uuid, 'admin_iglesia'),
  ('f3000000-0000-0000-0000-000000000092', 'c1000000-0000-0000-0000-000000000092', 'secretario'),
  ('f4000000-0000-0000-0000-000000000092', 'c1000000-0000-0000-0000-000000000092', 'pastor'),
  ('f5000000-0000-0000-0000-000000000092', 'c2000000-0000-0000-0000-000000000092', 'admin_iglesia')
) AS v (id, ong_id, rol);
UPDATE public.usuarios_perfiles p
SET ong_id = v.ong_id, aprobado = true
FROM quien v WHERE p.id = v.id;
UPDATE public.usuario_roles ur SET rol = v.rol::public.user_role
FROM quien v WHERE ur.usuario_id = v.id;

-- ── The Administrador ────────────────────────────────────────────────────
SELECT set_config('request.jwt.claim.sub', 'f2000000-0000-0000-0000-000000000092', true);
SET LOCAL ROLE authenticated;

SELECT lives_ok(
  $$UPDATE public.ongs
    SET convencion_nombre = 'Convención Bautista', convencion_contacto = 'secretaria@convencion.example'
    WHERE id = 'c1000000-0000-0000-0000-000000000092'$$,
  'The Administrador registers the Convención'
);

SELECT throws_ok(
  $$UPDATE public.ongs SET convencion_nombre = '   '
    WHERE id = 'c1000000-0000-0000-0000-000000000092'$$,
  '23514',
  NULL,
  'The name of the Convención is not blank'
);

SELECT throws_ok(
  $$UPDATE public.ongs SET convencion_nombre = repeat('C', 161)
    WHERE id = 'c1000000-0000-0000-0000-000000000092'$$,
  '23514',
  NULL,
  'The name of the Convención has up to 160 characters'
);

SELECT throws_ok(
  $$UPDATE public.ongs SET convencion_contacto = repeat('c', 301)
    WHERE id = 'c1000000-0000-0000-0000-000000000092'$$,
  '23514',
  NULL,
  'The contact of the Convención has up to 300 characters'
);

SELECT throws_ok(
  $$UPDATE public.ongs SET convencion_nombre = NULL
    WHERE id = 'c1000000-0000-0000-0000-000000000092'$$,
  '23514',
  NULL,
  'A contact needs the name of its Convención'
);

-- ── Every other Usuario of the Iglesia reads it and changes nothing ─────
SELECT set_config('request.jwt.claim.sub', 'f4000000-0000-0000-0000-000000000092', true);

SELECT results_eq(
  $$SELECT convencion_nombre, convencion_contacto FROM public.ongs
    WHERE id = 'c1000000-0000-0000-0000-000000000092'$$,
  $$VALUES ('Convención Bautista'::text, 'secretaria@convencion.example'::text)$$,
  'The Pastor reads the Convención of the Iglesia'
);

UPDATE public.ongs SET convencion_nombre = 'Cambio del Pastor'
WHERE id = 'c1000000-0000-0000-0000-000000000092';

SELECT set_config('request.jwt.claim.sub', 'f3000000-0000-0000-0000-000000000092', true);
UPDATE public.ongs SET convencion_nombre = 'Cambio del Secretario'
WHERE id = 'c1000000-0000-0000-0000-000000000092';

SELECT set_config('request.jwt.claim.sub', 'f5000000-0000-0000-0000-000000000092', true);
UPDATE public.ongs SET convencion_nombre = 'Cambio de otra Iglesia'
WHERE id = 'c1000000-0000-0000-0000-000000000092';

SELECT lives_ok(
  $$UPDATE public.ongs SET convencion_nombre = 'Su propia Convención'
    WHERE id = 'c2000000-0000-0000-0000-000000000092'$$,
  'The Administrador of another Iglesia registers the Convención of their own'
);

RESET ROLE;

SELECT is(
  (SELECT convencion_nombre FROM public.ongs WHERE id = 'c1000000-0000-0000-0000-000000000092'),
  'Convención Bautista',
  'Neither the Pastor, the Secretario nor another Iglesia changed the Convención'
);

SELECT is(
  (SELECT convencion_nombre FROM public.ongs WHERE id = 'c2000000-0000-0000-0000-000000000092'),
  'Su propia Convención',
  'Each Iglesia has its own Convención'
);

-- ── Removing it ──────────────────────────────────────────────────────────
SELECT set_config('request.jwt.claim.sub', 'f2000000-0000-0000-0000-000000000092', true);
SET LOCAL ROLE authenticated;

SELECT lives_ok(
  $$UPDATE public.ongs SET convencion_nombre = NULL, convencion_contacto = NULL
    WHERE id = 'c1000000-0000-0000-0000-000000000092'$$,
  'The Administrador removes the Convención'
);

RESET ROLE;

SELECT results_eq(
  $$SELECT convencion_nombre, convencion_contacto FROM public.ongs
    WHERE id = 'c1000000-0000-0000-0000-000000000092'$$,
  $$VALUES (NULL::text, NULL::text)$$,
  'Without a Convención both fields are empty'
);

SELECT * FROM finish();
ROLLBACK;
