/**
 * Mensagem de ACOMPANHAMENTO pós-procedimento (ex.: "3 dias depois da cirurgia, perguntar como o paciente está").
 *
 * Regras PURAS, compartilhadas entre:
 *  - a Edge Function dental-whatsapp-reminders (envio),
 *  - a tela de cadastro do procedimento (prévia da mensagem) e os testes.
 * Assim o que a recepção vê na prévia é exatamente o que o paciente recebe.
 *
 * Segurança (decisão do dono): NADA é enviado sozinho a menos que a clínica ligue a chave geral E o procedimento
 * tenha o acompanhamento ligado. Ligar NUNCA dispara mensagem do passado: só conta consultas finalizadas a partir
 * do momento em que foi ligado.
 */

export const FOLLOWUP_MIN_DAYS = 1;
export const FOLLOWUP_MAX_DAYS = 365;
/** Horário (Brasília) em que o acompanhamento sai no dia devido. Nunca de madrugada. */
export const FOLLOWUP_SEND_HOUR = 10;
/** Último horário do dia em que ainda pode sair (se o agendador atrasar). */
export const FOLLOWUP_LAST_HOUR = 19;
/** Se o dia devido passou sem envio (ex.: consulta finalizada com atraso), ainda enviamos por até N dias. */
export const FOLLOWUP_CATCHUP_DAYS = 3;

export const FOLLOWUP_TAGS: { tag: string; label: string; example: string }[] = [
  { tag: '{{paciente}}', label: 'Primeiro nome do paciente', example: 'Maria' },
  { tag: '{{procedimento}}', label: 'Procedimento realizado', example: 'Cirurgia' },
  { tag: '{{profissional}}', label: 'Profissional que atendeu', example: 'Dra. Ana' },
  { tag: '{{clinica}}', label: 'Nome da clínica', example: 'Clínica Sol' },
  { tag: '{{data}}', label: 'Data do atendimento', example: '10/12/2026' },
  { tag: '{{dias}}', label: 'Quantos dias se passaram', example: '3' },
];

const DAY_MS = 24 * 60 * 60 * 1000;
const TZ = 'America/Sao_Paulo';

export interface FollowupVariables {
  paciente: string;
  procedimento: string;
  profissional: string;
  clinica: string;
  /** YYYY-MM-DD da consulta. */
  appointmentDate: string;
  dias: number;
}

function formatDateBr(dateStr: string): string {
  const p = (dateStr || '').split('-');
  return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : dateStr || '';
}

/** Primeiro nome ("Maria da Silva" → "Maria"). */
export function firstName(full?: string | null): string {
  const n = (full || '').trim().split(/\s+/)[0] || '';
  return n ? n.charAt(0).toUpperCase() + n.slice(1) : '';
}

/** Preenche as etiquetas da mensagem. Etiqueta desconhecida é mantida como está (a tela avisa antes de salvar). */
export function renderFollowupMessage(template: string, v: FollowupVariables): string {
  return (template || '')
    .replace(/\{\{paciente\}\}/gi, firstName(v.paciente) || 'Paciente')
    .replace(/\{\{procedimento\}\}/gi, v.procedimento || 'atendimento')
    .replace(/\{\{profissional\}\}/gi, v.profissional || 'nossa equipe')
    .replace(/\{\{clinica\}\}/gi, v.clinica || 'nossa clínica')
    .replace(/\{\{data\}\}/gi, formatDateBr(v.appointmentDate))
    .replace(/\{\{dias\}\}/gi, String(v.dias));
}

/** Etiquetas {{...}} do texto que o sistema não conhece (para avisar a recepção antes de salvar). */
export function unknownFollowupTags(template: string): string[] {
  const known = new Set(FOLLOWUP_TAGS.map((t) => t.tag.toLowerCase()));
  const found = (template || '').match(/\{\{[^}]*\}\}/g) || [];
  return Array.from(new Set(found.filter((t) => !known.has(t.toLowerCase()))));
}

export interface FollowupConfigInput {
  enabled: boolean;
  days: number | null | undefined;
  message: string | null | undefined;
}

