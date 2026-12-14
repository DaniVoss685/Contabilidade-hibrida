// Plano de contas compartilhado entre usuários — lógica pura (mesmas funções usadas por db.ts).
// Rodar com: npx tsx tests/functional/chartOfAccountsSync.test.ts

import { INITIAL_CHART_OF_ACCOUNTS as STD } from '../../src/lib/chartOfAccountsData';
import { chartCustomizations, mergeChartOfAccounts } from '../../src/lib/chartOfAccountsSync';
import { applySpecialtyToChart } from '../../src/lib/businessProfile';
import type { ExpenseCategory } from '../../src/types';

function assert(condition: boolean, message: string) {
  if (!condition) {
    console.error(`❌ FAILED: ${message}`);
    throw new Error(message);
  }
  console.log(`✅ PASSED: ${message}`);
}

const custom = (id: string, name: string): ExpenseCategory => ({
  id, code: '08.99', groupCode: '08', groupName: '08 - Gestão Administrativa e Contábil', name,
  dedutivelLivroCaixaPf: 'SIM', impactaFatorRPj: false, despesaOperacionalPj: true, active: true,
});

console.log('====== PLANO DE CONTAS COMPARTILHADO ======\n');

// Dona cria uma conta no aparelho dela.
const novaConta = custom('cat_1790000000001', 'Assinatura do prontuário');
const donaLocal = [...STD, novaConta];

assert(chartCustomizations(STD, STD).length === 0, 'DIFF-01: plano padrão puro não tem personalização');
assert(chartCustomizations(donaLocal, STD).length === 1 && chartCustomizations(donaLocal, STD)[0].id === novaConta.id, 'DIFF-02: só a conta nova é personalização');
assert(chartCustomizations(applySpecialtyToChart(STD, { specialty: 'DERMATOLOGIA' }), STD).length === 0, 'DIFF-03: nome trocado pela especialidade NÃO conta como personalização');
const renomeada = STD.map((c) => (c.id === 'cat_01_01' ? { ...c, name: 'Folha da equipe' } : c));
assert(chartCustomizations(renomeada, STD).map((c) => c.id).join() === 'cat_01_01', 'DIFF-04: renomear conta padrão é personalização');
const desativada = STD.map((c) => (c.id === 'cat_02_01' ? { ...c, active: false } : c));
assert(chartCustomizations(desativada, STD).map((c) => c.id).join() === 'cat_02_01', 'DIFF-05: desativar conta padrão é personalização');

// 1ª sincronização (banco nunca recebeu o plano): o que a dona já criou sobe.
const first = mergeChartOfAccounts(STD, null, donaLocal);
assert(first.merged.some((c) => c.id === novaConta.id) && first.toPush?.length === 1, 'MERGE-01: banco vazio → conta da dona mantida e enviada ao banco');

// Funcionária (aparelho só com o padrão) recebe do banco.
const banco = chartCustomizations(first.merged, STD);
const func = mergeChartOfAccounts(STD, banco, STD);
assert(func.merged.some((c) => c.id === novaConta.id && c.name === 'Assinatura do prontuário'), 'MERGE-02: funcionária passa a ver a conta criada pela dona');
assert(func.toPush === null, 'MERGE-03: funcionária não reenvia nada (não sobrescreve o banco)');
assert(func.merged.length === STD.length + 1, 'MERGE-04: nada duplicado nem perdido');

// Funcionária sem personalização nenhuma + banco vazio não envia nada.
const vazio = mergeChartOfAccounts(STD, null, STD);
assert(vazio.toPush === null && vazio.merged.length === STD.length, 'MERGE-05: banco vazio e aparelho padrão → nada a enviar');

// Funcionária criou uma conta antiga só no aparelho dela + banco já tem a da dona → mantém as duas e sobe a dela.
const dela = custom('cat_1790000000002', 'Material de copa');
const dois = mergeChartOfAccounts(STD, banco, [...STD, dela]);
assert(dois.merged.some((c) => c.id === novaConta.id) && dois.merged.some((c) => c.id === dela.id), 'MERGE-06: conta criada só no aparelho continua existindo junto com a do banco');
assert(dois.toPush?.length === 2, 'MERGE-07: a conta local desconhecida sobe para o banco');

// Banco manda na conta que conhece (ex.: a dona desativou).
const bancoDesat = [{ ...novaConta, active: false }];
const m = mergeChartOfAccounts(STD, bancoDesat, [...STD, novaConta]);
assert(m.merged.find((c) => c.id === novaConta.id)!.active === false && m.toPush === null, 'MERGE-08: alteração gravada no banco prevalece sobre o aparelho');

// Conta padrão desativada no banco aparece desativada para todos.
const m2 = mergeChartOfAccounts(STD, [{ ...STD.find((c) => c.id === 'cat_02_01')!, active: false }], STD);
assert(m2.merged.find((c) => c.id === 'cat_02_01')!.active === false, 'MERGE-09: desativar conta padrão vale para todos');

// Ordem: padrão primeiro, contas novas no fim.
assert(m.merged[m.merged.length - 1].id === novaConta.id, 'MERGE-10: conta nova entra depois das padrão');

console.log('\n🎉 TODOS OS TESTES DO PLANO DE CONTAS COMPARTILHADO PASSARAM!');
