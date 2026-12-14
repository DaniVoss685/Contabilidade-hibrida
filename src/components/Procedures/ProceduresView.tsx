import React, { useState, useMemo } from 'react';
import {
  Activity,
  Search,
  PlusCircle,
  Download,
  Trash2,
  Edit,
  Clock,
  DollarSign,
  Package,
  Layers,
  RotateCcw,
  Sparkles,
  CheckSquare,
  Square,
  Copy,
  FlaskConical,
} from 'lucide-react';
import { DentalProcedure } from '../../types';
import { formatCurrency } from '../../lib/masks';
import { safeMargin, formatPercent, safeDivide } from '../../lib/mathUtils';
import { exportToCsv } from '../../lib/exportUtils';
import { db } from '../../lib/db';
import { getPricingAccess } from '../../lib/permissions';
import { procedureCategoryLabel, procedureCategoryOptions } from '../../lib/businessProfile';
import { useBusinessProfile } from '../../hooks/useBusinessProfile';
import { ProcedureModal } from '../Modals/ProcedureModal';
import { SuppliesView } from '../Supplies/SuppliesView';
import { CustomSelect, ConfirmDialog, useToast, SortableHeader } from '../UI';
import { useSortableData } from '../../hooks/useSortableData';

interface ProceduresViewProps {
  procedures: DentalProcedure[];
  onOpenNewProcedure?: () => void;
  initialOpenNewModal?: boolean;
  onClearAction?: () => void;
}

