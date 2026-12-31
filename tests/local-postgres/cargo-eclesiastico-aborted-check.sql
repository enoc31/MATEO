-- The migration stopped: the column and its data are still there, and the
-- partial copy is not.
DO $$
BEGIN
  IF (SELECT cargo_eclesiastico FROM public.beneficiarios WHERE id = 'b2') IS NULL
     OR EXISTS (SELECT 1 FROM public.pendientes_revision WHERE persona_id = 'b3') THEN
    RAISE EXCEPTION 'the aborted migration left changes behind';
  END IF;
END $$;
DROP TRIGGER perder_b2 ON public.pendientes_revision;
DROP FUNCTION public.perder_b2();
