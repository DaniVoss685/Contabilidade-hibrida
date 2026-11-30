import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeftRight, ChevronLeft, ChevronRight, Lock, Sparkles, Users, UserRound, CheckCircle2 } from 'lucide-react';
import { Modal, ConfirmDialog } from '../UI';
import { db } from '../../lib/db';
import { formatCurrency } from '../../lib/masks';
import { calculateCpfMonthlyTax } from '../../lib/taxEngine';
import { calculateZeroTaxIncomeLimit } from '../../lib/carneLeaoCalculation';
import {
  applyTaxOriginToSale,
  buildPlannerCandidates,
  computeOutsideCpfRevenue,
  planTaxOrigins,
  summarizeSelection,
  type PlannerCandidate,
  type PlannerOrigin,
  type PlannerSelection,
  type PlannerStrategy,
} from '../../lib/taxOriginPlanner';

const MONTH_NAMES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

interface TaxOriginPlannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  year: number;
  /** Mês selecionado na tela; "ALL" abre no mês atual (ou dezembro, se o ano já passou). */
  month: number | 'ALL' | undefined;
}

/**
 * Prévia "quais clientes ficam no recibo (CPF) e quais vão para nota fiscal (CNPJ)", respeitando o limite de receita
 * que o Carnê-Leão comporta sem imposto no mês. Duas estratégias: só os maiores valores ou incluir mais clientes.
 */
