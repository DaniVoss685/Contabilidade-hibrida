import React, { useEffect, useMemo, useState } from 'react';
import { Briefcase, CheckCircle, Info, Lock } from 'lucide-react';
import { db } from '../../lib/db';
import { hasPermission } from '../../lib/permissions';
import { getSpecialtyLabel, RECEIVING_MODE_OPTIONS } from '../../lib/businessProfile';
import { useBusinessProfile } from '../../hooks/useBusinessProfile';
import { SuccessDialog, useToast } from '../UI';
import { BusinessProfileForm, type BusinessProfileDraft } from './BusinessProfileForm';

const toDraft = (p: ReturnType<typeof db.getBusinessProfile>): BusinessProfileDraft => ({
  receivingMode: p.receivingMode,
  specialty: p.specialty,
  customSpecialtyLabel: p.customSpecialtyLabel || '',
});

/**
 * Configurações → "Perfil do negócio": como a clínica recebe (100% PJ ou PF + PJ) e a especialidade.
 * Mesmo formulário da tela de primeiro acesso. Só quem tem `settings:manage` altera.
 */
export const BusinessProfileCard: React.FC<{ onSaved?: () => void }> = ({ onSaved }) => {
  const toast = useToast();
  const user = db.getUser();
  const canManage = hasPermission(user?.role, 'settings:manage', user?.permissions, user?.isPrimary);

  const profile = useBusinessProfile();
  const [draft, setDraft] = useState<BusinessProfileDraft>(() => toDraft(profile));
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);

  const saved = useMemo(() => toDraft(profile), [profile]);
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);

  // Recarrega o rascunho quando o perfil chega do servidor / a clínica ativa muda (sem atropelar quem está editando).
  useEffect(() => {
    if (!dirty) setDraft(saved);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saved]);

  const customMissing = draft.specialty === 'OUTRA' && !draft.customSpecialtyLabel.trim();
  const modeChanged = draft.receivingMode !== saved.receivingMode;
  const specialtyChanged = draft.specialty !== saved.specialty;

  const handleSave = async () => {
    if (customMissing) {
      toast.warning('Informe qual é a sua especialidade.');
      return;
    }
    setSaving(true);
    try {
      const res = await db.saveBusinessProfile(draft);
      if (!res.success) {
        toast.error('Salvamos neste aparelho, mas não conseguimos enviar ao servidor. Tente novamente em instantes.');
        return;
      }
      setDone(true);
      onSaved?.();
    } finally {
      setSaving(false);
    }
  };

  const modeLabel = RECEIVING_MODE_OPTIONS.find((o) => o.value === saved.receivingMode)?.label;

  return (
    <div className="bg-white rounded-2xl border border-slate-200/90 p-5 sm:p-6 shadow-xs space-y-5" data-testid="business-profile-card">
      <div className="pb-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm sm:text-base font-bold text-slate-900 flex items-center gap-2">
          <Briefcase className="w-4 h-4 text-emerald-600" />
          Perfil do Negócio
        </h3>
        <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center gap-1">
          <CheckCircle className="w-3 h-3" /> {getSpecialtyLabel(profile)} · {saved.receivingMode === 'PJ_ONLY' ? '100% PJ' : 'PF + PJ'}
        </span>
      </div>

      <p className="text-xs text-slate-500 leading-relaxed">
        Ajuste o sistema ao seu tipo de atendimento: se você recebe só na pessoa jurídica ou também na pessoa física, e qual é a sua área.
        {modeLabel ? ` Hoje: ${modeLabel.toLowerCase()}.` : ''}
      </p>

      <BusinessProfileForm value={draft} onChange={setDraft} disabled={!canManage || saving} idPrefix="settings-bp" />

      {dirty && (modeChanged || specialtyChanged) && (
        <div className="p-3.5 rounded-xl bg-sky-50 border border-sky-200 text-[11px] text-sky-900 leading-relaxed flex gap-2.5">
          <Info className="w-4 h-4 shrink-0 mt-0.5 text-sky-600" />
          <ul className="space-y-1">
            {modeChanged && draft.receivingMode === 'PJ_ONLY' && (
              <li>
                Os lançamentos novos passam a ser sempre na pessoa jurídica. Receitas e despesas antigas em CPF{' '}
                <strong>continuam como estão</strong> e seguem aparecendo normalmente.
              </li>
            )}
            {modeChanged && draft.receivingMode === 'HYBRID' && (
              <li>A opção de pessoa física (CPF) volta a aparecer nos lançamentos novos.</li>
            )}
            {specialtyChanged && (
              <li>
                As categorias de procedimentos e os nomes padrão do plano de contas passam a usar a nova área. Nomes que você já
                personalizou <strong>não são alterados</strong>, e procedimentos já cadastrados continuam como estão.
              </li>
            )}
          </ul>
        </div>
      )}

      {!canManage ? (
        <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
          <Lock className="w-3.5 h-3.5" /> Você pode consultar o perfil, mas só quem gerencia as configurações da clínica pode alterá-lo.
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          <button
            type="button"
            data-testid="business-profile-save"
            onClick={handleSave}
            disabled={saving || !dirty || customMissing}
            className="px-4 py-2.5 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg shadow-xs transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed min-h-[40px]"
          >
            {saving ? 'Salvando...' : 'Salvar perfil'}
          </button>
        </div>
      )}

      <SuccessDialog
        isOpen={done}
        onClose={() => setDone(false)}
        title="Perfil do negócio atualizado"
        message="O sistema já está usando as novas configurações nos próximos lançamentos, categorias e plano de contas."
        primaryActionLabel="Entendi"
        onPrimaryAction={() => setDone(false)}
      />
    </div>
  );
};
