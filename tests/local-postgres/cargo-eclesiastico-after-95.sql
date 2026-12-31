-- What the directory wrote between #95 and #105. a4 is unchanged and already
-- reviewed; a7 was reviewed and then got another cargo.
UPDATE public.pendientes_revision SET revisado_at = '2026-12-10' WHERE motivo = 'asignar_cargo';
UPDATE public.beneficiarios SET cargo_eclesiastico = 'PASTOR / OBISPO O SIMILAR' WHERE id = 'a7';
UPDATE public.beneficiarios SET cargo_eclesiastico = 'DIÁCONO / ANCIANO O SIMILAR' WHERE id = 'a1';
INSERT INTO public.beneficiarios (id, nombre, apellido, ong_id, tipo_donacion, cargo_eclesiastico) VALUES
  ('b2', 'Iris', 'DeB', 'b1000000-0000-0000-0000-000000000105', '{Ekklesia}', ' MINISTRO / COORDINADOR / LÍDER O SIMILAR '),
  -- Only the META: tag has it; the one of b4 is not valid JSON.
  ('b3', 'Juan', 'DeB', 'b1000000-0000-0000-0000-000000000105',
    ARRAY['Ekklesia', 'META:{"telefono":"1","cargo_eclesiastico":"PASTOR / OBISPO O SIMILAR"}'], 'MIEMBRO GENERAL'),
  ('b4', 'Kena', 'DeB', 'b1000000-0000-0000-0000-000000000105', ARRAY['Ekklesia', 'META:{roto'], ''),
  ('b5', 'Leo', 'DeB', 'b1000000-0000-0000-0000-000000000105',
    ARRAY['Ekklesia', 'META:{"cargo_eclesiastico":"MIEMBRO GENERAL"}'], NULL),
  ('c1', 'Mar', 'DeOng', 'c1000000-0000-0000-0000-000000000105', '{Comida}', 'DIÁCONO / ANCIANO O SIMILAR'),
  ('c2', 'Noe', 'DeOng', 'c1000000-0000-0000-0000-000000000105', '{Comida}', 'MIEMBRO GENERAL');

-- For the first attempt: the review record of b2 is lost on the way.
CREATE FUNCTION public.perder_b2() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.persona_id = 'b2' THEN RETURN NULL; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER perder_b2 BEFORE INSERT ON public.pendientes_revision
FOR EACH ROW EXECUTE FUNCTION public.perder_b2();