export const TaxOriginPlannerModal: React.FC<TaxOriginPlannerModalProps> = ({ isOpen, onClose, year, month }) => {
  const initialMonth = (): number => {
    if (typeof month === 'number') return month;
    const now = new Date();
    return now.getFullYear() === year ? now.getMonth() + 1 : 12;
  };
  const [m, setM] = useState<number>(initialMonth);
  const [strategy, setStrategy] = useState<PlannerStrategy>('MENOS_CLIENTES');
  const [selection, setSelection] = useState<PlannerSelection>({});
  const [version, setVersion] = useState(0);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [doneCount, setDoneCount] = useState<number | null>(null);

  useEffect(() => {
    if (isOpen) {
      setM(initialMonth());
      setStrategy('MENOS_CLIENTES');
      setDoneCount(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  const monthKey = `${year}-${String(m).padStart(2, '0')}`;

  const data = useMemo(() => {
    if (!isOpen) return null;
    const sales = db.getSales();
    const expenses = db.getExpenses();
    const professional = db.getProfessional();
    const rules = db.getTaxRulesPf(year);
    const ignored = db.getPreferences().carneLeaoSettings?.excessIgnoredMonths || [];
    const calc = calculateCpfMonthlyTax(sales, expenses, monthKey, year, rules, professional.numDependentes, professional.inssProprioMensal, ignored).monthlyCalculation;
    const zero = calculateZeroTaxIncomeLimit({
      year,
      month: m,
      taxableIncome: 0,
      livroCaixaExpensesPaid: calc.despesasLivroCaixaMes,
      previousLivroCaixaExcess: calc.excessoLivroCaixaAnterior,
      deductibleInss: calc.inssDedutivel,
      deductibleDependents: calc.dependentesDedutiveis,
      deductibleAlimony: calc.pensaoDedutivel,
      otherLegalDeductions: calc.outrasDeducoesLegais,
      taxRules: rules,
    });
    const candidates = buildPlannerCandidates(sales, monthKey);
    const outsideCpf = computeOutsideCpfRevenue(sales, monthKey, new Set(candidates.map((c) => c.saleId)));
    const effectiveLimit = Math.max(0, zero.limiteReceita - outsideCpf);
    return { sales, candidates, limit: zero.limiteReceita, outsideCpf, effectiveLimit, livroCaixa: calc.livroCaixaDisponivel };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, year, m, monthKey, version]);

  // Recalcula a sugestão ao trocar de mês, de estratégia ou depois de aplicar.
  useEffect(() => {
    if (data) setSelection(planTaxOrigins(data.candidates, data.effectiveLimit, strategy));
  }, [data, strategy]);

  const summary = useMemo(
    () => (data ? summarizeSelection(data.candidates, selection, data.effectiveLimit) : null),
    [data, selection]
  );

  const toggle = (c: PlannerCandidate) => {
    if (c.locked) return;
    setSelection((prev) => ({ ...prev, [c.saleId]: (prev[c.saleId] || c.origin) === 'CPF' ? 'CNPJ' : 'CPF' }));
  };

  const apply = () => {
    if (!data) return;
    let n = 0;
    for (const c of data.candidates) {
      if (c.locked) continue;
      const to: PlannerOrigin = selection[c.saleId] || c.origin;
      if (to === c.origin) continue;
      const current = db.getSaleById(c.saleId);
      if (!current) continue;
      const updated = applyTaxOriginToSale(current, to);
      db.updateSale(c.saleId, {
        taxOrigin: updated.taxOrigin,
        nfseStatus: updated.nfseStatus,
        nfseNumber: updated.nfseNumber,
        nfseVerificationCode: updated.nfseVerificationCode,
        nfseEmittedAt: updated.nfseEmittedAt,
        installments: updated.installments,
      });
      n += 1;
    }
    setConfirmOpen(false);
    setDoneCount(n);
    setVersion((v) => v + 1);
  };

  const cpfList = data ? data.candidates.filter((c) => (c.locked ? c.origin : selection[c.saleId] || c.origin) === 'CPF') : [];
  const cnpjList = data ? data.candidates.filter((c) => (c.locked ? c.origin : selection[c.saleId] || c.origin) === 'CNPJ') : [];
  const barPct = summary && summary.limit > 0 ? Math.min(100, (summary.cpfTotal / summary.limit) * 100) : 0;

  const row = (c: PlannerCandidate) => {
    const target: PlannerOrigin = c.locked ? c.origin : selection[c.saleId] || c.origin;
    const changed = target !== c.origin;
    return (
      <li key={c.saleId} data-testid={`planner-row-${c.saleId}`} className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-3 py-2.5">
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-bold text-slate-900">{c.patientName}</div>
          <div className="flex flex-wrap items-center gap-x-2 text-[11px] text-slate-500">
            <span className="truncate">{c.procedureName}</span>
            {c.locked ? (
              <span className="inline-flex items-center gap-1 font-semibold text-slate-600"><Lock className="h-3 w-3" />{c.lockedReason}</span>
            ) : changed ? (
              <span className="font-bold text-indigo-700">hoje: {c.origin} → muda para {target}</span>
            ) : (
              <span>já está em {c.origin}</span>
            )}
          </div>
        </div>
        <span className="whitespace-nowrap font-mono text-sm font-black tabular-nums text-slate-900">{formatCurrency(c.amount)}</span>
        {!c.locked && (
          <button
            type="button"
            onClick={() => toggle(c)}
            aria-label={`Mover ${c.patientName} para ${target === 'CPF' ? 'CNPJ' : 'CPF'}`}
            title={target === 'CPF' ? 'Mover para nota fiscal (CNPJ)' : 'Mover para recibo (CPF)'}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50 hover:text-slate-800 cursor-pointer"
          >
            <ArrowLeftRight className="h-4 w-4" />
          </button>
        )}
      </li>
    );
  };

  return (
    <>
      <Modal
        isOpen={isOpen}
        onClose={onClose}
        title="Recibo (CPF) × nota fiscal (CNPJ)"
        subtitle="Quais clientes cabem no Carnê-Leão sem pagar imposto"
        icon={<Sparkles className="h-5 w-5 text-teal-700" />}
        maxWidth="4xl"
        footer={
          doneCount === null ? (
            <div className="flex w-full flex-wrap items-center justify-between gap-3">
              <span className="text-xs text-slate-500" data-testid="planner-changes">
                {summary && summary.changes > 0 ? `${summary.changes} venda${summary.changes > 1 ? 's' : ''} mudam de origem` : 'Nenhuma troca necessária com esta escolha'}
              </span>
              <div className="flex items-center gap-2">
                <button type="button" onClick={onClose} className="rounded-xl px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer">Cancelar</button>
                <button
                  type="button"
                  disabled={!summary || summary.changes === 0}
                  onClick={() => setConfirmOpen(true)}
                  data-testid="planner-apply"
                  className="rounded-xl bg-teal-600 px-5 py-2.5 text-sm font-bold text-white shadow-xs hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
                >
                  Aplicar mudanças
                </button>
              </div>
            </div>
          ) : (
            <button type="button" onClick={onClose} className="rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white hover:bg-slate-800 cursor-pointer">Fechar</button>
          )
        }
      >
        {doneCount !== null ? (
          <div className="flex flex-col items-center gap-3 py-10 text-center" data-testid="planner-done">
            <CheckCircle2 className="h-12 w-12 text-teal-600" />
            <h3 className="text-lg font-black text-slate-900">Origem atualizada</h3>
            <p className="max-w-md text-sm text-slate-600">
              {doneCount} venda{doneCount === 1 ? '' : 's'} mudou{doneCount === 1 ? '' : 'ram'} de origem. Quem foi para o CPF fica com o recibo a emitir; quem foi para o CNPJ fica com a nota fiscal a emitir.
            </p>
          </div>
        ) : !data || !summary ? null : (
          <div className="space-y-5" data-testid="planner-modal">
            {/* mês */}
            <div className="flex items-center justify-between gap-3">
              <div className="inline-flex items-center rounded-xl border border-slate-200 bg-white">
                <button type="button" aria-label="Mês anterior" disabled={m <= 1} onClick={() => setM((v) => Math.max(1, v - 1))} className="h-9 w-9 inline-flex items-center justify-center text-slate-500 disabled:opacity-30 cursor-pointer"><ChevronLeft className="h-4 w-4" /></button>
                <span className="min-w-[150px] text-center text-sm font-bold text-slate-900">{MONTH_NAMES[m - 1]} de {year}</span>
                <button type="button" aria-label="Próximo mês" disabled={m >= 12} onClick={() => setM((v) => Math.min(12, v + 1))} className="h-9 w-9 inline-flex items-center justify-center text-slate-500 disabled:opacity-30 cursor-pointer"><ChevronRight className="h-4 w-4" /></button>
              </div>
              <span className="text-[11px] text-slate-500">Considera recebido no mês e a receber com vencimento no mês</span>
            </div>

            {/* limite */}
            <div className="rounded-2xl border border-teal-200 bg-teal-50/60 p-4">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <span className="block text-[11px] font-bold uppercase tracking-wider text-teal-800">Pode fazer de recibo no mês, sem imposto</span>
                  <span data-testid="planner-limit" className="block whitespace-nowrap text-2xl font-black text-teal-950 font-mono tabular-nums">{formatCurrency(data.effectiveLimit)}</span>
                </div>
                <div className="text-right text-xs text-teal-900">
                  <div>Com as despesas do Livro Caixa: <strong className="font-mono">{formatCurrency(data.livroCaixa)}</strong></div>
                  {data.outsideCpf > 0 && <div>Já ocupado por receitas fora desta sugestão (ex.: dinheiro): <strong className="font-mono">{formatCurrency(data.outsideCpf)}</strong></div>}
                </div>
              </div>
              <div className="mt-3">
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-white/80">
                  <div className={`h-full rounded-full ${summary.overLimit ? 'bg-rose-500' : 'bg-teal-500'}`} style={{ width: `${barPct}%` }} />
                </div>
                <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-teal-900" data-testid="planner-cpf-total">No recibo (CPF): {formatCurrency(summary.cpfTotal)} • {summary.cpfClients} venda{summary.cpfClients === 1 ? '' : 's'}</span>
                  <span className={summary.overLimit ? 'font-bold text-rose-700' : 'text-teal-800'}>
                    {summary.overLimit ? `${formatCurrency(Math.abs(summary.room))} acima do limite: vai gerar Carnê-Leão` : `${formatCurrency(Math.max(0, summary.room))} de folga`}
                  </span>
                </div>
              </div>
            </div>

            {data.candidates.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-6 text-center text-sm text-slate-600">
                Nenhuma venda com recebimento ou vencimento em {MONTH_NAMES[m - 1]} (vendas em dinheiro ficam de fora desta sugestão).
              </div>
            ) : (
              <>
                {/* estratégia */}
                <div role="radiogroup" aria-label="Como escolher os clientes" className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {([
                    { id: 'MENOS_CLIENTES' as const, title: 'Só os maiores valores', desc: 'Poucos clientes no recibo, os de maior valor.', icon: <UserRound className="h-4 w-4" /> },
                    { id: 'MAIS_CLIENTES' as const, title: 'Incluir mais clientes', desc: 'Mais clientes no recibo, começando pelos de menor valor.', icon: <Users className="h-4 w-4" /> },
                  ]).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={strategy === opt.id}
                      data-testid={`planner-strategy-${opt.id}`}
                      onClick={() => setStrategy(opt.id)}
                      className={`flex items-start gap-3 rounded-2xl border p-3.5 text-left transition-colors cursor-pointer ${
                        strategy === opt.id ? 'border-teal-500 bg-teal-50 ring-2 ring-teal-500/20' : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <span className={`mt-0.5 ${strategy === opt.id ? 'text-teal-700' : 'text-slate-400'}`}>{opt.icon}</span>
                      <span>
                        <span className="block text-sm font-bold text-slate-900">{opt.title}</span>
                        <span className="block text-xs text-slate-500">{opt.desc}</span>
                      </span>
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  <section>
                    <h4 className="mb-2 flex items-center justify-between text-xs font-black uppercase tracking-wider text-teal-800">
                      <span>Ficam no recibo (CPF)</span>
                      <span className="font-mono normal-case text-slate-700">{formatCurrency(summary.cpfTotal)}</span>
                    </h4>
                    <ul className="space-y-2" data-testid="planner-list-cpf">
                      {cpfList.length === 0 ? <li className="rounded-xl bg-slate-50 p-3 text-xs text-slate-500">Nenhuma venda.</li> : cpfList.map(row)}
                    </ul>
                  </section>
                  <section>
                    <h4 className="mb-2 flex items-center justify-between text-xs font-black uppercase tracking-wider text-blue-800">
                      <span>Vão para nota fiscal (CNPJ)</span>
                      <span className="font-mono normal-case text-slate-700">{formatCurrency(summary.cnpjTotal)}</span>
                    </h4>
                    <ul className="space-y-2" data-testid="planner-list-cnpj">
                      {cnpjList.length === 0 ? <li className="rounded-xl bg-slate-50 p-3 text-xs text-slate-500">Nenhuma venda.</li> : cnpjList.map(row)}
                    </ul>
                  </section>
                </div>
                <p className="text-[11px] leading-relaxed text-slate-500">
                  A sugestão usa só as despesas já pagas no mês. Vendas com recibo ou nota já emitidos ficam travadas. Dá para mover qualquer cliente pelo botão de troca antes de aplicar.
                </p>
              </>
            )}
          </div>
        )}
      </Modal>

      <ConfirmDialog
        isOpen={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={apply}
        title="Trocar a origem destas vendas?"
        description={summary ? `${summary.changes} venda${summary.changes > 1 ? 's' : ''} vai${summary.changes > 1 ? 'ão' : ''} mudar entre CPF (recibo) e CNPJ (nota fiscal).` : ''}
        consequence="Quem for para o CPF fica com o recibo a emitir; quem for para o CNPJ fica com a nota fiscal a emitir. Valores e datas de recebimento não mudam."
        confirmLabel="Aplicar mudanças"
        variant="primary"
      />
    </>
  );
};
