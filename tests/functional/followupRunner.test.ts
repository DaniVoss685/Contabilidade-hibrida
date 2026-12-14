// Motor de envio do acompanhamento pós-procedimento, rodado contra um banco de mentira em memória.
// Exercita o MESMO código da Edge Function (supabase/functions/_shared/followupRunner.ts), sem WhatsApp real.
// Rodar com: npx tsx tests/functional/followupRunner.test.ts

import { runFollowups } from '../../supabase/functions/_shared/followupRunner';

function assert(condition: boolean, message: string) {
  if (!condition) { console.error(`❌ FAILED: ${message}`); throw new Error(message); }
  console.log(`✅ PASSED: ${message}`);
}

// ---------------- banco de mentira (mínimo do PostgREST usado pelo motor) ----------------
type Row = Record<string, any>;
class FakeDb {
  tables: Record<string, Row[]> = {};
  failTables = new Set<string>();
  writes = 0;
  constructor(seed: Record<string, Row[]>) { for (const [k, v] of Object.entries(seed)) this.tables[k] = v.map((r) => ({ ...r })); }
  from(name: string) { return new Query(this, name); }
}
class Query {
  private filters: ((r: Row) => boolean)[] = [];
  private mode: 'select' | 'insert' | 'upsert' = 'select';
  private payload: Row | null = null;
  private onConflict: string[] = [];
  private isSingle = false;
  constructor(private db: FakeDb, private table: string) {}
  select(_c?: string) { return this; }
  eq(c: string, v: any) { this.filters.push((r) => r[c] === v); return this; }
  gte(c: string, v: any) { this.filters.push((r) => r[c] >= v); return this; }
  lte(c: string, v: any) { this.filters.push((r) => r[c] <= v); return this; }
  not(c: string, op: string, v: any) {
    if (op === 'is' && v === null) this.filters.push((r) => r[c] !== null && r[c] !== undefined);
    else if (op === 'in') { const set = String(v).replace(/[()"]/g, '').split(','); this.filters.push((r) => !set.includes(r[c])); }
    return this;
  }
  insert(p: Row) { this.mode = 'insert'; this.payload = p; return this; }
  upsert(p: Row, o?: { onConflict?: string }) { this.mode = 'upsert'; this.payload = p; this.onConflict = (o?.onConflict || 'id').split(','); return this; }
  maybeSingle() { this.isSingle = true; return this; }
  single() { this.isSingle = true; return this; }
  // .single() após insert
  then(res: (v: any) => any, rej?: (e: any) => any) { return Promise.resolve(this.run()).then(res, rej); }
  private run() {
    if (this.db.failTables.has(this.table)) return { data: null, error: { message: `relation "${this.table}" does not exist` } };
    const rows = (this.db.tables[this.table] ||= []);
    if (this.mode === 'select') {
      const out = rows.filter((r) => this.filters.every((f) => f(r))).map((r) => ({ ...r }));
      if (this.isSingle) return { data: out[0] ?? null, error: null };
      return { data: out, error: null };
    }
    this.db.writes++;
    if (this.mode === 'insert') { rows.push({ ...this.payload! }); return { data: { ...this.payload! }, error: null }; }
    const idx = rows.findIndex((r) => this.onConflict.every((c) => r[c] === this.payload![c]));
    if (idx >= 0) rows[idx] = { ...rows[idx], ...this.payload! }; else rows.push({ ...this.payload! });
    return { data: null, error: null };
  }
}

// ---------------- cenário base ----------------
const at = (date: string, hhmm: string) => new Date(`${date}T${hhmm}:00-03:00`).getTime();
const T = 'clinic_a', T2 = 'clinic_b';
const ENABLED_AT = '2026-12-01T12:00:00Z';
const baseTables = () => ({
  df_system_preferences: [
    { tenant_id: T, followup_settings: { enabled: true, enabledAt: ENABLED_AT, templates: [] } },
    { tenant_id: T2, followup_settings: { enabled: false, enabledAt: null, templates: [] } },
  ],
  df_procedures: [
    { id: 'p_cir', tenant_id: T, name: 'Cirurgia', followup_enabled: true, followup_days: 3, followup_message: 'Olá, {{paciente}}! Como está após a {{procedimento}} com {{profissional}}? ({{clinica}}, {{dias}} dias)', followup_enabled_at: ENABLED_AT },
    { id: 'p_off', tenant_id: T, name: 'Limpeza', followup_enabled: false, followup_days: null, followup_message: null, followup_enabled_at: null },
    { id: 'p_b', tenant_id: T2, name: 'Cirurgia B', followup_enabled: true, followup_days: 3, followup_message: 'Olá {{paciente}}, tudo bem por aí?', followup_enabled_at: ENABLED_AT },
  ],
  df_appointments: [
    { id: 'a1', tenant_id: T, procedure_id: 'p_cir', procedure_name: 'Cirurgia de siso', status: 'FINALIZADA', date: '2026-12-10', dentist_name: 'Dra. Ana', patient_id: 'pt1', patient_name: 'maria souza', patient_phone: '', send_whatsapp_reminder: true },
    { id: 'b1', tenant_id: T2, procedure_id: 'p_b', status: 'FINALIZADA', date: '2026-12-10', patient_id: 'ptb', patient_name: 'Joao', patient_phone: '34999990000', send_whatsapp_reminder: true },
  ],
  df_patients: [{ id: 'pt1', name: 'Maria Souza', phone: '(34) 99999-1234' }, { id: 'ptb', name: 'João', phone: '34999990000' }],
  df_wa_contacts: [],
  df_wa_conversations: [],
  df_wa_messages: [],
  df_wa_reminders_log: [],
  df_tenants: [{ id: T, name: 'Clínica Sol' }, { id: T2, name: 'Clínica B' }],
  df_wa_instances: [{ id: 'i1', tenant_id: T, status: 'connected', api_url: 'https://evo.example/', instance_name: 'inst-a' }],
  df_wa_instance_secrets: [{ instance_id: 'i1', api_key: 'KEY' }],
});

function makeFetch(opts: { fail?: boolean } = {}) {
  const calls: { url: string; body: any }[] = [];
  const fn = (async (url: any, init: any) => {
    calls.push({ url: String(url), body: JSON.parse(init.body) });
    const ok = !opts.fail;
    return { ok, status: ok ? 200 : 500, text: async () => (ok ? JSON.stringify({ key: { id: `EVO${calls.length}` } }) : 'boom') } as any;
  }) as typeof fetch;
  return { fn, calls };
}
const run = (db: FakeDb, nowMs: number, f: ReturnType<typeof makeFetch>, over: Record<string, any> = {}) => {
  const logs: any[] = [];
  return runFollowups(db, { dryRun: false, nowMs, logs, fetchFn: f.fn, sleepMs: 0, ...over }).then((stats) => ({ stats, logs }));
};

async function main() {
  console.log('====== ENVIO DO ACOMPANHAMENTO (banco de mentira, sem WhatsApp real) ======\n');
  const NOW = at('2026-12-13', '11:00'); // cirurgia dia 10 + 3 dias = dia 13

  // 1. chave geral desligada: nada sai
  {
    const db = new FakeDb(baseTables()); db.tables.df_system_preferences[0].followup_settings.enabled = false;
    const f = makeFetch(); const r = await run(db, NOW, f);
    assert(f.calls.length === 0 && r.stats.sent === 0 && db.writes === 0, 'GERAL-OFF: chave geral desligada → nada é enviado e nada é gravado');
  }
  // 2. sem configuração nenhuma
  {
    const db = new FakeDb(baseTables()); db.tables.df_system_preferences = [];
    const f = makeFetch(); const r = await run(db, NOW, f);
    assert(f.calls.length === 0 && r.stats.sent === 0, 'SEM-CFG: clínica sem configuração → nada é enviado');
  }
  // 3. caminho feliz
  const db = new FakeDb(baseTables());
  const f = makeFetch();
  const first = await run(db, NOW, f);
  assert(first.stats.sent === 1 && f.calls.length === 1, 'OK-01: envia exatamente 1 mensagem no dia devido, às 11h');
  assert(f.calls[0].url === 'https://evo.example/message/sendText/inst-a' && f.calls[0].body.number === '5534999991234', 'OK-02: usa a instância da clínica e o telefone normalizado do paciente');
  assert(f.calls[0].body.text === 'Olá, Maria! Como está após a Cirurgia de siso com Dra. Ana? (Clínica Sol, 3 dias)', 'OK-03: texto com primeiro nome, procedimento, profissional, clínica e dias');
  const log = db.tables.df_wa_reminders_log[0];
  assert(log.reminder_type === 'followup' && log.status === 'sent' && log.scheduled_for === '2026-12-13' && log.appointment_id === 'a1' && log.tenant_id === T, 'OK-04: registra o envio (tipo followup, data devida, consulta) — base da trava de duplicidade');
  const msg = db.tables.df_wa_messages[0];
  assert(msg.origin === 'appointment_followup' && msg.conversation_id === null && msg.appointment_id === 'a1' && msg.from_me === true, 'OK-05: guarda a mensagem como transacional, SEM abrir atendimento');
  assert(db.tables.df_wa_contacts.length === 1 && db.tables.df_wa_contacts[0].patient_id === 'pt1', 'OK-06: cria o contato do paciente só no envio real');

  // 4. idempotência
  const again = await run(db, NOW + 5 * 60_000, f);
  assert(f.calls.length === 1 && again.stats.sent === 0 && again.stats.skipped >= 1, 'IDEM-01: o agendador roda de 5 em 5 min — a segunda execução NÃO reenvia');
  await run(db, at('2026-12-13', '18:00'), f);
  await run(db, at('2026-12-14', '10:00'), f);
  assert(f.calls.length === 1, 'IDEM-02: nas execuções seguintes (mesmo dia e dias de recuperação) continua 1 só mensagem');

  // 5. janela de horário
  for (const [label, when] of [['véspera 15h', at('2026-12-12', '15:00')], ['dia devido 09:59', at('2026-12-13', '09:59')], ['dia devido 20:00', at('2026-12-13', '20:00')], ['dia devido 03:00', at('2026-12-13', '03:00')], ['4 dias depois', at('2026-12-17', '11:00')]] as const) {
    const d = new FakeDb(baseTables()); const ff = makeFetch(); await run(d, when, ff);
    assert(ff.calls.length === 0, `JANELA[${label}]: não envia`);
  }
  { const d = new FakeDb(baseTables()); const ff = makeFetch(); await run(d, at('2026-12-15', '11:00'), ff);
    assert(ff.calls.length === 1 && d.tables.df_wa_reminders_log[0].scheduled_for === '2026-12-13', 'JANELA[recuperação]: consulta finalizada com atraso ainda recebe (até 3 dias), registrando a data devida original'); }

  // 6. quem não recebe
  for (const [label, patch] of [
    ['AGENDADA', { status: 'AGENDADA' }], ['CANCELADA', { status: 'CANCELADA' }], ['FALTOU', { status: 'FALTOU' }], ['EM_ATENDIMENTO', { status: 'EM_ATENDIMENTO' }],
    ['sem WhatsApp', { send_whatsapp_reminder: false }], ['antes de ligar', { date: '2026-11-25' }], ['outro procedimento (desligado)', { procedure_id: 'p_off' }], ['sem procedimento', { procedure_id: null }],
  ] as const) {
    const t = baseTables(); Object.assign(t.df_appointments[0], patch);
    if (label === 'antes de ligar') { /* data 11/25 + 3 = 28/11 não cai hoje; ajusta "agora" na própria verificação abaixo */ }
    const d = new FakeDb(t); const ff = makeFetch();
    await run(d, label === 'antes de ligar' ? at('2026-11-28', '11:00') : NOW, ff);
    assert(ff.calls.length === 0, `NAO-ENVIA[${label}]: não envia`);
  }
  { const t = baseTables(); t.df_procedures[0].followup_enabled = false; const d = new FakeDb(t); const ff = makeFetch(); await run(d, NOW, ff);
    assert(ff.calls.length === 0, 'NAO-ENVIA[procedimento desligado]: não envia'); }
  { const t = baseTables(); t.df_procedures[0].followup_message = 'oi'; const d = new FakeDb(t); const ff = makeFetch(); await run(d, NOW, ff);
    assert(ff.calls.length === 0, 'NAO-ENVIA[mensagem inválida no banco]: não envia texto fora das regras'); }
  { const t = baseTables(); t.df_procedures[0].followup_days = 0; const d = new FakeDb(t); const ff = makeFetch(); await run(d, NOW, ff);
    assert(ff.calls.length === 0, 'NAO-ENVIA[0 dias]: não envia'); }

  // 7. sem retroativo: procedimento ligado DEPOIS da consulta
  { const t = baseTables(); t.df_procedures[0].followup_enabled_at = '2026-12-11T12:00:00Z'; const d = new FakeDb(t); const ff = makeFetch(); await run(d, NOW, ff);
    assert(ff.calls.length === 0, 'RETRO-01: procedimento ligado depois da consulta → nunca envia retroativo'); }
  { const t = baseTables(); t.df_system_preferences[0].followup_settings.enabledAt = '2026-12-11T12:00:00Z'; const d = new FakeDb(t); const ff = makeFetch(); await run(d, NOW, ff);
    assert(ff.calls.length === 0, 'RETRO-02: chave geral ligada depois da consulta → nunca envia retroativo'); }

  // 8. isolamento entre clínicas
  { const t = baseTables(); const d = new FakeDb(t); const ff = makeFetch(); await run(d, NOW, ff);
    assert(ff.calls.every((c) => !JSON.stringify(c).includes('João')) && d.tables.df_wa_reminders_log.every((l) => l.tenant_id === T), 'TENANT-01: clínica com chave desligada (B) nunca recebe envio; só a clínica A'); }
  { const t = baseTables(); t.df_system_preferences[1].followup_settings = { enabled: true, enabledAt: ENABLED_AT, templates: [] }; t.df_wa_instances.push({ id: 'i2', tenant_id: T2, status: 'connected', api_url: 'https://evo2.example', instance_name: 'inst-b' }); t.df_wa_instance_secrets.push({ instance_id: 'i2', api_key: 'K2' });
    const d = new FakeDb(t); const ff = makeFetch(); await run(d, NOW, ff);
    const a = ff.calls.find((c) => c.url.includes('inst-a')), b = ff.calls.find((c) => c.url.includes('inst-b'));
    assert(ff.calls.length === 2 && a?.body.text.includes('Maria') && b?.body.text.includes('João') && !a.body.text.includes('João'), 'TENANT-02: duas clínicas ligadas → cada uma usa a PRÓPRIA instância, procedimento e pacientes'); }

  // 9. instância offline: não envia, não grava, e envia quando reconectar
  { const t = baseTables(); t.df_wa_instances[0].status = 'disconnected'; const d = new FakeDb(t); const ff = makeFetch();
    const r = await run(d, NOW, ff);
    assert(ff.calls.length === 0 && r.logs.some((l) => l.result === 'INSTANCE_OFFLINE') && d.tables.df_wa_reminders_log.length === 0, 'OFFLINE-01: WhatsApp desconectado → não envia e NÃO queima a mensagem (nada gravado)');
    d.tables.df_wa_instances[0].status = 'connected'; await run(d, NOW + 10 * 60_000, ff);
    assert(ff.calls.length === 1, 'OFFLINE-02: ao reconectar (ainda na janela) a mensagem sai'); }

  // 10. telefone inválido: registra uma vez e não insiste
  { const t = baseTables(); t.df_patients[0].phone = ''; t.df_appointments[0].patient_phone = '123'; const d = new FakeDb(t); const ff = makeFetch();
    const r = await run(d, NOW, ff);
    assert(ff.calls.length === 0 && r.logs.some((l) => l.result === 'PHONE_INVALID') && d.tables.df_wa_reminders_log[0].skip_reason === 'invalid_phone', 'FONE-01: telefone inválido → não envia e registra o motivo');
    await run(d, NOW + 600_000, ff);
    assert(d.tables.df_wa_reminders_log.length === 1 && ff.calls.length === 0, 'FONE-02: não fica tentando de 5 em 5 minutos'); }
  { const t = baseTables(); t.df_wa_contacts.push({ id: 'c1', tenant_id: T, patient_id: 'pt1', whatsapp_number: '5534988887777' }); const d = new FakeDb(t); const ff = makeFetch(); await run(d, NOW, ff);
    assert(ff.calls[0].body.number === '5534988887777' && d.tables.df_wa_contacts.length === 1, 'FONE-03: usa o número atual do contato vinculado e não duplica contato'); }

  // 11. falha da Evolution: registra, espera 30 min e tenta de novo
  { const d = new FakeDb(baseTables()); const bad = makeFetch({ fail: true }); const r = await run(d, NOW, bad);
    assert(bad.calls.length === 1 && r.stats.errors === 1 && d.tables.df_wa_reminders_log[0].status === 'failed', 'FALHA-01: erro na Evolution → registra "failed" e não marca como enviado');
    const created = d.tables.df_wa_reminders_log[0].created_at;
    await run(d, Date.parse(created) + 5 * 60_000, bad);
    assert(bad.calls.length === 1, 'FALHA-02: nova tentativa só depois de 30 min (não martela a Evolution)');
    const good = makeFetch(); await run(d, Date.parse(created) + 31 * 60_000, good);
    assert(good.calls.length === 1 && d.tables.df_wa_reminders_log.length === 1 && d.tables.df_wa_reminders_log[0].status === 'sent', 'FALHA-03: depois de 30 min tenta de novo e vira "sent" (sem linha duplicada)'); }

  // 12. conversa ativa: vincula sem alterar atendimento
  { const t = baseTables(); t.df_wa_contacts.push({ id: 'c1', tenant_id: T, patient_id: 'pt1', whatsapp_number: '5534999991234' }); t.df_wa_conversations.push({ id: 'cv1', tenant_id: T, contact_id: 'c1', status: 'em_atendimento' });
    const d = new FakeDb(t); const ff = makeFetch(); await run(d, NOW, ff);
    assert(d.tables.df_wa_messages[0].conversation_id === 'cv1' && d.tables.df_wa_conversations[0].status === 'em_atendimento', 'CONV-01: com atendimento ativo a mensagem entra nele sem mudar status/fila'); }

  // 13. dry-run: mostra o texto, não envia, não grava
  { const d = new FakeDb(baseTables()); const ff = makeFetch(); const r = await run(d, NOW, ff, { dryRun: true });
    assert(ff.calls.length === 0 && d.writes === 0 && r.logs[0].result === 'DRY_RUN' && r.logs[0].rendered_message.includes('Maria'), 'DRY-01: simulação mostra a mensagem sem enviar nem gravar nada (nem contato)'); }

  // 14. limite por execução
  { const t = baseTables(); for (let i = 0; i < 40; i++) { t.df_patients.push({ id: `px${i}`, name: `Paciente ${i}`, phone: `3499999${String(1000 + i)}` }); t.df_appointments.push({ id: `ax${i}`, tenant_id: T, procedure_id: 'p_cir', status: 'FINALIZADA', date: '2026-12-10', patient_id: `px${i}`, patient_name: `Paciente ${i}`, send_whatsapp_reminder: true }); }
    const d = new FakeDb(t); const ff = makeFetch(); await run(d, NOW, ff);
    assert(ff.calls.length === 30, 'LIMITE-01: no máximo 30 envios por clínica a cada execução (o resto sai nas próximas)');
    await run(d, NOW + 5 * 60_000, ff);
    assert(ff.calls.length === 41, 'LIMITE-02: as execuções seguintes completam os demais, sem repetir ninguém'); }

  // 15. coluna ausente / erro de leitura nunca derruba nada
  { const d = new FakeDb(baseTables()); d.failTables.add('df_system_preferences'); const ff = makeFetch(); const r = await run(d, NOW, ff);
    assert(ff.calls.length === 0 && r.stats.sent === 0, 'ERRO-01: se a leitura das preferências falhar (ex.: migration pendente) o motor não faz nada e não quebra'); }

  console.log('\n🎉 TODOS OS TESTES DO ENVIO DO ACOMPANHAMENTO PASSARAM!');
}
main().catch((e) => { console.error(e); process.exit(1); });
