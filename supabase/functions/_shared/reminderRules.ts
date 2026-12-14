/**
 * Regras PURAS dos lembretes automáticos de agenda (dental-whatsapp-reminders).
 *
 * Fica em _shared para a Edge Function e os testes (tests/functional/appointmentReminderRules.test.ts) usarem
 * EXATAMENTE o mesmo código — o que o teste valida é o que roda em produção. Sem Deno, sem banco, sem relógio global:
 * "agora" sempre entra por parâmetro.
 */

export type ReminderType = "reminder_24h" | "reminder_2h";

/** Status de consulta que ainda podem receber lembrete. Cancelada, Faltou e Finalizada nunca recebem. */
export const ELIGIBLE_STATUSES = ["PENDENTE", "CONFIRMADA", "AGENDADA", "AGUARDANDO"];

export const HOUR_MS = 60 * 60 * 1000;
/** Se já houve confirmação/reagendamento com a consulta a menos de 48h, o lembrete de 24h é suprimido. */
export const CADENCE_LIMIT_MS = 48 * HOUR_MS;

export const DEFAULT_REMINDER_TEMPLATE =
  "Olá, *{{paciente}}*! Lembramos que sua consulta está marcada para {{quando}} às *{{hora}}* com *{{profissional}}*. Aguardamos você! Caso tenha algum imprevisto, nos avise por aqui 😬";

/** Normaliza números brasileiros de telefone com o 9º dígito. */
export function normalizeBrazilianNumber(number: string): string {
  const clean = (number || "").replace(/\D/g, "");
  if (clean.startsWith("55") && (clean.length === 12 || clean.length === 13)) {
    const ddd = clean.substring(2, 4);
    const local = clean.substring(4);
    if (clean.length === 12) {
      const first = local[0];
      if (["6", "7", "8", "9"].includes(first)) {
        return `55${ddd}9${local}`;
      }
    }
    return clean;
  }
  if (!clean.startsWith("55") && (clean.length === 10 || clean.length === 11)) {
    const ddd = clean.substring(0, 2);
    const local = clean.substring(2);
    if (clean.length === 10 && ["6", "7", "8", "9"].includes(local[0])) {
      return `55${ddd}9${local}`;
    }
    return `55${clean}`;
  }
  return clean;
}

/** YYYY-MM-DD -> DD/MM/YYYY */
export function formatDateBr(dateStr: string): string {
  if (!dateStr) return "";
  const parts = dateStr.split("-");
  if (parts.length === 3) {
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }
  return dateStr;
}

/** Data local YYYY-MM-DD no fuso da clínica. */
export function getLocalDateString(date: Date, timezone: string = "America/Sao_Paulo"): string {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return formatter.format(date);
}

/** 'HOJE' | 'AMANHÃ' | 'DATA', pelo dia local da clínica. */
export function getAppointmentRelativeDayLabel(
  appointmentDate: string,
  tenantTimezone: string = "America/Sao_Paulo",
  now: Date = new Date()
): "HOJE" | "AMANHÃ" | "DATA" {
  if (!appointmentDate) return "DATA";

  const todayStr = getLocalDateString(now, tenantTimezone);
  const [curY, curM, curD] = todayStr.split("-").map(Number);
  const [apptY, apptM, apptD] = appointmentDate.split("-").map(Number);
  if (isNaN(curY) || isNaN(apptY)) return "DATA";

  const curMidnightUtc = Date.UTC(curY, curM - 1, curD);
  const apptMidnightUtc = Date.UTC(apptY, apptM - 1, apptD);
  const diffDays = Math.round((apptMidnightUtc - curMidnightUtc) / (24 * HOUR_MS));

  if (diffDays === 0) return "HOJE";
  if (diffDays === 1) return "AMANHÃ";
  return "DATA";
}

/** Texto da tag {{quando}}: "hoje, DD/MM/YYYY" | "amanhã, DD/MM/YYYY" | "DD/MM/YYYY". */
export function formatAppointmentWhen(
  appointmentDate: string,
  tenantTimezone: string = "America/Sao_Paulo",
  now: Date = new Date()
): string {
  const label = getAppointmentRelativeDayLabel(appointmentDate, tenantTimezone, now);
  const dateFormatted = formatDateBr(appointmentDate);
  if (label === "HOJE") return `hoje, ${dateFormatted}`;
  if (label === "AMANHÃ") return `amanhã, ${dateFormatted}`;
  return dateFormatted;
}

/** Corrige modelos antigos com a palavra "amanhã" escrita fixa no texto. */
export function sanitizeTemplateText(
  template: string,
  appointmentDate: string,
  tenantTimezone: string = "America/Sao_Paulo",
  now: Date = new Date()
): string {
  if (!template) return "";
  const label = getAppointmentRelativeDayLabel(appointmentDate, tenantTimezone, now);

  let sanitized = template;
  sanitized = sanitized.replace(/para\s+amanh[aã],?\s*(\*?\{\{data\}\}\*?)/gi, "para {{quando}}");
  sanitized = sanitized.replace(/amanh[aã],?\s*(\*?\{\{data\}\}\*?)/gi, "{{quando}}");

  if (label === "HOJE") {
    sanitized = sanitized.replace(/\bamanh[aã](?![A-Za-zÀ-ÿ])/gi, "hoje");
  } else if (label === "DATA") {
    sanitized = sanitized.replace(/\bamanh[aã](?![A-Za-zÀ-ÿ]),?\s*/gi, "");
  }
  return sanitized;
}

