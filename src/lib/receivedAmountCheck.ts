import type { Sale } from '../types';
import { getInstallmentGrossReceived } from './cardFees';
import { isInstallmentTaxableForCarneLeao } from './fiscalClassification';

/**
 * Conferência: parcelas RECEBIDAS cujo valor recebido (bruto, já somada a taxa de cartão) é diferente do valor da
 * venda. É o sinal de que Receitas/Vendas e o Carnê-Leão estão contando números diferentes naquele mês.
 */
export interface ReceivedMismatch {
  saleId: string;
  patientName: string;
  /** Valor da venda/parcela (o que foi preenchido). */
  value: number;
  /** Quanto o Carnê-Leão está contando (bruto recebido). */
  received: number;
  /** received − value (negativo = está contando a menos). */
  diff: number;
}

const toCents = (v: number): number => Math.round((v + Number.EPSILON) * 100);

export function findReceivedAmountMismatches(sales: readonly Sale[], monthKey: string): ReceivedMismatch[] {
  const out: ReceivedMismatch[] = [];
  for (const sale of sales) {
    if (sale.taxOrigin !== 'CPF') continue;
    for (const inst of sale.installments || []) {
      if (inst.status !== 'RECEBIDO' || !inst.paymentDate?.startsWith(monthKey)) continue;
      if (!isInstallmentTaxableForCarneLeao(inst, sale.paymentMethod)) continue;
      const gross = toCents(getInstallmentGrossReceived(inst));
      const value = toCents(inst.value || 0);
      if (gross !== value) {
        out.push({
          saleId: sale.id,
          patientName: sale.patientName,
          value: value / 100,
          received: gross / 100,
          diff: (gross - value) / 100,
        });
      }
    }
  }
  return out;
}
