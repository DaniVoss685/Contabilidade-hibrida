// "Paciente não pediu documento" só tira o valor do Carnê-Leão quando o recebimento é em DINHEIRO.
// Caso real (Bizone, out/2026): venda no CARTÃO de R$ 3.300 marcada como "sem documento" ficava fora do Carnê-Leão
// e o mês não batia com Receitas/Vendas. Rodar com: npx tsx tests/functional/carneLeaoDocumentRequestedMethod.test.ts
import { isInstallmentTaxableForCarneLeao } from '../../src/lib/fiscalClassification';
import { calculateCpfMonthlyTax } from '../../src/lib/taxEngine';
import { Sale, SaleInstallment, PaymentMethod } from '../../src/types';

let passed = 0;
function assert(condition: boolean, message: string) {
  if (!condition) {
    console.error(`❌ FAILED: ${message}`);
    throw new Error(message);
  }
  passed++;
  console.log(`✅ PASSED: ${message}`);
}

const mk = (id: string, method: PaymentMethod, value: number, instOver: Partial<SaleInstallment> = {}, saleMethod: PaymentMethod = method): Sale =>
  ({
    id, orgId: 'o', taxOrigin: 'CPF', patientId: 'p', patientName: 'P', patientCpf: '', payerIsBeneficiary: true,
    procedureName: 'Proc', description: '', totalValue: value, serviceDate: '2026-10-14', paymentMethod: saleMethod, installmentsCount: 1,
    installments: [{
      id: 'i_' + id, saleId: id, installmentNumber: 1, totalInstallments: 1, value, dueDate: '2026-10-14', paymentDate: '2026-10-14',
      status: 'RECEBIDO', amountReceived: value, paymentMethod: method, ...instOver,
    } as SaleInstallment],
    createdAt: '2026-10-14',
  }) as Sale;
const income = (sales: Sale[]) => calculateCpfMonthlyTax(sales, [], '2026-10', 2026).grossRevenueReceived;

console.log('\n=== 1. Regra por parcela ===');
{
  assert(isInstallmentTaxableForCarneLeao({ paymentMethod: 'CARTAO_CREDITO', documentRequested: false }) === true, 'cartão com "sem documento": entra no Carnê-Leão');
  assert(isInstallmentTaxableForCarneLeao({ paymentMethod: 'PIX', documentRequested: false }) === true, 'Pix com "sem documento": entra');
  assert(isInstallmentTaxableForCarneLeao({ paymentMethod: 'DINHEIRO', documentRequested: false }) === false, 'dinheiro sem documento: fica fora (regra da clínica)');
  assert(isInstallmentTaxableForCarneLeao({ paymentMethod: 'DINHEIRO', documentRequested: true }) === true, 'dinheiro com documento pedido: entra');
  assert(isInstallmentTaxableForCarneLeao({ documentRequested: false }, 'DINHEIRO') === false, 'parcela sem forma de pagamento: usa a da venda (dinheiro) e continua fora');
  assert(isInstallmentTaxableForCarneLeao({ documentRequested: false }, 'PIX') === true, 'parcela sem forma de pagamento: usa a da venda (Pix) e entra');
  assert(isInstallmentTaxableForCarneLeao({ documentRequested: false }) === false, 'sem nenhuma forma conhecida: mantém o comportamento antigo (fora)');
  assert(isInstallmentTaxableForCarneLeao({ paymentMethod: 'PIX', fiscalClassification: 'NAO_TRIBUTAVEL' }) === false, 'classificação fiscal NÃO tributável continua tirando da base');
}

console.log('\n=== 2. Efeito no Carnê-Leão do mês ===');
{
  const cartaoSemDoc = mk('a', 'CARTAO_CREDITO', 3300, { documentRequested: false });
  const pix = mk('b', 'PIX', 9560);
  const dinheiroSemDoc = mk('c', 'DINHEIRO', 500, { documentRequested: false });
  assert(income([cartaoSemDoc, pix]) === 12860, `cartão (R$ 3.300) + Pix (R$ 9.560) = R$ 12.860 no Carnê-Leão (obtido ${income([cartaoSemDoc, pix])})`);
  assert(income([cartaoSemDoc, pix, dinheiroSemDoc]) === 12860, 'o dinheiro sem documento continua fora do total');
}

console.log(`\n${passed} verificações passaram.`);
