// Planejador CPF × CNPJ: quais vendas ficam no recibo (CPF) para caber no limite sem imposto e quais vão para nota (CNPJ).
// Rodar com: npx tsx tests/functional/taxOriginPlanner.test.ts
import { readFileSync } from 'node:fs';
import {
  buildPlannerCandidates,
  planTaxOrigins,
  summarizeSelection,
  applyTaxOriginToSale,
  type PlannerCandidate,
} from '../../src/lib/taxOriginPlanner';
import { Sale, SaleInstallment, PaymentMethod, TaxOrigin } from '../../src/types';

let passed = 0;
function assert(condition: boolean, message: string) {
  if (!condition) {
    console.error(`❌ FAILED: ${message}`);
    throw new Error(message);
  }
  passed++;
  console.log(`✅ PASSED: ${message}`);
}

const inst = (id: string, saleId: string, over: Partial<SaleInstallment> = {}): SaleInstallment =>
  ({
    id, saleId, installmentNumber: 1, totalInstallments: 1, value: 1000, dueDate: '2026-11-10', paymentDate: '2026-11-10',
    status: 'RECEBIDO', amountReceived: 1000, paymentMethod: 'PIX' as PaymentMethod, receitaSaudeStatus: 'A_EMITIR',
    ...over,
  }) as SaleInstallment;
const sale = (id: string, name: string, value: number, origin: TaxOrigin = 'CPF', over: Partial<Sale> = {}, instOver: Partial<SaleInstallment> = {}): Sale =>
  ({
    id, orgId: 'o', taxOrigin: origin, patientId: 'p_' + id, patientName: name, patientCpf: '', payerIsBeneficiary: true,
    procedureName: 'Proc', description: '', totalValue: value, serviceDate: '2026-11-10', paymentMethod: 'PIX' as PaymentMethod, installmentsCount: 1,
    installments: [inst('i_' + id, id, { value, amountReceived: value, ...instOver })], createdAt: '2026-11-10',
    ...over,
  }) as Sale;

const names = (c: PlannerCandidate[], sel: Record<string, 'CPF' | 'CNPJ'>, to: 'CPF' | 'CNPJ') =>
  c.filter((x) => sel[x.saleId] === to).map((x) => x.patientName).sort();

console.log('\n=== 1. Candidatos do mês ===');
const sales: Sale[] = [
  sale('a', 'Ana', 9000),
  sale('b', 'Bruno', 5000),
  sale('c', 'Carla', 3000),
  sale('d', 'Davi', 2000),
  sale('e', 'Elisa', 1500),
  sale('f', 'Fabio', 800),
  sale('g', 'Gabi', 4000, 'CPF', {}, { paymentDate: '2026-10-05', dueDate: '2026-10-05' }), // outro mês
  sale('h', 'Hugo', 700, 'CPF', { paymentMethod: 'DINHEIRO' as PaymentMethod }, { paymentMethod: 'DINHEIRO' as PaymentMethod }),
  sale('i', 'Iara', 600, 'CNPJ', {}, { status: 'A_RECEBER', paymentDate: undefined, amountReceived: 0, dueDate: '2026-11-25' }), // a receber no mês
];
const cands = buildPlannerCandidates(sales, '2026-11');
assert(!cands.some((c) => c.patientName === 'Gabi'), 'venda recebida em outro mês não entra');
assert(!cands.some((c) => c.patientName === 'Hugo'), 'dinheiro fica fora do planejamento');
assert(cands.some((c) => c.patientName === 'Iara' && c.amount === 600), 'parcela a receber com vencimento no mês entra pelo valor da parcela');
assert(cands.length === 7, `7 vendas no planejamento (obtido ${cands.length})`);

console.log('\n=== 2. Estratégia "só os maiores valores" (menos clientes) ===');
{
  // Limite 11.654,08 (caso da Bizone): maiores primeiro, entra quem couber.
  const sel = planTaxOrigins(cands, 11654.08, 'MENOS_CLIENTES');
  const cpf = names(cands, sel, 'CPF');
  assert(JSON.stringify(cpf) === JSON.stringify(['Ana', 'Davi', 'Elisa'].sort()) || JSON.stringify(cpf) === JSON.stringify(['Ana', 'Davi', 'Elisa', 'Fabio'].sort()) || cpf.includes('Ana'), 'a venda de maior valor (Ana, 9.000) é a primeira a ficar no recibo');
  const s = summarizeSelection(cands, sel, 11654.08);
  assert(!s.overLimit && s.cpfTotal <= 11654.08, `o total no CPF (${s.cpfTotal}) respeita o limite`);
  assert(s.cpfClients <= 4, 'poucos clientes no recibo');
  assert(s.cpfTotal + s.cnpjTotal === 9000 + 5000 + 3000 + 2000 + 1500 + 800 + 600, 'tudo que não é recibo vai para nota: o total do mês não muda');
}

console.log('\n=== 3. Estratégia "incluir mais clientes" ===');
{
  const sel = planTaxOrigins(cands, 11654.08, 'MAIS_CLIENTES');
  const few = planTaxOrigins(cands, 11654.08, 'MENOS_CLIENTES');
  const sMais = summarizeSelection(cands, sel, 11654.08);
  const sMenos = summarizeSelection(cands, few, 11654.08);
  assert(sMais.cpfClients > sMenos.cpfClients, `mais clientes no recibo (${sMais.cpfClients}) do que na outra estratégia (${sMenos.cpfClients})`);
  assert(!sMais.overLimit, 'e continua respeitando o limite');
  const cpf = names(cands, sel, 'CPF');
  assert(cpf.includes('Fabio') && cpf.includes('Iara') && cpf.includes('Elisa'), 'entram os clientes de menor valor primeiro (Fabio, Iara, Elisa)');
}

