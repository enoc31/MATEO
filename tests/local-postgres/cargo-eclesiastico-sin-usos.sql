-- Fails if the refused migration dropped any of them.
DROP POLICY politica_antigua ON public.beneficiarios;
DROP INDEX public.otro_indice;
DROP FUNCTION public.cargo_de(text);
