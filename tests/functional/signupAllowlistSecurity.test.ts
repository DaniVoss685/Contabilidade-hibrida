// Cadastro de clínica só para e-mails autorizados + blindagem de df_users (migration 20261215140000).
// Parte pura (status, e-mail, mensagens) + checagem estática de que a migration fecha as brechas
// e de que o app não deixa login "pela metade" quando o servidor recusa.
// Rodar com: npx tsx tests/functional/signupAllowlistSecurity.test.ts

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  getSignupAllowlistStatus,
  isValidSignupEmail,
  normalizeSignupEmail,
  sortSignupAllowlist,
  mapDbSignupAllowlistEntry,
  provisionDenialMessage,
  isAuthSignupBlockedError,
  SIGNUP_NOT_AUTHORIZED_MESSAGE,
  ACCOUNT_INACTIVE_MESSAGE,
  SIGNUP_ALLOWLIST_STATUS_LABEL,
} from '../../src/lib/signupAllowlist';

let passed = 0;
function assert(condition: boolean, message: string) {
  if (!condition) {
    console.error(`❌ FAILED: ${message}`);
    throw new Error(message);
  }
  passed++;
  console.log(`✅ PASSED: ${message}`);
}
const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');

// --- status
assert(getSignupAllowlistStatus({ usedAt: null, revokedAt: null }) === 'PENDING', 'sem uso nem revogação = aguardando');
assert(getSignupAllowlistStatus({ usedAt: '2026-12-15', revokedAt: null }) === 'USED', 'usado = clínica criada');
assert(getSignupAllowlistStatus({ usedAt: '2026-12-15', revokedAt: '2026-12-16' }) === 'REVOKED', 'revogado vence');
assert(SIGNUP_ALLOWLIST_STATUS_LABEL.PENDING === 'Aguardando cadastro', 'rótulo em português');

// --- e-mail
assert(normalizeSignupEmail('  Dr.Joao@Clinica.COM ') === 'dr.joao@clinica.com', 'normaliza e-mail');
assert(isValidSignupEmail('a@b.co'), 'aceita e-mail válido');
assert(!isValidSignupEmail('sem-arroba'), 'recusa sem @');
assert(!isValidSignupEmail('a@b'), 'recusa sem domínio');
assert(!isValidSignupEmail(''), 'recusa vazio');

// --- ordenação
const sorted = sortSignupAllowlist([
  { id: '1', email: 'r@x.com', createdAt: '2026-12-10', revokedAt: '2026-12-11' },
  { id: '2', email: 'u@x.com', createdAt: '2026-12-12', usedAt: '2026-12-13' },
  { id: '3', email: 'p-old@x.com', createdAt: '2026-12-01' },
  { id: '4', email: 'p-new@x.com', createdAt: '2026-12-14' },
]);
assert(sorted.map((e) => e.id).join(',') === '4,3,2,1', 'aguardando primeiro (recente antes), depois criadas, revogadas por último');

// --- mapeamento
const mapped = mapDbSignupAllowlistEntry({ id: 'x', email: 'a@b.com', created_at: 'c', used_tenant_name: 'Clínica X' });
assert(mapped.id === 'x' && mapped.usedTenantName === 'Clínica X' && mapped.revokedAt === null, 'mapeia linha do banco');

// --- mensagens
assert(provisionDenialMessage('SIGNUP_NOT_AUTHORIZED') === SIGNUP_NOT_AUTHORIZED_MESSAGE, 'mensagem de não autorizado');
assert(provisionDenialMessage('ACCOUNT_INACTIVE') === ACCOUNT_INACTIVE_MESSAGE, 'mensagem de desativado');
assert(provisionDenialMessage(undefined, 'x') === 'x', 'usa a mensagem do servidor quando não há código conhecido');
assert(isAuthSignupBlockedError('Database error saving new user'), 'reconhece recusa do gatilho do Auth');
assert(!isAuthSignupBlockedError('Password should be at least 6 characters'), 'não confunde outros erros');

// --- migration: brechas fechadas
const mig = read('../../supabase/migrations/20261215140000_signup_allowlist_and_df_users_hardening.sql');
const flat = mig.replace(/--.*$/gm, '');
assert(/ENABLE ROW LEVEL SECURITY/.test(flat) && /REVOKE ALL ON public\.df_signup_allowlist FROM anon, authenticated/.test(flat), 'lista com RLS e sem acesso direto pela API');
assert(/'SIGNUP_NOT_AUTHORIZED'/.test(flat) && /used_at IS NULL[\s\S]*FOR UPDATE/.test(flat), 'clínica nova só com autorização ainda não usada (com trava de concorrência)');
assert(/SET used_at = now\(\), used_tenant_id = v_new_tenant_id/.test(flat), 'autorização vira "usada" ao criar a clínica (uso único)');
assert(/'ACCOUNT_INACTIVE'/.test(flat) && !/SET auth_user_id = v_caller_auth_id,\s*is_active = true/.test(flat), 'usuário desativado não se reativa sozinho');
assert(!/UPDATE public\.df_tenants\s+SET is_active = true/.test(flat), 'RPC não reativa clínica desativada');
assert(/reconcile_or_provision_dental_user\(text, text, boolean\) FROM PUBLIC, anon/.test(flat), 'RPC fechada para anônimo');
assert(!/raw_user_meta_data->>'app', ''\) = 'dental_finance'/.test(flat), 'metadado do navegador não libera mais cadastro no Auth');
assert(/IN \('ponto_ctj', 'ponto', 'ponto_cartao'\)/.test(flat) && /allowed_emails/.test(flat) && /@noblefinance\.com/.test(flat), 'blocos de outros sistemas preservados no gatilho compartilhado');
const insertPolicy = flat.slice(flat.indexOf('CREATE POLICY df_users_insert_policy'), flat.indexOf('CREATE OR REPLACE FUNCTION public.fn_df_users_guard_privileged_fields'));
assert(insertPolicy.length > 0 && !/auth_user_id = auth\.uid\(\)\)\s*OR/.test(insertPolicy), 'fim da auto-inserção em qualquer clínica');
assert(/BEFORE INSERT OR UPDATE ON public\.df_users/.test(flat) && /NEW\.clinic_id IS DISTINCT FROM OLD\.clinic_id/.test(flat), 'dono de clínica não promove admin da plataforma nem move usuário de clínica');
assert(!/\bDELETE FROM\b|\bTRUNCATE\b|DROP TABLE/i.test(flat), 'migration sem DELETE/TRUNCATE/DROP TABLE');

// --- app: não deixa sessão pela metade
const dbSrc = read('../../src/lib/db.ts');
assert((dbSrc.match(/provisionDenialMessage\(/g) || []).length >= 2, 'cadastro e login usam a mesma mensagem de recusa');
assert((dbSrc.match(/supabase\.auth\.signOut\(\)/g) || []).length >= 2, 'recusa encerra a sessão do Auth');

console.log(`\n${passed} verificações passaram.`);
