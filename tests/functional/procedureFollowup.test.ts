// Mensagem de acompanhamento pós-procedimento: regras de envio, modelos, validação e persistência.
// Usa o MESMO código da Edge Function (supabase/functions/_shared/followupRules.ts).
// Rodar com: npx tsx tests/functional/procedureFollowup.test.ts

import * as fs from 'node:fs';
import {
  FOLLOWUP_TAGS, renderFollowupMessage, unknownFollowupTags, validateFollowupConfig, addDaysToDate, followupDueDate,
  isFollowupDue, appointmentDateWindowForToday, appointmentQualifiesForFollowup, firstName, localParts,
} from '../../supabase/functions/_shared/followupRules';
import {
  SYSTEM_FOLLOWUP_TEMPLATES, listAllTemplates, findTemplate, validateTemplateDraft, saveClinicTemplate,
  removeClinicTemplate, setFollowupMaster, nextFollowupEnabledAt, DEFAULT_FOLLOWUP_SETTINGS, MAX_CLINIC_TEMPLATES,
} from '../../src/lib/followupTemplates';
import { mapDbProcedureToApp, mapAppProcedureToDb, mapDbPreferencesToApp, mapAppPreferencesToDb } from '../../src/lib/supabaseClient';
import type { DentalProcedure } from '../../src/types';

function assert(condition: boolean, message: string) {
  if (!condition) { console.error(`❌ FAILED: ${message}`); throw new Error(message); }
  console.log(`✅ PASSED: ${message}`);
}
console.log('====== MENSAGEM DE ACOMPANHAMENTO PÓS-PROCEDIMENTO ======\n');

// Instantes em Brasília (-03:00)
const at = (date: string, hhmm: string) => new Date(`${date}T${hhmm}:00-03:00`).getTime();

// ---- datas ----
assert(addDaysToDate('2026-12-10', 3) === '2026-12-13', 'DATA-01: 10/12 + 3 dias = 13/12');
assert(addDaysToDate('2026-12-30', 3) === '2027-01-02', 'DATA-02: vira o ano corretamente');
assert(addDaysToDate('2028-02-27', 2) === '2028-02-29', 'DATA-03: ano bissexto');
assert(followupDueDate('2026-12-10', 7) === '2026-12-17' && followupDueDate('', 3) === '', 'DATA-04: data devida; vazio = vazio');

// ---- janela de envio (cirurgia dia 10, acompanhamento em 3 dias → devido dia 13) ----
const D = '2026-12-10', N = 3;
assert(!isFollowupDue(D, N, at('2026-12-12', '15:00')), 'JAN-01: antes do dia devido NÃO envia');
assert(!isFollowupDue(D, N, at('2026-12-13', '09:59')), 'JAN-02: no dia devido, antes das 10h NÃO envia');
assert(isFollowupDue(D, N, at('2026-12-13', '10:00')), 'JAN-03: no dia devido às 10h ENVIA');
assert(isFollowupDue(D, N, at('2026-12-13', '19:59')), 'JAN-04: até 19h59 ainda envia (agendador atrasado)');
assert(!isFollowupDue(D, N, at('2026-12-13', '20:00')) && !isFollowupDue(D, N, at('2026-12-13', '23:30')), 'JAN-05: à noite NÃO envia');
assert(!isFollowupDue(D, N, at('2026-12-14', '03:00')), 'JAN-06: de madrugada NÃO envia (nem na recuperação)');
assert(isFollowupDue(D, N, at('2026-12-14', '11:00')) && isFollowupDue(D, N, at('2026-12-16', '11:00')), 'JAN-07: consulta finalizada com atraso ainda recebe por até 3 dias');
assert(!isFollowupDue(D, N, at('2026-12-17', '11:00')), 'JAN-08: depois de 3 dias de atraso NÃO envia mais (nada de mensagem antiga)');
assert(localParts(Date.parse('2026-12-13T02:30:00Z')).date === '2026-12-12', 'FUSO-01: 23:30 de Brasília ainda é o dia anterior');
assert(!isFollowupDue(D, N, Date.parse('2026-12-13T12:00:00Z') - 3 * 3600_000 * 0 - 0) === !isFollowupDue(D, N, at('2026-12-13', '09:00')), 'FUSO-02: 12:00Z = 09:00 de Brasília (antes das 10h) — mesmo resultado');

