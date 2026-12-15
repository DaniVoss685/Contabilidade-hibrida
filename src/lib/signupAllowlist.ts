/**
 * Cadastro de clínica só para e-mails autorizados pelo escritório.
 * Fonte de verdade: tabela df_signup_allowlist + RPCs (migration 20261215140000).
 * Aqui fica só a lógica pura usada pela tela e pelos testes.
 */

export interface SignupAllowlistEntry {
  id: string;
  email: string;
  note?: string | null;
  createdAt: string;
  createdByName?: string | null;
  usedAt?: string | null;
  usedTenantId?: string | null;
  usedTenantName?: string | null;
  revokedAt?: string | null;
}

export type SignupAllowlistStatus = 'PENDING' | 'USED' | 'REVOKED';

export const SIGNUP_ALLOWLIST_STATUS_LABEL: Record<SignupAllowlistStatus, string> = {
  PENDING: 'Aguardando cadastro',
  USED: 'Clínica criada',
  REVOKED: 'Revogado',
};

export function getSignupAllowlistStatus(entry: Pick<SignupAllowlistEntry, 'usedAt' | 'revokedAt'>): SignupAllowlistStatus {
  if (entry.revokedAt) return 'REVOKED';
  if (entry.usedAt) return 'USED';
  return 'PENDING';
}

export function normalizeSignupEmail(raw: string): string {
  return (raw || '').trim().toLowerCase();
}

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export function isValidSignupEmail(raw: string): boolean {
  return EMAIL_RE.test(normalizeSignupEmail(raw));
}

/** Ordem da lista: aguardando primeiro, depois criadas, revogadas por último; mais recentes antes. */
export function sortSignupAllowlist(entries: SignupAllowlistEntry[]): SignupAllowlistEntry[] {
  const rank: Record<SignupAllowlistStatus, number> = { PENDING: 0, USED: 1, REVOKED: 2 };
  return [...entries].sort((a, b) => {
    const r = rank[getSignupAllowlistStatus(a)] - rank[getSignupAllowlistStatus(b)];
    if (r !== 0) return r;
    return (b.createdAt || '').localeCompare(a.createdAt || '');
  });
}

export function mapDbSignupAllowlistEntry(row: any): SignupAllowlistEntry {
  return {
    id: String(row?.id ?? ''),
    email: String(row?.email ?? ''),
    note: row?.note ?? null,
    createdAt: row?.created_at ?? '',
    createdByName: row?.created_by_name ?? null,
    usedAt: row?.used_at ?? null,
    usedTenantId: row?.used_tenant_id ?? null,
    usedTenantName: row?.used_tenant_name ?? null,
    revokedAt: row?.revoked_at ?? null,
  };
}

/** Mensagens mostradas quando o servidor recusa criar/entrar. */
export const SIGNUP_NOT_AUTHORIZED_MESSAGE =
  'Este e-mail não está autorizado a criar uma clínica. Fale com o escritório ContaJu para liberar o seu acesso.';
export const ACCOUNT_INACTIVE_MESSAGE =
  'Seu acesso está desativado. Fale com o responsável pela clínica.';

export type ProvisionDenialCode = 'SIGNUP_NOT_AUTHORIZED' | 'ACCOUNT_INACTIVE' | 'PROFILE_LINKED_ELSEWHERE';

export function provisionDenialMessage(code?: string | null, fallback?: string | null): string {
  if (code === 'SIGNUP_NOT_AUTHORIZED') return SIGNUP_NOT_AUTHORIZED_MESSAGE;
  if (code === 'ACCOUNT_INACTIVE') return ACCOUNT_INACTIVE_MESSAGE;
  return fallback || 'Não foi possível liberar o seu acesso. Fale com o suporte.';
}

/**
 * O gatilho do Supabase Auth recusa e-mail não autorizado ANTES de criar o login;
 * o Supabase devolve isso como "Database error saving new user".
 */
export function isAuthSignupBlockedError(message?: string | null): boolean {
  const m = (message || '').toLowerCase();
  return m.includes('database error saving new user') || m.includes('não está autorizado para cadastro');
}
