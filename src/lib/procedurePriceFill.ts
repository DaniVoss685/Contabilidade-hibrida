/**
 * Escolher (ou trocar) o procedimento pode PREENCHER o valor com o preço de tabela, mas nunca pode sobrescrever
 * um valor que a pessoa já digitou/definiu. Ex.: tabela R$ 500, lançado R$ 750 => continua R$ 750.
 *
 * Só preenche quando:
 *  - o valor está vazio/zero; ou
 *  - o valor ainda é exatamente o preço de tabela do procedimento ANTERIOR (nunca foi mexido), então acompanha o novo.
 * Valor digitado pela pessoa (touchedByUser) ou carregado de uma receita/orçamento existente nunca é trocado.
 */
export function shouldFillFromCatalog(args: {
  currentValue: number;
  touchedByUser: boolean;
  previousCatalogPrice?: number | null;
}): boolean {
  const { currentValue, touchedByUser, previousCatalogPrice } = args;
  if (touchedByUser) return false;
  if (!Number.isFinite(currentValue) || currentValue <= 0) return true;
  return (
    typeof previousCatalogPrice === 'number' &&
    Number.isFinite(previousCatalogPrice) &&
    Math.abs(currentValue - previousCatalogPrice) < 0.005
  );
}
