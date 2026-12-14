// Lembretes automáticos de agenda (WhatsApp): janelas de disparo, cadência, opt-out, textos e fuso.
// Usa o MESMO código que roda na Edge Function dental-whatsapp-reminders (supabase/functions/_shared/reminderRules.ts).
// Rodar com: npx tsx tests/functional/appointmentReminderRules.test.ts

import * as fs from 'node:fs';
import {
  ELIGIBLE_STATUSES, HOUR_MS, DEFAULT_REMINDER_TEMPLATE, normalizeBrazilianNumber, renderTemplate,
  professionalLabel, appointmentInstantMs, isReminderDue, shouldSuppress24hByCadence, remindersToCheck,
  appointmentAllowsAutoReminder, getAppointmentRelativeDayLabel, formatAppointmentWhen,
} from '../../supabase/functions/_shared/reminderRules';

function assert(condition: boolean, message: string) {
  if (!condition) { console.error(`❌ FAILED: ${message}`); throw new Error(message); }
  console.log(`✅ PASSED: ${message}`);
}

console.log('====== LEMBRETES AUTOMÁTICOS DE AGENDA ======\n');

// Consulta: 20/12/2026 às 10:00 (Brasília) = 13:00Z
const T = appointmentInstantMs('2026-12-20', '10:00');
assert(new Date(T).toISOString() === '2026-12-20T13:00:00.000Z', 'HORA-01: 10:00 de Brasília = 13:00 UTC');
assert(appointmentInstantMs('2026-12-20', '10:00:00') === T, 'HORA-02: aceita HH:MM:SS');
assert(isNaN(appointmentInstantMs('2026-12-20', '')) && isNaN(appointmentInstantMs('', '10:00')) && isNaN(appointmentInstantMs('20/12/2026', '10:00')) && isNaN(appointmentInstantMs('2026-12-20', '9h')), 'HORA-03: data/hora inválida vira NaN (consulta é ignorada, nunca dispara errado)');

// ---- janela de 24h ----
assert(!isReminderDue('reminder_24h', T, T - 24 * HOUR_MS - 60_000), 'J24-01: 1 min antes das 24h NÃO dispara');
assert(isReminderDue('reminder_24h', T, T - 24 * HOUR_MS), 'J24-02: exatamente 24h antes dispara');
assert(isReminderDue('reminder_24h', T, T - 12 * HOUR_MS), 'J24-03: 12h antes ainda dispara (cron atrasado/consulta marcada em cima da hora)');
assert(isReminderDue('reminder_24h', T, T - 2 * HOUR_MS - 1000), 'J24-04: até 2h antes dispara');
assert(!isReminderDue('reminder_24h', T, T - 2 * HOUR_MS), 'J24-05: faltando 2h ou menos o lembrete de 24h não faz mais sentido');
assert(!isReminderDue('reminder_24h', T, T + 1000), 'J24-06: consulta que já passou nunca dispara');
// ---- janela de 2h ----
assert(!isReminderDue('reminder_2h', T, T - 2 * HOUR_MS - 60_000), 'J2-01: antes das 2h NÃO dispara');
assert(isReminderDue('reminder_2h', T, T - 2 * HOUR_MS), 'J2-02: exatamente 2h antes dispara');
assert(isReminderDue('reminder_2h', T, T - 60_000), 'J2-03: 1 min antes da consulta ainda dispara');
assert(!isReminderDue('reminder_2h', T, T), 'J2-04: na hora da consulta não dispara mais');
assert(!isReminderDue('reminder_2h', T, T + HOUR_MS), 'J2-05: depois da consulta nunca dispara');
// ---- forçado ----
assert(isReminderDue('reminder_24h', T, T + 5 * HOUR_MS, true) && isReminderDue('reminder_2h', T, T - 90 * HOUR_MS, true), 'FORCA-01: envio manual ignora a janela');
assert(!isReminderDue('reminder_24h', NaN, T, true), 'FORCA-02: horário inválido nunca dispara nem forçado');

// ---- o agendador roda de 5 em 5 min: a cada janela cabe pelo menos um disparo, e um só "ponto" por tipo ----
{
  let ticks24 = 0, ticks2 = 0;
  for (let t = T - 30 * HOUR_MS; t < T + HOUR_MS; t += 5 * 60_000) {
    if (isReminderDue('reminder_24h', T, t)) ticks24++;
    if (isReminderDue('reminder_2h', T, t)) ticks2++;
  }
  assert(ticks24 === 264 && ticks2 === 24, 'CRON-01: janelas de 22h (24h) e 2h (2h) cobrem 264 e 24 execuções de 5 min — a trava de duplicidade no banco garante UM envio');
  let first24 = -1;
  for (let t = T - 30 * HOUR_MS; t < T; t += 5 * 60_000) if (isReminderDue('reminder_24h', T, t)) { first24 = t; break; }
  assert(first24 === T - 24 * HOUR_MS, 'CRON-02: o primeiro disparo do lembrete de 24h acontece no minuto certo (24h antes)');
}