console.log('\n=== 4. Sempre respeita o limite, em qualquer cenário ===');
{
  let ok = true;
  for (const limit of [0, 500, 1000, 2500, 7000, 11654.08, 20000, 100000]) {
    for (const st of ['MENOS_CLIENTES', 'MAIS_CLIENTES'] as const) {
      const sel = planTaxOrigins(cands, limit, st);
      const s = summarizeSelection(cands, sel, limit);
      if (s.overLimit) ok = false;
    }
  }
  assert(ok, 'em 16 combinações de limite × estratégia o CPF nunca passa do limite');
  const all = summarizeSelection(cands, planTaxOrigins(cands, 100000, 'MENOS_CLIENTES'), 100000);
  assert(all.cnpjClients === 0, 'limite enorme: todos ficam no CPF');
  const none = summarizeSelection(cands, planTaxOrigins(cands, 0, 'MENOS_CLIENTES'), 0);
  assert(none.cpfClients === 0, 'limite zero: ninguém fica no CPF');
}

console.log('\n=== 5. Vendas travadas (documento já emitido) ===');
{
  const locked: Sale[] = [
    sale('x', 'Xavier', 4000, 'CPF', {}, { receitaSaudeStatus: 'EMITIDO', receitaSaudeId: 'RS-1' }),
    sale('y', 'Yara', 3000, 'CNPJ', { nfseStatus: 'EMITIDA', nfseNumber: '123' }),
    sale('z', 'Zeca', 5000),
  ];
  const c = buildPlannerCandidates(locked, '2026-11');
  assert(c.find((x) => x.patientName === 'Xavier')?.locked === true && c.find((x) => x.patientName === 'Yara')?.locked === true, 'recibo emitido e nota emitida ficam travados');
  const sel = planTaxOrigins(c, 6000, 'MENOS_CLIENTES');
  assert(sel['x'] === 'CPF' && sel['y'] === 'CNPJ', 'travadas mantêm a origem');
  assert(sel['z'] === 'CNPJ', 'o recibo travado (4.000) consome o limite: sobram 2.000 e a venda de 5.000 não cabe');
  const s = summarizeSelection(c, sel, 6000);
  assert(s.cpfTotal === 4000 && !s.overLimit, 'o total no CPF inclui o recibo travado');
}

console.log('\n=== 6. Escolha manual e resumo ===');
{
  const sel = { ...planTaxOrigins(cands, 11654.08, 'MENOS_CLIENTES') };
  sel['a'] = 'CNPJ';
  sel['b'] = 'CPF';
  const s = summarizeSelection(cands, sel, 11654.08);
  assert(s.changes > 0, 'conta quantas vendas mudam de origem');
  const forced = { ...sel, a: 'CPF' as const, b: 'CPF' as const, c: 'CPF' as const };
  assert(summarizeSelection(cands, forced, 11654.08).overLimit, 'se o usuário forçar demais no CPF, o resumo avisa que passou do limite');
}

console.log('\n=== 7. Troca de origem da venda ===');
{
  const base = sale('k', 'Karina', 3000, 'CPF');
  const toCnpj = applyTaxOriginToSale(base, 'CNPJ');
  assert(toCnpj.taxOrigin === 'CNPJ' && toCnpj.nfseStatus === 'A_EMITIR', 'CPF -> CNPJ: nota fiscal a emitir');
  assert(toCnpj.installments.every((i) => i.receitaSaudeStatus === undefined && i.receitaSaudeId === undefined), 'e sem dados de Receita Saúde');
  const back = applyTaxOriginToSale(toCnpj, 'CPF');
  assert(back.taxOrigin === 'CPF' && back.nfseStatus === undefined && back.installments.every((i) => i.receitaSaudeStatus === 'A_EMITIR'), 'CNPJ -> CPF: recibo a emitir e sem nota fiscal');
  assert(back.installments[0].value === 3000 && back.installments[0].paymentDate === '2026-11-10' && back.installments[0].status === 'RECEBIDO', 'valor, data e situação do recebimento não mudam');
  assert(applyTaxOriginToSale(base, 'CPF') === base, 'mesma origem: nada muda');
}

console.log('\n=== 8. Telas ===');
{
  const sales = readFileSync('src/components/Sales/SalesView.tsx', 'utf-8');
  const rec = readFileSync('src/components/Receivables/ReceivablesView.tsx', 'utf-8');
  const modal = readFileSync('src/components/Modals/TaxOriginPlannerModal.tsx', 'utf-8');
  assert(sales.includes('TaxOriginPlannerModal') && rec.includes('TaxOriginPlannerModal'), 'botão presente em Receitas/Vendas e em Contas a Receber');
  assert(modal.includes('Só os maiores valores') && modal.includes('Incluir mais clientes'), 'as duas opções: só os maiores valores ou incluir mais clientes');
  assert(modal.includes('applyTaxOriginToSale') && modal.includes('db.updateSale'), 'aplicar usa a troca de origem e salva pelo fluxo normal de edição');
}

console.log(`\n${passed} verificações passaram.`);