export const ProceduresView: React.FC<ProceduresViewProps> = ({
  procedures,
  initialOpenNewModal = false,
  onClearAction,
}) => {
  const toast = useToast();
  // Visibilidade financeira (RBAC existente): sem `procedures:costs:view` custos, margens e lucro não são renderizados.
  const currentUser = db.getUser();
  const { canViewCosts } = getPricingAccess(currentUser?.role, currentUser?.permissions, currentUser?.isPrimary);
  const [activeSubTab, setActiveSubTab] = useState<'procedures' | 'supplies'>('procedures');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  // Categorias seguem a área de atuação da clínica (dentista, dermato, endócrino...). Procedimento antigo com categoria
  // de outra área continua aparecendo com nome decente e continua filtrável.
  const businessProfile = useBusinessProfile();
  const categoryName = (value: string) => procedureCategoryLabel(value, businessProfile, 'short');
  const categoryFilterOptions = useMemo(() => {
    const base = procedureCategoryOptions(businessProfile, null, 'short');
    const seen = new Set(base.map((o) => o.value));
    const used: string[] = [];
    procedures.forEach((p) => {
      const c = String(p.category || '');
      if (c && !seen.has(c) && !used.includes(c)) used.push(c);
    });
    const extra = used.map((c) => ({ value: c, label: procedureCategoryLabel(c, businessProfile, 'short') }));
    return [{ value: 'ALL', label: 'Todas as Categorias' }, ...base, ...extra];
  }, [businessProfile, procedures]);
  const [selectedProfessionalId, setSelectedProfessionalId] = useState<string>('ALL');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  // Colunas avançadas (lucro, custo total, sugerido): só para quem vê custos e só se pedir em "Mais opções".
  const [showAdvancedColumns, setShowAdvancedColumns] = useState(false);

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState<boolean>(initialOpenNewModal);
  const [editingProcedure, setEditingProcedure] = useState<DentalProcedure | null>(null);
  const [modalSession, setModalSession] = useState(0);

  React.useEffect(() => {
    if (initialOpenNewModal) {
      setEditingProcedure(null);
      setModalSession((n) => n + 1);
      setIsModalOpen(true);
      if (onClearAction) onClearAction();
    }
  }, [initialOpenNewModal, onClearAction]);

  // Filtered Procedures
  const filteredProcedures = useMemo(() => {
    return procedures.filter((p) => {
      const matchesSearch =
        p.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
        p.code.toLowerCase().includes(searchTerm.toLowerCase()) ||
        (p.description && p.description.toLowerCase().includes(searchTerm.toLowerCase()));

      const matchesCat =
        selectedCategory === 'ALL' || p.category === selectedCategory;

      return matchesSearch && matchesCat;
    });
  }, [procedures, searchTerm, selectedCategory]);

  const {
    sortedItems: displayProcedures,
    sortKey,
    sortDirection,
    handleSort,
  } = useSortableData(filteredProcedures, {
    customComparators: {
      directCost: (a, b) => (a.totalDirectCost || 0) - (b.totalDirectCost || 0),
      inputsCost: (a, b) => (a.costInputsTotal || 0) - (b.costInputsTotal || 0),
      defaultPrice: (a, b) => (a.defaultPrice || 0) - (b.defaultPrice || 0),
      netProfit: (a, b) => ((a.defaultPrice || 0) - (a.totalDirectCost || 0)) - ((b.defaultPrice || 0) - (b.totalDirectCost || 0)),
      markupMargin: (a, b) => {
        const mA = safeMargin(a.defaultPrice || 0, a.totalDirectCost || 0);
        const mB = safeMargin(b.defaultPrice || 0, b.totalDirectCost || 0);
        return (mA.status === 'OK' ? mA.marginPercent : -999) - (mB.status === 'OK' ? mB.marginPercent : -999);
      },
    },
  });

  // Key KPI Metrics
  const metrics = useMemo(() => {
    const count = procedures.length;
    if (count === 0) {
      return { count: 0, avgCost: 0, avgPrice: 0, avgMargin: null };
    }
    const totalCost = procedures.reduce((acc, p) => acc + (p.totalDirectCost || 0), 0);
    const totalPrice = procedures.reduce((acc, p) => acc + (p.defaultPrice || 0), 0);
    const marginRes = safeMargin(totalPrice, totalCost);
    const avgMargin = marginRes.status === 'OK' ? marginRes.marginPercent : null;

    return {
      count,
      avgCost: safeDivide(totalCost, count, 0),
      avgPrice: safeDivide(totalPrice, count, 0),
      avgMargin,
    };
  }, [procedures]);

  // Bulk Selection Handlers
  const handleSelectAll = () => {
    if (selectedIds.size === displayProcedures.length && displayProcedures.length > 0) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(displayProcedures.map((p) => p.id)));
    }
  };

  const handleToggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const [confirmState, setConfirmState] = useState<{
    isOpen: boolean;
    title: string;
    description: string;
    consequence?: string;
    variant?: 'danger' | 'warning' | 'primary';
    onConfirm: () => void;
  }>({
    isOpen: false,
    title: '',
    description: '',
    onConfirm: () => {},
  });

  const handleBatchDelete = () => {
    if (selectedIds.size === 0) return;
    const count = selectedIds.size;
    setConfirmState({
      isOpen: true,
      title: `Excluir ${count} procedimentos`,
      description: `Deseja realmente excluir os ${count} procedimentos selecionados do catálogo?`,
      consequence: 'Esta ação não poderá ser desfeita.',
      variant: 'danger',
      onConfirm: () => {
        db.batchDeleteProcedures(Array.from(selectedIds));
        setSelectedIds(new Set());
      },
    });
  };

  // Single Action Handlers
  const handleEdit = (proc: DentalProcedure) => {
    setEditingProcedure(proc);
    setModalSession((n) => n + 1);
      setIsModalOpen(true);
  };

  const handleDelete = (id: string, name: string) => {
    setConfirmState({
      isOpen: true,
      title: 'Excluir Procedimento',
      description: `Deseja realmente excluir o procedimento "${name}" do catálogo?`,
      consequence: 'O procedimento não aparecerá mais em novos lançamentos.',
      variant: 'danger',
      onConfirm: () => {
        db.deleteProcedure(id);
        setSelectedIds((prev) => {
          const next = new Set(prev);
          next.delete(id);
          return next;
        });
        toast.success('Procedimento excluído do catálogo.');
      },
    });
  };

  const handleDuplicate = (proc: DentalProcedure) => {
    db.addProcedure({
      ...proc,
      code: `${proc.code}-COPIA`,
      name: `${proc.name} (Cópia)`,
    });
    toast.success('Procedimento duplicado com sucesso.');
  };

  const handleResetToDemo = () => {
    setConfirmState({
      isOpen: true,
      title: 'Restaurar Catálogo Padrão',
      description: 'Deseja restaurar a tabela padrão de procedimentos clínicos com custos e precificação configurados?',
      consequence: 'Procedimentos personalizados serão substituídos pelos modelos iniciais.',
      variant: 'warning',
      onConfirm: () => {
        db.resetProceduresToDemo();
        setSelectedIds(new Set());
        toast.success('Catálogo de procedimentos restaurado.');
      },
    });
  };

  const handleSaveProcedure = (procData: Omit<DentalProcedure, 'id'>, eligibleProfessionalIds?: string[]) => {
    let savedId: string | null = null;
    if (editingProcedure) {
      db.updateProcedure(editingProcedure.id, procData);
      savedId = editingProcedure.id;
      toast.success('Procedimento atualizado com sucesso.');
    } else {
      const created = db.addProcedure(procData);
      savedId = created.id;
      toast.success('Procedimento cadastrado com sucesso.');
    }
    // Vínculo de profissionais habilitados — lista vazia = disponível a todos os ativos (nunca
    // uma restrição implícita). Só grava quando a clínica já tem roster clínico (eligibleProfessionalIds
    // undefined = tela não ofereceu a opção, nada a fazer).
    if (savedId && eligibleProfessionalIds !== undefined) {
      db.setProcedureProfessionals(savedId, eligibleProfessionalIds).catch(console.warn);
    }
    setEditingProcedure(null);
  };

  const handleExportCsv = () => {
    const headers = canViewCosts
      ? [
          'Código',
          'Nome do Procedimento',
          'Categoria',
          'Tempo de Cadeira (min)',
          'Custo Hora Profissional',
          'Custo Insumos',
          'Custo Laboratório',
          'Custo Direto Total',
          'Preço de Tabela',
          'Margem de Lucro (%)',
          'Lucro Bruto (R$)',
        ]
      : ['Código', 'Nome do Procedimento', 'Categoria', 'Duração (min)', 'Preço de Tabela'];

    const rows = filteredProcedures.map((p) => {
      if (!canViewCosts) {
        return [p.code, p.name, categoryName(p.category), p.clinicalDurationMinutes, p.defaultPrice];
      }
      const marginInfo = safeMargin(p.defaultPrice, p.totalDirectCost);
      const marginStr = marginInfo.status === 'OK' ? `${marginInfo.marginPercent}%` : '—';
      const profit = (p.defaultPrice - p.totalDirectCost).toFixed(2);

      return [
        p.code,
        p.name,
        categoryName(p.category),
        p.clinicalDurationMinutes,
        p.costProfessionalTime,
        p.costInputsTotal,
        p.labCost,
        p.totalDirectCost,
        p.defaultPrice,
        marginStr,
        profit,
      ];
    });

    exportToCsv('tabela_procedimentos_e_custos', [headers, ...rows]);
  };

  const allSelected =
    filteredProcedures.length > 0 && selectedIds.size === filteredProcedures.length;

  return (
    <div className="space-y-6">
      {/* Sub-tabs Navigation */}
      <div className="flex items-center gap-1.5 bg-slate-200/70 p-1.5 rounded-xl border border-slate-300/80 w-fit">
        <button
          type="button"
          onClick={() => setActiveSubTab('procedures')}
          className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
            activeSubTab === 'procedures'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Activity className="w-4 h-4 text-teal-600" />
          Procedimentos & Precificação ({procedures.length})
        </button>

        <button
          type="button"
          onClick={() => setActiveSubTab('supplies')}
          className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
            activeSubTab === 'supplies'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <FlaskConical className="w-4 h-4 text-teal-600" />
          Catálogo de Insumos & Materiais ({db.getClinicalInputs().length})
        </button>
      </div>

      {activeSubTab === 'supplies' ? (
        <SuppliesView />
      ) : (
        <>
          {/* Header */}
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-xl font-bold text-slate-900 tracking-tight flex items-center gap-2">
                <Activity className="w-5 h-5 text-teal-600" />
                Catálogo de Procedimentos & Precificação
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Cadastre procedimentos, a duração do atendimento, os insumos utilizados e o preço cobrado do paciente
              </p>
            </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={handleResetToDemo}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-white text-slate-700 border border-slate-300 hover:bg-slate-50 transition-colors cursor-pointer"
            title="Restaurar tabela modelo"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Restaurar Padrões</span>
          </button>

          <button
            onClick={handleExportCsv}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-white text-slate-700 border border-slate-300 hover:bg-slate-50 transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Exportar CSV</span>
          </button>

          <button
            onClick={() => {
              setEditingProcedure(null);
              setModalSession((n) => n + 1);
      setIsModalOpen(true);
            }}
            className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 shadow-md active:scale-98 transition-all cursor-pointer"
          >
            <PlusCircle className="w-4 h-4" />
            <span>+ NOVO PROCEDIMENTO</span>
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className={`grid grid-cols-2 ${canViewCosts ? 'lg:grid-cols-4' : 'lg:grid-cols-2'} gap-3 sm:gap-4`}>
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
          <div className="text-xs font-medium text-slate-500">Procedimentos Cadastrados</div>
          <div className="text-xl sm:text-2xl font-black text-slate-900 mt-1">
            {metrics.count}
          </div>
          <div className="text-[11px] text-teal-600 font-semibold mt-0.5">
            Disponíveis para vendas rápidas
          </div>
        </div>

        {canViewCosts && (
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
          <div className="text-xs font-medium text-slate-500">Custo Direto Médio</div>
          <div className="text-xl sm:text-2xl font-black text-slate-900 mt-1">
            {formatCurrency(metrics.avgCost)}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            Insumos + Hora Clínica + Prótese
          </div>
        </div>
        )}

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
          <div className="text-xs font-medium text-slate-500">Preço Médio Praticado</div>
          <div className="text-xl sm:text-2xl font-black text-slate-900 mt-1">
            {formatCurrency(metrics.avgPrice)}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            Tabela de honorários
          </div>
        </div>

        {canViewCosts && (
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
          <div className="text-xs font-medium text-slate-500">Margem Média de Contribuição</div>
          <div className="text-xl sm:text-2xl font-black text-emerald-600 mt-1">
            {formatPercent(metrics.avgMargin)}
          </div>
          <div className="text-[11px] text-emerald-700 font-semibold mt-0.5">
            Lucro após custos diretos
          </div>
        </div>
        )}
      </div>

      {/* Bulk Action Toolbar */}
      {selectedIds.size > 0 && (
        <div className="bg-slate-900 text-white p-3.5 rounded-xl shadow-lg border border-slate-800 flex items-center justify-between gap-3 animate-in fade-in">
          <div className="flex items-center gap-2">
            <span className="bg-teal-500 text-slate-950 text-xs font-extrabold px-2.5 py-0.5 rounded-full">
              {selectedIds.size}
            </span>
            <span className="text-xs font-semibold text-slate-200">
              procedimento(s) selecionado(s)
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handleBatchDelete}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-rose-600 hover:bg-rose-500 text-white transition-colors cursor-pointer shadow-xs"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Excluir em Lote
            </button>

            <button
              onClick={() => setSelectedIds(new Set())}
              className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
            >
              Desmarcar
            </button>
          </div>
        </div>
      )}

      {/* Filters Bar */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            placeholder="Buscar por nome, código ou descrição do procedimento..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-9 pr-4 py-2 text-xs rounded-lg border border-slate-300 bg-slate-50 focus:bg-white focus:ring-2 focus:ring-teal-500 focus:outline-none"
          />
        </div>

        <div className="w-full md:w-64">
          <CustomSelect
            options={categoryFilterOptions}
            value={selectedCategory}
            onChange={(val) => setSelectedCategory(val)}
          />
        </div>
      </div>

      {/* Lista em cards (mobile/tablet). A tabela completa continua no desktop (lg+). */}
      <div className="lg:hidden space-y-3">
        {displayProcedures.length === 0 ? (
          <div className="bg-white rounded-xl border border-slate-200 py-8 px-4 text-center text-sm text-slate-400">
            Nenhum procedimento encontrado. Toque em &quot;+ NOVO PROCEDIMENTO&quot; para cadastrar.
          </div>
        ) : (
          <>
            <button
              type="button"
              onClick={handleSelectAll}
              className="inline-flex items-center gap-2 min-h-[44px] pl-1 pr-2 text-xs font-semibold text-slate-600 cursor-pointer"
            >
              {allSelected ? <CheckSquare className="w-5 h-5 text-teal-600" /> : <Square className="w-5 h-5 text-slate-400" />}
              {allSelected ? 'Desmarcar todos' : 'Selecionar todos'}
            </button>
            {displayProcedures.map((proc) => {
              const isSelected = selectedIds.has(proc.id);
              const marginInfo = safeMargin(proc.defaultPrice, proc.totalDirectCost);
              const profitBrl = proc.defaultPrice - proc.totalDirectCost;
              return (
                <div
                  key={proc.id}
                  className={`rounded-xl border bg-white p-3.5 shadow-xs ${isSelected ? 'border-teal-400 bg-teal-50/50' : 'border-slate-200'}`}
                >
                  <div className="flex items-start gap-2">
                    <button
                      type="button"
                      onClick={() => handleToggleSelect(proc.id)}
                      aria-label={isSelected ? 'Desmarcar procedimento' : 'Selecionar procedimento'}
                      className="tap-target -ml-2 -mt-2 shrink-0 cursor-pointer"
                    >
                      {isSelected ? <CheckSquare className="w-5 h-5 text-teal-600" /> : <Square className="w-5 h-5 text-slate-300" />}
                    </button>
                    <div className="min-w-0 flex-1">
                      <div className="font-bold text-slate-900 text-sm break-words">{proc.name}</div>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1">
                        <span className="font-mono text-[10px] bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded font-bold">{proc.code}</span>
                        <span className="inline-block px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700">
                          {categoryName(proc.category)}
                        </span>
                        {proc.isIncomplete && (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300">
                            Cadastro Incompleto
                          </span>
                        )}
                      </div>
                      <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
                        <div>
                          <div className="text-[10px] uppercase font-bold text-slate-400">Valor</div>
                          <div className="font-black text-slate-900">{formatCurrency(proc.defaultPrice)}</div>
                        </div>
                        {canViewCosts && (
                          <>
                            <div>
                              <div className="text-[10px] uppercase font-bold text-slate-400">Custo dos insumos</div>
                              <div className="font-bold text-slate-800">{formatCurrency(proc.costInputsTotal)}</div>
                            </div>
                            {showAdvancedColumns && (
                              <div>
                                <div className="text-[10px] uppercase font-bold text-slate-400">Lucro</div>
                                <div className="font-bold text-emerald-700">+{formatCurrency(profitBrl)}</div>
                              </div>
                            )}
                            <div>
                              <div className="text-[10px] uppercase font-bold text-slate-400">Margem</div>
                              {marginInfo.status === 'NO_PRICE' ? (
                                <span className="text-slate-400">—</span>
                              ) : marginInfo.status === 'WAITING_COSTS' ? (
                                <span className="text-slate-500 font-semibold">Aguardando custos</span>
                              ) : (
                                <span className="font-black text-slate-900">{formatPercent(marginInfo.marginPercent)}</span>
                              )}
                            </div>
                          </>
                        )}
                        <div className="col-span-2 text-[11px] text-slate-500 inline-flex items-center gap-1">
                          <Clock className="w-3 h-3 text-slate-400" />
                          {proc.clinicalDurationMinutes < 60
                            ? `${proc.clinicalDurationMinutes} min`
                            : `${Math.floor(proc.clinicalDurationMinutes / 60)}h${
                                proc.clinicalDurationMinutes % 60 ? ` ${proc.clinicalDurationMinutes % 60}min` : ''
                              }`}
                        </div>
                      </div>
                    </div>
                  </div>
                  <div className="mt-3 pt-3 border-t border-slate-100 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleEdit(proc)}
                      className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white text-slate-700 font-bold text-sm cursor-pointer"
                    >
                      <Edit className="w-4 h-4" /> Editar
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDuplicate(proc)}
                      aria-label="Duplicar procedimento"
                      className="tap-target rounded-xl border border-slate-200 text-slate-600 cursor-pointer"
                    >
                      <Copy className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(proc.id, proc.name)}
                      aria-label="Excluir procedimento"
                      className="tap-target rounded-xl border border-slate-200 text-rose-500 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </>
        )}
      </div>

      {canViewCosts && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => setShowAdvancedColumns((v) => !v)}
            aria-pressed={showAdvancedColumns}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
          >
            {showAdvancedColumns ? 'Ocultar custos e lucro' : 'Mais opções: custo total e lucro'}
          </button>
        </div>
      )}

      {/* Table (desktop) */}
      <div className="hidden lg:block bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-700 uppercase font-bold text-[11px] tracking-wider border-b border-slate-200">
              <tr>
                <th className="py-3 px-3 w-14 text-center">
                  <button
                    type="button"
                    onClick={handleSelectAll}
                    aria-label={allSelected ? 'Desmarcar todos' : 'Selecionar todos'}
                    className="inline-flex h-9 w-9 items-center justify-center rounded-lg cursor-pointer text-slate-600 hover:bg-slate-100"
                  >
                    {allSelected ? (
                      <CheckSquare className="w-6 h-6 text-teal-600" />
                    ) : (
                      <Square className="w-6 h-6 text-slate-400" />
                    )}
                  </button>
                </th>
                <SortableHeader
                  label="Código / Procedimento"
                  sortKey="name"
                  currentSortKey={sortKey}
                  currentDirection={sortDirection}
                  onSort={handleSort}
                  align="left"
                />
                <SortableHeader
                  label="Categoria"
                  sortKey="category"
                  currentSortKey={sortKey}
                  currentDirection={sortDirection}
                  onSort={handleSort}
                  align="left"
                />
                <SortableHeader
                  label="Tempo Clínico"
                  sortKey="estimatedTimeMinutes"
                  currentSortKey={sortKey}
                  currentDirection={sortDirection}
                  onSort={handleSort}
                  align="center"
                />
                {canViewCosts && (
                  <SortableHeader
                    label="Custo dos Insumos"
                    sortKey="inputsCost"
                    currentSortKey={sortKey}
                    currentDirection={sortDirection}
                    onSort={handleSort}
                    align="right"
                  />
                )}
                {canViewCosts && showAdvancedColumns && (
                  <SortableHeader
                    label="Custo Total"
                    sortKey="directCost"
                    currentSortKey={sortKey}
                    currentDirection={sortDirection}
                    onSort={handleSort}
                    align="right"
                  />
                )}
                <SortableHeader
                  label="Valor"
                  sortKey="defaultPrice"
                  currentSortKey={sortKey}
                  currentDirection={sortDirection}
                  onSort={handleSort}
                  align="right"
                />
                {canViewCosts && (
                  <>
                    <SortableHeader
                      label="Margem"
                      sortKey="markupMargin"
                      currentSortKey={sortKey}
                      currentDirection={sortDirection}
                      onSort={handleSort}
                      align="center"
                    />
                    {showAdvancedColumns && (
                      <SortableHeader
                        label="Lucro Líquido"
                        sortKey="netProfit"
                        currentSortKey={sortKey}
                        currentDirection={sortDirection}
                        onSort={handleSort}
                        align="right"
                      />
                    )}
                  </>
                )}
                <th className="py-3 px-4 text-center min-w-[136px] sticky right-0 z-10 bg-slate-50 shadow-[-8px_0_8px_-8px_rgba(15,23,42,0.15)]">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-slate-700">
              {displayProcedures.length === 0 ? (
                <tr>
                  <td colSpan={canViewCosts ? (showAdvancedColumns ? 10 : 8) : 6} className="py-8 text-center text-slate-400">
                    Nenhum procedimento encontrado. Clique em "+ NOVO PROCEDIMENTO" para cadastrar.
                  </td>
                </tr>
              ) : (
                displayProcedures.map((proc) => {
                  const isSelected = selectedIds.has(proc.id);
                  const marginInfo = safeMargin(proc.defaultPrice, proc.totalDirectCost);
                  const profitBrl = proc.defaultPrice - proc.totalDirectCost;

                  return (
                    <tr
                      key={proc.id}
                      className={`group transition-colors ${
                        isSelected ? 'bg-teal-50/50' : 'hover:bg-slate-50/80'
                      }`}
                    >
                      {/* Checkbox */}
                      <td className="py-3.5 px-3 text-center">
                        <button
                          type="button"
                          onClick={() => handleToggleSelect(proc.id)}
                          aria-label={isSelected ? 'Desmarcar procedimento' : 'Selecionar procedimento'}
                          className="inline-flex h-9 w-9 items-center justify-center rounded-lg cursor-pointer text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                        >
                          {isSelected ? (
                            <CheckSquare className="w-6 h-6 text-teal-600" />
                          ) : (
                            <Square className="w-6 h-6 text-slate-300" />
                          )}
                        </button>
                      </td>

                      {/* Code & Name */}
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-2 flex-wrap">
                          <div className="font-bold text-slate-900 text-sm">{proc.name}</div>
                          {proc.isIncomplete && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300">
                              Cadastro Incompleto
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 mt-0.5">
                          <span className="font-mono text-[10px] bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded font-bold">
                            {proc.code}
                          </span>
                          {proc.description && (
                            <span className="text-[11px] text-slate-500 truncate max-w-xs">
                              {proc.description}
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Category */}
                      <td className="py-3.5 px-4">
                        <span className="inline-block px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700">
                          {categoryName(proc.category)}
                        </span>
                      </td>

                      {/* Duration */}
                      <td className="py-3.5 px-4 text-center">
                        <span className="inline-flex items-center gap-1 font-semibold text-slate-700">
                          <Clock className="w-3 h-3 text-slate-400" />
                          {proc.clinicalDurationMinutes < 60
                            ? `${proc.clinicalDurationMinutes} min`
                            : `${Math.floor(proc.clinicalDurationMinutes / 60)}h${
                                proc.clinicalDurationMinutes % 60 ? ` ${proc.clinicalDurationMinutes % 60}min` : ''
                              }`}
                        </span>
                      </td>

                      {/* Custo dos insumos (foco do custo para a clínica) */}
                      {canViewCosts && (
                        <td className="py-3.5 px-4 text-right">
                          <div className="font-bold text-slate-800">
                            {formatCurrency(proc.costInputsTotal)}
                          </div>
                        </td>
                      )}
                      {canViewCosts && showAdvancedColumns && (
                        <td className="py-3.5 px-4 text-right">
                          <div className="font-bold text-slate-800">
                            {formatCurrency(proc.totalDirectCost)}
                          </div>
                          <div className="text-[10px] text-slate-400">Insumos + hora clínica</div>
                        </td>
                      )}

                      {/* Default Price */}
                      <td className="py-3.5 px-4 text-right">
                        <div className="font-black text-slate-900 text-sm">
                          {formatCurrency(proc.defaultPrice)}
                        </div>
                        {canViewCosts && showAdvancedColumns && proc.suggestedPrice && (
                          <div className="text-[10px] text-teal-700">
                            Sugerido: {formatCurrency(proc.suggestedPrice)}
                          </div>
                        )}
                      </td>

                      {/* Margin % */}
                      {canViewCosts && (
                      <td className="py-3.5 px-4 text-center">
                        {marginInfo.status === 'NO_PRICE' ? (
                          <span className="text-slate-400 font-medium text-[11px]">—</span>
                        ) : marginInfo.status === 'WAITING_COSTS' ? (
                          <span
                            className="inline-block px-2 py-0.5 rounded-full font-bold text-[10px] bg-slate-100 text-slate-600"
                            title="Aguardando cadastro de insumos e custos diretos"
                          >
                            Aguardando custos
                          </span>
                        ) : (
                          <span
                            className={`inline-block px-2 py-0.5 rounded-full font-black text-[11px] ${
                              marginInfo.marginPercent !== null && marginInfo.marginPercent >= 60
                                ? 'bg-emerald-100 text-emerald-800'
                                : marginInfo.marginPercent !== null && marginInfo.marginPercent >= 40
                                ? 'bg-teal-100 text-teal-800'
                                : marginInfo.marginPercent !== null && marginInfo.marginPercent >= 20
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-rose-100 text-rose-800'
                            }`}
                          >
                            {formatPercent(marginInfo.marginPercent)}
                          </span>
                        )}
                      </td>

                      )}

                      {/* Profit BRL */}
                      {canViewCosts && showAdvancedColumns && (
                        <td className="py-3.5 px-4 text-right">
                          <div className="font-bold text-emerald-700">
                            +{formatCurrency(profitBrl)}
                          </div>
                        </td>
                      )}

                      {/* Actions */}
                      <td
                        className={`py-3.5 px-3 text-center min-w-[136px] sticky right-0 z-10 shadow-[-8px_0_8px_-8px_rgba(15,23,42,0.15)] ${
                          isSelected ? 'bg-teal-50' : 'bg-white group-hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center justify-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleEdit(proc)}
                            aria-label="Editar procedimento"
                            className="shrink-0 p-2 rounded-lg text-slate-600 hover:text-teal-700 hover:bg-teal-50 transition-colors cursor-pointer"
                            title="Editar procedimento"
                          >
                            <Edit className="w-4 h-4" />
                          </button>

                          <button
                            type="button"
                            onClick={() => handleDuplicate(proc)}
                            aria-label="Duplicar procedimento"
                            className="shrink-0 p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
                            title="Duplicar procedimento"
                          >
                            <Copy className="w-4 h-4" />
                          </button>

                          <button
                            type="button"
                            onClick={() => handleDelete(proc.id, proc.name)}
                            aria-label="Excluir procedimento"
                            className="shrink-0 p-2 rounded-lg text-rose-500 hover:text-rose-700 hover:bg-rose-50 transition-colors cursor-pointer"
                            title="Excluir procedimento"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
      </>
      )}

      {/* Procedure Modal */}
      <ProcedureModal
        key={`${editingProcedure?.id ?? 'new'}-${modalSession}`}
        isOpen={isModalOpen}
        onClose={() => {
          setIsModalOpen(false);
          setEditingProcedure(null);
        }}
        onSave={handleSaveProcedure}
        initialProcedure={editingProcedure}
      />
      {/* Confirm Dialog */}
      <ConfirmDialog
        isOpen={confirmState.isOpen}
        onClose={() => setConfirmState((prev) => ({ ...prev, isOpen: false }))}
        onConfirm={confirmState.onConfirm}
        title={confirmState.title}
        description={confirmState.description}
        consequence={confirmState.consequence}
        variant={confirmState.variant}
      />
    </div>
  );
};