/** Valida a configuração do cadastro do procedimento. Desligado = sempre válido (nada é exigido). */
export function validateFollowupConfig(cfg: FollowupConfigInput): { valid: boolean; errors: { days?: string; message?: string } } {
  if (!cfg.enabled) return { valid: true, errors: {} };
  const errors: { days?: string; message?: string } = {};
  const d = Number(cfg.days);
  if (!Number.isInteger(d) || d < FOLLOWUP_MIN_DAYS || d > FOLLOWUP_MAX_DAYS) {
    errors.days = `Informe de ${FOLLOWUP_MIN_DAYS} a ${FOLLOWUP_MAX_DAYS} dias.`;
  }
  const msg = (cfg.message || '').trim();
  if (msg.length < 10) errors.message = 'Escreva a mensagem (mínimo de 10 caracteres) ou escolha um modelo.';
  else if (msg.length > 1000) errors.message = 'A mensagem passou de 1000 caracteres.';
  else if (unknownFollowupTags(msg).length > 0) errors.message = `Etiqueta desconhecida: ${unknownFollowupTags(msg).join(', ')}.`;
  return { valid: Object.keys(errors).length === 0, errors };
}

/** Soma dias a uma data YYYY-MM-DD (calendário, sem fuso). */
export function addDaysToDate(dateStr: string, days: number): string {
  const [y, m, d] = (dateStr || '').split('-').map(Number);
  if (!y || !m || !d) return '';
  const dt = new Date(Date.UTC(y, m - 1, d) + days * DAY_MS);
  return dt.toISOString().slice(0, 10);
}

/** Data em que o acompanhamento é devido (data da consulta + dias). */
export function followupDueDate(appointmentDate: string, days: number): string {
  return addDaysToDate(appointmentDate, days);
}

/** Data e hora locais (Brasília) de um instante. */
export function localParts(nowMs: number): { date: string; hour: number } {
  const dtf = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' });
  const parts = Object.fromEntries(dtf.formatToParts(new Date(nowMs)).map((p) => [p.type, p.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) };
}

/**
 * O acompanhamento já pode sair agora?
 *  - só a partir do dia devido, às 10h; até 3 dias depois (se o agendador/consulta atrasar);
 *  - só entre 10h e 19h (nunca de madrugada);
 *  - nunca antes de a consulta ser finalizada (quem chama já filtra por status FINALIZADA).
 */
export function isFollowupDue(appointmentDate: string, days: number, nowMs: number): boolean {
  const due = followupDueDate(appointmentDate, days);
  if (!due) return false;
  const { date, hour } = localParts(nowMs);
  if (hour < FOLLOWUP_SEND_HOUR || hour > FOLLOWUP_LAST_HOUR) return false;
  const last = addDaysToDate(due, FOLLOWUP_CATCHUP_DAYS);
  return date >= due && date <= last;
}

/**
 * Intervalo de datas de consulta que PODEM estar devidas hoje para um procedimento com `days` dias
 * (usado para buscar poucas linhas no banco — o limite de 1000 linhas do PostgREST nunca é atingido).
 */
export function appointmentDateWindowForToday(days: number, nowMs: number): { from: string; to: string } {
  const { date } = localParts(nowMs);
  return { from: addDaysToDate(date, -(days + FOLLOWUP_CATCHUP_DAYS)), to: addDaysToDate(date, -days) };
}

/**
 * A consulta entra no acompanhamento deste procedimento?
 * Regras: finalizada, não marcada como "sem WhatsApp", e ocorrida DEPOIS que o acompanhamento foi ligado
 * (ligar não dispara mensagem do passado).
 */
export function appointmentQualifiesForFollowup(
  appt: { status?: string | null; date?: string | null; send_whatsapp_reminder?: boolean | null },
  enabledAtIso: string | null | undefined
): boolean {
  if (appt.status !== 'FINALIZADA') return false;
  if (appt.send_whatsapp_reminder === false) return false;
  if (!appt.date) return false;
  if (!enabledAtIso) return false; // sem data de ativação = nunca enviou nada antes, não envia retroativo
  const enabledDate = localParts(new Date(enabledAtIso).getTime()).date;
  return appt.date >= enabledDate;
}