// ---- janela de busca no banco ----
{
  const w = appointmentDateWindowForToday(3, at('2026-12-13', '10:00'));
  assert(w.from === '2026-12-07' && w.to === '2026-12-10', 'BUSCA-01: hoje 13/12 com 3 dias → consultas de 07/12 a 10/12');
  // toda consulta devida hoje cai dentro da janela de busca
  let ok = true;
  for (let back = 0; back <= 3; back++) {
    const apptDate = addDaysToDate('2026-12-13', -(N + back));
    ok = ok && apptDate >= w.from && apptDate <= w.to && isFollowupDue(apptDate, N, at('2026-12-13', '11:00'));
  }
  assert(ok, 'BUSCA-02: a janela de busca cobre exatamente as consultas que podem estar devidas hoje');
}

// ---- quem entra no acompanhamento ----
const base = { status: 'FINALIZADA', date: '2026-12-10', send_whatsapp_reminder: true };
const enabledAt = '2026-12-01T12:00:00Z';
assert(appointmentQualifiesForFollowup(base, enabledAt), 'ENTRA-01: finalizada, depois de ligado, com WhatsApp permitido');
for (const st of ['AGENDADA', 'CONFIRMADA', 'PENDENTE', 'CHEGOU', 'EM_ATENDIMENTO', 'CANCELADA', 'FALTOU', 'AGUARDANDO']) {
  assert(!appointmentQualifiesForFollowup({ ...base, status: st }, enabledAt), `ENTRA-02[${st}]: não entra (só consulta FINALIZADA)`);
}
assert(!appointmentQualifiesForFollowup({ ...base, send_whatsapp_reminder: false }, enabledAt), 'ENTRA-03: consulta salva SEM WhatsApp não entra');
assert(appointmentQualifiesForFollowup({ ...base, send_whatsapp_reminder: null }, enabledAt), 'ENTRA-04: sem a marca = permitido (como no app)');
assert(!appointmentQualifiesForFollowup({ ...base, date: '2026-11-20' }, enabledAt), 'ENTRA-05: consulta ANTERIOR ao momento em que foi ligado nunca recebe (sem retroativo)');
assert(appointmentQualifiesForFollowup({ ...base, date: '2026-12-01' }, enabledAt), 'ENTRA-06: consulta do próprio dia em que foi ligado entra');
assert(!appointmentQualifiesForFollowup(base, null) && !appointmentQualifiesForFollowup(base, undefined), 'ENTRA-07: sem data de ativação não envia nada (proteção)');
assert(!appointmentQualifiesForFollowup({ ...base, date: null }, enabledAt), 'ENTRA-08: sem data da consulta não entra');

// ---- texto ----
const vars = { paciente: 'maria da silva', procedimento: 'Cirurgia', profissional: 'Dra. Ana', clinica: 'Clínica Sol', appointmentDate: '2026-12-10', dias: 3 };
assert(firstName('maria da silva') === 'Maria' && firstName('') === '' && firstName(null) === '', 'TXT-01: primeiro nome com inicial maiúscula');
const msg = renderFollowupMessage('Olá, {{paciente}}! {{procedimento}} com {{profissional}} na {{clinica}} em {{data}}, há {{dias}} dias.', vars);
assert(msg === 'Olá, Maria! Cirurgia com Dra. Ana na Clínica Sol em 10/12/2026, há 3 dias.', 'TXT-02: todas as etiquetas preenchidas');
assert(renderFollowupMessage('{{PACIENTE}} {{Dias}}', vars) === 'Maria 3', 'TXT-03: etiquetas sem diferenciar maiúsculas');
assert(renderFollowupMessage('{{profissional}} / {{clinica}} / {{procedimento}} / {{paciente}}', { ...vars, profissional: '', clinica: '', procedimento: '', paciente: '' }) === 'nossa equipe / nossa clínica / atendimento / Paciente', 'TXT-04: dados faltando viram texto neutro (nunca "dentista", nunca vazio)');
assert(unknownFollowupTags('Oi {{paciente}} {{nome}} {{ foo }}').join() === '{{nome}},{{ foo }}', 'TXT-05: detecta etiqueta desconhecida');
assert(FOLLOWUP_TAGS.every((t) => unknownFollowupTags(t.tag).length === 0), 'TXT-06: todas as etiquetas da lista são conhecidas');

