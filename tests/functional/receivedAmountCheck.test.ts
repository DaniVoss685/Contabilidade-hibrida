// Conferência do valor recebido: acusa parcela RECEBIDA com valor recebido diferente do valor da venda.
// Rodar com: npx tsx tests/functional/receivedAmountCheck.test.ts
import { readFileSync } from 'node:fs';
import { findReceivedAmountMismatches } from '../../src/lib/receivedAmountCheck';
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

const mk = (id: string, name: string, value: number, over: Partial<SaleInstallment> = {}, method: PaymentMethod = 'PIX'): Sale =>
  ({
    id, orgId: 'o', taxOrigin: 'CPF', patientId: 'p', patientName: name, patientCpf: '', payerIsBeneficiary: true,
    procedureName: 'Proc', description: '', totalValue: value, serviceDate: '2026-09-10', paymentMethod: method, installmentsCount: 1,
    installments: [{
      id: 'i_' + id, saleId: id, installmentNumber: 1, totalInstallments: 1, value, dueDate: '2026-09-10', paymentDate: '2026-09-10',
      status: 'RECEBIDO', amountReceived: value, paymentMethod: method, ...over,
    } as SaleInstallment],
    createdAt: '2026-09-10',
  }) as Sale;

console.log('\n=== 1. Casos reais de setembro ===');
{
  const sales = [
    mk('c', 'CLAUDIO CESAR ALVES DA SILVA', 4000, { amountReceived: 3000 }),
    mk('p', 'PRISCILA DE JESUS DA SILVA SANTOS', 750, { amountReceived: 250 }),
    mk('ok', 'MARIA JOSE DA SILVA', 1700),
  ];
  const r = findReceivedAmountMismatches(sales, '2026-09');
  assert(r.length === 2, `acusa as 2 vendas com recebido diferente (obtido ${r.length})`);
  assert(r.find((x) => x.patientName.startsWith('CLAUDIO'))?.diff === -1000 && r.find((x) => x.patientName.startsWith('PRISCILA'))?.diff === -500, 'mostra quanto está contando a menos (R$ 1.000 e R$ 500)');
  assert(!r.some((x) => x.patientName.startsWith('MARIA')), 'venda correta não é acusada');
}

console.log('\n=== 2. Não acusa o que é normal ===');
{
  const card = mk('k', 'CARTAO', 1000, { amountReceived: 980, cardFeeAmount: 20 }, 'CARTAO_DEBITO');
  assert(findReceivedAmountMismatches([card], '2026-09').length === 0, 'cartão: recebido líquido + taxa = valor da venda, sem alerta');
  const dinheiroSemDoc = mk('d', 'DINHEIRO', 500, { amountReceived: 100, documentRequested: false }, 'DINHEIRO');
  assert(findReceivedAmountMismatches([dinheiroSemDoc], '2026-09').length === 0, 'dinheiro sem documento (fora do Carnê-Leão) não entra na conferência');
  const outroMes = mk('m', 'OUTRO MES', 500, { amountReceived: 100, paymentDate: '2026-10-05' });
  assert(findReceivedAmountMismatches([outroMes], '2026-09').length === 0, 'só confere o mês pedido');
  const pendente = mk('x', 'PENDENTE', 500, { status: 'A_RECEBER', amountReceived: 0, paymentDate: undefined });
  assert(findReceivedAmountMismatches([pendente], '2026-09').length === 0, 'parcela a receber não entra');
  const cnpj = { ...mk('n', 'CNPJ', 800, { amountReceived: 300 }), taxOrigin: 'CNPJ' } as Sale;
  assert(findReceivedAmountMismatches([cnpj], '2026-09').length === 0, 'a conferência é do Carnê-Leão (PF)');
}

console.log('\n=== 3. Telas ===');
{
  const modal = readFileSync('src/components/Dashboard/LivroCaixaExcessModal.tsx', 'utf-8');
  const dash = readFileSync('src/components/Dashboard/DashboardView.tsx', 'utf-8');
  assert(modal.includes('o Carnê-Leão está contando um valor diferente do valor da venda') && modal.includes('Contas a Receber'), 'o detalhe do excesso mostra o alerta com a orientação');
  assert(dash.includes('findReceivedAmountMismatches(') && dash.includes('mismatchesByMonth={mismatchesByMonth}'), 'Dashboard calcula a conferência de cada mês e passa para o detalhe');
}

console.log(`\n${passed} verificações passaram.`);
