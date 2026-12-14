/**
 * Modelos de mensagem de ACOMPANHAMENTO pós-procedimento.
 *
 *  - Modelos do SISTEMA (prontos, não editáveis no lugar: ao editar, a recepção salva uma cópia própria).
 *  - Modelos da CLÍNICA (a recepção cria/edita/apaga; ficam em df_system_preferences.followup_settings).
 *
 * Funções puras: telas e testes usam as mesmas. A prévia usa o MESMO renderizador do servidor
 * (supabase/functions/_shared/followupRules.ts).
 */
import { FOLLOWUP_MAX_DAYS, FOLLOWUP_MIN_DAYS, unknownFollowupTags } from '../../supabase/functions/_shared/followupRules';

export interface FollowupTemplate {
  id: string;
  name: string;
  /** Quando usar (frase curta, didática). */
  description: string;
  /** Sugestão de "quantos dias depois". */
  suggestedDays: number;
  message: string;
  /** 'system' = pronto do sistema; 'clinic' = criado pela recepção. */
  source: 'system' | 'clinic';
}

export interface ClinicFollowupTemplate {
  id: string;
  name: string;
  description?: string;
  suggestedDays: number;
  message: string;
  createdAt: string;
  updatedAt: string;
}

/** Configuração da clínica (df_system_preferences.followup_settings). Ausente = tudo desligado. */
export interface FollowupSettings {
  /** Chave geral. Desligada por padrão: nada é enviado enquanto a clínica não ligar. */
  enabled: boolean;
  /** Quando a chave geral foi ligada pela última vez (consultas anteriores nunca recebem retroativo). */
  enabledAt?: string | null;
  templates: ClinicFollowupTemplate[];
}

export const DEFAULT_FOLLOWUP_SETTINGS: FollowupSettings = { enabled: false, enabledAt: null, templates: [] };

export const MAX_CLINIC_TEMPLATES = 30;
export const MAX_TEMPLATE_NAME = 60;

const sys = (id: string, name: string, description: string, suggestedDays: number, message: string): FollowupTemplate => ({
  id: `sys_${id}`,
  name,
  description,
  suggestedDays,
  message,
  source: 'system',
});

/** Modelos prontos. Texto neutro (serve para qualquer área), tom acolhedor, sem promessa clínica. */
export const SYSTEM_FOLLOWUP_TEMPLATES: FollowupTemplate[] = [
  sys(
    'pos_cirurgia',
    'Pós-cirurgia: como você está?',
    'Poucos dias depois de uma cirurgia ou procedimento invasivo, para saber se está tudo bem.',
    3,
    'Olá, {{paciente}}! Aqui é da {{clinica}}. 💙 Já se passaram {{dias}} dias do seu procedimento ({{procedimento}}) com {{profissional}}. Como você está se sentindo? Se tiver dor forte, sangramento, inchaço que aumenta, febre ou qualquer dúvida, responda esta mensagem que nossa equipe te orienta.'
  ),
  sys(
    'pos_procedimento',
    'Pós-procedimento: tudo certo?',
    'Mensagem curta e leve, 1 ou 2 dias depois de qualquer procedimento.',
    2,
    'Olá, {{paciente}}! Passando para saber como você está depois do seu atendimento ({{procedimento}}) na {{clinica}}. Ficou com alguma dúvida ou desconforto? É só responder por aqui. 😊'
  ),
  sys(
    'cuidados',
    'Lembrete de cuidados',
    'No dia seguinte, reforça repouso, medicação e cuidados combinados na consulta.',
    1,
    'Olá, {{paciente}}! Aqui é da {{clinica}}. Lembrando de seguir as orientações que passamos no seu atendimento ({{procedimento}}) com {{profissional}}: repouso, medicação e cuidados combinados. Qualquer dúvida, estamos por aqui. 💙'
  ),
  sys(
    'retirada_pontos',
    'Retirada de pontos ou curativo',
    'Cerca de uma semana depois, convida o paciente para retirar pontos, curativo ou fazer a avaliação.',
    7,
    'Olá, {{paciente}}! Já faz {{dias}} dias do seu atendimento ({{procedimento}}) na {{clinica}}. Está na hora de fazermos a revisão e, se for o caso, retirar pontos ou curativo. Vamos agendar? É só responder esta mensagem. 😊'
  ),
  sys(
    'retorno',
    'Convite para retorno',
    'Convida o paciente a marcar o retorno combinado, sem esperar ele lembrar.',
    15,
    'Olá, {{paciente}}! Aqui é da {{clinica}}. Já se passaram {{dias}} dias do seu atendimento com {{profissional}} e está na hora do seu retorno. Quer que a gente reserve um horário? Responda por aqui e agendamos. 💙'
  ),
  sys(
    'satisfacao',
    'Como foi sua experiência?',
    'No dia seguinte, pede uma avaliação do atendimento (ótimo para melhorar e para pedir indicações).',
    1,
    'Olá, {{paciente}}! Obrigado por escolher a {{clinica}}. 💙 De 0 a 10, quanto você recomendaria o atendimento que teve com {{profissional}}? Sua opinião nos ajuda a cuidar cada vez melhor de você.'
  ),
  sys(
    'proxima_sessao',
    'Próxima sessão do tratamento',
    'Para tratamentos em várias etapas: lembra de agendar a próxima sessão.',
    14,
    'Olá, {{paciente}}! Seu tratamento ({{procedimento}}) tem a próxima etapa chegando. 😊 Que tal já deixarmos seu horário reservado na {{clinica}}? Responda esta mensagem e agendamos.'
  ),
  sys(
    'manutencao_periodica',
    'Manutenção periódica (6 meses)',
    'Revisões de rotina: avisa quando passou o prazo para voltar.',
    180,
    'Olá, {{paciente}}! Aqui é da {{clinica}}. Já faz {{dias}} dias do seu último atendimento ({{procedimento}}) e é um bom momento para fazer sua revisão de rotina. Vamos reservar um horário para você? 💙'
  ),
];

