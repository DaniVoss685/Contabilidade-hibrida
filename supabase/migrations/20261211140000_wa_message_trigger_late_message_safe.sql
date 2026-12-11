-- WhatsApp: mensagem entregue com ATRASO pela Evolution passa a ser gravada com o horário REAL
-- (df_wa_messages.created_at = data.messageTimestamp, ver dental-whatsapp-webhook).
--
-- Efeito colateral que esta migration trata: o gatilho copiava NEW.created_at para
-- df_wa_conversations.last_message_at / preview. Com horário real, uma mensagem atrasada (de ontem)
-- que chega DEPOIS de uma mais nova faria a conversa "voltar no tempo" (preview e horário da lista
-- da recepção trocados por uma mensagem antiga).
--
-- Regra nova (só no INSERT; UPDATE de leitura e DELETE ficam exatamente como estavam):
--   * last_message_at nunca anda para trás (GREATEST) — exceto na PRIMEIRA mensagem da conversa
--     (last_message_content ainda nulo), em que vale o horário da própria mensagem: a coluna nasce com
--     DEFAULT now() e uma primeira mensagem atrasada não pode herdar o horário de chegada;
--   * o preview (conteúdo / quem enviou) só troca quando a mensagem nova NÃO é mais antiga que a
--     última da conversa (tolerância de 2 min para relógio do computador da clínica);
--   * unread_count continua somando sempre (mensagem atrasada do paciente continua contando como não lida).
-- Sem atraso (caminho saudável) o comportamento é idêntico ao anterior.
--
-- Aditiva e idempotente (CREATE OR REPLACE). A definição abaixo foi construída a partir da função
-- que está HOJE em produção (conferida com pg_get_functiondef), não da migration original 20260917_26.

CREATE OR REPLACE FUNCTION public.df_wa_message_trigger_func()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
DECLARE
    v_preview TEXT;
    v_last_time TIMESTAMPTZ;
    v_last_from_me BOOLEAN;
    v_last_preview TEXT;
BEGIN
    -- Determinar preview amigável da mensagem
    IF TG_OP IN ('INSERT', 'UPDATE') THEN
        IF NEW.content IS NOT NULL AND trim(NEW.content) <> '' THEN
            v_preview := NEW.content;
        ELSE
            CASE COALESCE(NEW.msg_type, 'text')
                WHEN 'audio' THEN v_preview := '🎵 Áudio';
                WHEN 'image' THEN v_preview := COALESCE(NEW.media_file_name, '📷 Imagem');
                WHEN 'video' THEN v_preview := COALESCE(NEW.media_file_name, '🎥 Vídeo');
                WHEN 'document' THEN v_preview := COALESCE(NEW.media_file_name, '📄 Documento');
                WHEN 'call' THEN v_preview := '📞 Chamada';
                WHEN 'sticker' THEN v_preview := '🏷️ Figurinha';
                WHEN 'contact' THEN v_preview := '👤 Contato';
                ELSE v_preview := 'Mensagem';
            END CASE;
        END IF;
    END IF;

    -- INSERÇÃO DE NOVA MENSAGEM
    IF TG_OP = 'INSERT' THEN
        IF NEW.from_me = false AND NEW.is_read = false AND NEW.is_internal = false THEN
            UPDATE public.df_wa_conversations
            SET unread_count = unread_count + 1,
                last_message_content = CASE
                    WHEN last_message_content IS NULL OR last_message_at IS NULL OR NEW.created_at >= last_message_at - interval '2 minutes'
                    THEN v_preview ELSE last_message_content END,
                last_message_from_me = CASE
                    WHEN last_message_content IS NULL OR last_message_at IS NULL OR NEW.created_at >= last_message_at - interval '2 minutes'
                    THEN false ELSE last_message_from_me END,
                last_message_at = CASE WHEN last_message_content IS NULL THEN NEW.created_at
                    ELSE GREATEST(COALESCE(last_message_at, NEW.created_at), NEW.created_at) END,
                updated_at = now()
            WHERE id = NEW.conversation_id;
        ELSIF NEW.is_internal = false THEN
            UPDATE public.df_wa_conversations
            SET last_message_content = CASE
                    WHEN last_message_content IS NULL OR last_message_at IS NULL OR NEW.created_at >= last_message_at - interval '2 minutes'
                    THEN v_preview ELSE last_message_content END,
                last_message_from_me = CASE
                    WHEN last_message_content IS NULL OR last_message_at IS NULL OR NEW.created_at >= last_message_at - interval '2 minutes'
                    THEN NEW.from_me ELSE last_message_from_me END,
                last_message_at = CASE WHEN last_message_content IS NULL THEN NEW.created_at
                    ELSE GREATEST(COALESCE(last_message_at, NEW.created_at), NEW.created_at) END,
                updated_at = now()
            WHERE id = NEW.conversation_id;
        END IF;
        RETURN NEW;

    -- ATUALIZAÇÃO DE STATUS DE LEITURA
    ELSIF TG_OP = 'UPDATE' THEN
        IF OLD.is_read = false AND NEW.is_read = true AND NEW.from_me = false AND NEW.is_internal = false THEN
            UPDATE public.df_wa_conversations
            SET unread_count = GREATEST(0, unread_count - 1),
                updated_at = now()
            WHERE id = NEW.conversation_id;
        ELSIF OLD.is_read = true AND NEW.is_read = false AND NEW.from_me = false AND NEW.is_internal = false THEN
            UPDATE public.df_wa_conversations
            SET unread_count = unread_count + 1,
                updated_at = now()
            WHERE id = NEW.conversation_id;
        END IF;
        RETURN NEW;

    -- EXCLUSÃO LOCAL DE MENSAGEM COM RECÁLCULO DO PREVIEW
    ELSIF TG_OP = 'DELETE' THEN
        IF OLD.is_read = false AND OLD.from_me = false AND OLD.is_internal = false THEN
            UPDATE public.df_wa_conversations
            SET unread_count = GREATEST(0, unread_count - 1),
                updated_at = now()
            WHERE id = OLD.conversation_id;
        END IF;

        -- Recalcular última mensagem da conversa após DELETE
        SELECT
            created_at,
            from_me,
            CASE
                WHEN content IS NOT NULL AND trim(content) <> '' THEN content
                WHEN msg_type = 'audio' THEN '🎵 Áudio'
                WHEN msg_type = 'image' THEN COALESCE(media_file_name, '📷 Imagem')
                WHEN msg_type = 'video' THEN COALESCE(media_file_name, '🎥 Vídeo')
                WHEN msg_type = 'document' THEN COALESCE(media_file_name, '📄 Documento')
                WHEN msg_type = 'call' THEN '📞 Chamada'
                WHEN msg_type = 'sticker' THEN '🏷️ Figurinha'
                WHEN msg_type = 'contact' THEN '👤 Contato'
                ELSE 'Mensagem'
            END
        INTO v_last_time, v_last_from_me, v_last_preview
        FROM public.df_wa_messages
        WHERE conversation_id = OLD.conversation_id
          AND id <> OLD.id
          AND is_internal = false
        ORDER BY created_at DESC
        LIMIT 1;

        UPDATE public.df_wa_conversations
        SET last_message_at = v_last_time,
            last_message_content = v_last_preview,
            last_message_from_me = v_last_from_me,
            updated_at = now()
        WHERE id = OLD.conversation_id;

        RETURN OLD;
    END IF;

    RETURN NULL;
END;
$function$;
