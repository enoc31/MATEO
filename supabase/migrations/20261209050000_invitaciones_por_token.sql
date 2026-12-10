-- =========================================================================
-- Invitaciones: lectura por token exacto
-- =========================================================================
-- La pantalla «Aceptar invitación» la abre alguien que todavía no tiene
-- cuenta. Hasta ahora leía la tabla con una política para `anon`; a partir
-- de aquí la lee una función que devuelve solo la invitación del token
-- recibido, mientras esté pendiente y vigente.
--
-- Además, una invitación nunca otorga el rol de plataforma `super_admin`.
-- =========================================================================

SET lock_timeout = '5s';
SET statement_timeout = '60s';

DROP POLICY IF EXISTS "Lectura publica de invitacion por token" ON public.invitaciones;
REVOKE ALL ON public.invitaciones FROM anon;

CREATE OR REPLACE FUNCTION public.invitacion_por_token(p_token TEXT)
RETURNS TABLE (
  id UUID,
  ong_id UUID,
  email TEXT,
  rol public.user_role,
  token TEXT,
  estado TEXT,
  created_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  ong_nombre TEXT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT i.id, i.ong_id, i.email, i.rol, i.token, i.estado, i.created_at, i.expires_at, o.nombre
  FROM public.invitaciones i
  JOIN public.ongs o ON o.id = i.ong_id
  WHERE i.token = btrim(p_token)
    AND length(btrim(p_token)) >= 16
    AND i.estado = 'pendiente'
    AND (i.expires_at IS NULL OR i.expires_at > now());
$$;

COMMENT ON FUNCTION public.invitacion_por_token(TEXT) IS
  'Devuelve la invitación pendiente y vigente con ese token exacto, con el nombre de su organización. La usa la pantalla «Aceptar invitación».';

REVOKE ALL ON FUNCTION public.invitacion_por_token(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.invitacion_por_token(TEXT) TO anon, authenticated;

-- NOT VALID: rige para las invitaciones nuevas; la función de aceptación
-- rechaza también las anteriores.
ALTER TABLE public.invitaciones
  ADD CONSTRAINT invitaciones_sin_rol_de_plataforma
  CHECK (rol <> 'super_admin'::public.user_role) NOT VALID;

RESET lock_timeout;
RESET statement_timeout;