// ---- chaves ligadas ----
assert(remindersToCheck({ reminder_24h_enabled: true, reminder_2h_enabled: false }).join() === 'reminder_24h', 'CHAVES-01: só 24h ligado');
assert(remindersToCheck({ reminder_24h_enabled: true, reminder_2h_enabled: true }).join() === 'reminder_24h,reminder_2h', 'CHAVES-02: 24h + 2h');
assert(remindersToCheck({ reminder_24h_enabled: false, reminder_2h_enabled: false }).length === 0, 'CHAVES-03: nada ligado = nenhum lembrete');
assert(remindersToCheck({}, 'reminder_2h').join() === 'reminder_2h', 'CHAVES-04: tipo forçado vale mesmo sem chave ligada');

// ---- status e opt-out ----
for (const ok of ['PENDENTE', 'CONFIRMADA', 'AGENDADA', 'AGUARDANDO']) assert(ELIGIBLE_STATUSES.includes(ok), `STATUS-01[${ok}]: recebe lembrete`);
for (const no of ['CANCELADA', 'FALTOU', 'FINALIZADA', 'EM_ATENDIMENTO', 'REMARCADA']) assert(!ELIGIBLE_STATUSES.includes(no), `STATUS-02[${no}]: NÃO recebe lembrete`);
assert(appointmentAllowsAutoReminder({ send_whatsapp_reminder: true }) && appointmentAllowsAutoReminder({}) && appointmentAllowsAutoReminder({ send_whatsapp_reminder: null }), 'OPTOUT-01: ligado/ausente = recebe');
assert(!appointmentAllowsAutoReminder({ send_whatsapp_reminder: false }), 'OPTOUT-02: consulta salva SEM lembrete nunca recebe lembrete automático');
assert(appointmentAllowsAutoReminder({ send_whatsapp_reminder: false }, true), 'OPTOUT-03: envio manual escolhido pela recepção continua possível');

// ---- cadência de 48h ----
assert(shouldSuppress24hByCadence(T, T - 30 * HOUR_MS).suppress === true, 'CAD-01: confirmação enviada 30h antes da consulta suprime o lembrete de 24h');
assert(shouldSuppress24hByCadence(T, T - 47 * HOUR_MS).suppress === true, 'CAD-02: 47h antes suprime');
assert(shouldSuppress24hByCadence(T, T - 48 * HOUR_MS).suppress === false, 'CAD-03: exatamente 48h antes NÃO suprime');
assert(shouldSuppress24hByCadence(T, T - 5 * 24 * HOUR_MS).suppress === false, 'CAD-04: confirmação enviada há dias não suprime (paciente recebe o lembrete)');
assert(shouldSuppress24hByCadence(T, null).suppress === false && shouldSuppress24hByCadence(T, undefined).suppress === false, 'CAD-05: sem comunicação anterior não suprime');
assert(shouldSuppress24hByCadence(T, T - 30 * HOUR_MS).diffHours === 30, 'CAD-06: informa quantas horas separavam (auditoria)');

// ---- fuso e "hoje/amanhã" ----
const tz = 'America/Sao_Paulo';
const at = (iso: string) => new Date(iso);
assert(getAppointmentRelativeDayLabel('2026-12-19', tz, at('2026-12-19T02:30:00Z')) === 'AMANHÃ', 'FUSO-01: 23:30 de Brasília do dia 18 → consulta do dia 19 é AMANHÃ');
assert(getAppointmentRelativeDayLabel('2026-12-19', tz, at('2026-12-19T03:30:00Z')) === 'HOJE', 'FUSO-02: 00:30 de Brasília do dia 19 → HOJE (UTC já era dia 19 desde 00:00Z, mas o dia local virou às 03:00Z)');
assert(getAppointmentRelativeDayLabel('2026-12-25', tz, at('2026-12-19T15:00:00Z')) === 'DATA', 'FUSO-03: dias depois = DATA');
assert(formatAppointmentWhen('2026-12-20', tz, at('2026-12-19T15:00:00Z')) === 'amanhã, 20/12/2026', 'FUSO-04: {{quando}} amanhã');
assert(formatAppointmentWhen('2026-12-20', tz, at('2026-12-20T11:00:00Z')) === 'hoje, 20/12/2026', 'FUSO-05: {{quando}} hoje');
assert(formatAppointmentWhen('2026-12-28', tz, at('2026-12-20T11:00:00Z')) === '28/12/2026', 'FUSO-06: {{quando}} outra data = só a data');

