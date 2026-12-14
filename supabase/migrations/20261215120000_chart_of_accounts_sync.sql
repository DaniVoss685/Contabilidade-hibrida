-- Plano de contas compartilhado entre os usuários da clínica (aditiva e idempotente).
--  * df_system_preferences.chart_of_accounts — SÓ as personalizações da clínica (contas novas e alterações em contas
--    padrão), em jsonb. NULL = a clínica nunca sincronizou o plano (usa o padrão do sistema).
--    Antes isto ficava apenas no localStorage de quem editou, então a conta criada pela dona não aparecia para a
--    funcionária em outro aparelho.
-- Aplicar ANTES de publicar o frontend que grava essa coluna.
ALTER TABLE public.df_system_preferences ADD COLUMN IF NOT EXISTS chart_of_accounts jsonb;
