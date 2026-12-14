/**
 * Sincronização do Plano de Contas entre usuários/aparelhos de uma mesma clínica.
 *
 * Problema que isto resolve: o plano de contas ficava só no localStorage do navegador de quem o editou. Uma conta
 * criada pela dona nunca chegava à funcionária (outro aparelho), que continuava vendo só o plano padrão.
 *
 * Modelo: no banco (df_system_preferences.chart_of_accounts) guardamos SÓ o que a clínica personalizou — contas novas
 * e alterações em contas padrão (ativar/desativar, renomear, flags). O plano padrão continua vindo do código, então
 * contas padrão novas do sistema continuam aparecendo para todo mundo.
 *
 * Funções puras (sem banco, sem tela), testáveis em tests/functional/chartOfAccountsSync.test.ts.
 */
import type { ExpenseCategory } from '../types';
import { isKnownDefaultChartName } from './businessProfile';

// Campos comparados (string para tolerar campos opcionais novos do plano, como os códigos do Carnê-Leão).
const ATTRS: string[] = [
  'code',
  'groupCode',
  'active',
  'dedutivelLivroCaixaPf',
  'impactaFatorRPj',
  'despesaOperacionalPj',
  'carneLeaoDeductiblePaymentCode',
  'carneLeaoNonDeductiblePaymentCode',
  'noticeText',
];

const norm = (v: unknown) => (v === undefined || v === null ? '' : v);

/** O que a clínica mudou em relação ao plano padrão (contas novas + alterações em contas padrão). */
export function chartCustomizations(categories: ExpenseCategory[], standard: ExpenseCategory[]): ExpenseCategory[] {
  const std = new Map(standard.map((c) => [c.id, c]));
  return categories.filter((c) => {
    const s = std.get(c.id);
    if (!s) return true; // conta criada pela clínica
    // Nome só conta como alteração se não for um nome padrão conhecido (relabel por especialidade não é personalização).
    if (c.name !== s.name && !isKnownDefaultChartName(c.id, c.name)) return true;
    return ATTRS.some((f) => norm((c as any)[f]) !== norm((s as any)[f]));
  });
}

export interface ChartMergeResult {
  merged: ExpenseCategory[];
  /** Personalizações a gravar no banco (só quando o banco está desatualizado em relação a este aparelho). */
  toPush: ExpenseCategory[] | null;
}

/**
 * Junta: plano padrão + personalizações do banco (`remote`) + contas criadas só neste aparelho (`local`).
 *  - `remote` null = banco ainda nunca recebeu o plano desta clínica: as personalizações DESTE aparelho viram a base
 *    (e sobem para o banco), para ninguém perder o que já criou antes desta correção.
 *  - `remote` existe: o banco manda nas contas que ele conhece; conta criada localmente e desconhecida do banco é mantida
 *    e sobe para o banco.
 * Nunca remove conta: o merge só acrescenta/atualiza.
 */
export function mergeChartOfAccounts(
  standard: ExpenseCategory[],
  remote: ExpenseCategory[] | null | undefined,
  local: ExpenseCategory[]
): ChartMergeResult {
  const byId = new Map<string, ExpenseCategory>(standard.map((c) => [c.id, c]));
  const order: string[] = standard.map((c) => c.id);
  const put = (c: ExpenseCategory) => {
    const base = byId.get(c.id);
    if (!base) order.push(c.id);
    byId.set(c.id, base ? { ...base, ...c } : c);
  };

  let needsPush = false;
  if (Array.isArray(remote)) {
    remote.forEach(put);
    const remoteIds = new Set(remote.map((c) => c.id));
    const stdIds = new Set(standard.map((c) => c.id));
    chartCustomizations(local, standard)
      .filter((c) => !remoteIds.has(c.id) && !stdIds.has(c.id))
      .forEach((c) => {
        put(c);
        needsPush = true;
      });
  } else {
    const mine = chartCustomizations(local, standard);
    mine.forEach(put);
    needsPush = mine.length > 0;
  }

  const merged = order.map((id) => byId.get(id)!).filter(Boolean);
  return { merged, toPush: needsPush ? chartCustomizations(merged, standard) : null };
}
