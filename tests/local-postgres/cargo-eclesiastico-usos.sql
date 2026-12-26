-- What a database older than the migrations could have. DROP COLUMN refuses only
-- the policy: it would take the index along, and leave the function broken.
CREATE POLICY politica_antigua ON public.beneficiarios FOR SELECT
USING (cargo_eclesiastico = 'PASTOR / OBISPO O SIMILAR');
CREATE INDEX otro_indice ON public.beneficiarios (ong_id, cargo_eclesiastico);
CREATE FUNCTION public.cargo_de(p_id text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  RETURN (SELECT cargo_eclesiastico FROM public.beneficiarios WHERE id = p_id);
END $$;
