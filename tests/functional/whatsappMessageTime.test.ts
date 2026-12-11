// Horário REAL das mensagens do WhatsApp (mensagem entregue com atraso pela Evolution).
// Lógica pura em src/lib/whatsappMessageTime.ts, espelhada no webhook; este teste também
// garante que o bloco do webhook é IDÊNTICO ao do src/lib (edge functions não importam src/lib).
// Rodar com: npx tsx tests/functional/whatsappMessageTime.test.ts

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  resolveWhatsAppMessageTimeIso,
  parseWhatsAppTimestampMs,
  WA_MIN_DELAY_TO_USE_REAL_TIME_MS,
  WA_MAX_MESSAGE_AGE_MS,
} from '../../src/lib/whatsappMessageTime';

function assert(condition: boolean, message: string) {
  if (!condition) {
    console.error(`❌ FAILED: ${message}`);
    throw new Error(message);
  }
  console.log(`✅ PASSED: ${message}`);
}

const BEGIN = '// >>> BEGIN whatsapp-message-time';
const END = '// <<< END whatsapp-message-time';

function extractBlock(path: string): string {
  const text = readFileSync(resolve(path), 'utf8').replace(/\r\n/g, '\n');
  const start = text.indexOf(BEGIN);
  const end = text.indexOf(END);
  if (start < 0 || end < 0) throw new Error(`marcadores não encontrados em ${path}`);
  return text.slice(start, end + END.length).trim();
}