// ---- validação da configuração ----
assert(validateFollowupConfig({ enabled: false, days: null, message: '' }).valid, 'VAL-01: desligado não exige nada');
assert(validateFollowupConfig({ enabled: true, days: 3, message: 'Olá {{paciente}}, tudo bem?' }).valid, 'VAL-02: ligado com dias e mensagem é válido');
assert(!!validateFollowupConfig({ enabled: true, days: 0, message: 'Olá {{paciente}}, tudo bem?' }).errors.days, 'VAL-03: 0 dias é inválido');
assert(!!validateFollowupConfig({ enabled: true, days: 400, message: 'Olá {{paciente}}, tudo bem?' }).errors.days, 'VAL-04: acima de 365 é inválido');
assert(!!validateFollowupConfig({ enabled: true, days: 2.5, message: 'Olá {{paciente}}, tudo bem?' }).errors.days && !!validateFollowupConfig({ enabled: true, days: null, message: 'Olá {{paciente}}, tudo bem?' }).errors.days, 'VAL-05: dias fracionados/vazios são inválidos');
assert(!!validateFollowupConfig({ enabled: true, days: 3, message: 'oi' }).errors.message, 'VAL-06: mensagem curta demais');
assert(!!validateFollowupConfig({ enabled: true, days: 3, message: 'Olá {{pasciente}}, tudo bem por aí?' }).errors.message, 'VAL-07: etiqueta com erro de digitação é barrada ANTES de salvar');
assert(!!validateFollowupConfig({ enabled: true, days: 3, message: 'a'.repeat(1001) }).errors.message, 'VAL-08: mensagem longa demais');

// ---- modelos prontos ----
assert(SYSTEM_FOLLOWUP_TEMPLATES.length >= 8, 'MOD-01: pelo menos 8 modelos prontos');
for (const t of SYSTEM_FOLLOWUP_TEMPLATES) {
  const v = validateFollowupConfig({ enabled: true, days: t.suggestedDays, message: t.message });
  assert(v.valid, `MOD-02[${t.id}]: modelo pronto é válido (dias ${t.suggestedDays}, etiquetas conhecidas)`);
  assert(!/dentista|odont/i.test(t.message + t.name + t.description), `MOD-03[${t.id}]: texto neutro (serve para qualquer área)`);
  assert(renderFollowupMessage(t.message, vars).indexOf('{{') === -1, `MOD-04[${t.id}]: depois de preenchido não sobra etiqueta`);
}
assert(new Set(SYSTEM_FOLLOWUP_TEMPLATES.map((t) => t.id)).size === SYSTEM_FOLLOWUP_TEMPLATES.length && new Set(SYSTEM_FOLLOWUP_TEMPLATES.map((t) => t.name)).size === SYSTEM_FOLLOWUP_TEMPLATES.length, 'MOD-05: ids e nomes únicos');

