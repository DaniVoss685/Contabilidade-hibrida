-- 20261215150000 — Funções da Central de Consultoria abertas para quem NÃO está logado
--
-- get_all_dental_tenants e get_consulting_portfolio_summary checavam:
--   IF v_is_primary IS NOT TRUE AND v_role NOT IN ('PLATFORM_ADMIN','SUPER_ADMIN') THEN RAISE ...
-- Para quem não tem perfil em df_users (anônimo ou login de outro sistema), v_role é NULL,
-- "NULL NOT IN (...)" dá NULL, o IF não dispara e a função devolvia a lista de clínicas
-- (com e-mail do dono) e os números financeiros da carteira. Confirmado em 2026-12-15 com papel anon.
--
-- get_consulting_portfolio_summary em produção (versão viva) não tinha checagem NENHUMA de quem chama.
--
-- Correção: a checagem passa a usar fn_df_is_platform_admin() (perfil ATIVO + is_primary/SUPER_ADMIN/
-- PLATFORM_ADMIN, criada em 20261215140000), aplicada sobre a definição VIVA de cada função
-- (troca só a linha da checagem; o resto do corpo fica igual). Idempotente. Também tira EXECUTE de anon.

DO $$
DECLARE
  r record;
  v_def text;
  v_new text;
BEGIN
  FOR r IN
    SELECT p.oid, p.proname
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN ('get_all_dental_tenants', 'get_consulting_portfolio_summary')
  LOOP
    v_def := pg_get_functiondef(r.oid);
    v_new := regexp_replace(
      v_def,
      'IF\s+v_is_primary\s+IS\s+NOT\s+TRUE\s+AND\s+v_role\s+NOT\s+IN\s*\(\s*''PLATFORM_ADMIN''\s*,\s*''SUPER_ADMIN''\s*\)\s+THEN',
      'IF NOT public.fn_df_is_platform_admin() THEN',
      'g'
    );
    -- Sem checagem nenhuma: injeta a trava logo no início do corpo.
    IF v_new = v_def AND position('fn_df_is_platform_admin()' IN v_def) = 0
       AND v_def !~ 'v_is_primary\s+IS\s+NOT\s+TRUE' THEN
      v_new := regexp_replace(
        v_def,
        '(\$function\$.*?\nBEGIN\n)',
        E'\\1    IF NOT public.fn_df_is_platform_admin() THEN\n        RAISE EXCEPTION ''Acesso negado: apenas o escritório de consultoria pode acessar a Central de Supervisão.'' USING ERRCODE = ''42501'';\n    END IF;\n'
      );
    END IF;

    IF v_new <> v_def THEN
      EXECUTE v_new;
      RAISE NOTICE 'Checagem corrigida em %', r.proname;
    ELSIF position('fn_df_is_platform_admin()' IN v_def) > 0 THEN
      RAISE NOTICE '% já estava corrigida', r.proname;
    ELSE
      RAISE EXCEPTION 'Checagem esperada não encontrada em % — revisar manualmente', r.proname;
    END IF;
  END LOOP;
END $$;

REVOKE EXECUTE ON FUNCTION public.get_all_dental_tenants() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_all_dental_tenants() TO authenticated;
REVOKE EXECUTE ON FUNCTION public.get_consulting_portfolio_summary(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_consulting_portfolio_summary(text) TO authenticated;

-- Funções de gatilho novas não precisam ser chamáveis pela API.
REVOKE EXECUTE ON FUNCTION public.fn_df_users_guard_privileged_fields() FROM PUBLIC, anon, authenticated;
