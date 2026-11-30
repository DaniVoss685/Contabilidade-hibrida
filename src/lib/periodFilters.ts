import type { Expense } from '../types';

/**
 * Despesa pertence ao período (YYYY-MM ou YYYY)? REGIME DE CAIXA:
 *  - paga: só no período em que foi PAGA (data de pagamento). Antes, uma despesa paga em agosto com vencimento em
 *    novembro aparecia também em novembro, e o total de Despesas não batia com o Dashboard;
 *  - em aberto: no período da competência ou do vencimento.
 */
export function expenseBelongsToPeriod(
  exp: Pick<Expense, 'status' | 'paymentDate' | 'competenceDate' | 'dueDate'>,
  periodPrefix: string
): boolean {
  if (exp.status === 'PAGO' && exp.paymentDate) return exp.paymentDate.startsWith(periodPrefix);
  return Boolean(
    (exp.competenceDate && exp.competenceDate.startsWith(periodPrefix)) ||
      (exp.dueDate && exp.dueDate.startsWith(periodPrefix))
  );
}
