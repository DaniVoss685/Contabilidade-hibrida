// Fotos dos contatos do WhatsApp: link assinado nunca é usado direto quando há o caminho guardado,
// e a regra de quando buscar a foto de novo (sem marteladas no WhatsApp).
// Rodar com: npx tsx tests/functional/whatsappAvatars.test.ts

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { needsAvatarSync, isOurSignedStorageUrl } from '../../src/lib/whatsappAvatars';

function assert(condition: boolean, message: string) {
  if (!condition) {
    console.error(`❌ FAILED: ${message}`);
    throw new Error(message);
  }
  console.log(`✅ PASSED: ${message}`);
}

const NOW = Date.UTC(2026, 11, 14, 15, 0, 0);
const hoursAgo = (h: number) => new Date(NOW - h * 3600 * 1000).toISOString();
const base = { id: 'ctc_1', whatsapp_number: '5534999998888' };

console.log('====================================================');
console.log('TESTES: FOTOS DOS CONTATOS DO WHATSAPP');
console.log('====================================================\n');

// Link assinado do nosso storage (vence) x link externo
assert(
  isOurSignedStorageUrl('https://x.supabase.co/storage/v1/object/sign/dental-private/t/whatsapp/avatars/a.jpg?token=abc'),
  'URL-01: link assinado do nosso storage é reconhecido (vence em 7 dias, não usar direto)'
);
assert(!isOurSignedStorageUrl('https://pps.whatsapp.net/v/t61/abc.jpg'), 'URL-02: link do WhatsApp não é link assinado nosso');
assert(!isOurSignedStorageUrl(null), 'URL-03: sem link');

// Quem nunca tentou buscar a foto
assert(needsAvatarSync({ ...base, profile_pic_status: 'pending' }, NOW), 'SYNC-01: pendente sem tentativa → busca');
assert(needsAvatarSync({ ...base }, NOW), 'SYNC-02: sem status → busca');
// Tentou há pouco
assert(!needsAvatarSync({ ...base, profile_pic_status: 'pending', profile_pic_last_attempt_at: hoursAgo(2) }, NOW), 'SYNC-03: tentou há 2 h → espera');
assert(needsAvatarSync({ ...base, profile_pic_status: 'pending', profile_pic_last_attempt_at: hoursAgo(25) }, NOW), 'SYNC-04: tentou há 25 h → tenta de novo');
// Pessoa sem foto no WhatsApp
assert(!needsAvatarSync({ ...base, profile_pic_status: 'no_photo', profile_pic_last_attempt_at: hoursAgo(48) }, NOW), 'SYNC-05: sem foto há 2 dias → não insiste');
assert(needsAvatarSync({ ...base, profile_pic_status: 'no_photo', profile_pic_last_attempt_at: hoursAgo(24 * 8) }, NOW), 'SYNC-06: sem foto há 8 dias → confere de novo');
// Foto já guardada
const synced = { ...base, profile_pic_status: 'synced', profile_pic_storage_path: 't/whatsapp/avatars/ctc_1.jpg' };
assert(!needsAvatarSync({ ...synced, profile_pic_last_attempt_at: hoursAgo(24 * 10) }, NOW), 'SYNC-07: foto guardada há 10 dias → não busca (o link novo sai do caminho guardado)');
assert(needsAvatarSync({ ...synced, profile_pic_last_attempt_at: hoursAgo(24 * 31) }, NOW), 'SYNC-08: foto guardada há 31 dias → atualiza');
// Grupos / números estranhos nunca disparam busca
assert(!needsAvatarSync({ id: 'g', whatsapp_number: '120363012345678901234' }, NOW), 'SYNC-09: grupo não busca foto de pessoa');
assert(!needsAvatarSync({ id: 'x', whatsapp_number: '' }, NOW), 'SYNC-10: sem número não busca');
assert(!needsAvatarSync({ id: '', whatsapp_number: '5534999998888' }, NOW), 'SYNC-11: sem contato não busca');

// Fiação: todo lugar que mostra foto usa o componente que gera link novo pelo caminho guardado
const files = [
  'src/components/WhatsApp/WhatsAppSidebar.tsx',
  'src/components/WhatsApp/WhatsAppChatArea.tsx',
  'src/components/WhatsApp/WhatsAppKanban.tsx',
  'src/components/WhatsApp/WhatsAppContextDrawer.tsx',
  'src/components/WhatsApp/EditContactModal.tsx',
];
for (const f of files) {
  const src = readFileSync(resolve(f), 'utf8');
  assert(!/<img\s+src=\{(contact|ctc)\??\.profile_pic_url\}/.test(src) && !/src=\{(contact|ctc)\.profile_pic_url\}/.test(src), `WIRE: ${f} não usa mais o link gravado direto no <img>`);
  assert(src.includes('profile_pic_storage_path'), `WIRE: ${f} passa o caminho guardado da foto`);
}
const avatars = readFileSync(resolve('src/lib/whatsappAvatars.ts'), 'utf8');
assert(avatars.includes('createSignedUrls'), 'WIRE: links gerados em lote (uma chamada para várias fotos)');
assert(avatars.includes("status === 'connected'"), 'WIRE: só busca foto nova com o WhatsApp da clínica conectado');

console.log('\n🎉 TODOS OS TESTES DE FOTOS DOS CONTATOS PASSARAM!');
