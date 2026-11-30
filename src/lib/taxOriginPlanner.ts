import type { Sale, SaleInstallment } from '../types';
import { getInstallmentGrossReceived } from './cardFees';
import { isTaxableForCarneLeao } from './fiscalClassification';

/**
 * Planejador CPF × CNPJ: dado o limite de receita do mês que o Carnê-Leão comporta SEM imposto, sugere quais
 * vendas (clientes) ficam como CPF (recibo) e quais vão para CNPJ (nota fiscal). Lógica pura, sem banco.
 *
 * Regras:
 *  - Só entram vendas em formas de pagamento que seguem a regra normal (Pix, cartão, transferência, boleto).
 *    Dinheiro fica de fora: tem regra própria de documento (não gera nota; no CPF depende de o paciente pedir recibo).
 *  - Venda com recibo (Receita Saúde) EMITIDO ou nota fiscal EMITIDA fica TRAVADA: não muda de origem, mas o que
 *    já está no CPF travado consome o limite.
 *  - Valores em centavos inteiros.
 */

export type PlannerOrigin = 'CPF' | 'CNPJ';
export type PlannerStrategy = 'MENOS_CLIENTES' | 'MAIS_CLIENTES';

export interface PlannerCandidate {
  saleId: string;
  patientName: string;
  procedureName: string;
  /** Receita da venda que cai no mês (recebido no mês ou a receber com vencimento no mês). */
  amount: number;
  origin: PlannerOrigin;
  locked: boolean;
  lockedReason?: string;
}

const toCents = (v: number): number => Math.round((v + Number.EPSILON) * 100);
const fromCents = (c: number): number => c / 100;

const CASH = 'DINHEIRO';

function isPendingStatus(status: SaleInstallment['status']): boolean {
  return status !== 'RECEBIDO' && status !== 'CANCELADO';
}

/** Vendas que entram no planejamento do mês (YYYY-MM), com o valor que cai no mês. */
export function buildPlannerCandidates(sales: readonly Sale[], monthKey: string): PlannerCandidate[] {
  const out: PlannerCandidate[] = [];
  for (const sale of sales) {
    const installments = sale.installments || [];
    // Dinheiro fica fora do planejamento (regra própria de documento).
    if (sale.paymentMethod === CASH || installments.some((i) => i.paymentMethod === CASH)) continue;

    let cents = 0;
    for (const inst of installments) {
      if (!isTaxableForCarneLeao(inst.fiscalClassification, inst.documentRequested)) continue;
      if (inst.status === 'RECEBIDO') {
        if (inst.paymentDate?.startsWith(monthKey)) cents += toCents(getInstallmentGrossReceived(inst));
      } else if (isPendingStatus(inst.status) && inst.dueDate?.startsWith(monthKey)) {
        cents += toCents(inst.value || 0);
      }
    }
    if (cents <= 0) continue;

    let locked = false;
    let lockedReason: string | undefined;
    if (sale.taxOrigin === 'CPF' && installments.some((i) => i.receitaSaudeStatus === 'EMITIDO')) {
      locked = true;
      lockedReason = 'Recibo (Receita Saúde) já emitido';
    } else if (sale.taxOrigin === 'CNPJ' && (sale.nfseStatus === 'EMITIDA' || Boolean(sale.nfseNumber?.trim()))) {
      locked = true;
      lockedReason = 'Nota fiscal já emitida';
    }

    out.push({
      saleId: sale.id,
      patientName: sale.patientName,
      procedureName: sale.procedureName,
      amount: fromCents(cents),
      origin: sale.taxOrigin,
      locked,
      lockedReason,
    });
  }
  return out;
}

/**
 * Receita CPF do mês que NÃO entra no planejamento (ex.: dinheiro com recibo pedido) mas consome o limite do
 * Carnê-Leão. Mesma regra de mês dos candidatos (recebido no mês ou a receber com vencimento no mês).
 */
export function computeOutsideCpfRevenue(sales: readonly Sale[], monthKey: string, excludeSaleIds: ReadonlySet<string>): number {
  let cents = 0;
  for (const sale of sales) {
    if (sale.taxOrigin !== 'CPF' || excludeSaleIds.has(sale.id)) continue;
    for (const inst of sale.installments || []) {
      if (!isTaxableForCarneLeao(inst.fiscalClassification, inst.documentRequested)) continue;
      if (inst.status === 'RECEBIDO') {
        if (inst.paymentDate?.startsWith(monthKey)) cents += toCents(getInstallmentGrossReceived(inst));
      } else if (isPendingStatus(inst.status) && inst.dueDate?.startsWith(monthKey)) {
        cents += toCents(inst.value || 0);
      }
    }
  }
  return fromCents(cents);
}

export interface PlannerSelection {
  /** saleId -> origem final sugerida/escolhida. */
  [saleId: string]: PlannerOrigin;
}

