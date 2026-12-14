/**
 * Motor de envio do ACOMPANHAMENTO pós-procedimento (dental-whatsapp-reminders).
 * Fica em _shared para ser testado com um banco de mentira em memória (tests/functional/followupRunner.test.ts):
 * o que o teste exercita é exatamente o que roda em produção. `adminSupabase` é o cliente service_role.
 */
import { normalizeBrazilianNumber, professionalLabel } from "./reminderRules.ts";
import {
  renderFollowupMessage,
  followupDueDate,
  isFollowupDue,
  appointmentDateWindowForToday,
  appointmentQualifiesForFollowup,
  validateFollowupConfig,
} from "./followupRules.ts";

/**
 * ACOMPANHAMENTO PÓS-PROCEDIMENTO (mensagem X dias depois do atendimento finalizado).
 *
 * Só envia quando TUDO isto é verdade (nada sai sozinho para clínica que não ligou):
 *  - a clínica ligou a chave geral (df_system_preferences.followup_settings.enabled) — padrão: desligada;
 *  - o procedimento tem acompanhamento ligado, com dias e mensagem válidos;
 *  - a consulta está FINALIZADA, foi depois de ligado (nunca retroativo) e não foi salva "sem WhatsApp";
 *  - é o dia devido (consulta + dias), entre 10h e 19h de Brasília (recupera até 3 dias de atraso);
 *  - a instância de WhatsApp da clínica está conectada.
 * Idempotência no banco: df_wa_reminders_log (tenant, consulta, 'followup', data devida) é único.
 */
