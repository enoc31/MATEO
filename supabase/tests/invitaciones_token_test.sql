-- Invitaciones: a visitor reads only the invitation whose token they hold;
-- Administradores keep managing the invitations of their own organization.
BEGIN;

SELECT plan(12);

INSERT INTO public.ongs (id, nombre) VALUES
  ('a1000000-0000-0000-0000-000000000119', 'Iglesia A invitaciones'),
  ('b1000000-0000-0000-0000-000000000119', 'Iglesia B invitaciones');

-- a2: Administrador of A · b2: Administrador of B
INSERT INTO auth.users (id, email) VALUES
  ('a2000000-0000-0000-0000-000000000119', 'inv-a-admin@example.test'),
  ('b2000000-0000-0000-0000-000000000119', 'inv-b-admin@example.test');
UPDATE public.usuarios_perfiles
SET ong_id = 'a1000000-0000-0000-0000-000000000119', aprobado = true
WHERE id = 'a2000000-0000-0000-0000-000000000119';
UPDATE public.usuario_roles SET rol = 'admin_iglesia'
WHERE usuario_id = 'a2000000-0000-0000-0000-000000000119';
UPDATE public.usuarios_perfiles
SET ong_id = 'b1000000-0000-0000-0000-000000000119', aprobado = true
WHERE id = 'b2000000-0000-0000-0000-000000000119';
UPDATE public.usuario_roles SET rol = 'admin_iglesia'
WHERE usuario_id = 'b2000000-0000-0000-0000-000000000119';

INSERT INTO public.invitaciones (ong_id, email, rol, token, estado, expires_at) VALUES
  ('a1000000-0000-0000-0000-000000000119', 'vigente@example.test', 'tesorero',
   'tok-a-vigente-0000000000119', 'pendiente', now() + interval '7 days'),
  ('a1000000-0000-0000-0000-000000000119', 'vencida@example.test', 'tesorero',
   'tok-a-vencida-0000000000119', 'pendiente', now() - interval '1 day'),
  ('a1000000-0000-0000-0000-000000000119', 'usada@example.test', 'tesorero',
   'tok-a-usada-000000000000119', 'aceptada', now() + interval '7 days'),
  ('b1000000-0000-0000-0000-000000000119', 'otra@example.test', 'secretario',
   'tok-b-vigente-0000000000119', 'pendiente', now() + interval '7 days');

-- ── A visitor without an account ─────────────────────────────────────────
SET LOCAL ROLE anon;

SELECT throws_ok(
  $$SELECT count(*) FROM public.invitaciones$$,
  '42501',
  NULL,
  'A visitor cannot list the invitations table'
);

SELECT results_eq(
  $$SELECT email, rol::text, ong_nombre FROM public.invitacion_por_token('tok-a-vigente-0000000000119')$$,
  $$VALUES ('vigente@example.test', 'tesorero', 'Iglesia A invitaciones')$$,
  'A visitor reads the pending invitation of the token they hold, with its organization'
);

SELECT results_eq(
  $$SELECT count(*)::int FROM public.invitacion_por_token('  tok-a-vigente-0000000000119 ')$$,
  $$VALUES (1)$$,
  'Spaces around a pasted token are ignored'
);

SELECT is_empty(
  $$SELECT * FROM public.invitacion_por_token('tok-a-vigente-000000000011')$$,
  'A token that is only similar finds nothing'
);

SELECT is_empty(
  $$SELECT * FROM public.invitacion_por_token('')$$,
  'An empty token finds nothing'
);

SELECT is_empty(
  $$SELECT * FROM public.invitacion_por_token('tok-a-vencida-0000000000119')$$,
  'An expired invitation is not offered'
);

SELECT is_empty(
  $$SELECT * FROM public.invitacion_por_token('tok-a-usada-000000000000119')$$,
  'An accepted invitation is not offered again'
);

RESET ROLE;

-- ── Administradores ──────────────────────────────────────────────────────
SELECT set_config('request.jwt.claim.sub', 'a2000000-0000-0000-0000-000000000119', true);
SET LOCAL ROLE authenticated;

SELECT results_eq(
  $$SELECT email FROM public.invitaciones ORDER BY email$$,
  $$VALUES ('usada@example.test'), ('vencida@example.test'), ('vigente@example.test')$$,
  'The Administrador of A still sees the invitations of A, and only those'
);

SELECT lives_ok(
  $$INSERT INTO public.invitaciones (ong_id, email, rol, token)
    VALUES ('a1000000-0000-0000-0000-000000000119', 'nueva@example.test', 'pastor', 'tok-a-nueva-000000000000119')$$,
  'The Administrador of A invites somebody to A'
);

SELECT throws_ok(
  $$INSERT INTO public.invitaciones (ong_id, email, rol, token)
    VALUES ('a1000000-0000-0000-0000-000000000119', 'plataforma@example.test', 'super_admin', 'tok-a-super-000000000000119')$$,
  '23514',
  NULL,
  'An invitation never grants the platform role'
);

SELECT results_eq(
  $$SELECT count(*)::int FROM public.invitacion_por_token('tok-b-vigente-0000000000119')$$,
  $$VALUES (1)$$,
  'A signed-in Usuario can open an invitation link too'
);

RESET ROLE;

SELECT throws_ok(
  $$UPDATE public.invitaciones SET rol = 'super_admin' WHERE token = 'tok-a-nueva-000000000000119'$$,
  '23514',
  NULL,
  'Not even a later edit turns an invitation into the platform role'
);

SELECT * FROM finish();
ROLLBACK;
