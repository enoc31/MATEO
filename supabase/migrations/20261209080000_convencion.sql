-- Convención (#92, ADR 0006): the Convención an Iglesia answers to is reference
-- data of the Iglesia, its name and a contact. It is not a Unidad, holds no
-- Cargos and has no Usuarios. The Organigrama shows it above the root.
--
-- Who changes it is whoever already changes the Iglesia's profile
-- (ongs_admin_update). Who reads it is whoever reads the rest of the profile:
-- ongs_public_read lets anyone read it, as it does the telefono and the direccion.

SET lock_timeout = '5s';
SET statement_timeout = '30s';

ALTER TABLE public.ongs
  ADD COLUMN IF NOT EXISTS convencion_nombre text,
  ADD COLUMN IF NOT EXISTS convencion_contacto text;

COMMENT ON COLUMN public.ongs.convencion_nombre IS
  'Convención the Iglesia answers to (ADR 0006). Null when none is registered.';
COMMENT ON COLUMN public.ongs.convencion_contacto IS
  'How to reach the Convención: free text, such as an email or a phone.';

-- The columns are new and empty, so the checks validate nothing that exists.
ALTER TABLE public.ongs
  ADD CONSTRAINT ongs_convencion_nombre_check CHECK (
    convencion_nombre IS NULL
    OR (btrim(convencion_nombre) <> '' AND char_length(convencion_nombre) <= 160)
  ) NOT VALID,
  ADD CONSTRAINT ongs_convencion_contacto_check CHECK (
    convencion_contacto IS NULL
    OR (
      convencion_nombre IS NOT NULL
      AND btrim(convencion_contacto) <> ''
      AND char_length(convencion_contacto) <= 300
    )
  ) NOT VALID;

ALTER TABLE public.ongs VALIDATE CONSTRAINT ongs_convencion_nombre_check;
ALTER TABLE public.ongs VALIDATE CONSTRAINT ongs_convencion_contacto_check;

RESET statement_timeout;
RESET lock_timeout;
