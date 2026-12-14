import React, { useState } from 'react';
import { Sparkles } from 'lucide-react';
import { db } from '../../lib/db';
import { hasPermission } from '../../lib/permissions';
import { needsBusinessProfileSetup } from '../../lib/businessProfile';
import { Modal, SuccessDialog, useToast } from '../UI';
import { BusinessProfileForm, type BusinessProfileDraft } from './BusinessProfileForm';

/**
 * Primeiro acesso de uma clínica nova: como recebe (100% PJ ou PF + PJ) e qual a área de atuação.
 * Aparece uma única vez por clínica nova; depois disso o ajuste fica em Configurações → Perfil do Negócio.
 * "Decidir depois" fecha só nesta sessão (os padrões valem e a pergunta volta no próximo acesso).
 */
export const BusinessProfileSetupModal: React.FC<{ isOpen: boolean; onClose: () => void }> = ({ isOpen, onClose }) => {
  const toast = useToast();
  const [draft, setDraft] = useState<BusinessProfileDraft>({
    receivingMode: 'HYBRID',
    specialty: 'ODONTOLOGIA',
    customSpecialtyLabel: '',
  });
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);

  const customMissing = draft.specialty === 'OUTRA' && !draft.customSpecialtyLabel.trim();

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
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Modal
        isOpen={isOpen && !done}
        onClose={onClose}
        title="Vamos ajustar o sistema ao seu negócio"
        subtitle="Duas perguntas rápidas. Você pode mudar tudo depois em Configurações."
        eyebrow="Primeiro acesso"
        icon={<Sparkles className="w-5 h-5 text-emerald-600" />}
        maxWidth="3xl"
        closeOnBackdropClick={false}
        closeOnEscape={false}
        footer={
          <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2 w-full">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="px-4 py-2.5 text-xs font-semibold text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer min-h-[44px]"
            >
              Decidir depois
            </button>
            <button
              type="button"
              data-testid="business-profile-setup-save"
              onClick={handleSave}
              disabled={saving || customMissing}
              className="px-5 py-2.5 text-sm font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl shadow-xs transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed min-h-[44px]"
            >
              {saving ? 'Salvando...' : 'Salvar e continuar'}
            </button>
          </div>
        }
      >
        <BusinessProfileForm value={draft} onChange={setDraft} disabled={saving} idPrefix="setup-bp" />
      </Modal>

      <SuccessDialog
        isOpen={isOpen && done}
        onClose={onClose}
        title="Tudo pronto!"
        message="Configuramos o sistema para o seu negócio. Se precisar mudar, é só ir em Configurações → Perfil do Negócio."
        primaryActionLabel="Começar a usar"
        onPrimaryAction={onClose}
      />
    </>
  );
};

/**
 * Porteiro: monta a tela de primeiro acesso só para clínica NOVA (perfil pendente), para quem pode alterar
 * configurações. Clínicas antigas (sem perfil gravado) nunca são interrompidas.
 */
export const BusinessProfileSetupGate: React.FC<{ activeTenantId?: string }> = ({ activeTenantId }) => {
  const [, force] = useState(0);
  const [dismissedFor, setDismissedFor] = useState<string | null>(null);
  // Tenant para o qual a tela está aberta. Fica aberta até o usuário fechar (inclusive a confirmação de sucesso),
  // mesmo depois que o perfil deixa de estar "pendente" ao salvar.
  const [openFor, setOpenFor] = useState<string | null>(null);

  React.useEffect(() => db.subscribe(() => force((n) => n + 1)), []);

  const user = db.getUser();
  const pending = needsBusinessProfileSetup(db.getPreferences().businessProfile);
  const canManage = hasPermission(user?.role, 'settings:manage', user?.permissions, user?.isPrimary);
  const tenant = activeTenantId || 'tenant';
  const shouldOpen = pending && canManage && dismissedFor !== tenant;

  React.useEffect(() => {
    if (shouldOpen && openFor !== tenant) setOpenFor(tenant);
  }, [shouldOpen, openFor, tenant]);

  if (openFor !== tenant) return null;
  return (
    <BusinessProfileSetupModal
      isOpen
      onClose={() => {
        setDismissedFor(tenant);
        setOpenFor(null);
      }}
    />
  );
};