export function listAllTemplates(clinic: ClinicFollowupTemplate[] | undefined | null): FollowupTemplate[] {
  const own: FollowupTemplate[] = (clinic || []).map((t) => ({
    id: t.id,
    name: t.name,
    description: t.description || 'Modelo salvo pela sua clínica.',
    suggestedDays: t.suggestedDays,
    message: t.message,
    source: 'clinic',
  }));
  return [...own, ...SYSTEM_FOLLOWUP_TEMPLATES];
}

export function findTemplate(id: string | null | undefined, clinic: ClinicFollowupTemplate[] | undefined | null): FollowupTemplate | undefined {
  if (!id) return undefined;
  return listAllTemplates(clinic).find((t) => t.id === id);
}

export interface TemplateDraft {
  name: string;
  message: string;
  suggestedDays: number;
  description?: string;
}

export function validateTemplateDraft(
  draft: TemplateDraft,
  existing: ClinicFollowupTemplate[] | undefined | null,
  editingId?: string | null
): { valid: boolean; errors: { name?: string; message?: string; suggestedDays?: string } } {
  const errors: { name?: string; message?: string; suggestedDays?: string } = {};
  const name = (draft.name || '').trim();
  if (!name) errors.name = 'Dê um nome ao modelo.';
  else if (name.length > MAX_TEMPLATE_NAME) errors.name = `O nome pode ter até ${MAX_TEMPLATE_NAME} caracteres.`;
  else {
    const clash = [...(existing || []).filter((t) => t.id !== editingId), ...SYSTEM_FOLLOWUP_TEMPLATES].some(
      (t) => t.name.trim().toLowerCase() === name.toLowerCase()
    );
    if (clash) errors.name = 'Já existe um modelo com esse nome.';
  }
  const msg = (draft.message || '').trim();
  if (msg.length < 10) errors.message = 'Escreva a mensagem (mínimo de 10 caracteres).';
  else if (msg.length > 1000) errors.message = 'A mensagem passou de 1000 caracteres.';
  else if (unknownFollowupTags(msg).length > 0) errors.message = `Etiqueta desconhecida: ${unknownFollowupTags(msg).join(', ')}.`;
  const d = Number(draft.suggestedDays);
  if (!Number.isInteger(d) || d < FOLLOWUP_MIN_DAYS || d > FOLLOWUP_MAX_DAYS) errors.suggestedDays = `Informe de ${FOLLOWUP_MIN_DAYS} a ${FOLLOWUP_MAX_DAYS} dias.`;
  if (!editingId && (existing || []).length >= MAX_CLINIC_TEMPLATES) errors.name = `Limite de ${MAX_CLINIC_TEMPLATES} modelos salvos.`;
  return { valid: Object.keys(errors).length === 0, errors };
}

/** Salva (cria ou atualiza) um modelo da clínica. Devolve a nova lista e o modelo salvo. */
export function saveClinicTemplate(
  list: ClinicFollowupTemplate[] | undefined | null,
  draft: TemplateDraft,
  opts: { editingId?: string | null; nowIso: string; newId?: string }
): { list: ClinicFollowupTemplate[]; saved: ClinicFollowupTemplate } {
  const current = list || [];
  const base = {
    name: draft.name.trim(),
    description: draft.description?.trim() || undefined,
    suggestedDays: Math.trunc(Number(draft.suggestedDays)),
    message: draft.message.trim(),
  };
  if (opts.editingId && current.some((t) => t.id === opts.editingId)) {
    const saved = { ...current.find((t) => t.id === opts.editingId)!, ...base, updatedAt: opts.nowIso };
    return { list: current.map((t) => (t.id === opts.editingId ? saved : t)), saved };
  }
  const saved: ClinicFollowupTemplate = {
    id: opts.newId || `tpl_${Date.parse(opts.nowIso) || Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    ...base,
    createdAt: opts.nowIso,
    updatedAt: opts.nowIso,
  };
  return { list: [...current, saved], saved };
}

export function removeClinicTemplate(list: ClinicFollowupTemplate[] | undefined | null, id: string): ClinicFollowupTemplate[] {
  return (list || []).filter((t) => t.id !== id);
}

/** Liga/desliga a chave geral. Ao LIGAR, a data é renovada: nada do passado é enviado. */
export function setFollowupMaster(settings: FollowupSettings | undefined | null, enabled: boolean, nowIso: string): FollowupSettings {
  const cur = settings || DEFAULT_FOLLOWUP_SETTINGS;
  if (enabled === cur.enabled) return { ...cur, templates: cur.templates || [] };
  return { ...cur, templates: cur.templates || [], enabled, enabledAt: enabled ? nowIso : cur.enabledAt ?? null };
}

/**
 * Data de ativação do acompanhamento de um procedimento: renova ao LIGAR (desligado → ligado ou procedimento novo),
 * preserva enquanto continua ligado. Evita mensagens retroativas.
 */
export function nextFollowupEnabledAt(
  prev: { enabled?: boolean; enabledAt?: string | null } | undefined,
  nextEnabled: boolean,
  nowIso: string
): string | null {
  if (!nextEnabled) return prev?.enabledAt ?? null;
  if (prev?.enabled && prev.enabledAt) return prev.enabledAt;
  return nowIso;
}