export async function runFollowups(
  adminSupabase: any,
  opts: { dryRun: boolean; nowMs: number; logs: any[]; fetchFn?: typeof fetch; sleepMs?: number }
) {
  const stats = { sent: 0, skipped: 0, errors: 0 };
  const MAX_SENDS_PER_TENANT = 30;

  const { data: prefRows, error: prefErr } = await adminSupabase
    .from("df_system_preferences")
    .select("tenant_id, followup_settings")
    .not("followup_settings", "is", null);

  if (prefErr) {
    // Coluna ainda não existe (migration não aplicada) ou falha de leitura: não faz nada, nunca derruba os lembretes.
    console.warn("[followup] leitura de preferências falhou:", prefErr.message);
    return stats;
  }

  for (const row of prefRows || []) {
    const cfg = row.followup_settings;
    if (!cfg || cfg.enabled !== true || !cfg.enabledAt) continue;
    const tenantId = (row.tenant_id || "").replace(/^org_/, "").trim();
    if (!tenantId) continue;

    const { data: procs, error: procErr } = await adminSupabase
      .from("df_procedures")
      .select("id, name, followup_days, followup_message, followup_enabled_at")
      .eq("tenant_id", tenantId)
      .eq("followup_enabled", true);
    if (procErr || !procs || procs.length === 0) continue;

    // Instância do WhatsApp só é resolvida se houver mensagem a enviar (lazy).
    let instance: { baseUrl: string; apiKey: string; name: string } | null | undefined;
    let clinicName = "nossa clínica";
    let sentForTenant = 0;

    for (const proc of procs) {
      const days = Number(proc.followup_days);
      const check = validateFollowupConfig({ enabled: true, days, message: proc.followup_message });
      if (!check.valid) continue;

      // Nunca retroativo: vale a data mais recente entre a chave geral e o procedimento.
      const enabledAt = [cfg.enabledAt, proc.followup_enabled_at]
        .filter(Boolean)
        .sort()
        .pop() as string;

      const win = appointmentDateWindowForToday(days, opts.nowMs);
      const { data: appts, error: apptErr } = await adminSupabase
        .from("df_appointments")
        .select("*")
        .eq("tenant_id", tenantId)
        .eq("procedure_id", proc.id)
        .eq("status", "FINALIZADA")
        .gte("date", win.from)
        .lte("date", win.to);
      if (apptErr || !appts) continue;

      for (const appt of appts) {
        if (!appointmentQualifiesForFollowup(appt, enabledAt)) continue;
        if (!isFollowupDue(appt.date, days, opts.nowMs)) continue;
        if (sentForTenant >= MAX_SENDS_PER_TENANT) break;

        const dueDate = followupDueDate(appt.date, days);

        // Idempotência / backoff
        const { data: existing } = await adminSupabase
          .from("df_wa_reminders_log")
          .select("id, status, created_at")
          .eq("tenant_id", tenantId)
          .eq("appointment_id", appt.id)
          .eq("reminder_type", "followup")
          .eq("scheduled_for", dueDate)
          .maybeSingle();
        if (existing && (existing.status === "sent" || existing.status === "skipped")) {
          stats.skipped++;
          continue;
        }
        if (existing && existing.status === "failed" && existing.created_at &&
            opts.nowMs - new Date(existing.created_at).getTime() < 30 * 60 * 1000) {
          continue; // falhou há pouco: espera 30 min antes de tentar de novo
        }

        // Instância conectada
        if (instance === undefined) {
          instance = null;
          const { data: inst } = await adminSupabase
            .from("df_wa_instances")
            .select("id, api_url, instance_name, status")
            .eq("tenant_id", tenantId)
            .eq("status", "connected")
            .maybeSingle();
          if (inst) {
            const { data: sec } = await adminSupabase
              .from("df_wa_instance_secrets")
              .select("api_key")
              .eq("instance_id", inst.id)
              .maybeSingle();
            if (sec?.api_key) instance = { baseUrl: String(inst.api_url).replace(/\/$/, ""), apiKey: sec.api_key, name: inst.instance_name };
          }
          const { data: tn } = await adminSupabase.from("df_tenants").select("name").eq("id", tenantId).maybeSingle();
          if (tn?.name) clinicName = tn.name;
        }
        if (!instance) {
          opts.logs.push({ tenant_id: tenantId, appointment_id: appt.id, reminder_type: "followup", result: "INSTANCE_OFFLINE" });
          break;
        }

        // Telefone atual do paciente (mesma regra dos lembretes)
        let phone = "";
        let contactId: string | null = null;
        let patientName = appt.patient_name || "Paciente";
        if (appt.patient_id) {
          const { data: pat } = await adminSupabase.from("df_patients").select("id, name, phone").eq("id", appt.patient_id).maybeSingle();
          if (pat) {
            patientName = pat.name || patientName;
            phone = pat.phone || "";
          }
          const { data: ctc } = await adminSupabase
            .from("df_wa_contacts")
            .select("id, whatsapp_number")
            .eq("tenant_id", tenantId)
            .eq("patient_id", appt.patient_id)
            .maybeSingle();
          if (ctc) {
            contactId = ctc.id;
            if (ctc.whatsapp_number) phone = ctc.whatsapp_number;
          }
        }
        if (!phone) phone = appt.patient_phone || "";
        const cleanPhone = normalizeBrazilianNumber(phone);
        if (!cleanPhone || cleanPhone.length < 10) {
          opts.logs.push({ tenant_id: tenantId, appointment_id: appt.id, reminder_type: "followup", result: "PHONE_INVALID" });
          if (!opts.dryRun) {
            await adminSupabase.from("df_wa_reminders_log").upsert({
              id: `rem_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
              tenant_id: tenantId,
              appointment_id: appt.id,
              contact_id: contactId,
              reminder_type: "followup",
              scheduled_for: dueDate,
              status: "skipped",
              skip_reason: "invalid_phone",
              created_at: new Date().toISOString(),
            }, { onConflict: "tenant_id,appointment_id,reminder_type,scheduled_for" });
          }
          stats.errors++;
          continue;
        }

        const text = renderFollowupMessage(proc.followup_message, {
          paciente: patientName,
          procedimento: appt.procedure_name || proc.name,
          profissional: professionalLabel(appt.dentist_name || appt.professional_name),
          clinica: clinicName,
          appointmentDate: appt.date,
          dias: days,
        });

        if (opts.dryRun) {
          opts.logs.push({ tenant_id: tenantId, appointment_id: appt.id, reminder_type: "followup", due_date: dueDate, rendered_message: text, result: "DRY_RUN" });
          stats.sent++;
          continue;
        }

        // Contato (cria só no envio real)
        if (!contactId) {
          const { data: byNum } = await adminSupabase.from("df_wa_contacts").select("id").eq("tenant_id", tenantId).eq("whatsapp_number", cleanPhone).maybeSingle();
          if (byNum) contactId = byNum.id;
          else {
            const newId = `ctc_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
            const { data: created } = await adminSupabase.from("df_wa_contacts").insert({
              id: newId, tenant_id: tenantId, patient_id: appt.patient_id || null, name: patientName, whatsapp_number: cleanPhone,
              created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
            }).select("id").single();
            contactId = created?.id || newId;
          }
        }

        try {
          const evoRes = await (opts.fetchFn ?? fetch)(`${instance.baseUrl}/message/sendText/${encodeURIComponent(instance.name)}`, {
            method: "POST",
            headers: { apikey: instance.apiKey, "Content-Type": "application/json" },
            body: JSON.stringify({ number: cleanPhone, text, delay: 1000, linkPreview: false }),
          });
          const evoBody = await evoRes.text();
          if (!evoRes.ok) throw new Error(`HTTP ${evoRes.status}: ${evoBody.slice(0, 200)}`);
          let msgId = `evo_${Date.now()}`;
          try {
            const d = JSON.parse(evoBody);
            msgId = d?.key?.id || d?.messageId || msgId;
          } catch (_e) {}

          await adminSupabase.from("df_wa_reminders_log").upsert({
            id: `rem_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
            tenant_id: tenantId,
            appointment_id: appt.id,
            contact_id: contactId,
            reminder_type: "followup",
            scheduled_for: dueDate,
            status: "sent",
            evolution_msg_id: msgId,
            sent_at: new Date().toISOString(),
            created_at: new Date().toISOString(),
          }, { onConflict: "tenant_id,appointment_id,reminder_type,scheduled_for" });

          // Mensagem transacional: nunca abre atendimento artificial
          let activeConvId: string | null = null;
          if (contactId) {
            const { data: conv } = await adminSupabase
              .from("df_wa_conversations").select("id")
              .eq("tenant_id", tenantId).eq("contact_id", contactId)
              .not("status", "in", '("finalizado","arquivado")').maybeSingle();
            activeConvId = conv?.id || null;
          }
          await adminSupabase.from("df_wa_messages").upsert({
            id: `msg_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
            tenant_id: tenantId,
            conversation_id: activeConvId,
            contact_id: contactId,
            appointment_id: appt.id,
            evolution_msg_id: msgId,
            from_me: true,
            content: text,
            msg_type: "text",
            is_read: true,
            origin: "appointment_followup",
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          }, { onConflict: "tenant_id,evolution_msg_id" });

          opts.logs.push({ tenant_id: tenantId, appointment_id: appt.id, reminder_type: "followup", due_date: dueDate, result: "SENT" });
          stats.sent++;
          sentForTenant++;
        } catch (err: any) {
          console.error(`[followup] falha ao enviar acompanhamento da consulta ${appt.id}:`, err);
          await adminSupabase.from("df_wa_reminders_log").upsert({
            id: `rem_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
            tenant_id: tenantId,
            appointment_id: appt.id,
            contact_id: contactId,
            reminder_type: "followup",
            scheduled_for: dueDate,
            status: "failed",
            error_message: err.message || "Erro no envio Evolution",
            created_at: new Date().toISOString(),
          }, { onConflict: "tenant_id,appointment_id,reminder_type,scheduled_for" });
          opts.logs.push({ tenant_id: tenantId, appointment_id: appt.id, reminder_type: "followup", result: "FAILED", error: err.message });
          stats.errors++;
        }
        const pause = opts.sleepMs ?? 1200;
        if (pause > 0) await new Promise((res) => setTimeout(res, pause));
      }
    }
  }
  return stats;
}