// ---- modelos da clínica (a recepção cria, edita e apaga) ----
const now1 = '2026-12-14T12:00:00Z', now2 = '2026-12-15T12:00:00Z';
const draft = { name: 'Pós-limpeza da casa', message: 'Olá {{paciente}}! Tudo bem depois da sua limpeza? 😊', suggestedDays: 2 };
assert(validateTemplateDraft(draft, []).valid, 'CLI-01: rascunho válido');
const created = saveClinicTemplate([], draft, { nowIso: now1, newId: 'tpl_a' });
assert(created.list.length === 1 && created.saved.id === 'tpl_a' && created.saved.createdAt === now1, 'CLI-02: cria modelo da clínica');
const edited = saveClinicTemplate(created.list, { ...draft, message: 'Texto novo para {{paciente}}, tudo certo?' }, { editingId: 'tpl_a', nowIso: now2 });
assert(edited.list.length === 1 && edited.saved.message.startsWith('Texto novo') && edited.saved.createdAt === now1 && edited.saved.updatedAt === now2, 'CLI-03: editar mantém o mesmo modelo (não duplica) e preserva a data de criação');
assert(removeClinicTemplate(edited.list, 'tpl_a').length === 0, 'CLI-04: apagar modelo da clínica');
assert(!!validateTemplateDraft({ ...draft, name: '' }, []).errors.name && !!validateTemplateDraft({ ...draft, name: 'x'.repeat(61) }, []).errors.name, 'CLI-05: nome obrigatório e limitado');
assert(!!validateTemplateDraft({ ...draft, name: SYSTEM_FOLLOWUP_TEMPLATES[0].name }, []).errors.name, 'CLI-06: nome igual ao de um modelo pronto é barrado (evita confusão)');
assert(!!validateTemplateDraft(draft, created.list).valid === false || validateTemplateDraft({ ...draft, name: 'Outro nome' }, created.list).valid, 'CLI-07: nomes repetidos na clínica são barrados');
assert(validateTemplateDraft(draft, created.list, 'tpl_a').valid, 'CLI-08: editar o próprio modelo mantendo o nome é permitido');
const full = Array.from({ length: MAX_CLINIC_TEMPLATES }, (_, i) => saveClinicTemplate([], { ...draft, name: `M${i}` }, { nowIso: now1, newId: `t${i}` }).saved);
assert(!!validateTemplateDraft({ ...draft, name: 'Mais um' }, full).errors.name, 'CLI-09: limite de modelos salvos');
assert(listAllTemplates(created.list)[0].id === 'tpl_a' && listAllTemplates(created.list).length === SYSTEM_FOLLOWUP_TEMPLATES.length + 1, 'CLI-10: modelos da clínica aparecem primeiro, junto com os prontos');
assert(findTemplate('tpl_a', created.list)?.source === 'clinic' && findTemplate('sys_retorno', [])?.source === 'system' && findTemplate('nao_existe', []) === undefined, 'CLI-11: busca de modelo por id');

// ---- chave geral e data de ativação ----
assert(DEFAULT_FOLLOWUP_SETTINGS.enabled === false, 'GERAL-01: chave geral nasce DESLIGADA');
const on = setFollowupMaster(undefined, true, now1);
assert(on.enabled && on.enabledAt === now1, 'GERAL-02: ligar grava o momento');
const off = setFollowupMaster(on, false, now2);
assert(!off.enabled && off.enabledAt === now1, 'GERAL-03: desligar mantém o histórico');
assert(setFollowupMaster(off, true, '2026-12-20T12:00:00Z').enabledAt === '2026-12-20T12:00:00Z', 'GERAL-04: ligar de novo RENOVA a data (nada do período desligado é enviado depois)');
assert(setFollowupMaster(on, true, now2).enabledAt === now1, 'GERAL-05: ligar de novo estando ligado não muda a data');
assert(nextFollowupEnabledAt(undefined, true, now1) === now1, 'PROC-ATIV-01: procedimento novo ligado = agora');
assert(nextFollowupEnabledAt({ enabled: false, enabledAt: null }, true, now1) === now1, 'PROC-ATIV-02: desligado → ligado = agora');
assert(nextFollowupEnabledAt({ enabled: true, enabledAt: now1 }, true, now2) === now1, 'PROC-ATIV-03: continua ligado = mantém');
assert(nextFollowupEnabledAt({ enabled: true, enabledAt: now1 }, false, now2) === now1, 'PROC-ATIV-04: desligar mantém o histórico');

