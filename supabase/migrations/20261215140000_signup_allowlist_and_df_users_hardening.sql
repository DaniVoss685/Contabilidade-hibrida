-- 20261215140000 — Cadastro de clínica só para e-mails autorizados + blindagem de df_users
--
-- Problemas encontrados (auditoria 2026-12-15):
--  1. Qualquer pessoa criava conta e ganhava uma clínica nova: o gatilho compartilhado
--     check_registration_whitelist liberava qualquer cadastro com metadado app='dental_finance'
--     (o metadado vem do próprio navegador) e a RPC reconcile_or_provision_dental_user criava
--     clínica para qualquer usuário autenticado (inclusive logins de outros sistemas do projeto).
--  2. A policy de INSERT de df_users aceitava "auth_user_id = auth.uid()" para QUALQUER clinic_id,
--     role e is_primary: qualquer login podia se inserir como dono de outra clínica ou como
--     administrador da plataforma (is_primary) e ver todas as clínicas.
--  3. Dono de clínica podia promover alguém (ou a si mesmo) a is_primary/SUPER_ADMIN.
--  4. Usuário desativado podia chamar a RPC e se reativar sozinho.
--
-- Esta migration é ADITIVA e idempotente. Não apaga dado nenhum.
-- Só altera, no gatilho COMPARTILHADO check_registration_whitelist, o bloco do Dental/Clinic Finance
-- (os blocos Noble Finance, Ponto CTJ e a lista allowed_emails ficam idênticos ao vivo em 2026-12-15).

-- ---------------------------------------------------------------------------
-- 1. Lista própria de e-mails autorizados a criar clínica
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.df_signup_allowlist (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  note text,
  created_by text,
  created_by_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  used_at timestamptz,
  used_tenant_id text,
  revoked_at timestamptz,
  revoked_by text,
  CONSTRAINT df_signup_allowlist_email_lower CHECK (email = lower(btrim(email)) AND email <> '')
);

-- Um único convite ATIVO (não revogado) por e-mail.
CREATE UNIQUE INDEX IF NOT EXISTS uq_df_signup_allowlist_active_email
  ON public.df_signup_allowlist (email)
  WHERE revoked_at IS NULL;

ALTER TABLE public.df_signup_allowlist ENABLE ROW LEVEL SECURITY;
-- Sem policies: ninguém lê/grava direto pela API. Tudo passa pelas RPCs abaixo.
REVOKE ALL ON public.df_signup_allowlist FROM anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Quem é administrador da plataforma (mesma regra da Central de Consultoria)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_df_is_platform_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.df_users
    WHERE auth_user_id = auth.uid()
      AND is_active = true
      AND (is_primary = true OR role IN ('SUPER_ADMIN', 'PLATFORM_ADMIN'))
  );
$$;
REVOKE ALL ON FUNCTION public.fn_df_is_platform_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_df_is_platform_admin() TO authenticated;

-- ---------------------------------------------------------------------------
-- 3. RPCs de gestão da lista (só administrador da plataforma)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.df_signup_allowlist_list()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  IF NOT public.fn_df_is_platform_admin() THEN
    RAISE EXCEPTION 'Acesso negado: apenas o escritório pode ver os cadastros autorizados.' USING ERRCODE = '42501';
  END IF;

  RETURN COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'id', a.id,
      'email', a.email,
      'note', a.note,
      'created_at', a.created_at,
      'created_by_name', a.created_by_name,
      'used_at', a.used_at,
      'used_tenant_id', a.used_tenant_id,
      'used_tenant_name', t.name,
      'revoked_at', a.revoked_at
    ) ORDER BY a.created_at DESC)
    FROM public.df_signup_allowlist a
    LEFT JOIN public.df_tenants t ON t.id = a.used_tenant_id
  ), '[]'::jsonb);
END;
$$;