function runTests() {
  console.log('====================================================');
  console.log('TESTES: HORÁRIO REAL DA MENSAGEM DO WHATSAPP');
  console.log('====================================================\n');

  const NOW = Date.UTC(2026, 11, 11, 13, 0, 0); // 11/12/2026 13:00 UTC
  const sec = (ms: number) => Math.floor(ms / 1000);

  // ---------------------------------------------------------------------
  // Caminho saudável: mensagem em dia mantém o horário de chegada (nada muda para clínicas sem atraso)
  // ---------------------------------------------------------------------
  assert(
    resolveWhatsAppMessageTimeIso(sec(NOW - 1000), NOW) === new Date(NOW).toISOString(),
    'ONTIME-01: mensagem com 1 s de atraso mantém o horário de chegada'
  );
  assert(
    resolveWhatsAppMessageTimeIso(sec(NOW - 119_000), NOW) === new Date(NOW).toISOString(),
    'ONTIME-02: 119 s de atraso (< 2 min) mantém o horário de chegada'
  );
  assert(
    resolveWhatsAppMessageTimeIso(sec(NOW), NOW) === new Date(NOW).toISOString(),
    'ONTIME-03: mensagem do mesmo instante mantém o horário de chegada'
  );

  // ---------------------------------------------------------------------
  // Mensagem atrasada usa o horário real
  // ---------------------------------------------------------------------
  const real = Date.UTC(2026, 11, 10, 11, 7, 44); // 10/12 11:07:44Z (caso real da Odonto Minas)
  assert(
    resolveWhatsAppMessageTimeIso(sec(real), NOW) === new Date(real).toISOString(),
    'DELAY-01: mensagem de ontem (25 h de atraso) usa o horário real'
  );
  assert(
    resolveWhatsAppMessageTimeIso(sec(NOW - 121_000), NOW) === new Date(NOW - 121_000).toISOString(),
    'DELAY-02: 121 s de atraso (> 2 min) usa o horário real'
  );
  assert(
    resolveWhatsAppMessageTimeIso(sec(NOW - WA_MIN_DELAY_TO_USE_REAL_TIME_MS), NOW) ===
      new Date(NOW - WA_MIN_DELAY_TO_USE_REAL_TIME_MS).toISOString(),
    'DELAY-03: exatamente 2 min de atraso já usa o horário real (limite inclusivo)'
  );

  // ---------------------------------------------------------------------
  // Formatos que a Evolution pode mandar
  // ---------------------------------------------------------------------
  assert(
    resolveWhatsAppMessageTimeIso(String(sec(real)), NOW) === new Date(real).toISOString(),
    'FORMAT-01: string numérica em segundos'
  );
  assert(
    resolveWhatsAppMessageTimeIso(real, NOW) === new Date(real).toISOString(),
    'FORMAT-02: número em milissegundos'
  );
  assert(
    resolveWhatsAppMessageTimeIso(String(real), NOW) === new Date(real).toISOString(),
    'FORMAT-03: string numérica em milissegundos'
  );
  const longObj = { low: sec(real) | 0, high: 0, unsigned: false };
  assert(
    resolveWhatsAppMessageTimeIso(longObj, NOW) === new Date(real).toISOString(),
    'FORMAT-04: objeto Long do protobuf ({low, high})'
  );
  assert(parseWhatsAppTimestampMs(sec(real)) === real, 'FORMAT-05: segundos viram milissegundos');
  assert(parseWhatsAppTimestampMs(`  ${sec(real)}  `) === real, 'FORMAT-06: string com espaços');

  // ---------------------------------------------------------------------
  // Lixo / ausente / futuro / absurdamente antigo: cai para o horário de chegada (nunca quebra)
  // ---------------------------------------------------------------------
  const nowIso = new Date(NOW).toISOString();
  for (const [label, raw] of [
    ['undefined', undefined],
    ['null', null],
    ['string vazia', ''],
    ['texto', 'ontem'],
    ['NaN', Number.NaN],
    ['Infinity', Number.POSITIVE_INFINITY],
    ['zero', 0],
    ['negativo', -5],
    ['objeto sem low/high', { foo: 1 }],
    ['array', [1, 2]],
    ['booleano', true],
  ] as const) {
    assert(resolveWhatsAppMessageTimeIso(raw, NOW) === nowIso, `GARBAGE-${label}: cai para o horário de chegada`);
  }
  assert(
    resolveWhatsAppMessageTimeIso(sec(NOW + 10 * 60_000), NOW) === nowIso,
    'FUTURE-01: horário no futuro (relógio errado) cai para o horário de chegada'
  );
  assert(
    resolveWhatsAppMessageTimeIso(sec(NOW + 60_000), NOW) === nowIso,
    'FUTURE-02: 1 min no futuro cai para o horário de chegada'
  );
  assert(
    resolveWhatsAppMessageTimeIso(sec(NOW - WA_MAX_MESSAGE_AGE_MS - 60_000), NOW) === nowIso,
    'OLD-01: mais de 30 dias cai para o horário de chegada (dado implausível)'
  );
  assert(
    resolveWhatsAppMessageTimeIso(sec(NOW - WA_MAX_MESSAGE_AGE_MS + 60_000), NOW) ===
      new Date(sec(NOW - WA_MAX_MESSAGE_AGE_MS + 60_000) * 1000).toISOString(),
    'OLD-02: 29 dias e 23 h ainda usa o horário real'
  );

  // O retorno é sempre um ISO válido.
  for (const raw of [undefined, 'x', sec(real), real, longObj, sec(NOW + 99999)]) {
    const iso = resolveWhatsAppMessageTimeIso(raw as unknown, NOW);
    assert(!Number.isNaN(Date.parse(iso)) && new Date(iso).toISOString() === iso, `ISO-válido: ${String(JSON.stringify(raw))}`);
  }

  // Ordem: duas mensagens atrasadas mantêm a ordem em que foram escritas
  const a = resolveWhatsAppMessageTimeIso(sec(real), NOW);
  const b = resolveWhatsAppMessageTimeIso(sec(real + 20_000), NOW);
  assert(Date.parse(a) < Date.parse(b), 'ORDER-01: mensagens atrasadas ficam na ordem em que foram escritas');

  // ---------------------------------------------------------------------
  // O webhook usa um bloco IDÊNTICO ao do src/lib (anti-deriva) e de fato aplica o horário real
  // ---------------------------------------------------------------------
  const libBlock = extractBlock('src/lib/whatsappMessageTime.ts');
  const webhookBlock = extractBlock('supabase/functions/dental-whatsapp-webhook/index.ts');
  assert(libBlock === webhookBlock, 'SYNC-01: bloco whatsapp-message-time idêntico no webhook e no src/lib');

  const webhook = readFileSync(resolve('supabase/functions/dental-whatsapp-webhook/index.ts'), 'utf8').replace(/\r\n/g, '\n');
  assert(
    webhook.includes('const messageTimeIso = resolveWhatsAppMessageTimeIso(data.messageTimestamp);'),
    'WIRE-01: o webhook calcula o horário real a partir de data.messageTimestamp'
  );
  const upsertIdx = webhook.indexOf(".from('df_wa_messages')\n          .upsert(");
  assert(upsertIdx > 0, 'WIRE-02: upsert da mensagem encontrado');
  const upsertSlice = webhook.slice(upsertIdx, upsertIdx + 1400);
  assert(upsertSlice.includes('created_at: messageTimeIso'), 'WIRE-03: a mensagem é gravada com o horário real (created_at: messageTimeIso)');
  assert(!/created_at: new Date\(\)\.toISOString\(\)/.test(upsertSlice), 'WIRE-04: o upsert da mensagem não usa mais o horário de chegada');
  const convIdx = webhook.indexOf(".from('df_wa_conversations')\n            .insert(");
  assert(convIdx > 0 && webhook.slice(convIdx, convIdx + 600).includes('created_at: messageTimeIso'), 'WIRE-05: conversa aberta por mensagem atrasada começa no horário real');
  assert(
    webhook.slice(convIdx, convIdx + 900).includes('last_message_at: messageTimeIso'),
    'WIRE-07: conversa nova grava last_message_at com o horário real (a coluna nasce com DEFAULT now())'
  );
  assert(
    webhook.includes('repliedAt - sentAt >= -2 * 60 * 1000') && webhook.includes('repliedAt - sentAt < 72 * 60 * 60 * 1000'),
    'WIRE-06: confirmação contextual compara pelo horário real e recusa resposta escrita antes do lembrete'
  );

  console.log('\n🎉 TODOS OS TESTES DE HORÁRIO REAL DA MENSAGEM PASSARAM!');
}

runTests();