// ---- textos ----
const vars = (over: Partial<Parameters<typeof renderTemplate>[1]> = {}) => ({
  paciente: 'Maria', appointmentDate: '2026-12-20', data: '20/12/2026', hora: '10:00', profissional: 'Dra. Ana', procedimento: 'Cirurgia', clinica: 'Clínica Sol', ...over,
});
const nowDay = at('2026-12-19T15:00:00Z'); // 12:00 de Brasília do dia 19
const m1 = renderTemplate(DEFAULT_REMINDER_TEMPLATE, vars(), tz, nowDay);
assert(m1.includes('Maria') && m1.includes('amanhã, 20/12/2026') && m1.includes('10:00') && m1.includes('Dra. Ana') && !m1.includes('{{'), 'TXT-01: modelo padrão preenche tudo e sem chaves sobrando');
const m2 = renderTemplate(DEFAULT_REMINDER_TEMPLATE, vars({ appointmentDate: '2026-12-28', data: '28/12/2026' }), tz, nowDay);
assert(m2.includes('28/12/2026') && !m2.includes('amanhã'), 'TXT-02: consulta distante não diz "amanhã"');
const legacy = 'Olá {{paciente}}, lembramos da consulta marcada para amanhã, *{{data}}* às {{hora}}.';
assert(renderTemplate(legacy, vars({ appointmentDate: '2026-12-28', data: '28/12/2026' }), tz, nowDay) === 'Olá Maria, lembramos da consulta marcada para 28/12/2026 às 10:00.', 'TXT-03: modelo antigo com "amanhã" fixo é corrigido quando a consulta não é amanhã');
assert(renderTemplate('Sua consulta é amanhã às {{hora}}', vars({ appointmentDate: '2026-12-19', data: '19/12/2026' }), tz, nowDay) === 'Sua consulta é hoje às 10:00', 'TXT-04: "amanhã" avulso vira "hoje" quando a consulta é hoje');
assert(renderTemplate('{{procedimento}} com {{profissional}} na {{clinica}}', vars({ procedimento: '' , profissional: '', clinica: '' }), tz, nowDay) === 'Consulta com  na ', 'TXT-05: procedimento vazio = "Consulta"; sem profissional/clínica não quebra');
assert(renderTemplate('{{PACIENTE}} {{Hora}}', vars(), tz, nowDay) === 'Maria 10:00', 'TXT-06: etiquetas não diferenciam maiúsculas');
assert(professionalLabel('Dra. Ana') === 'Dra. Ana' && professionalLabel('') === 'nossa equipe' && professionalLabel(null) === 'nossa equipe' && !/dentista/i.test(professionalLabel(undefined)), 'TXT-07: sem profissional usa texto neutro (nunca "seu dentista" fixo)');

// ---- telefone ----
assert(normalizeBrazilianNumber('(34) 99999-1234') === '5534999991234', 'TEL-01: celular com DDD ganha 55');
assert(normalizeBrazilianNumber('34 9999-1234') === '5534999991234', 'TEL-02: celular antigo de 8 dígitos ganha o 9');
assert(normalizeBrazilianNumber('5534999991234') === '5534999991234', 'TEL-03: já normalizado não muda');
assert(normalizeBrazilianNumber('(34) 3333-1234') === '553433331234', 'TEL-04: fixo não ganha o 9');
assert(normalizeBrazilianNumber('') === '' && normalizeBrazilianNumber('123').length < 10, 'TEL-05: vazio/curto fica inválido (a função registra PHONE_INVALID e não envia)');

// ---- a função de produção usa estas regras (teste = produção) ----
const edge = fs.readFileSync('supabase/functions/dental-whatsapp-reminders/index.ts', 'utf-8');
assert(edge.includes('../_shared/reminderRules.ts'), 'PROD-01: a Edge Function importa o módulo testado');
assert(!/function\s+renderTemplate|function\s+isReminderDue|function\s+normalizeBrazilianNumber/.test(edge), 'PROD-02: não existe cópia local das regras na função (nada diverge)');
assert(edge.includes('appointmentAllowsAutoReminder') && edge.includes('OPTED_OUT'), 'PROD-03: a função respeita a opção "sem lembrete" da consulta');
assert(!/seu dentista/i.test(edge), 'PROD-04: sem "seu dentista" fixo na mensagem');

console.log('\n🎉 TODOS OS TESTES DOS LEMBRETES AUTOMÁTICOS PASSARAM!');
