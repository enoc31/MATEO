-- The subscription of an organization (plan, estado, trial_ends_at) is changed
-- by the super administrador or the server; its administrador edits the rest
-- of the profile.
BEGIN;

SELECT plan(9);

INSERT INTO public.ongs (id, nombre, tipo_organizacion, plan, estado, trial_ends_at) VALUES
  ('a1000000-0000-0000-0000-000000000c01', 'Iglesia Suscripción', 'ekklesia', 'trial', 'trial',
   '2027-01-01T00:00:00Z');

-- a2 Administrador of the Iglesia · d2 super administrador
INSERT INTO auth.users (id, email) VALUES
  ('a2000000-0000-0000-0000-000000000c01', 'suscripcion-admin@example.test'),
  ('d2000000-0000-0000-0000-000000000c01', 'suscripcion-super@example.test');

UPDATE public.usuarios_perfiles
SET ong_id = 'a1000000-0000-0000-0000-000000000c01', aprobado = true
WHERE id = 'a2000000-0000-0000-0000-000000000c01';
UPDATE public.usuario_roles SET rol = 'admin_iglesia'
WHERE usuario_id = 'a2000000-0000-0000-0000-000000000c01';
UPDATE public.usuarios_perfiles
SET aprobado = true
WHERE id = 'd2000000-0000-0000-0000-000000000c01';
UPDATE public.usuario_roles SET rol = 'super_admin'
WHERE usuario_id = 'd2000000-0000-0000-0000-000000000c01';

-- ── The Administrador of the Iglesia ────────────────────────────────────
SELECT set_config('request.jwt.claim.sub', 'a2000000-0000-0000-0000-000000000c01', true);
SET LOCAL ROLE authenticated;

SELECT lives_ok(
  $$UPDATE public.ongs SET nombre = 'Iglesia Renombrada', telefono = '0212-555-0100'
    WHERE id = 'a1000000-0000-0000-0000-000000000c01'$$,
  'The Administrador edits the profile of the Iglesia'
);

SELECT lives_ok(
  $$UPDATE public.ongs SET plan = 'trial', estado = 'trial', nombre = 'Iglesia Suscripción'
    WHERE id = 'a1000000-0000-0000-0000-000000000c01'$$,
  'Saving the same plan and estado with the profile still works'
);

SELECT throws_ok(
  $$UPDATE public.ongs SET plan = 'enterprise'
    WHERE id = 'a1000000-0000-0000-0000-000000000c01'$$,
  '42501',
  'Solo la administración de la plataforma cambia el plan de una organización.',
  'The Administrador does not change the plan'
);

SELECT throws_ok(
  $$UPDATE public.ongs SET estado = 'activo'
    WHERE id = 'a1000000-0000-0000-0000-000000000c01'$$,
  '42501',
  NULL,
  'The Administrador does not change the estado'
);

SELECT throws_ok(
  $$UPDATE public.ongs SET trial_ends_at = '2030-01-01T00:00:00Z'
    WHERE id = 'a1000000-0000-0000-0000-000000000c01'$$,
  '42501',
  NULL,
  'The Administrador does not change the end of the trial'
);

-- ── The super administrador ─────────────────────────────────────────────
SELECT set_config('request.jwt.claim.sub', 'd2000000-0000-0000-0000-000000000c01', true);

SELECT lives_ok(
  $$UPDATE public.ongs SET plan = 'pro', estado = 'activo'
    WHERE id = 'a1000000-0000-0000-0000-000000000c01'$$,
  'The super administrador changes the plan and the estado'
);

-- ── The server ───────────────────────────────────────────────────────────
RESET ROLE;

SELECT lives_ok(
  $$UPDATE public.ongs SET trial_ends_at = '2027-02-01T00:00:00Z'
    WHERE id = 'a1000000-0000-0000-0000-000000000c01'$$,
  'The server changes the end of the trial'
);

SELECT results_eq(
  $$SELECT nombre, telefono, plan, estado, trial_ends_at FROM public.ongs
    WHERE id = 'a1000000-0000-0000-0000-000000000c01'$$,
  $$VALUES ('Iglesia Suscripción'::text, '0212-555-0100'::text, 'pro'::text, 'activo'::text,
            '2027-02-01T00:00:00Z'::timestamptz)$$,
  'Only the profile changes of the Administrador were kept, besides the platform ones'
);

SELECT has_trigger('public', 'ongs', 'trg_ongs_proteger_suscripcion', 'ongs guards its subscription');

SELECT * FROM finish();
ROLLBACK;
