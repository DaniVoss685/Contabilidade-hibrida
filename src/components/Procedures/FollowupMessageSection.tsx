import React, { useMemo, useRef, useState } from 'react';
import { AlertTriangle, BookmarkPlus, CheckCircle2, MessageCircle, Save, Trash2 } from 'lucide-react';
import { db } from '../../lib/db';
import { useFollowupSettings } from '../../hooks/useFollowupSettings';
import {
  FOLLOWUP_MAX_DAYS,
  FOLLOWUP_MIN_DAYS,
  FOLLOWUP_TAGS,
  FOLLOWUP_SEND_HOUR,
  addDaysToDate,
  renderFollowupMessage,
} from '../../../supabase/functions/_shared/followupRules';
import {
  findTemplate,
  listAllTemplates,
  removeClinicTemplate,
  saveClinicTemplate,
  validateTemplateDraft,
} from '../../lib/followupTemplates';
import { ConfirmDialog, Switch, useToast } from '../UI';

export interface FollowupDraft {
  enabled: boolean;
  /** Texto do campo (permite digitar livremente; validado ao salvar). */
  days: string;
  message: string;
  templateId: string | null;
}

export const EMPTY_FOLLOWUP_DRAFT: FollowupDraft = { enabled: false, days: '', message: '', templateId: null };

const DAY_CHIPS = [1, 2, 3, 7, 15, 30, 90, 180];

interface Props {
  value: FollowupDraft;
  onChange: (next: FollowupDraft) => void;
  errors?: { days?: string; message?: string };
  procedureName: string;
}

const fieldClass =
  'w-full text-sm rounded-xl border border-slate-200 px-3.5 py-2.5 bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-all';

/**
 * Cadastro do procedimento → "Mensagem de acompanhamento".
 * Didático: 1) quando enviar, 2) escolher um modelo pronto (ou da clínica), 3) ajustar o texto e ver a prévia.
 * Só descreve a configuração; o envio é feito no servidor e só acontece com a chave geral da clínica ligada.
 */
