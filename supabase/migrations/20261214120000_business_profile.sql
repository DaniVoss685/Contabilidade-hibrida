-- Perfil do negócio por clínica (aditiva e idempotente).
--  * df_system_preferences.business_profile — como a clínica recebe e qual a especialidade:
--    { "receivingMode": "PJ_ONLY" | "HYBRID", "specialty": "ODONTOLOGIA" | "ENDOCRINOLOGIA" | ...,
--      "customSpecialtyLabel": "...", "configuredAt": "2026-12-14T10:00:00Z" | null }
--    NULL = clínica anterior a este recurso = Odontologia + Híbrido (nada muda para ela).
-- Aplicar ANTES de publicar o frontend que grava essa coluna.
ALTER TABLE public.df_system_preferences ADD COLUMN IF NOT EXISTS business_profile jsonb;