export interface ReminderTemplateVariables {
  paciente: string;
  appointmentDate: string;
  data: string;
  hora: string;
  profissional: string;
  procedimento: string;
  clinica: string;
}

/** Preenche as variáveis do modelo da mensagem. */
export function renderTemplate(
  template: string,
  variables: ReminderTemplateVariables,
  tenantTimezone: string = "America/Sao_Paulo",
  now: Date = new Date()
): string {
  const sanitized = sanitizeTemplateText(template, variables.appointmentDate, tenantTimezone, now);
  const quandoText = formatAppointmentWhen(variables.appointmentDate, tenantTimezone, now);
  const dataText = variables.data || formatDateBr(variables.appointmentDate);

  return sanitized
    .replace(/\{\{paciente\}\}/gi, variables.paciente || "Paciente")
    .replace(/\{\{quando\}\}/gi, quandoText)
    .replace(/\{\{data\}\}/gi, dataText)
    .replace(/\{\{hora\}\}/gi, variables.hora || "")
    .replace(/\{\{profissional\}\}/gi, variables.profissional || "")
    .replace(/\{\{procedimento\}\}/gi, variables.procedimento || "Consulta")
    .replace(/\{\{clinica\}\}/gi, variables.clinica || "");
}

/** Nome do profissional na mensagem: o da consulta; sem ele, texto neutro (nunca "dentista" fixo). */
export function professionalLabel(name?: string | null): string {
  const n = (name || "").trim();
  return n || "nossa equipe";
}

/**
 * Instante da consulta (ms) no horário de Brasília (-03:00, sem horário de verão). Aceita "HH:MM" ou "HH:MM:SS".
 * NaN quando data/hora inválidas.
 */
export function appointmentInstantMs(date: string, startTime: string): number {
  if (!date || !startTime) return NaN;
  const hhmm = String(startTime).trim().slice(0, 5);
  if (!/^\d{2}:\d{2}$/.test(hhmm) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return NaN;
  return new Date(`${date}T${hhmm}:00-03:00`).getTime();
}

/**
 * O lembrete `type` está "no ponto" agora?
 *  - 24h: do instante (consulta − 24h) até (consulta − 2h). Faltando menos de 2h o de 24h não faz mais sentido.
 *  - 2h:  do instante (consulta − 2h) até a hora da consulta.
 * `forced` (envio manual/teste por consulta) ignora a janela.
 */
export function isReminderDue(type: ReminderType, apptTimeMs: number, nowMs: number, forced = false): boolean {
  if (isNaN(apptTimeMs)) return false;
  if (forced) return true;
  if (apptTimeMs <= nowMs) return false;
  if (type === "reminder_24h") {
    return nowMs >= apptTimeMs - 24 * HOUR_MS && nowMs < apptTimeMs - 2 * HOUR_MS;
  }
  return nowMs >= apptTimeMs - 2 * HOUR_MS && nowMs < apptTimeMs;
}

/** Cadência inteligente: confirmação/reagendamento enviado e a consulta a menos de 48h dele → suprime o de 24h. */
export function shouldSuppress24hByCadence(
  apptTimeMs: number,
  lastTransactionalSentAtMs: number | null | undefined
): { suppress: boolean; diffHours?: number } {
  if (lastTransactionalSentAtMs === null || lastTransactionalSentAtMs === undefined || isNaN(lastTransactionalSentAtMs)) {
    return { suppress: false };
  }
  const diffMs = apptTimeMs - lastTransactionalSentAtMs;
  return { suppress: diffMs < CADENCE_LIMIT_MS, diffHours: Number((diffMs / HOUR_MS).toFixed(1)) };
}

/** Quais lembretes avaliar para uma clínica, conforme as chaves ligadas (ou o tipo forçado). */
export function remindersToCheck(
  settings: { reminder_24h_enabled?: boolean; reminder_2h_enabled?: boolean },
  forceType?: ReminderType | null
): ReminderType[] {
  if (forceType) return [forceType];
  const list: ReminderType[] = [];
  if (settings.reminder_24h_enabled) list.push("reminder_24h");
  if (settings.reminder_2h_enabled) list.push("reminder_2h");
  return list;
}

/**
 * A consulta aceita lembrete automático? Quem DESMARCOU "enviar lembrete" na consulta nunca recebe 24h/2h.
 * (coluna df_appointments.send_whatsapp_reminder; ausente/null = ligado, como no app.) Envio manual/forçado ignora.
 */
export function appointmentAllowsAutoReminder(
  appt: { send_whatsapp_reminder?: boolean | null },
  forced = false
): boolean {
  if (forced) return true;
  return appt.send_whatsapp_reminder !== false;
}