export const FollowupMessageSection: React.FC<Props> = ({ value, onChange, errors, procedureName }) => {
  const toast = useToast();
  const settings = useFollowupSettings();
  const textRef = useRef<HTMLTextAreaElement>(null);
  const [saveAsOpen, setSaveAsOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [nameError, setNameError] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const templates = useMemo(() => listAllTemplates(settings.templates), [settings.templates]);
  const selected = findTemplate(value.templateId, settings.templates);
  const edited = Boolean(selected && value.message.trim() !== selected.message.trim());
  const daysNumber = Number(value.days);
  const validDays = Number.isInteger(daysNumber) && daysNumber >= FOLLOWUP_MIN_DAYS && daysNumber <= FOLLOWUP_MAX_DAYS;

  // Prévia com o MESMO renderizador do servidor
  const preview = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    const d = validDays ? daysNumber : 3;
    return renderFollowupMessage(value.message || '', {
      paciente: 'Maria Souza',
      procedimento: procedureName.trim() || 'seu procedimento',
      profissional: db.getProfessional()?.name || 'nossa equipe',
      clinica: db.getActiveClinicDisplayName() || db.getOrg()?.name || 'nossa clínica',
      appointmentDate: addDaysToDate(today, -d),
      dias: d,
    });
  }, [value.message, procedureName, daysNumber, validDays]);

  const insertTag = (tag: string) => {
    const el = textRef.current;
    const start = el?.selectionStart ?? value.message.length;
    const end = el?.selectionEnd ?? value.message.length;
    const next = value.message.slice(0, start) + tag + value.message.slice(end);
    onChange({ ...value, message: next });
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(start + tag.length, start + tag.length);
    });
  };

  const pickTemplate = (id: string) => {
    const t = templates.find((x) => x.id === id);
    if (!t) return;
    onChange({ ...value, templateId: t.id, message: t.message, days: String(t.suggestedDays) });
  };

  const persist = async (list: typeof settings.templates, okMessage: string) => {
    setBusy(true);
    try {
      const res = await db.saveFollowupSettings({ ...settings, templates: list });
      if (res.success) toast.success(okMessage);
      else toast.warning('Salvo neste aparelho, mas ainda não chegou ao servidor. Tente de novo em instantes.');
      return true;
    } finally {
      setBusy(false);
    }
  };

  const draftFor = (name: string) => ({ name, message: value.message, suggestedDays: validDays ? daysNumber : selected?.suggestedDays ?? 3 });

  const handleSaveAsNew = async () => {
    const check = validateTemplateDraft(draftFor(newName), settings.templates);
    if (!check.valid) {
      setNameError(check.errors.name || check.errors.message || check.errors.suggestedDays || 'Confira os dados do modelo.');
      return;
    }
    const { list, saved } = saveClinicTemplate(settings.templates, draftFor(newName), { nowIso: new Date().toISOString() });
    await persist(list, `Modelo "${saved.name}" salvo para a sua clínica.`);
    onChange({ ...value, templateId: saved.id });
    setSaveAsOpen(false);
    setNewName('');
    setNameError(null);
  };

  const handleUpdate = async () => {
    if (!selected || selected.source !== 'clinic') return;
    const check = validateTemplateDraft(draftFor(selected.name), settings.templates, selected.id);
    if (!check.valid) {
      toast.warning(check.errors.message || check.errors.suggestedDays || 'Confira a mensagem antes de atualizar o modelo.');
      return;
    }
    const { list } = saveClinicTemplate(settings.templates, draftFor(selected.name), { editingId: selected.id, nowIso: new Date().toISOString() });
    await persist(list, `Modelo "${selected.name}" atualizado.`);
  };

  const handleDelete = async () => {
    if (!selected || selected.source !== 'clinic') return;
    await persist(removeClinicTemplate(settings.templates, selected.id), `Modelo "${selected.name}" apagado.`);
    onChange({ ...value, templateId: null });
    setDeleteOpen(false);
  };

  return (
    <div className="space-y-4" data-testid="followup-section">
      <div className="flex items-start justify-between gap-3">
        <div>
          <span className="block text-[11px] font-bold text-slate-400 uppercase tracking-wider">6. Mensagem de acompanhamento (opcional)</span>
          <p className="text-xs text-slate-500 mt-1.5 leading-relaxed max-w-xl">
            Envie uma mensagem ao paciente alguns dias depois do atendimento: cuidados pós-cirurgia, convite para retorno, avaliação do
            atendimento. Você escolhe o prazo e o texto.
          </p>
        </div>
        <div className="shrink-0 pt-0.5">
          <Switch
            checked={value.enabled}
            onChange={(enabled) => onChange({ ...value, enabled })}
            bare
            ariaLabel="Enviar mensagem de acompanhamento deste procedimento"
            id="followup-enabled"
          />
        </div>
      </div>

      {value.enabled && (
        <div className="rounded-2xl border border-slate-200/90 bg-slate-50/40 p-4 sm:p-5 space-y-5">
          {/* Estado real do envio */}
          {settings.enabled ? (
            <div className="flex gap-2.5 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-[11px] text-emerald-900 leading-relaxed">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 mt-0.5" />
              <span>
                A clínica está com as mensagens de acompanhamento <strong>ligadas</strong>. Elas saem às {FOLLOWUP_SEND_HOUR}h do dia combinado,
                só para atendimentos marcados como <strong>Finalizado</strong> depois de ligar aqui, e não saem para quem foi agendado sem
                WhatsApp.
              </span>
            </div>
          ) : (
            <div className="flex gap-2.5 p-3 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-900 leading-relaxed" data-testid="followup-master-off">
              <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 mt-0.5" />
              <span>
                <strong>Nenhuma mensagem será enviada ainda.</strong> A chave geral de mensagens de acompanhamento da clínica está desligada.
                Você pode configurar tudo agora; quando quiser começar a enviar, ligue em <strong>WhatsApp → Mensagens</strong>.
              </span>
            </div>
          )}

          {/* 1. Quando */}
          <div className="space-y-2.5">
            <span className="block text-xs font-bold text-slate-800">1. Quando enviar?</span>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                inputMode="numeric"
                data-testid="followup-days"
                aria-label="Quantos dias depois do atendimento"
                value={value.days}
                onChange={(e) => onChange({ ...value, days: e.target.value.replace(/\D/g, '').slice(0, 3) })}
                className={`${fieldClass.replace('w-full', 'w-20')} text-center font-bold`}
                placeholder="3"
              />
              <span className="text-xs text-slate-600">dias depois do atendimento</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {DAY_CHIPS.map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => onChange({ ...value, days: String(d) })}
                  className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer min-h-[32px] ${
                    value.days === String(d)
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300'
                  }`}
                >
                  {d === 1 ? '1 dia' : d >= 30 ? `${d} dias` : `${d} dias`}
                </button>
              ))}
            </div>
            {errors?.days && <p className="text-[11px] text-rose-600">{errors.days}</p>}
            <p className="text-[11px] text-slate-500 leading-relaxed">
              Conta a partir do dia da consulta, quando ela for marcada como <strong>Finalizada</strong>. Exemplo: cirurgia no dia 10 com 3 dias →
              mensagem no dia 13, às {FOLLOWUP_SEND_HOUR}h.
            </p>
          </div>

          {/* 2. Modelo */}
          <div className="space-y-2.5">
            <span className="block text-xs font-bold text-slate-800">2. Escolha um modelo (ou escreva o seu)</span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-72 overflow-y-auto pr-1" role="radiogroup" aria-label="Modelos de mensagem">
              {templates.map((t) => {
                const isSel = value.templateId === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="radio"
                    aria-checked={isSel}
                    data-testid={`followup-tpl-${t.id}`}
                    onClick={() => pickTemplate(t.id)}
                    className={`text-left rounded-xl border p-3 transition-all cursor-pointer min-h-[72px] focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40 ${
                      isSel ? 'border-emerald-500 bg-emerald-50/60 ring-1 ring-emerald-500/20' : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-900 leading-snug">{t.name}</span>
                      <span
                        className={`shrink-0 text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded ${
                          t.source === 'clinic' ? 'bg-indigo-50 text-indigo-700 border border-indigo-200' : 'bg-slate-100 text-slate-500 border border-slate-200'
                        }`}
                      >
                        {t.source === 'clinic' ? 'Sua clínica' : 'Pronto'}
                      </span>
                    </span>
                    <span className="block text-[11px] text-slate-500 leading-snug mt-1">{t.description}</span>
                    <span className="block text-[10px] font-semibold text-slate-400 mt-1.5">Sugestão: {t.suggestedDays} {t.suggestedDays === 1 ? 'dia' : 'dias'}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3. Texto */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="followup-message" className="text-xs font-bold text-slate-800">
                3. Texto da mensagem
                {selected && (
                  <span className="ml-2 text-[10px] font-semibold text-slate-400">
                    {edited ? `modelo "${selected.name}" (editado)` : `modelo "${selected.name}"`}
                  </span>
                )}
              </label>
              <span className={`text-[10px] font-mono ${value.message.length > 1000 ? 'text-rose-600' : 'text-slate-400'}`}>{value.message.length}/1000</span>
            </div>
            <textarea
              id="followup-message"
              ref={textRef}
              data-testid="followup-message"
              rows={5}
              value={value.message}
              onChange={(e) => onChange({ ...value, message: e.target.value })}
              placeholder="Escolha um modelo acima ou escreva sua mensagem. Use as etiquetas abaixo para preencher o nome do paciente, o procedimento etc."
              className={`${fieldClass} resize-y leading-relaxed`}
            />
            {errors?.message && <p className="text-[11px] text-rose-600">{errors.message}</p>}
            <div className="flex flex-wrap gap-1.5" aria-label="Etiquetas que o sistema preenche sozinho">
              {FOLLOWUP_TAGS.map((t) => (
                <button
                  key={t.tag}
                  type="button"
                  title={`${t.label} (ex.: ${t.example})`}
                  onClick={() => insertTag(t.tag)}
                  className="px-2.5 py-1.5 rounded-lg text-[11px] font-mono font-semibold bg-white border border-slate-200 text-slate-600 hover:border-emerald-300 hover:text-emerald-800 transition-colors cursor-pointer min-h-[32px]"
                >
                  {t.tag}
                </button>
              ))}
            </div>
            <p className="text-[10px] text-slate-400">Toque numa etiqueta para colocá-la no texto. O sistema troca pelo dado real de cada paciente na hora do envio.</p>

            {/* Gerenciar modelos */}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                disabled={busy || value.message.trim().length < 10}
                onClick={() => {
                  setSaveAsOpen((o) => !o);
                  setNameError(null);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-[11px] font-bold bg-white border border-slate-200 text-slate-700 hover:border-emerald-300 hover:text-emerald-800 transition-colors cursor-pointer disabled:opacity-50 min-h-[36px]"
                data-testid="followup-save-as"
              >
                <BookmarkPlus className="w-3.5 h-3.5" /> Salvar como modelo da clínica
              </button>
              {selected?.source === 'clinic' && (
                <>
                  <button
                    type="button"
                    disabled={busy || !edited}
                    onClick={handleUpdate}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-[11px] font-bold bg-white border border-slate-200 text-slate-700 hover:border-emerald-300 transition-colors cursor-pointer disabled:opacity-50 min-h-[36px]"
                    data-testid="followup-update-template"
                  >
                    <Save className="w-3.5 h-3.5" /> Atualizar este modelo
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setDeleteOpen(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-[11px] font-bold text-rose-700 hover:bg-rose-50 transition-colors cursor-pointer disabled:opacity-50 min-h-[36px]"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Apagar modelo
                  </button>
                </>
              )}
            </div>
            {saveAsOpen && (
              <div className="flex flex-col sm:flex-row gap-2 p-3 rounded-xl bg-white border border-slate-200">
                <div className="flex-1">
                  <input
                    type="text"
                    data-testid="followup-new-name"
                    value={newName}
                    maxLength={60}
                    onChange={(e) => {
                      setNewName(e.target.value);
                      setNameError(null);
                    }}
                    placeholder="Nome do modelo (ex.: Pós-clareamento)"
                    aria-label="Nome do novo modelo"
                    className={fieldClass}
                  />
                  {nameError && <p className="text-[11px] text-rose-600 mt-1">{nameError}</p>}
                </div>
                <button
                  type="button"
                  onClick={handleSaveAsNew}
                  disabled={busy}
                  data-testid="followup-save-new"
                  className="px-4 py-2.5 rounded-xl text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 transition-colors cursor-pointer disabled:opacity-50 min-h-[40px]"
                >
                  Salvar modelo
                </button>
              </div>
            )}
            <p className="text-[10px] text-slate-400 leading-relaxed">
              Cada procedimento guarda a sua própria cópia do texto: editar ou apagar um modelo depois não muda os procedimentos que já o usaram.
            </p>
          </div>

          {/* Prévia */}
          <div className="space-y-2">
            <span className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
              <MessageCircle className="w-3.5 h-3.5 text-emerald-600" /> Prévia (como o paciente vai ver)
            </span>
            <div className="rounded-2xl bg-[#e7f0e4] p-3">
              <div className="max-w-[92%] rounded-2xl rounded-tl-sm bg-white px-3.5 py-2.5 text-[13px] text-slate-800 leading-relaxed whitespace-pre-wrap shadow-2xs" data-testid="followup-preview">
                {preview.trim() ? preview : <span className="text-slate-400">A mensagem aparece aqui.</span>}
              </div>
            </div>
            <p className="text-[10px] text-slate-400">Exemplo com a paciente "Maria Souza". Os dados reais de cada paciente entram no envio.</p>
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        onConfirm={handleDelete}
        title="Apagar este modelo?"
        description={`O modelo "${selected?.name || ''}" será removido da sua clínica. Procedimentos que já usaram esse texto continuam com a cópia deles.`}
        confirmLabel="Apagar modelo"
        variant="danger"
      />
    </div>
  );
};