/**
 * Sugere a origem de cada venda para caber no limite.
 *  - MENOS_CLIENTES: do maior valor para o menor; entra quem couber (poucos clientes, valores maiores).
 *  - MAIS_CLIENTES: do menor para o maior (mais clientes no recibo); depois completa a sobra com o maior que couber.
 * Vendas travadas mantêm a origem; o que já está no CPF travado consome o limite.
 */
export function planTaxOrigins(
  candidates: readonly PlannerCandidate[],
  limit: number,
  strategy: PlannerStrategy
): PlannerSelection {
  const limitC = Math.max(0, toCents(limit));
  const selection: PlannerSelection = {};
  let fixedCpfC = 0;
  const movable: PlannerCandidate[] = [];
  for (const c of candidates) {
    if (c.locked) {
      selection[c.saleId] = c.origin;
      if (c.origin === 'CPF') fixedCpfC += toCents(c.amount);
    } else {
      movable.push(c);
      selection[c.saleId] = 'CNPJ';
    }
  }

  let roomC = Math.max(0, limitC - fixedCpfC);
  const byDesc = [...movable].sort((a, b) => b.amount - a.amount || a.patientName.localeCompare(b.patientName, 'pt-BR'));
  const byAsc = [...movable].sort((a, b) => a.amount - b.amount || a.patientName.localeCompare(b.patientName, 'pt-BR'));

  const take = (list: PlannerCandidate[]) => {
    for (const c of list) {
      if (selection[c.saleId] === 'CPF') continue;
      const cents = toCents(c.amount);
      if (cents <= roomC) {
        selection[c.saleId] = 'CPF';
        roomC -= cents;
      }
    }
  };

  if (strategy === 'MENOS_CLIENTES') {
    take(byDesc);
  } else {
    take(byAsc);
    take(byDesc); // completa a sobra com o maior valor que ainda couber
  }
  return selection;
}

export interface PlannerSummary {
  limit: number;
  cpfTotal: number;
  cnpjTotal: number;
  cpfClients: number;
  cnpjClients: number;
  /** limite − total no CPF: positivo = ainda cabe; negativo = passou do limite (gera imposto). */
  room: number;
  overLimit: boolean;
  changes: number;
}

export function summarizeSelection(
  candidates: readonly PlannerCandidate[],
  selection: PlannerSelection,
  limit: number
): PlannerSummary {
  let cpfC = 0;
  let cnpjC = 0;
  let cpfN = 0;
  let cnpjN = 0;
  let changes = 0;
  for (const c of candidates) {
    const to = c.locked ? c.origin : selection[c.saleId] || c.origin;
    if (to === 'CPF') {
      cpfC += toCents(c.amount);
      cpfN += 1;
    } else {
      cnpjC += toCents(c.amount);
      cnpjN += 1;
    }
    if (to !== c.origin) changes += 1;
  }
  const limitC = Math.max(0, toCents(limit));
  return {
    limit: fromCents(limitC),
    cpfTotal: fromCents(cpfC),
    cnpjTotal: fromCents(cnpjC),
    cpfClients: cpfN,
    cnpjClients: cnpjN,
    room: fromCents(limitC - cpfC),
    overLimit: cpfC > limitC,
    changes,
  };
}

/**
 * Devolve a venda com a nova origem, ajustando os campos que dependem dela:
 *  - CPF: recibos a emitir (Receita Saúde) e sem dados de nota fiscal;
 *  - CNPJ: nota fiscal a emitir e sem dados de Receita Saúde.
 * Vendas travadas (documento já emitido) são recusadas por quem chama (buildPlannerCandidates marca `locked`).
 */
export function applyTaxOriginToSale(sale: Sale, origin: PlannerOrigin): Sale {
  if (sale.taxOrigin === origin) return sale;
  const installments: SaleInstallment[] = (sale.installments || []).map((inst) => ({
    ...inst,
    receitaSaudeStatus: origin === 'CPF' ? 'A_EMITIR' : undefined,
    receitaSaudeId: origin === 'CPF' ? inst.receitaSaudeId : undefined,
    receitaSaudeEmittedAt: origin === 'CPF' ? inst.receitaSaudeEmittedAt : undefined,
    // Formas sem regra especial: o documento cobre a parcela inteira.
    fiscalCoveredAmount: undefined,
  }));
  return {
    ...sale,
    taxOrigin: origin,
    nfseStatus: origin === 'CNPJ' ? 'A_EMITIR' : undefined,
    nfseNumber: origin === 'CNPJ' ? sale.nfseNumber : undefined,
    nfseVerificationCode: origin === 'CNPJ' ? sale.nfseVerificationCode : undefined,
    nfseEmittedAt: origin === 'CNPJ' ? sale.nfseEmittedAt : undefined,
    installments,
  };
}
