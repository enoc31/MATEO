-- The transition of #95, right after its migration, run a second time.
SELECT public._condicion_transicion(id) FROM public.ongs WHERE tipo_organizacion = 'ekklesia';

DO $$
BEGIN
  IF EXISTS (
    (SELECT id, condicion::text, motivo_inactividad::text, bautizado FROM public.beneficiarios)
    EXCEPT
    (VALUES
      ('a1', 'visitante', NULL, false),
      ('a2', 'inactivo', 'otro', false),
      ('a3', 'congregante', NULL, true),
      ('a4', 'congregante', NULL, true),
      ('a5', 'congregante', NULL, NULL),
      ('a6', 'congregante', NULL, false),
      ('a7', 'visitante', NULL, false),
      ('b1', 'congregante', NULL, false))
  ) THEN
    RAISE EXCEPTION 'the mixed state did not map to the Condición of the spec';
  END IF;

  IF (SELECT array_agg(h.persona_id ORDER BY h.persona_id)
      FROM public.condicion_historial h
      JOIN public.beneficiarios b ON b.id = h.persona_id
      WHERE h.desde = b.created_at AND h.autor IS NULL)
     IS DISTINCT FROM ARRAY['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'b1'] THEN
    RAISE EXCEPTION 'each history must start once, without author, when the Persona was registered';
  END IF;

  IF (SELECT jsonb_object_agg(persona_id || ' ' || motivo, datos_anteriores)
      FROM public.pendientes_revision)
     IS DISTINCT FROM '{
       "a2 confirmar_motivo_inactividad": {"estado": "Inactivo"},
       "a3 confirmar_condicion": {"estado": "Bautizado"},
       "a4 asignar_cargo": {"estado": "Activo", "cargo_eclesiastico": "PASTOR / OBISPO O SIMILAR"},
       "a4 confirmar_condicion": {"estado": "Activo", "cargo_eclesiastico": "PASTOR / OBISPO O SIMILAR"},
       "a5 confirmar_condicion": {"estado": "Líder"},
       "a6 confirmar_condicion": {"estado": null},
       "a7 asignar_cargo": {"estado": "En Visita", "cargo_eclesiastico": "DIÁCONO / ANCIANO O SIMILAR"},
       "b1 confirmar_condicion": {"estado": "Activo"}
     }'::jsonb THEN
    RAISE EXCEPTION 'the ambiguous cases are not the expected ones: %',
      (SELECT jsonb_object_agg(persona_id || ' ' || motivo, datos_anteriores)
       FROM public.pendientes_revision);
  END IF;
END $$;
