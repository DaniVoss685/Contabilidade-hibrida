// Escolher o procedimento preenche o preço de TABELA, mas nunca pode sobrescrever o valor que a pessoa digitou.
// Ex.: tabela R$ 500, lançado R$ 750 => continua R$ 750.
// Rodar com: npx tsx tests/functional/procedurePriceFill.test.ts
import { readFileSync } from 'node:fs';
import { shouldFillFromCatalog } from '../../src/lib/procedurePriceFill';

let passed = 0;
function assert(condition: boolean, message: string) {
  if (!condition) {
    console.error(`❌ FAILED: ${message}`);
    throw new Error(message);
  }
  passed++;
  console.log(`✅ PASSED: ${message}`);
}

console.log('\n=== 1. Regra de preenchimento ===');
{
  assert(shouldFillFromCatalog({ currentValue: 0, touchedByUser: false }) === true, 'valor vazio: o preço de tabela preenche');
  assert(shouldFillFromCatalog({ currentValue: 750, touchedByUser: true, previousCatalogPrice: 500 }) === false, 'digitou R$ 750 (tabela R$ 500): NÃO sobrescreve');
  assert(shouldFillFromCatalog({ currentValue: 0, touchedByUser: true }) === false, 'digitou e apagou (zero): respeita, não puxa a tabela sozinho');
  assert(shouldFillFromCatalog({ currentValue: 500, touchedByUser: false, previousCatalogPrice: 500 }) === true, 'valor ainda é a tabela do procedimento anterior: acompanha a nova tabela');
  assert(shouldFillFromCatalog({ currentValue: 750, touchedByUser: false, previousCatalogPrice: 500 }) === false, 'valor diferente da tabela anterior (veio de outro lugar): não sobrescreve');
  assert(shouldFillFromCatalog({ currentValue: 750, touchedByUser: false }) === false, 'valor já preenchido sem tabela anterior conhecida: não sobrescreve');
  assert(shouldFillFromCatalog({ currentValue: NaN, touchedByUser: false }) === true, 'valor inválido é tratado como vazio');
  assert(shouldFillFromCatalog({ currentValue: 500.004, touchedByUser: false, previousCatalogPrice: 500 }) === true, 'diferença de meio centavo conta como igual à tabela');
}

console.log('\n=== 2. Sequência real: lança R$ 750 e depois escolhe/troca o procedimento ===');
{
  // tabela: Clareamento 500, Limpeza 200
  const table = { clareamento: 500, limpeza: 200 };
  // Fluxo A: escolhe Clareamento (valor 0) -> 500; digita 750; troca para Limpeza -> mantém 750.
  let value = 0;
  let touched = false;
  let prev: number | undefined;
  const select = (price: number) => {
    if (shouldFillFromCatalog({ currentValue: value, touchedByUser: touched, previousCatalogPrice: prev })) value = price;
    prev = price;
  };
  select(table.clareamento);
  assert(value === 500, 'ao escolher Clareamento o valor vem da tabela (R$ 500)');
  value = 750; touched = true;
  select(table.limpeza);
  assert(value === 750, 'depois de digitar R$ 750, trocar o procedimento mantém R$ 750');
  // Fluxo B: digita primeiro R$ 750 e só depois escolhe o procedimento.
  value = 750; touched = true; prev = undefined;
  select(table.clareamento);
  assert(value === 750, 'digitou R$ 750 ANTES de escolher o procedimento: continua R$ 750 (o caso reportado)');
  // Fluxo C: não mexeu no valor e troca de procedimento: acompanha a tabela.
  value = 0; touched = false; prev = undefined;
  select(table.clareamento);
  select(table.limpeza);
  assert(value === 200, 'sem mexer no valor, trocar de procedimento acompanha a nova tabela (R$ 200)');
}

console.log('\n=== 3. Telas usam a regra ===');
{
  const sale = readFileSync('src/components/Modals/NewSaleModal.tsx', 'utf-8');
  const apt = readFileSync('src/components/Appointments/AppointmentModal.tsx', 'utf-8');
  const bud = readFileSync('src/components/Budgets/BudgetModal.tsx', 'utf-8');
  for (const [name, src] of [['Nova Receita', sale], ['Agenda', apt], ['Orçamento', bud]] as const) {
    assert(src.includes('shouldFillFromCatalog('), `${name}: usa a regra que respeita o valor digitado`);
  }
  assert(sale.includes('setValueTouched(true)') && sale.includes('touchedByUser: valueTouched'), 'Nova Receita: marca o valor como digitado e consulta a regra');
  assert(sale.includes('initKeyRef.current === initKey'), 'Nova Receita: o formulário não é refeito no meio da digitação por atualizações em segundo plano');
  assert(apt.includes('setPriceTouched(true)'), 'Agenda: valor previsto digitado é respeitado');
}

console.log(`\n${passed} verificações passaram.`);
