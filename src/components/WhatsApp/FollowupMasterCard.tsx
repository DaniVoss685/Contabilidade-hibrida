import React, { useState } from 'react';
import { HeartHandshake, Lock } from 'lucide-react';
import { db } from '../../lib/db';
import { hasPermission } from '../../lib/permissions';
import { setFollowupMaster } from '../../lib/followupTemplates';
import { FOLLOWUP_SEND_HOUR } from '../../../supabase/functions/_shared/followupRules';
import { useFollowupSettings } from '../../hooks/useFollowupSettings';
import { ConfirmDialog, SuccessDialog, Switch, useToast } from '../UI';

/**
 * Chave GERAL das mensagens de acompanhamento pós-procedimento (WhatsApp → Mensagens).
 * Nasce DESLIGADA: nada é enviado enquanto a clínica não ligar aqui. Ligar nunca envia mensagem do passado.
 */
export const FollowupMasterCard: React.FC = () => {
  const toast = useToast();
  const settings = useFollowupSettings();
  const user = db.getUser();
  const canManage = hasPermission(user?.role, 'settings:manage', user?.permissions, user?.isPrimary);
  const [confirmOn, setConfirmOn] = useState(false);
  const [doneOn, setDoneOn] = useState(false);
  const [saving, setSaving] = useState(false);

  const configured = db.getProcedures().filter((p) => p.followupEnabled).length;
  const sinceLabel = settings.enabledAt ? new Date(settings.enabledAt).toLocaleDateString('pt-BR') : '';

  const apply = async (enabled: boolean) => {
    setSaving(true);
    try {
      const res = await db.saveFollowupSettings(setFollowupMaster(settings, enabled, new Date().toISOString()));
      if (!res.success) {
        toast.warning('Salvo neste aparelho, mas ainda não chegou ao servidor. Tente de novo em instantes.');
        return;
      }
      if (enabled) setDoneOn(true);
      else toast.info('Mensagens de acompanhamento desligadas. Nada será enviado.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 shadow-xs space-y-3" data-testid="followup-master-card">
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-start gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
            <HeartHandshake className="w-5 h-5" />
          </div>
          <div>
            <h4 className="text-sm font-bold text-slate-900">Mensagens de acompanhamento (pós-procedimento)</h4>
            <p className="text-xs text-slate-500 leading-relaxed mt-0.5">
              Enviam ao paciente uma mensagem alguns dias depois do atendimento (cuidados, retorno, avaliação). O prazo e o texto são
              definidos no cadastro de cada procedimento.
            </p>
          </div>
        </div>
        <div className="shrink-0 pt-0.5">
          <Switch
            checked={settings.enabled}
            onChange={(on) => (on ? setConfirmOn(true) : apply(false))}
            disabled={!canManage || saving}
            bare
            ariaLabel="Enviar mensagens de acompanhamento"
            id="followup-master"
          />
        </div>
      </div>

      {settings.enabled ? (
        <p className="text-[11px] text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl p-3 leading-relaxed" data-testid="followup-master-on">
          <strong>Ligadas{sinceLabel ? ` desde ${sinceLabel}` : ''}.</strong> Saem às {FOLLOWUP_SEND_HOUR}h do dia combinado, só para atendimentos marcados como
          Finalizados depois dessa data, nos procedimentos com acompanhamento ligado ({configured}{' '}
          {configured === 1 ? 'procedimento' : 'procedimentos'} hoje). Não saem para quem foi agendado sem WhatsApp.
        </p>
      ) : (
        <p className="text-[11px] text-slate-600 bg-slate-50 border border-slate-200 rounded-xl p-3 leading-relaxed" data-testid="followup-master-off">
          <strong>Desligadas.</strong> Nenhuma mensagem de acompanhamento é enviada. Você pode configurar os procedimentos com calma; só começa a
          enviar quando você ligar aqui.
        </p>
      )}

      {!canManage && (
        <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
          <Lock className="w-3.5 h-3.5" /> Só quem gerencia as configurações da clínica pode ligar ou desligar.
        </div>
      )}

      <ConfirmDialog
        isOpen={confirmOn}
        onClose={() => setConfirmOn(false)}
        onCancel={() => setConfirmOn(false)}
        onConfirm={() => {
          setConfirmOn(false);
          apply(true);
        }}
        title="Ligar as mensagens de acompanhamento?"
        description="A clínica passa a enviar mensagens pelo WhatsApp aos pacientes, conforme cada procedimento configurado."
        consequence={`Só valem atendimentos marcados como Finalizados a partir de agora. Nada do passado é enviado. As mensagens saem às ${FOLLOWUP_SEND_HOUR}h.`}
        confirmLabel="Ligar"
        cancelLabel="Agora não"
        variant="primary"
      />
      <SuccessDialog
        isOpen={doneOn}
        onClose={() => setDoneOn(false)}
        title="Mensagens de acompanhamento ligadas"
        message="A partir de agora, os procedimentos com acompanhamento configurado enviam a mensagem no dia combinado. Você pode desligar quando quiser."
        primaryActionLabel="Entendi"
        onPrimaryAction={() => setDoneOn(false)}
      />
    </div>
  );
};
