// 1) Despesas por período em regime de CAIXA (bate com o Dashboard);
// 2) despesa de categoria CONDICIONAL: quem lança decide Sim/Não/Decidir depois no Livro Caixa.
// Rodar com: npx tsx tests/functional/expensePeriodAndConditional.test.ts
import { readFileSync } from 'node:fs';
import { expenseBelongsToPeriod } from '../../src/lib/periodFilters';
import { calculateCpfMonthlyTax } from '../../src/lib/taxEngine';
import { Expense } from '../../src/types';

let passed = 0;
function assert(condition: boolean, message: string) {
  if (!condition) {
    console.error(`❌ FAILED: ${message}`);
    throw new Error(message);
  }
  passed++;
  console.log(`✅ PASSED: ${message}`);
}

const exp = (id: string, over: Partial<Expense>): Expense =>
  ({
    id, entity: 'CPF', value: 100, status: 'PAGO', paymentDate: '2026-11-10', dueDate: '2026-11-10', competenceDate: '2026-11-01',
    dedutivelLivroCaixaPf: 'SIM', description: 'x', supplierName: 'f',
    ...over,
  }) as unknown as Expense;

console.log('\n=== 1. Período em regime de caixa ===');
{
  // Caso real da Bizone: despesa PAGA em agosto com vencimento/competência em novembro inflava a tela de Despesas.
  const pagaAgostoVenceNov = exp('a', { value: 10980.14, paymentDate: '2026-08-01', dueDate: '2026-11-25', competenceDate: '2026-11-01' });
  assert(!expenseBelongsToPeriod(pagaAgostoVenceNov, '2026-11'), 'paga em agosto NÃO aparece em novembro, mesmo com vencimento em novembro');
  assert(expenseBelongsToPeriod(pagaAgostoVenceNov, '2026-08'), 'aparece em agosto (mês em que foi paga)');
  const pagaNovVenceDez = exp('b', { paymentDate: '2026-11-20', dueDate: '2026-12-05', competenceDate: '2026-12-01' });
  assert(expenseBelongsToPeriod(pagaNovVenceDez, '2026-11') && !expenseBelongsToPeriod(pagaNovVenceDez, '2026-12'), 'paga em novembro (vence em dezembro): só em novembro');
  const aberta = exp('c', { status: 'A_PAGAR', paymentDate: undefined, dueDate: '2026-11-28', competenceDate: '2026-11-01' });
  assert(expenseBelongsToPeriod(aberta, '2026-11'), 'em aberto aparece no mês do vencimento/competência');
  const abertaVencDez = exp('d', { status: 'A_PAGAR', paymentDate: undefined, dueDate: '2026-12-10', competenceDate: '2026-12-01' });
  assert(!expenseBelongsToPeriod(abertaVencDez, '2026-11') && expenseBelongsToPeriod(abertaVencDez, '2026-12'), 'em aberto de dezembro não aparece em novembro');
  assert(expenseBelongsToPeriod(pagaNovVenceDez, '2026'), 'o ano inteiro (2026) inclui as despesas pagas no ano');

  // Totais: a lista do mês bate com a soma por data de pagamento (o que o Dashboard mostra).
  const all = [pagaAgostoVenceNov, pagaNovVenceDez, aberta, exp('e', { value: 7771.32 }), exp('f', { value: 2870.23, entity: 'CNPJ' })];
  const doMes = all.filter((e) => expenseBelongsToPeriod(e, '2026-11') && e.status === 'PAGO');
  const caixa = all.filter((e) => e.status === 'PAGO' && e.paymentDate?.startsWith('2026-11'));
  const soma = (l: Expense[]) => Math.round(l.reduce((t, e) => t + e.value, 0) * 100) / 100;
  assert(soma(doMes) === soma(caixa), `pagas do mês na tela de Despesas = soma por data de pagamento (${soma(doMes)})`);
}

console.log('\n=== 2. Condicional: a decisão de quem lança vale no Carnê-Leão ===');
{
  const mk = (dl: 'SIM' | 'NAO' | 'CONDICIONAL', value = 1000) => exp('x_' + dl, { dedutivelLivroCaixaPf: dl, value });
  const lc = (list: Expense[]) => calculateCpfMonthlyTax([], list, '2026-11', 2026).monthlyCalculation.despesasLivroCaixaMes;
  assert(lc([mk('SIM')]) === 1000, 'decidida como Sim: entra no Livro Caixa');
  assert(lc([mk('NAO')]) === 0, 'decidida como Não: fica fora do Livro Caixa');
  assert(lc([mk('CONDICIONAL')]) === 1000, 'Decidir depois (condicional): por enquanto conta como Sim (comportamento anterior preservado)');
  assert(lc([mk('SIM', 500), mk('NAO', 300), mk('CONDICIONAL', 200)]) === 700, 'mistura: Sim 500 + condicional 200 = 700; o Não (300) fica fora');
}

console.log('\n=== 3. Telas ===');
{
  const modal = readFileSync('src/components/Modals/NewExpenseModal.tsx', 'utf-8');
  const app = readFileSync('src/App.tsx', 'utf-8');
  assert(modal.includes('data-testid="conditional-decision"') && modal.includes('Esta despesa entra no Livro Caixa (Carnê-Leão)?'), 'o cadastro da despesa pergunta se a condicional entra no Livro Caixa');
  assert(modal.includes('conditional-option-${opt.value}') && modal.includes("'Sim, é dedutível'") && modal.includes("'Não entra'") && modal.includes("'Decidir depois'"), 'três opções: Sim, Não, Decidir depois');
  assert(/entity === 'CPF' && !isOverridden/.test(modal), 'só aparece para despesa de pessoa física e sem alteração manual');
  assert(app.includes('expenseBelongsToPeriod(exp, periodPrefix)'), 'a tela de Despesas usa o filtro em regime de caixa');
}

console.log(`\n${passed} verificações passaram.`);