CREATE OR REPLACE FUNCTION public.df_signup_allowlist_add(p_email text, p_note text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_email text := lower(btrim(COALESCE(p_email, '')));
  v_admin record;
  v_id uuid;
BEGIN
  IF NOT public.fn_df_is_platform_admin() THEN
    RAISE EXCEPTION 'Acesso negado: apenas o escritório pode autorizar cadastros.' USING ERRCODE = '42501';
  END IF;

  IF v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_EMAIL', 'error', 'Informe um e-mail válido.');
  END IF;

  IF EXISTS (SELECT 1 FROM public.df_users WHERE lower(email) = v_email) THEN
    RETURN jsonb_build_object('success', false, 'code', 'ALREADY_HAS_ACCESS',
      'error', 'Este e-mail já tem acesso ao sistema.');
  END IF;

  IF EXISTS (SELECT 1 FROM public.df_signup_allowlist WHERE email = v_email AND revoked_at IS NULL) THEN
    RETURN jsonb_build_object('success', false, 'code', 'ALREADY_AUTHORIZED',
      'error', 'Este e-mail já está autorizado.');
  END IF;

  SELECT id, name INTO v_admin FROM public.df_users WHERE auth_user_id = auth.uid() LIMIT 1;

  INSERT INTO public.df_signup_allowlist (email, note, created_by, created_by_name)
  VALUES (v_email, NULLIF(btrim(COALESCE(p_note, '')), ''), v_admin.id, v_admin.name)
  RETURNING id INTO v_id;

  RETURN jsonb_build_object('success', true, 'id', v_id, 'email', v_email);
END;
$$;

CREATE OR REPLACE FUNCTION public.df_signup_allowlist_revoke(p_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_admin_id text;
  v_row record;
BEGIN
  IF NOT public.fn_df_is_platform_admin() THEN
    RAISE EXCEPTION 'Acesso negado: apenas o escritório pode revogar autorizações.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_row FROM public.df_signup_allowlist WHERE id = p_id;
  IF v_row.id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'NOT_FOUND', 'error', 'Autorização não encontrada.');
  END IF;
  IF v_row.revoked_at IS NOT NULL THEN
    RETURN jsonb_build_object('success', true, 'already_revoked', true);
  END IF;
  IF v_row.used_at IS NOT NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'ALREADY_USED',
      'error', 'Este e-mail já criou a clínica. Para tirar o acesso, desative o usuário na clínica.');
  END IF;

  SELECT id INTO v_admin_id FROM public.df_users WHERE auth_user_id = auth.uid() LIMIT 1;
  UPDATE public.df_signup_allowlist SET revoked_at = now(), revoked_by = v_admin_id WHERE id = p_id;
  RETURN jsonb_build_object('success', true);
END;
$$;