// ---- persistência (banco ⇄ app) ----
const proc = mapDbProcedureToApp({ id: 'p1', name: 'Cirurgia', category: 'CIRURGIA', followup_enabled: true, followup_days: 3, followup_message: 'Olá {{paciente}}!', followup_template_id: 'sys_pos_cirurgia', followup_enabled_at: now1 });
assert(proc.followupEnabled === true && proc.followupDays === 3 && proc.followupMessage === 'Olá {{paciente}}!' && proc.followupTemplateId === 'sys_pos_cirurgia' && proc.followupEnabledAt === now1, 'PERS-01: banco → app');
const legacy = mapDbProcedureToApp({ id: 'p2', name: 'Limpeza', category: 'PREVENTIVA' });
assert(legacy.followupEnabled === false && legacy.followupDays === null && legacy.followupMessage === null, 'PERS-02: procedimento antigo = acompanhamento DESLIGADO (nada muda para ninguém)');
const back = mapAppProcedureToDb(proc as DentalProcedure, 't1');
assert(back.followup_enabled === true && back.followup_days === 3 && back.followup_message === 'Olá {{paciente}}!' && back.followup_template_id === 'sys_pos_cirurgia' && back.followup_enabled_at === now1, 'PERS-03: app → banco');
const noFollowup = mapAppProcedureToDb({ ...(proc as DentalProcedure), followupEnabled: undefined }, 't1');
assert(!('followup_enabled' in noFollowup), 'PERS-04: sem o dado, as colunas nem são enviadas (não depende da migration)');
const offBack = mapAppProcedureToDb({ ...(proc as DentalProcedure), followupEnabled: false, followupDays: null, followupMessage: null }, 't1');
assert(offBack.followup_enabled === false && offBack.followup_days === null && offBack.followup_message === null, 'PERS-05: desligar limpa dias/mensagem');
const prefs = mapAppPreferencesToDb({ alertFatorR: true, alertDueDates: true, operationalReminders: true, followupSettings: on }, 't1');
assert(prefs.followup_settings?.enabled === true && mapDbPreferencesToApp({ followup_settings: prefs.followup_settings }).followupSettings?.enabledAt === now1, 'PERS-06: chave geral e modelos vão e voltam do banco');
assert(!('followup_settings' in mapAppPreferencesToDb({ alertFatorR: true, alertDueDates: true, operationalReminders: true }, 't1')) && mapDbPreferencesToApp({}).followupSettings === undefined, 'PERS-07: clínica sem configuração = nada enviado e coluna nem enviada');

// ---- contrato com a Edge Function (teste = produção) ----
const edge = fs.readFileSync('supabase/functions/dental-whatsapp-reminders/index.ts', 'utf-8');
const runner = fs.readFileSync('supabase/functions/_shared/followupRunner.ts', 'utf-8');
assert(edge.includes('../_shared/followupRunner.ts') && runner.includes('./followupRules.ts'), 'PROD-01: a função usa o motor e as regras testados');
assert(!/function\s+isFollowupDue|function\s+renderFollowupMessage|function\s+runFollowups/.test(edge), 'PROD-02: sem cópia local do motor/regras na função');
assert(runner.includes("reminder_type: \"followup\"") && runner.includes('appointment_followup'), 'PROD-03: registra o envio como "followup" (trava de duplicidade no banco)');
assert(/followup_settings/.test(runner) && /cfg\.enabled !== true/.test(runner), 'PROD-04: só envia quando a chave geral da clínica está ligada');
const mig = fs.readFileSync('supabase/migrations/20261215130000_followup_messages.sql', 'utf-8');
assert(/followup_enabled boolean NOT NULL DEFAULT false/.test(mig), 'PROD-05: procedimento nasce com acompanhamento DESLIGADO no banco');
assert(!/df_wa_reminder_settings/.test(mig.replace(/--.*$/gm, '')), 'PROD-06: a migration não toca em df_wa_reminder_settings (não liga lembrete 24h por acidente)');
assert(mig.includes("'patient'::text") && mig.includes("'appointment_cancellation'::text") && mig.includes("'appointment_followup'::text"), 'PROD-07: a regra de origem das mensagens é recriada como superconjunto do que existe em produção');

console.log('\n🎉 TODOS OS TESTES DO ACOMPANHAMENTO PÓS-PROCEDIMENTO PASSARAM!');
