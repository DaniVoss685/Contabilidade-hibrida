import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

// Cliente admin com service_role para operações de background
const adminSupabase = createClient(supabaseUrl, supabaseServiceKey);

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-scheduler-secret",
};

import {
  ELIGIBLE_STATUSES,
  DEFAULT_REMINDER_TEMPLATE,
  normalizeBrazilianNumber,
  formatDateBr,
  renderTemplate,
  professionalLabel,
  appointmentInstantMs,
  isReminderDue,
  shouldSuppress24hByCadence,
  remindersToCheck as pickRemindersToCheck,
  appointmentAllowsAutoReminder,
} from "../_shared/reminderRules.ts";
import { runFollowups } from "../_shared/followupRunner.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  const logs: any[] = [];
  const executionTime = new Date().toISOString();

  try {
    const body = req.method === "POST" ? await req.json().catch(() => ({})) : {};
    const forceAppointmentId = body.forceAppointmentId || null;
    const forceReminderType = body.forceReminderType || null; // 'reminder_24h' | 'reminder_2h'
    const dryRun = Boolean(body.dryRun);
    const bypassIdempotency = Boolean(body.bypassIdempotency);

    console.log(`[dental-whatsapp-reminders] Execução em ${executionTime}. forceAppt=${forceAppointmentId}, forceType=${forceReminderType}, dryRun=${dryRun}, bypassIdempotency=${bypassIdempotency}`);

    // 1. Obter configurações ativas de todas as clínicas
    const { data: reminderSettings, error: setErr } = await adminSupabase
      .from("df_wa_reminder_settings")
      .select("*")
      .eq("enabled", true);

    if (setErr) {
      throw new Error(`Erro ao consultar df_wa_reminder_settings: ${setErr.message}`);
    }

    // Sem clínica com lembretes 24h/2h ligados: segue adiante (o acompanhamento pós-procedimento é independente).
    let totalSent = 0;
    let totalSkipped = 0;
    let totalErrors = 0;

    for (const settings of reminderSettings || []) {
      const tenantId = (settings.tenant_id || "").replace(/^org_/, "").trim();
      if (!tenantId) continue;

      const reminder24hEnabled = Boolean(settings.reminder_24h_enabled);
      const reminder2hEnabled = Boolean(settings.reminder_2h_enabled);

      if (!reminder24hEnabled && !reminder2hEnabled && !forceAppointmentId) {
        continue;
      }

      // 2. Verificar instância do WhatsApp da clínica
      const { data: instanceRow, error: instErr } = await adminSupabase
        .from("df_wa_instances")
        .select("id, api_url, instance_name, status, phone_number")
        .eq("tenant_id", tenantId)
        .eq("status", "connected")
        .maybeSingle();

      if (instErr || !instanceRow) {
        logs.push({
          tenant_id: tenantId,
          result: "INSTANCE_OFFLINE",
          reason: "Instância de WhatsApp não conectada para esta clínica",
        });
        continue;
      }

      // Carregar segredos da instância
      const { data: secretRow } = await adminSupabase
        .from("df_wa_instance_secrets")
        .select("api_key")
        .eq("instance_id", instanceRow.id)
        .maybeSingle();

      if (!secretRow?.api_key) {
        logs.push({
          tenant_id: tenantId,
          result: "INSTANCE_OFFLINE",
          reason: "Chave de API do WhatsApp ausente no cofre",
        });
        continue;
      }

      const evoBaseUrl = instanceRow.api_url.replace(/\/$/, "");
      const evoApiKey = secretRow.api_key;
      const instanceName = instanceRow.instance_name;

      // Obter nome da clínica para interpolação
      const { data: tenantData } = await adminSupabase
        .from("df_tenants")
        .select("name")
        .eq("id", tenantId)
        .maybeSingle();

      const clinicName = tenantData?.name || "Clínica";

      // 3. Buscar consultas elegíveis da clínica
      // Regra 21: Consultas ativas elegíveis (PENDENTE, CONFIRMADA, AGENDADA, AGUARDANDO)
      // Excluir expressamente: CANCELADA, FALTOU, FINALIZADA
      let apptQuery = adminSupabase
        .from("df_appointments")
        .select("*")
        .eq("tenant_id", tenantId);

      if (forceAppointmentId) {
        apptQuery = apptQuery.eq("id", forceAppointmentId);
      } else {
        // Regra 21: Consultas ativas elegíveis (PENDENTE, CONFIRMADA, AGENDADA, AGUARDANDO)
        // Excluir expressamente: CANCELADA, FALTOU, FINALIZADA
        apptQuery = apptQuery.in("status", ["PENDENTE", "CONFIRMADA", "AGENDADA", "AGUARDANDO"]);

        // Consultas de hoje e dos próximos 3 dias em UTC-3 (America/Sao_Paulo)
        const nowBr = new Date(Date.now() - 3 * 3600 * 1000);
        const todayStr = nowBr.toISOString().split("T")[0];
        const nextDays = new Date(Date.now() - 3 * 3600 * 1000 + 3 * 24 * 3600 * 1000);
        const nextDaysStr = nextDays.toISOString().split("T")[0];

        apptQuery = apptQuery.gte("date", todayStr).lte("date", nextDaysStr);
      }

      const { data: appointments, error: apptErr } = await apptQuery;

      if (apptErr) {
        console.error(`[dental-whatsapp-reminders] Erro ao buscar consultas do tenant ${tenantId}:`, apptErr);
        continue;
      }

      if (!appointments || appointments.length === 0) {
        continue;
      }

      const now = Date.now();

      for (const appt of appointments) {
        if (!appt.date || !appt.start_time) continue;

        // Horário da consulta no timezone local America/Sao_Paulo (-03:00)
        const apptTime = appointmentInstantMs(appt.date, appt.start_time);

        if (isNaN(apptTime)) {
          console.warn(`[dental-whatsapp-reminders] Data/hora inválida para consulta ${appt.id}: ${appt.date} ${appt.start_time}`);
          continue;
        }

        // Quem desmarcou "enviar lembrete" nesta consulta nunca recebe lembrete automático.
        if (!appointmentAllowsAutoReminder(appt, Boolean(forceAppointmentId))) {
          logs.push({
            tenant_id: tenantId,
            appointment_id: appt.id,
            result: "OPTED_OUT",
            reason: "A consulta foi salva sem lembrete por WhatsApp",
          });
          continue;
        }

        // Determinar quais lembretes avaliar
        const remindersToCheck = pickRemindersToCheck(
          { reminder_24h_enabled: reminder24hEnabled, reminder_2h_enabled: reminder2hEnabled },
          forceReminderType
        );

        for (const remType of remindersToCheck) {
          // Alvo: 24h ou 2h antes da consulta (regras em _shared/reminderRules.ts, cobertas por teste)
          const targetTime = apptTime - (remType === "reminder_24h" ? 24 : 2) * 60 * 60 * 1000;
          const isEligible = isReminderDue(remType, apptTime, now, Boolean(forceAppointmentId));

          if (!isEligible) {
            continue;
          }

          // 4. REVALIDAÇÃO DE STATUS DA CONSULTA: Nunca disparar para consultas canceladas/finalizadas
          const { data: freshAppt } = await adminSupabase
            .from("df_appointments")
            .select("id, status, date, start_time")
            .eq("id", appt.id)
            .eq("tenant_id", tenantId)
            .maybeSingle();

          if (!freshAppt || !ELIGIBLE_STATUSES.includes(freshAppt.status)) {
            logs.push({
              tenant_id: tenantId,
              appointment_id: appt.id,
              reminder_type: remType,
              scheduled_for: appt.date,
              result: "INELIGIBLE_STATUS",
              reason: `Consulta em status não elegível para disparo: ${freshAppt?.status || 'removida'}`,
            });
            continue;
          }

          // 5. VERIFICAÇÃO DE IDEMPOTÊNCIA: Checar se já existe log ('sent' ou 'skipped') para esta data/ocorrência
          const { data: existingLog } = await adminSupabase
            .from("df_wa_reminders_log")
            .select("id, status, skip_reason, sent_at, created_at")
            .eq("tenant_id", tenantId)
            .eq("appointment_id", appt.id)
            .eq("reminder_type", remType)
            .eq("scheduled_for", appt.date)
            .in("status", ["sent", "skipped"])
            .maybeSingle();

          if (existingLog && !bypassIdempotency) {
            logs.push({
              tenant_id: tenantId,
              appointment_id: appt.id,
              reminder_type: remType,
              scheduled_for: appt.date,
              result: existingLog.status === "sent" ? "DUPLICATE" : "ALREADY_SKIPPED",
              reason: existingLog.status === "sent"
                ? "Lembrete já enviado anteriormente para esta data de agendamento"
                : `Lembrete já suprimido anteriormente (${existingLog.skip_reason || 'skipped'})`,
              sent_at: existingLog.sent_at || existingLog.created_at,
            });
            totalSkipped++;
            continue;
          }

          // 6. CADÊNCIA INTELIGENTE (48 HORAS) - ESPECÍFICA PARA reminder_24h
          // Se houver confirmação ou reagendamento enviado com sucesso e o intervalo até o início da consulta for < 48h,
          // suprime o reminder_24h para evitar mensagens redundantes próximas ao paciente.
          if (remType === "reminder_24h") {
            let lastCommSentAt: string | null = null;
            let lastCommMsgId: string | null = null;
            let lastCommType: string | null = null;

            // Fonte canônica 1: df_wa_reminders_log com status = 'sent'
            const { data: commLog } = await adminSupabase
              .from("df_wa_reminders_log")
              .select("id, evolution_msg_id, reminder_type, sent_at, created_at")
              .eq("tenant_id", tenantId)
              .eq("appointment_id", appt.id)
              .in("reminder_type", ["confirmation", "reschedule"])
              .eq("status", "sent")
              .order("created_at", { ascending: false })
              .limit(1)
              .maybeSingle();

            if (commLog) {
              lastCommSentAt = commLog.sent_at || commLog.created_at;
              lastCommMsgId = commLog.evolution_msg_id || commLog.id;
              lastCommType = commLog.reminder_type;
            }

            // Fonte canônica 2: df_wa_messages com origin transacional aceita pela Evolution
            const { data: commMsg } = await adminSupabase
              .from("df_wa_messages")
              .select("id, evolution_msg_id, origin, created_at, delivery_status")
              .eq("tenant_id", tenantId)
              .eq("appointment_id", appt.id)
              .in("origin", ["appointment_confirmation", "appointment_reschedule"])
              .eq("from_me", true)
              .not("evolution_msg_id", "is", null)
              .order("created_at", { ascending: false })
              .limit(1)
              .maybeSingle();

            if (commMsg && (commMsg.evolution_msg_id || (commMsg.delivery_status && commMsg.delivery_status >= 1))) {
              const msgTime = new Date(commMsg.created_at).getTime();
              const logTime = lastCommSentAt ? new Date(lastCommSentAt).getTime() : 0;
              if (msgTime >= logTime) {
                lastCommSentAt = commMsg.created_at;
                lastCommMsgId = commMsg.evolution_msg_id || commMsg.id;
                lastCommType = commMsg.origin === "appointment_reschedule" ? "reschedule" : "confirmation";
              }
            }

            // Validar intervalo de 48 horas se houve comunicação bem-sucedida
            if (lastCommSentAt) {
              const cadence = shouldSuppress24hByCadence(apptTime, new Date(lastCommSentAt).getTime());

              if (cadence.suppress) {
                const diffHours = String(cadence.diffHours);
                console.log(
                  `[dental-whatsapp-reminders] Cadência inteligente ativada: suprimindo reminder_24h para consulta ${appt.id}. Intervalo entre ${lastCommType} e consulta: ${diffHours}h (< 48h)`
                );

                // Resolver contact_id para auditoria completa
                let logContactId: string | null = null;
                if (appt.patient_id) {
                  const { data: ctcRow } = await adminSupabase
                    .from("df_wa_contacts")
                    .select("id")
                    .eq("tenant_id", tenantId)
                    .eq("patient_id", appt.patient_id)
                    .maybeSingle();
                  logContactId = ctcRow?.id || null;
                }

                if (!dryRun) {
                  const skipLogId = `rem_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
                  await adminSupabase.from("df_wa_reminders_log").upsert({
                    id: skipLogId,
                    tenant_id: tenantId,
                    appointment_id: appt.id,
                    contact_id: logContactId,
                    reminder_type: "reminder_24h",
                    scheduled_for: appt.date,
                    status: "skipped",
                    skip_reason: "recent_transactional_message",
                    reference_message_id: lastCommMsgId,
                    reference_sent_at: lastCommSentAt,
                    error_message: `Lembrete de 24h suprimido por cadência inteligente: ${lastCommType} recente enviado a ${diffHours}h da consulta (< 48h)`,
                    sent_at: new Date().toISOString(),
                    created_at: new Date().toISOString(),
                  }, {
                    onConflict: "tenant_id,appointment_id,reminder_type,scheduled_for",
                  });
                }

                logs.push({
                  tenant_id: tenantId,
                  appointment_id: appt.id,
                  reminder_type: remType,
                  scheduled_for: appt.date,
                  result: "SKIPPED",
                  skip_reason: "recent_transactional_message",
                  reference_message_id: lastCommMsgId,
                  reference_sent_at: lastCommSentAt,
                  diff_hours: Number(diffHours),
                  reason: `Comunicação recente (${lastCommType}) enviada a ${diffHours}h da consulta (< 48h)`,
                });
                totalSkipped++;
                continue;
              }
            }
          }

          // 5. REGRA 27: RESOLUÇÃO DE TELEFONE ATUAL FRESCO
          // Resolver paciente -> df_wa_contact vinculado -> número atual
          let currentPhone = "";
          let contactId: string | null = null;
          let patientName = appt.patient_name || "Paciente";

          if (appt.patient_id) {
            // Buscar paciente fresco
            const { data: patientRow } = await adminSupabase
              .from("df_patients")
              .select("id, name, phone")
              .eq("id", appt.patient_id)
              .maybeSingle();

            if (patientRow) {
              patientName = patientRow.name || patientName;
              currentPhone = patientRow.phone || "";
            }

            // Buscar contato vinculado ao paciente
            const { data: contactRow } = await adminSupabase
              .from("df_wa_contacts")
              .select("id, name, whatsapp_number")
              .eq("tenant_id", tenantId)
              .eq("patient_id", appt.patient_id)
              .maybeSingle();

            if (contactRow) {
              contactId = contactRow.id;
              if (contactRow.whatsapp_number) {
                currentPhone = contactRow.whatsapp_number;
              }
            }
          }

          // Fallback para o telefone da consulta se ainda não obteve
          if (!currentPhone) {
            currentPhone = appt.patient_phone || "";
          }

          const cleanPhone = normalizeBrazilianNumber(currentPhone);
          if (!cleanPhone || cleanPhone.length < 10) {
            logs.push({
              tenant_id: tenantId,
              appointment_id: appt.id,
              reminder_type: remType,
              result: "PHONE_INVALID",
              reason: `Telefone inválido ou ausente: ${currentPhone}`,
            });
            totalErrors++;
            continue;
          }

          // Se contato ainda não foi resolvido, busca ou cria em df_wa_contacts
          if (!contactId) {
            const { data: existingCtc } = await adminSupabase
              .from("df_wa_contacts")
              .select("id")
              .eq("tenant_id", tenantId)
              .eq("whatsapp_number", cleanPhone)
              .maybeSingle();

            if (existingCtc) {
              contactId = existingCtc.id;
            } else {
              const newContactId = `ctc_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
              const { data: createdCtc } = await adminSupabase
                .from("df_wa_contacts")
                .insert({
                  id: newContactId,
                  tenant_id: tenantId,
                  patient_id: appt.patient_id || null,
                  name: patientName,
                  whatsapp_number: cleanPhone,
                  created_at: new Date().toISOString(),
                  updated_at: new Date().toISOString(),
                })
                .select("id")
                .single();
              contactId = createdCtc?.id || newContactId;
            }
          }

          // 6. Montar o texto do lembrete usando template configurado
          const templateToUse = settings.reminder_template || DEFAULT_REMINDER_TEMPLATE;

          const renderedMessage = renderTemplate(
            templateToUse,
            {
              paciente: patientName,
              appointmentDate: appt.date,
              data: formatDateBr(appt.date),
              hora: appt.start_time,
              profissional: professionalLabel(appt.dentist_name || appt.professional_name),
              procedimento: appt.procedure_name || "Consulta",
              clinica: clinicName,
            },
            "America/Sao_Paulo",
            new Date()
          );

          if (dryRun) {
            logs.push({
              tenant_id: tenantId,
              appointment_id: appt.id,
              patient_name: patientName,
              reminder_type: remType,
              scheduled_for: appt.date,
              target_time: new Date(targetTime).toISOString(),
              rendered_message: renderedMessage,
              result: "DRY_RUN",
            });
            totalSent++;
            continue;
          }

          // 7. Envio real via Evolution API
          const sendUrl = `${evoBaseUrl}/message/sendText/${encodeURIComponent(instanceName)}`;
          const payload = {
            number: cleanPhone,
            text: renderedMessage,
            delay: 1000,
            linkPreview: false,
          };

          try {
            const evoRes = await fetch(sendUrl, {
              method: "POST",
              headers: {
                apikey: evoApiKey,
                "Content-Type": "application/json",
              },
              body: JSON.stringify(payload),
            });

            const evoBody = await evoRes.text();

            if (!evoRes.ok) {
              throw new Error(`HTTP ${evoRes.status}: ${evoBody.slice(0, 200)}`);
            }

            let msgId = `evo_${Date.now()}`;
            try {
              const evoData = JSON.parse(evoBody);
              msgId = evoData?.key?.id || evoData?.messageId || msgId;
            } catch (_e) {}

            // 8. Gravar log em df_wa_reminders_log (status: 'sent')
            const reminderLogId = `rem_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
            await adminSupabase.from("df_wa_reminders_log").upsert({
              id: reminderLogId,
              tenant_id: tenantId,
              appointment_id: appt.id,
              contact_id: contactId,
              reminder_type: remType,
              scheduled_for: appt.date,
              status: "sent",
              evolution_msg_id: msgId,
              sent_at: new Date().toISOString(),
              created_at: new Date().toISOString(),
            }, {
              onConflict: "tenant_id,appointment_id,reminder_type,scheduled_for",
            });

            // 9. REGRA 30: MENSAGEM TRANSACIONAL COM ORIGEM DEDICADA E SEM CRIAR ATENDIMENTO
            let activeConvId: string | null = null;
            if (contactId) {
              const { data: actConv } = await adminSupabase
                .from("df_wa_conversations")
                .select("id")
                .eq("tenant_id", tenantId)
                .eq("contact_id", contactId)
                .not("status", "in", '("finalizado","arquivado")')
                .maybeSingle();
              activeConvId = actConv?.id || null;
            }

            const dedicatedOrigin = remType === "reminder_24h" ? "appointment_reminder_24h" : "appointment_reminder_2h";
            const dbMsgId = `msg_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
            await adminSupabase.from("df_wa_messages").upsert({
              id: dbMsgId,
              tenant_id: tenantId,
              conversation_id: activeConvId, // NUNCA abre atendimento artificial (null se não houver atendimento ativo)
              contact_id: contactId,
              appointment_id: appt.id,
              evolution_msg_id: msgId,
              from_me: true,
              content: renderedMessage,
              msg_type: "text",
              is_read: true,
              origin: dedicatedOrigin,
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            }, {
              onConflict: "tenant_id,evolution_msg_id",
            });

            logs.push({
              tenant_id: tenantId,
              appointment_id: appt.id,
              patient_name: patientName,
              reminder_type: remType,
              phone: cleanPhone,
              evolution_msg_id: msgId,
              scheduled_for: appt.date,
              result: "SENT",
              sent_at: new Date().toISOString(),
            });

            totalSent++;
          } catch (err: any) {
            console.error(`[dental-whatsapp-reminders] Falha ao enviar lembrete para consulta ${appt.id}:`, err);

            // REGRA 28: Gravar falha sem marcar como 'sent' para permitir retry controlado
            const reminderLogId = `rem_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
            await adminSupabase.from("df_wa_reminders_log").upsert({
              id: reminderLogId,
              tenant_id: tenantId,
              appointment_id: appt.id,
              contact_id: contactId,
              reminder_type: remType,
              scheduled_for: appt.date,
              status: "failed",
              error_message: err.message || "Erro no envio Evolution",
              created_at: new Date().toISOString(),
            }, {
              onConflict: "tenant_id,appointment_id,reminder_type,scheduled_for",
            });

            logs.push({
              tenant_id: tenantId,
              appointment_id: appt.id,
              reminder_type: remType,
              result: "FAILED",
              error: err.message,
            });

            totalErrors++;
          }

          // Delay de segurança entre disparos (1.2s)
          await new Promise((res) => setTimeout(res, 1200));
        }
      }
    }

    // Acompanhamento pós-procedimento (desligado por padrão; ver runFollowups)
    let followup = { sent: 0, skipped: 0, errors: 0 };
    try {
      // Envio manual de UMA consulta (forceAppointmentId) nunca dispara acompanhamento.
      if (!forceAppointmentId) followup = await runFollowups(adminSupabase, { dryRun, nowMs: Date.now(), logs });
    } catch (fErr: any) {
      console.error("[dental-whatsapp-reminders] Falha no acompanhamento (lembretes não são afetados):", fErr);
    }

    console.log(`[dental-whatsapp-reminders] Concluído: ${totalSent} enviados, ${totalSkipped} duplicados, ${totalErrors} erros. Acompanhamento: ${followup.sent} enviados, ${followup.skipped} já feitos, ${followup.errors} erros.`);

    return new Response(
      JSON.stringify({
        success: true,
        executionTime,
        sentCount: totalSent,
        skippedCount: totalSkipped,
        errorCount: totalErrors,
        followup,
        logs,
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err: any) {
    console.error("[dental-whatsapp-reminders] Erro fatal:", err);
    return new Response(
      JSON.stringify({ success: false, error: err.message, logs }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
