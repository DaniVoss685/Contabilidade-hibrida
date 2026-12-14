-- Mensagem de ACOMPANHAMENTO pós-procedimento (aditiva e idempotente).
--  * df_procedures: followup_enabled (padrão FALSE = nada muda para ninguém), followup_days (1..365),
--    followup_message (texto com {{paciente}}, {{procedimento}}...), followup_template_id (modelo escolhido, só informativo),
--    followup_enabled_at (quando foi ligado — consultas anteriores NUNCA recebem mensagem retroativa).
--  * df_system_preferences.followup_settings (jsonb): chave geral da clínica (padrão desligada) + modelos salvos pela
--    recepção. NÃO usa df_wa_reminder_settings de propósito: criar linha lá ligaria os lembretes 24h por padrão.
--  * df_wa_reminders_log.reminder_type aceita 'followup'; df_wa_messages.origin aceita 'appointment_followup'.
--    As CHECKs são recriadas como SUPERCONJUNTO exato do que existe em produção (incluindo 'patient' em origin).
-- Aplicar ANTES de publicar o frontend e a função que usam essas colunas.

ALTER TABLE public.df_procedures ADD COLUMN IF NOT EXISTS followup_enabled boolean NOT NULL DEFAULT false;
ALTER TABLE public.df_procedures ADD COLUMN IF NOT EXISTS followup_days integer;
ALTER TABLE public.df_procedures ADD COLUMN IF NOT EXISTS followup_message text;
ALTER TABLE public.df_procedures ADD COLUMN IF NOT EXISTS followup_template_id text;
ALTER TABLE public.df_procedures ADD COLUMN IF NOT EXISTS followup_enabled_at timestamptz;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'df_procedures_followup_days_check') THEN
    ALTER TABLE public.df_procedures
      ADD CONSTRAINT df_procedures_followup_days_check
      CHECK (followup_days IS NULL OR (followup_days >= 1 AND followup_days <= 365));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_df_procedures_followup
  ON public.df_procedures (tenant_id) WHERE followup_enabled;

ALTER TABLE public.df_system_preferences ADD COLUMN IF NOT EXISTS followup_settings jsonb;

ALTER TABLE public.df_wa_reminders_log DROP CONSTRAINT IF EXISTS df_wa_reminders_log_reminder_type_check;
ALTER TABLE public.df_wa_reminders_log
  ADD CONSTRAINT df_wa_reminders_log_reminder_type_check
  CHECK (reminder_type = ANY (ARRAY[
    'confirmation'::text, 'reminder_24h'::text, 'reminder_2h'::text, 'reschedule'::text, 'cancellation'::text,
    'followup'::text
  ]));

ALTER TABLE public.df_wa_messages DROP CONSTRAINT IF EXISTS df_wa_messages_origin_check;
ALTER TABLE public.df_wa_messages
  ADD CONSTRAINT df_wa_messages_origin_check
  CHECK (origin = ANY (ARRAY[
    'patient'::text, 'attendant'::text, 'system'::text,
    'appointment_confirmation'::text, 'appointment_reminder'::text, 'appointment_reminder_24h'::text,
    'appointment_reminder_2h'::text, 'appointment_reschedule'::text, 'appointment_cancellation'::text,
    'appointment_followup'::text
  ]));
