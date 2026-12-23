-- Every cargo is in the review list of its own tenant, after running twice.
DO $$
DECLARE
  v_guardados jsonb;
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND column_name = 'cargo_eclesiastico'
  ) THEN
    RAISE EXCEPTION 'cargo_eclesiastico is still there';
  END IF;

  SELECT jsonb_object_agg(
    left(p.ong_id::text, 1) || ' ' || p.persona_id,
    p.datos_anteriores || jsonb_build_object('revisado', p.revisado_at IS NOT NULL)
  ) INTO v_guardados
  FROM public.pendientes_revision p WHERE p.motivo = 'asignar_cargo';

  IF v_guardados IS DISTINCT FROM '{
    "a a1": {"estado": "En Visita", "cargo_eclesiastico": "DIÁCONO / ANCIANO O SIMILAR", "revisado": false},
    "a a4": {"estado": "Activo", "cargo_eclesiastico": "PASTOR / OBISPO O SIMILAR", "revisado": true},
    "a a7": {"estado": "En Visita", "cargo_eclesiastico": "PASTOR / OBISPO O SIMILAR",
             "cargo_eclesiastico_previo": "DIÁCONO / ANCIANO O SIMILAR", "revisado": false},
    "b b2": {"estado": null, "cargo_eclesiastico": "MINISTRO / COORDINADOR / LÍDER O SIMILAR", "revisado": false},
    "b b3": {"estado": null, "cargo_eclesiastico": "PASTOR / OBISPO O SIMILAR", "revisado": false},
    "c c1": {"estado": null, "cargo_eclesiastico": "DIÁCONO / ANCIANO O SIMILAR", "revisado": false}
  }'::jsonb THEN
    RAISE EXCEPTION 'the saved cargos are not the expected ones: %', v_guardados;
  END IF;

  -- The other cases of #95 are as they were.
  IF (SELECT count(*) FROM public.pendientes_revision WHERE motivo <> 'asignar_cargo') <> 6 THEN
    RAISE EXCEPTION 'the migration touched other review cases';
  END IF;

  -- The view keeps the Personas of the Iglesias, with or without an Ekklesia tag.
  IF (SELECT count(*) FROM public.v_miembros_ekklesia) <> 12
     OR EXISTS (SELECT 1 FROM public.v_miembros_ekklesia WHERE id LIKE 'c%') THEN
    RAISE EXCEPTION 'v_miembros_ekklesia does not list the Personas of the Iglesias';
  END IF;
END $$;