REVOKE ALL ON FUNCTION public.df_signup_allowlist_list() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.df_signup_allowlist_add(text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.df_signup_allowlist_revoke(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.df_signup_allowlist_list() TO authenticated;
GRANT EXECUTE ON FUNCTION public.df_signup_allowlist_add(text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.df_signup_allowlist_revoke(uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- 4. Provisionamento: clínica nova SÓ com autorização; não reativa usuário desativado
--    (parte da definição VIVA de 2026-12-15, com p_is_test)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.reconcile_or_provision_dental_user(
  p_clinic_name text DEFAULT NULL::text,
  p_trade_name text DEFAULT NULL::text,
  p_is_test boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
    v_caller_auth_id uuid;
    v_caller_email text;
    v_existing_user record;
    v_allow record;
    v_new_tenant_id text;
    v_new_user_id text;
    v_clinic_name text;
    v_trade_name text;
    v_is_test boolean;
BEGIN
    v_caller_auth_id := auth.uid();
    IF v_caller_auth_id IS NULL THEN
        RAISE EXCEPTION 'Não autenticado no Supabase Auth.';
    END IF;

    SELECT email INTO v_caller_email FROM auth.users WHERE id = v_caller_auth_id;
    IF v_caller_email IS NULL THEN
        RAISE EXCEPTION 'Usuário não encontrado na autoridade de autenticação.';
    END IF;
    v_caller_email := lower(trim(v_caller_email));

    v_is_test := p_is_test IS TRUE
        OR v_caller_email LIKE '%@teste.com'
        OR v_caller_email LIKE 'dentista_%@clinica.com.br'
        OR v_caller_email LIKE 'novo_consultorio_%@odonto.com.br'
        OR v_caller_email LIKE 'clean_r%'
        OR v_caller_email LIKE 'dr_persist_%';

    SELECT u.id, u.clinic_id, u.name, u.role, u.auth_user_id, u.is_active,
           t.name AS clinic_name, t.trade_name
    INTO v_existing_user
    FROM public.df_users u
    LEFT JOIN public.df_tenants t ON t.id = u.clinic_id
    WHERE lower(u.email) = v_caller_email
    LIMIT 1;

    IF v_existing_user.id IS NOT NULL THEN
        -- Membro já cadastrado (convidado pela clínica ou conta cujo login foi recriado).
        IF v_existing_user.is_active IS NOT TRUE THEN
            RETURN jsonb_build_object('success', false, 'code', 'ACCOUNT_INACTIVE',
                'error', 'Seu acesso está desativado. Fale com o responsável pela clínica.');
        END IF;

        -- Nunca "rouba" um perfil já ligado a OUTRO login que ainda existe.
        IF v_existing_user.auth_user_id IS NOT NULL
           AND v_existing_user.auth_user_id <> v_caller_auth_id
           AND EXISTS (SELECT 1 FROM auth.users WHERE id = v_existing_user.auth_user_id) THEN
            RETURN jsonb_build_object('success', false, 'code', 'PROFILE_LINKED_ELSEWHERE',
                'error', 'Este perfil já está vinculado a outro login. Fale com o suporte.');
        END IF;

        UPDATE public.df_users SET auth_user_id = v_caller_auth_id WHERE id = v_existing_user.id;

        RETURN jsonb_build_object(
            'success', true,
            'is_reconciled', true,
            'tenant_id', v_existing_user.clinic_id,
            'user_id', v_existing_user.id,
            'role', v_existing_user.role,
            'clinic_name', COALESCE(v_existing_user.clinic_name, 'Minha Clínica'),
            'trade_name', v_existing_user.trade_name
        );
    END IF;

    -- Clínica NOVA: só para e-mail autorizado pelo escritório, uma única vez.
    SELECT * INTO v_allow
    FROM public.df_signup_allowlist
    WHERE email = v_caller_email AND revoked_at IS NULL AND used_at IS NULL
    LIMIT 1
    FOR UPDATE;

    IF v_allow.id IS NULL THEN
        RETURN jsonb_build_object('success', false, 'code', 'SIGNUP_NOT_AUTHORIZED',
            'error', 'Este e-mail não está autorizado a criar uma clínica. Fale com o escritório ContaJu.');
    END IF;

    v_new_tenant_id := 'clinic_' || extract(epoch from now())::bigint || '_' || lower(substr(md5(random()::text), 1, 4));
    v_new_user_id := 'usr_' || extract(epoch from now())::bigint || '_' || lower(substr(md5(random()::text), 1, 4));
    v_clinic_name := COALESCE(NULLIF(trim(p_clinic_name), ''), 'Minha Clínica');
    v_trade_name := COALESCE(NULLIF(trim(p_trade_name), ''), v_clinic_name);

    INSERT INTO public.df_tenants (id, name, trade_name, email, is_active, is_demo, is_test, created_at)
    VALUES (v_new_tenant_id, v_clinic_name, v_trade_name, v_caller_email, true, false, v_is_test, NOW());

    INSERT INTO public.df_users (id, clinic_id, email, name, role, auth_user_id, is_active, is_primary, created_at)
    VALUES (v_new_user_id, v_new_tenant_id, v_caller_email, split_part(v_caller_email, '@', 1),
            'OWNER', v_caller_auth_id, true, false, NOW());

    UPDATE public.df_signup_allowlist
    SET used_at = now(), used_tenant_id = v_new_tenant_id
    WHERE id = v_allow.id;

    RETURN jsonb_build_object(
        'success', true,
        'is_reconciled', false,
        'tenant_id', v_new_tenant_id,
        'user_id', v_new_user_id,
        'role', 'OWNER',
        'clinic_name', v_clinic_name,
        'trade_name', v_trade_name
    );
END;
$function$;

REVOKE ALL ON FUNCTION public.reconcile_or_provision_dental_user(text, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reconcile_or_provision_dental_user(text, text, boolean) TO authenticated;

-- ---------------------------------------------------------------------------
-- 5. Gatilho COMPARTILHADO de cadastro no Auth: só o bloco do Dental/Clinic Finance muda.
--    Antes: metadado app='dental_finance' (enviado pelo navegador) liberava qualquer e-mail.
--    Agora: só e-mail que já é membro (df_users) ou autorizado na df_signup_allowlist.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.check_registration_whitelist()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
    -- Permitir e-mails do domínio @noblefinance.com do Noble Finance automaticamente
    IF NEW.email LIKE '%@noblefinance.com' THEN
        RETURN NEW;
    END IF;

    -- Permitir cadastro do Ponto CTJ
    IF (
        COALESCE(NEW.raw_user_meta_data->>'app', '') IN ('ponto_ctj', 'ponto', 'ponto_cartao')
        OR COALESCE(NEW.raw_app_meta_data->>'app', '') IN ('ponto_ctj', 'ponto', 'ponto_cartao')
    ) THEN
        NEW.email_confirmed_at := COALESCE(NEW.email_confirmed_at, NOW());
        NEW.confirmed_at := COALESCE(NEW.confirmed_at, NOW());
        RETURN NEW;
    END IF;

    -- Dental/Clinic Finance: membro já cadastrado pela clínica OU e-mail autorizado pelo escritório
    IF EXISTS (SELECT 1 FROM public.df_users WHERE lower(email) = lower(NEW.email))
       OR EXISTS (
            SELECT 1 FROM public.df_signup_allowlist
            WHERE email = lower(btrim(NEW.email)) AND revoked_at IS NULL AND used_at IS NULL
       ) THEN
        RETURN NEW;
    END IF;

    -- Verificar whitelist para demais aplicações compartilhadas
    IF NOT EXISTS (SELECT 1 FROM public.allowed_emails WHERE lower(email) = lower(NEW.email)) THEN
        RAISE EXCEPTION 'O email % não está autorizado para cadastro.', NEW.email;
    END IF;

    RETURN NEW;
END;
$function$;

-- ---------------------------------------------------------------------------
-- 6. df_users: fim da auto-inserção em qualquer clínica
--    Perfil novo só nasce por: RPC acima (SECURITY DEFINER), Edge Function da equipe
--    (service_role) ou dono/admin da própria clínica.
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS df_users_insert_policy ON public.df_users;
CREATE POLICY df_users_insert_policy ON public.df_users
  FOR INSERT
  WITH CHECK (
    is_dental_tenant_member(clinic_id) AND EXISTS (
      SELECT 1 FROM public.df_users u
      WHERE u.auth_user_id = auth.uid()
        AND u.is_active = true
        AND (u.clinic_id = df_users.clinic_id OR u.is_primary = true OR u.role IN ('SUPER_ADMIN', 'PLATFORM_ADMIN'))
        AND u.role IN ('OWNER', 'ADMIN', 'SUPER_ADMIN', 'PLATFORM_ADMIN')
    )
  );

-- Campos de poder (is_primary, SUPER_ADMIN/PLATFORM_ADMIN, troca de clínica) só por
-- administrador da plataforma. service_role/execução interna (auth.uid() nulo) segue livre.
CREATE OR REPLACE FUNCTION public.fn_df_users_guard_privileged_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  IF public.fn_df_is_platform_admin() THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.is_primary IS TRUE OR NEW.role IN ('SUPER_ADMIN', 'PLATFORM_ADMIN') THEN
      RAISE EXCEPTION 'Apenas o escritório pode criar administradores da plataforma.' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  IF (NEW.is_primary IS TRUE AND OLD.is_primary IS NOT TRUE)
     OR (NEW.role IN ('SUPER_ADMIN', 'PLATFORM_ADMIN') AND NEW.role IS DISTINCT FROM OLD.role)
     OR (NEW.clinic_id IS DISTINCT FROM OLD.clinic_id) THEN
    RAISE EXCEPTION 'Apenas o escritório pode promover administradores ou mover usuários entre clínicas.' USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_df_users_guard_privileged_fields ON public.df_users;
CREATE TRIGGER trg_df_users_guard_privileged_fields
  BEFORE INSERT OR UPDATE ON public.df_users
  FOR EACH ROW EXECUTE FUNCTION public.fn_df_users_guard_privileged_fields();
