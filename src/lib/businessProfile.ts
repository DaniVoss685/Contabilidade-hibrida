/**
 * Perfil do negócio da clínica (primeiro acesso + Configurações).
 *
 * Duas decisões, independentes uma da outra:
 *  1. COMO A CLÍNICA RECEBE — "100% na pessoa jurídica" ou "parte na pessoa física e parte na PJ".
 *  2. QUAL É A ESPECIALIDADE — define categorias de procedimentos, nomes do plano de contas e o conselho (CRO, CRM...).
 *
 * REGRA DE OURO: perfil ausente = Odontologia + Híbrido, exatamente o comportamento de antes deste arquivo existir.
 * Nenhuma clínica já cadastrada muda por conta disto; só muda quando alguém escolhe e salva.
 *
 * As telas NUNCA decidem por conta própria ("if PJ..."): sempre perguntam para as funções daqui.
 * Os motores fiscais (taxEngine, fiscalBase, Carnê-Leão) NÃO leem o perfil: sem lançamento em CPF eles
 * naturalmente dão zero. O perfil só controla o que o usuário pode ESCOLHER ao lançar algo novo — registros
 * antigos em CPF continuam abrindo, aparecendo e sendo editados normalmente.
 */
import type { ExpenseCategory, TaxOrigin } from '../types';
import { DEFAULT_OPERATIONAL_GROUP_TEXT } from './chartOfAccountsData';

// ---------------------------------------------------------------------------
// Tipos
// ---------------------------------------------------------------------------

/** PJ_ONLY = tudo entra na empresa (não aparece nada de pessoa física). HYBRID = parte PF, parte PJ. */
export type ReceivingMode = 'PJ_ONLY' | 'HYBRID';

export type SpecialtyId =
  | 'ODONTOLOGIA'
  | 'ENDOCRINOLOGIA'
  | 'DERMATOLOGIA'
  | 'CARDIOLOGIA'
  | 'GINECOLOGIA'
  | 'PEDIATRIA'
  | 'ORTOPEDIA'
  | 'OFTALMOLOGIA'
  | 'CLINICA_GERAL'
  | 'PSICOLOGIA'
  | 'NUTRICAO'
  | 'FISIOTERAPIA'
  | 'OUTRA';

export interface BusinessProfile {
  receivingMode: ReceivingMode;
  specialty: SpecialtyId;
  /** Só quando specialty = OUTRA: nome livre que o usuário digitou (ex.: "Reumatologia"). */
  customSpecialtyLabel?: string;
  /** null/ausente = ainda não passou pelo primeiro acesso (a tela de configuração inicial deve aparecer). */
  configuredAt?: string | null;
}

export const DEFAULT_RECEIVING_MODE: ReceivingMode = 'HYBRID';
export const DEFAULT_SPECIALTY: SpecialtyId = 'ODONTOLOGIA';

export const RECEIVING_MODE_OPTIONS: { value: ReceivingMode; label: string; description: string }[] = [
  {
    value: 'PJ_ONLY',
    label: 'Tudo na pessoa jurídica',
    description: 'Todo o faturamento entra no CNPJ. O sistema não mostra nada de pessoa física (CPF, Carnê-Leão).',
  },
  {
    value: 'HYBRID',
    label: 'Parte na pessoa física, parte na PJ',
    description: 'Você recebe uma parte no CPF e outra no CNPJ. Cada lançamento pergunta de qual lado entrou.',
  },
];

// ---------------------------------------------------------------------------
// Perfil efetivo (com os padrões de antes)
// ---------------------------------------------------------------------------

export function resolveBusinessProfile(raw?: Partial<BusinessProfile> | null): BusinessProfile {
  const specialty = isSpecialtyId(raw?.specialty) ? raw!.specialty! : DEFAULT_SPECIALTY;
  const receivingMode: ReceivingMode = raw?.receivingMode === 'PJ_ONLY' ? 'PJ_ONLY' : DEFAULT_RECEIVING_MODE;
  const custom = (raw?.customSpecialtyLabel || '').trim();
  return {
    receivingMode,
    specialty,
    ...(specialty === 'OUTRA' && custom ? { customSpecialtyLabel: custom } : {}),
    configuredAt: raw?.configuredAt ?? null,
  };
}

/** Existe um perfil que ainda espera o primeiro acesso? (só clínicas criadas depois deste recurso têm isso) */
export function needsBusinessProfileSetup(raw?: Partial<BusinessProfile> | null): boolean {
  return Boolean(raw) && !raw!.configuredAt;
}

export function isSpecialtyId(v: unknown): v is SpecialtyId {
  return typeof v === 'string' && v in SPECIALTIES;
}

// ---------------------------------------------------------------------------
// Pessoa física x jurídica
// ---------------------------------------------------------------------------

/** A clínica trabalha com pessoa física? Falso = esconda qualquer escolha/menção a CPF nos lançamentos novos. */
export function showsPf(profile?: Partial<BusinessProfile> | null): boolean {
  return resolveBusinessProfile(profile).receivingMode !== 'PJ_ONLY';
}

/** Origens que o usuário pode escolher num lançamento NOVO (receita/conta a receber). */
export function allowedTaxOrigins(profile?: Partial<BusinessProfile> | null): TaxOrigin[] {
  return showsPf(profile) ? ['CPF', 'CNPJ'] : ['CNPJ'];
}

/** Origem pré-selecionada num lançamento novo. Híbrido mantém o padrão histórico (CPF). */
export function defaultTaxOrigin(profile?: Partial<BusinessProfile> | null): TaxOrigin {
  return showsPf(profile) ? 'CPF' : 'CNPJ';
}

/**
 * Origem a usar para um registro que JÁ existe: o valor gravado sempre vence (nunca reescrevemos histórico);
 * só quando não há valor é que vale o padrão do perfil.
 */
export function resolveExistingTaxOrigin(
  stored: TaxOrigin | undefined | null,
  profile?: Partial<BusinessProfile> | null
): TaxOrigin {
  return stored === 'CPF' || stored === 'CNPJ' ? stored : defaultTaxOrigin(profile);
}

/**
 * Opções de origem para um formulário. Em edição de um registro antigo que está em CPF, a opção CPF continua
 * disponível (senão o usuário não conseguiria nem salvar sem trocar o valor sem querer).
 */
export function taxOriginOptionsFor(
  profile: Partial<BusinessProfile> | null | undefined,
  currentValue?: TaxOrigin | null
): TaxOrigin[] {
  const base = allowedTaxOrigins(profile);
  if (currentValue && !base.includes(currentValue)) return [...base, currentValue];
  return base;
}

// ---------------------------------------------------------------------------
// Especialidades
// ---------------------------------------------------------------------------

export interface ProcedureCategoryDef {
  value: string;
  label: string;
  /** Rótulo curto (cartões/tabelas). */
  short: string;
}

interface SpecialtyDef {
  label: string;
  /** Sigla do conselho (CRO, CRM...). */
  council: string;
  /** Nome por extenso do conselho. */
  councilName: string;
  /** Exemplo de associações da área para o plano de contas. */
  associations: string;
  /** Rótulo do tipo de atendimento (ex.: "Consulta"). */
  encounter: string;
  categories: ProcedureCategoryDef[];
  /** Relabels do plano de contas (id da categoria -> nome). Só para o que é específico de odontologia. */
  chart?: Record<string, string>;
}

const c = (value: string, label: string, short?: string): ProcedureCategoryDef => ({
  value,
  label,
  short: short || label,
});

/** Categorias de procedimento de odontologia — IDÊNTICAS às que já existiam (valores gravados no banco). */
const DENTAL_CATEGORIES: ProcedureCategoryDef[] = [
  c('PREVENTIVA', 'Preventiva / Profilaxia', 'Preventiva'),
  c('DENTISTICA', 'Dentística Restauradora', 'Dentística'),
  c('ENDODONTIA', 'Endodontia (Canal)', 'Endodontia'),
  c('PERIODONTIA', 'Periodontia', 'Periodontia'),
  c('CIRURGIA', 'Cirurgia Oral / Exodontia', 'Cirurgia'),
  c('PROTESE', 'Prótese Dentária', 'Prótese'),
  c('IMPLANTODONTIA', 'Implantodontia', 'Implante'),
  c('ORTODONTIA', 'Ortodontia', 'Ortodontia'),
  c('ESTETICA', 'Estética / Harmonização', 'Estética'),
  c('OUTROS', 'Outros Procedimentos', 'Outros'),
];

/**
 * Nomes que o plano de contas odontológico traz por padrão (cat_XX_YY). É com isto que sabemos se o usuário
 * personalizou um nome: só trocamos o que ainda está igual a algum padrão conhecido.
 */
export const DENTAL_CHART_NAMES: Record<string, string> = {
  cat_04_01: 'Materiais restauradores (resinas, adesivos)',
  cat_04_02: 'Anestésicos e agulhas',
  cat_04_03: 'Materiais cirúrgicos e fios de sutura',
  cat_04_04: 'Ortodontia (braquetes, fios, elásticos)',
  cat_04_05: 'Endodontia (limas, cones, cimentos)',
  cat_04_06: 'Implantodontia (implantes, cicatrizadores)',
  cat_04_07: 'Materiais de moldagem (alginato, silicone)',
  cat_04_08: 'Materiais descartáveis e sugadores',
  cat_06_01: 'Laboratório de prótese (TPD)',
  cat_07_01: 'Manutenção de cadeira odontológica',
  cat_07_03: 'Manutenção de compressor',
  cat_07_04: 'Manutenção de Raio-X',
  cat_07_05: 'Equipamentos clínicos (peças de mão, ultrassom)',
  cat_09_01: 'Software odontológico e prontuário',
  cat_11_01: 'Anuidade do CRO',
  cat_11_02: 'Associações profissionais (ex: ABO, APCD)',
  cat_11_03: 'Congressos e simpósios odontológicos',
  cat_11_05: 'Publicações técnicas e periódicos odontológicos',
  cat_14_01: 'Cadeira odontológica (aquisição)',
  cat_14_03: 'Compressor odontológico (aquisição)',
  cat_14_04: 'Aparelho de Raio-X (aquisição)',
  cat_14_05: 'Scanner intraoral (aquisição)',
};

/** Monta o relabel comum a todas as especialidades não odontológicas e aplica os específicos por cima. */
function chartFor(council: string, extra: Record<string, string>, associations: string, area: string): Record<string, string> {
  return {
    cat_04_08: 'Materiais descartáveis de uso clínico',
    cat_06_01: 'Laboratório e serviços de apoio',
    cat_07_03: 'Manutenção de equipamentos de apoio',
    cat_09_01: 'Software de gestão e prontuário eletrônico',
    cat_11_01: `Anuidade do ${council}`,
    cat_11_02: `Associações profissionais (ex: ${associations})`,
    cat_11_03: `Congressos e simpósios de ${area}`,
    cat_11_05: `Publicações técnicas e periódicos de ${area}`,
    cat_14_03: 'Equipamentos de apoio (aquisição)',
    ...extra,
  };
}

const SPECIALTIES: Record<SpecialtyId, SpecialtyDef> = {
  ODONTOLOGIA: {
    label: 'Odontologia',
    council: 'CRO',
    councilName: 'Conselho Regional de Odontologia',
    associations: 'ABO, APCD',
    encounter: 'Consulta',
    categories: DENTAL_CATEGORIES,
  },
  ENDOCRINOLOGIA: {
    label: 'Endocrinologia',
    council: 'CRM',
    councilName: 'Conselho Regional de Medicina',
    associations: 'SBEM',
    encounter: 'Consulta',
    categories: [
      c('CONSULTA', 'Consulta', 'Consulta'),
      c('RETORNO', 'Retorno / Acompanhamento', 'Retorno'),
      c('EXAMES', 'Exames e Avaliações', 'Exames'),
      c('PROCEDIMENTOS', 'Procedimentos (punção, biópsia)', 'Procedimentos'),
      c('TERAPIA_HORMONAL', 'Terapia Hormonal / Implantes', 'Hormonal'),
      c('PROGRAMA', 'Programas de Acompanhamento', 'Programa'),
      c('OUTROS', 'Outros Procedimentos', 'Outros'),
    ],
    chart: chartFor(
      'CRM',
      {
        cat_04_01: 'Fitas, lancetas e insumos de glicemia',
        cat_04_02: 'Seringas, agulhas e insumos de aplicação',
        cat_04_03: 'Materiais para punção e biópsia',
        cat_04_04: 'Kits de coleta e exames pontuais',
        cat_04_05: 'Insumos de bioimpedância e avaliação corporal',
        cat_04_06: 'Sensores de monitoramento de glicose',
        cat_04_07: 'Medicamentos de uso em consultório',
        cat_07_01: 'Manutenção de maca e mobiliário clínico',
        cat_07_04: 'Manutenção de aparelho de ultrassom',
        cat_07_05: 'Equipamentos clínicos (balança, bioimpedância)',
        cat_14_01: 'Maca e mobiliário clínico (aquisição)',
        cat_14_04: 'Aparelho de ultrassom (aquisição)',
        cat_14_05: 'Bioimpedância (aquisição)',
      },
      'SBEM',
      'endocrinologia'
    ),
  },
  DERMATOLOGIA: {
    label: 'Dermatologia',
    council: 'CRM',
    councilName: 'Conselho Regional de Medicina',
    associations: 'SBD',
    encounter: 'Consulta',
    categories: [
      c('CONSULTA', 'Consulta', 'Consulta'),
      c('RETORNO', 'Retorno / Acompanhamento', 'Retorno'),
      c('CLINICA', 'Dermatologia Clínica', 'Clínica'),
      c('CIRURGICA', 'Cirurgia Dermatológica', 'Cirúrgica'),
      c('ESTETICA', 'Estética / Rejuvenescimento', 'Estética'),
      c('LASER', 'Laser e Tecnologias', 'Laser'),
      c('INJETAVEIS', 'Toxina e Preenchimentos', 'Injetáveis'),
      c('TRICOLOGIA', 'Tricologia / Cabelos', 'Tricologia'),
      c('OUTROS', 'Outros Procedimentos', 'Outros'),
    ],
    chart: chartFor(
      'CRM',
      {
        cat_04_01: 'Cosméticos e dermocosméticos de uso clínico',
        cat_04_02: 'Anestésicos tópicos e injetáveis, seringas e agulhas',
        cat_04_03: 'Materiais cirúrgicos e fios de sutura',
        cat_04_04: 'Toxina botulínica e bioestimuladores',
        cat_04_05: 'Preenchedores e ácido hialurônico',
        cat_04_06: 'Ponteiras e descartáveis de laser',
        cat_04_07: 'Peelings, ácidos e soluções',
        cat_07_01: 'Manutenção de maca e mobiliário clínico',
        cat_07_04: 'Manutenção de laser e aparelhos estéticos',
        cat_07_05: 'Equipamentos clínicos (dermatoscópio, criocautério)',
        cat_14_01: 'Maca e mobiliário clínico (aquisição)',
        cat_14_04: 'Aparelho de laser (aquisição)',
        cat_14_05: 'Dermatoscópio e equipamentos de imagem (aquisição)',
      },
      'SBD',
      'dermatologia'
    ),
  },
  CARDIOLOGIA: {
    label: 'Cardiologia',
    council: 'CRM',
    councilName: 'Conselho Regional de Medicina',
    associations: 'SBC',
    encounter: 'Consulta',
    categories: [
      c('CONSULTA', 'Consulta', 'Consulta'),
      c('RETORNO', 'Retorno / Acompanhamento', 'Retorno'),
      c('EXAMES', 'Exames (ECG, Holter, MAPA)', 'Exames'),
      c('ECOCARDIOGRAMA', 'Ecocardiograma', 'Eco'),
      c('TESTE_ERGOMETRICO', 'Teste Ergométrico', 'Ergométrico'),
      c('PROGRAMA', 'Programas de Acompanhamento', 'Programa'),
      c('OUTROS', 'Outros Procedimentos', 'Outros'),
    ],
    chart: chartFor(
      'CRM',
      {
        cat_04_01: 'Eletrodos, gel e descartáveis de exame',
        cat_04_02: 'Seringas, agulhas e insumos de aplicação',
        cat_04_03: 'Materiais para procedimentos',
        cat_04_04: 'Papel e insumos de ECG / Holter / MAPA',
        cat_04_05: 'Insumos de teste ergométrico',
        cat_04_06: 'Insumos de ecocardiograma',
        cat_04_07: 'Medicamentos de uso em consultório',
        cat_07_01: 'Manutenção de maca e mobiliário clínico',
        cat_07_04: 'Manutenção de ecocardiógrafo e aparelhos de imagem',
        cat_07_05: 'Equipamentos clínicos (ECG, esteira, monitores)',
        cat_14_01: 'Maca e mobiliário clínico (aquisição)',
        cat_14_04: 'Ecocardiógrafo (aquisição)',
        cat_14_05: 'Eletrocardiógrafo / Holter / MAPA (aquisição)',
      },
      'SBC',
      'cardiologia'
    ),
  },
  GINECOLOGIA: {
    label: 'Ginecologia e Obstetrícia',
    council: 'CRM',
    councilName: 'Conselho Regional de Medicina',
    associations: 'FEBRASGO',
    encounter: 'Consulta',
    categories: [
      c('CONSULTA', 'Consulta', 'Consulta'),
      c('PRE_NATAL', 'Pré-natal', 'Pré-natal'),
      c('RETORNO', 'Retorno / Acompanhamento', 'Retorno'),
      c('EXAMES', 'Exames e Ultrassonografia', 'Exames'),
      c('PROCEDIMENTOS', 'Procedimentos (DIU, colposcopia)', 'Procedimentos'),
      c('CIRURGIA', 'Cirurgia', 'Cirurgia'),
      c('ESTETICA', 'Estética Íntima', 'Estética'),
      c('OUTROS', 'Outros Procedimentos', 'Outros'),
    ],
    chart: chartFor(
      'CRM',
      {
        cat_04_01: 'Espéculos, luvas e descartáveis de exame',
        cat_04_02: 'Anestésicos, seringas e agulhas',
        cat_04_03: 'Materiais cirúrgicos e fios de sutura',
        cat_04_04: 'Kits de coleta (citologia, cultura)',
        cat_04_05: 'DIU, implantes e dispositivos',
        cat_04_06: 'Gel e insumos de ultrassonografia',
        cat_04_07: 'Medicamentos de uso em consultório',
        cat_07_01: 'Manutenção de mesa ginecológica',
        cat_07_04: 'Manutenção de ultrassom e colposcópio',
        cat_07_05: 'Equipamentos clínicos (colposcópio, sonar)',
        cat_14_01: 'Mesa ginecológica (aquisição)',
        cat_14_04: 'Aparelho de ultrassom (aquisição)',
        cat_14_05: 'Colposcópio (aquisição)',
      },
      'FEBRASGO',
      'ginecologia e obstetrícia'
    ),
  },
  PEDIATRIA: {
    label: 'Pediatria',
    council: 'CRM',
    councilName: 'Conselho Regional de Medicina',
    associations: 'SBP',
    encounter: 'Consulta',
    categories: [
      c('CONSULTA', 'Consulta', 'Consulta'),
      c('PUERICULTURA', 'Puericultura', 'Puericultura'),
      c('RETORNO', 'Retorno / Acompanhamento', 'Retorno'),
      c('VACINAS', 'Vacinas', 'Vacinas'),
      c('EXAMES', 'Exames e Avaliações', 'Exames'),
      c('PROCEDIMENTOS', 'Procedimentos', 'Procedimentos'),
      c('OUTROS', 'Outros Procedimentos', 'Outros'),
    ],
    chart: chartFor(
      'CRM',
      {
        cat_04_01: 'Descartáveis de consulta (espátulas, luvas)',
        cat_04_02: 'Seringas, agulhas e insumos de aplicação',
        cat_04_03: 'Materiais para pequenos procedimentos',
        cat_04_04: 'Vacinas e imunobiológicos',
        cat_04_05: 'Insumos de nebulização e inalação',
        cat_04_06: 'Curativos e material de sutura',
        cat_04_07: 'Medicamentos de uso em consultório',
        cat_07_01: 'Manutenção de maca e mobiliário clínico',
        cat_07_04: 'Manutenção de aparelhos de diagnóstico',
        cat_07_05: 'Equipamentos clínicos (balança, estadiômetro, otoscópio)',
        cat_14_01: 'Maca e mobiliário clínico (aquisição)',
        cat_14_04: 'Aparelhos de diagnóstico (aquisição)',
        cat_14_05: 'Balança e antropometria (aquisição)',
      },
      'SBP',
      'pediatria'
    ),
  },
  ORTOPEDIA: {
    label: 'Ortopedia e Traumatologia',
    council: 'CRM',
    councilName: 'Conselho Regional de Medicina',
    associations: 'SBOT',
    encounter: 'Consulta',
    categories: [
      c('CONSULTA', 'Consulta', 'Consulta'),
      c('RETORNO', 'Retorno / Acompanhamento', 'Retorno'),
      c('INFILTRACAO', 'Infiltrações', 'Infiltração'),
      c('IMOBILIZACAO', 'Imobilizações e Órteses', 'Imobilização'),
      c('EXAMES', 'Exames e Imagem', 'Exames'),
      c('CIRURGIA', 'Cirurgia', 'Cirurgia'),
      c('OUTROS', 'Outros Procedimentos', 'Outros'),
    ],
    chart: chartFor(
      'CRM',
      {
        cat_04_01: 'Descartáveis de consulta e curativos',
        cat_04_02: 'Anestésicos, seringas e agulhas',
        cat_04_03: 'Materiais cirúrgicos e fios de sutura',
        cat_04_04: 'Gesso, ataduras e imobilizações',
        cat_04_05: 'Órteses, tipoias e coletes',
        cat_04_06: 'Infiltrações (corticoides, ácido hialurônico)',
        cat_04_07: 'Medicamentos de uso em consultório',
        cat_07_01: 'Manutenção de maca e mobiliário clínico',
        cat_07_04: 'Manutenção de aparelho de Raio-X / imagem',
        cat_07_05: 'Equipamentos clínicos (goniômetro, serra de gesso)',
        cat_14_01: 'Maca e mobiliário clínico (aquisição)',
        cat_14_04: 'Aparelho de Raio-X / imagem (aquisição)',
        cat_14_05: 'Equipamentos de ondas de choque / fisioterapia (aquisição)',
      },
      'SBOT',
      'ortopedia'
    ),
  },
  OFTALMOLOGIA: {
    label: 'Oftalmologia',
    council: 'CRM',
    councilName: 'Conselho Regional de Medicina',
    associations: 'CBO',
    encounter: 'Consulta',
    categories: [
      c('CONSULTA', 'Consulta', 'Consulta'),
      c('RETORNO', 'Retorno / Acompanhamento', 'Retorno'),
      c('EXAMES', 'Exames Oftalmológicos', 'Exames'),
      c('LASER', 'Laser', 'Laser'),
      c('CIRURGIA', 'Cirurgia', 'Cirurgia'),
      c('LENTES', 'Lentes e Óculos', 'Lentes'),
      c('OUTROS', 'Outros Procedimentos', 'Outros'),
    ],
    chart: chartFor(
      'CRM',
      {
        cat_04_01: 'Colírios e soluções de uso clínico',
        cat_04_02: 'Anestésicos, seringas e agulhas',
        cat_04_03: 'Materiais cirúrgicos e fios de sutura',
        cat_04_04: 'Insumos de exames (tonometria, mapeamento)',
        cat_04_05: 'Lentes de contato de teste e provas',
        cat_04_06: 'Lentes intraoculares',
        cat_04_07: 'Medicamentos de uso em consultório',
        cat_07_01: 'Manutenção de cadeira e coluna oftalmológica',
        cat_07_04: 'Manutenção de lâmpada de fenda e aparelhos de exame',
        cat_07_05: 'Equipamentos clínicos (tonômetro, autorrefrator)',
        cat_14_01: 'Cadeira e coluna oftalmológica (aquisição)',
        cat_14_04: 'Aparelho de laser (aquisição)',
        cat_14_05: 'Equipamentos de exame (aquisição)',
      },
      'CBO',
      'oftalmologia'
    ),
  },
  CLINICA_GERAL: {
    label: 'Clínica Médica / Medicina Geral',
    council: 'CRM',
    councilName: 'Conselho Regional de Medicina',
    associations: 'AMB',
    encounter: 'Consulta',
    categories: [
      c('CONSULTA', 'Consulta', 'Consulta'),
      c('RETORNO', 'Retorno / Acompanhamento', 'Retorno'),
      c('EXAMES', 'Exames e Avaliações', 'Exames'),
      c('PROCEDIMENTOS', 'Procedimentos', 'Procedimentos'),
      c('PROGRAMA', 'Programas de Acompanhamento', 'Programa'),
      c('OUTROS', 'Outros Procedimentos', 'Outros'),
    ],
    chart: chartFor(
      'CRM',
      {
        cat_04_01: 'Descartáveis de consulta e curativos',
        cat_04_02: 'Seringas, agulhas e insumos de aplicação',
        cat_04_03: 'Materiais para pequenos procedimentos',
        cat_04_04: 'Kits de coleta e exames pontuais',
        cat_04_05: 'Insumos de nebulização e inalação',
        cat_04_06: 'Curativos e material de sutura',
        cat_04_07: 'Medicamentos de uso em consultório',
        cat_07_01: 'Manutenção de maca e mobiliário clínico',
        cat_07_04: 'Manutenção de aparelhos de diagnóstico',
        cat_07_05: 'Equipamentos clínicos (esfigmo, oxímetro, otoscópio)',
        cat_14_01: 'Maca e mobiliário clínico (aquisição)',
        cat_14_04: 'Aparelhos de diagnóstico (aquisição)',
        cat_14_05: 'Equipamentos de monitoramento (aquisição)',
      },
      'AMB',
      'medicina'
    ),
  },
  PSICOLOGIA: {
    label: 'Psicologia',
    council: 'CRP',
    councilName: 'Conselho Regional de Psicologia',
    associations: 'ABRAP, SBP',
    encounter: 'Sessão',
    categories: [
      c('SESSAO_INDIVIDUAL', 'Sessão Individual', 'Individual'),
      c('SESSAO_CASAL', 'Terapia de Casal / Família', 'Casal/Família'),
      c('SESSAO_GRUPO', 'Atendimento em Grupo', 'Grupo'),
      c('AVALIACAO', 'Avaliação Psicológica / Testes', 'Avaliação'),
      c('ORIENTACAO', 'Orientação e Acompanhamento', 'Orientação'),
      c('LAUDO', 'Laudos e Relatórios', 'Laudo'),
      c('OUTROS', 'Outros Atendimentos', 'Outros'),
    ],
    chart: chartFor(
      'CRP',
      {
        cat_04_01: 'Testes psicológicos e protocolos',
        cat_04_02: 'Material lúdico e terapêutico',
        cat_04_03: 'Material de papelaria clínica',
        cat_04_04: 'Licenças e correções de testes',
        cat_04_05: 'Materiais de avaliação neuropsicológica',
        cat_04_06: 'Material para atendimento infantil',
        cat_04_07: 'Outros insumos de atendimento',
        cat_07_01: 'Manutenção de mobiliário do consultório',
        cat_07_04: 'Manutenção de equipamentos de apoio',
        cat_07_05: 'Equipamentos de atendimento',
        cat_14_01: 'Poltronas e mobiliário de atendimento (aquisição)',
        cat_14_04: 'Equipamentos de avaliação (aquisição)',
        cat_14_05: 'Equipamentos de atendimento online (aquisição)',
      },
      'ABRAP',
      'psicologia'
    ),
  },
  NUTRICAO: {
    label: 'Nutrição',
    council: 'CRN',
    councilName: 'Conselho Regional de Nutricionistas',
    associations: 'ASBRAN',
    encounter: 'Consulta',
    categories: [
      c('CONSULTA', 'Consulta Nutricional', 'Consulta'),
      c('RETORNO', 'Retorno / Acompanhamento', 'Retorno'),
      c('AVALIACAO', 'Avaliação e Bioimpedância', 'Avaliação'),
      c('PLANO_ALIMENTAR', 'Plano Alimentar', 'Plano'),
      c('PROGRAMA', 'Programas de Acompanhamento', 'Programa'),
      c('ESPORTIVA', 'Nutrição Esportiva', 'Esportiva'),
      c('OUTROS', 'Outros Atendimentos', 'Outros'),
    ],
    chart: chartFor(
      'CRN',
      {
        cat_04_01: 'Descartáveis de avaliação antropométrica',
        cat_04_02: 'Fitas métricas e adipômetros (reposição)',
        cat_04_03: 'Material para materiais educativos',
        cat_04_04: 'Insumos de bioimpedância',
        cat_04_05: 'Suplementos e amostras de uso em consultório',
        cat_04_06: 'Kits de coleta e exames pontuais',
        cat_04_07: 'Outros insumos de atendimento',
        cat_07_01: 'Manutenção de maca e mobiliário',
        cat_07_04: 'Manutenção de bioimpedância e aparelhos',
        cat_07_05: 'Equipamentos (balança, adipômetro)',
        cat_14_01: 'Maca e mobiliário (aquisição)',
        cat_14_04: 'Bioimpedância (aquisição)',
        cat_14_05: 'Balança e antropometria (aquisição)',
      },
      'ASBRAN',
      'nutrição'
    ),
  },
  FISIOTERAPIA: {
    label: 'Fisioterapia',
    council: 'CREFITO',
    councilName: 'Conselho Regional de Fisioterapia e Terapia Ocupacional',
    associations: 'COFFITO',
    encounter: 'Sessão',
    categories: [
      c('AVALIACAO', 'Avaliação Fisioterapêutica', 'Avaliação'),
      c('SESSAO', 'Sessão de Fisioterapia', 'Sessão'),
      c('PILATES', 'Pilates', 'Pilates'),
      c('RPG', 'RPG / Postural', 'RPG'),
      c('ELETROTERAPIA', 'Eletroterapia e Aparelhos', 'Eletroterapia'),
      c('PACOTE', 'Pacotes de Sessões', 'Pacote'),
      c('OUTROS', 'Outros Atendimentos', 'Outros'),
    ],
    chart: chartFor(
      'CREFITO',
      {
        cat_04_01: 'Géis, óleos e descartáveis de atendimento',
        cat_04_02: 'Bandagens, faixas e fitas elásticas',
        cat_04_03: 'Materiais para eletroterapia (eletrodos)',
        cat_04_04: 'Materiais de pilates e acessórios',
        cat_04_05: 'Termoterapia e crioterapia',
        cat_04_06: 'Órteses e suportes',
        cat_04_07: 'Outros insumos de atendimento',
        cat_07_01: 'Manutenção de macas e mobiliário',
        cat_07_04: 'Manutenção de aparelhos de eletroterapia',
        cat_07_05: 'Equipamentos de atendimento (ultrassom, TENS)',
        cat_14_01: 'Macas e mobiliário (aquisição)',
        cat_14_04: 'Aparelhos de eletroterapia (aquisição)',
        cat_14_05: 'Equipamentos de pilates (aquisição)',
      },
      'COFFITO',
      'fisioterapia'
    ),
  },
  OUTRA: {
    label: 'Outra especialidade',
    council: 'Conselho',
    councilName: 'Conselho profissional',
    associations: 'conselho e associações da área',
    encounter: 'Atendimento',
    categories: [
      c('CONSULTA', 'Consulta / Atendimento', 'Atendimento'),
      c('RETORNO', 'Retorno / Acompanhamento', 'Retorno'),
      c('EXAMES', 'Exames e Avaliações', 'Exames'),
      c('PROCEDIMENTOS', 'Procedimentos', 'Procedimentos'),
      c('PROGRAMA', 'Programas e Pacotes', 'Programa'),
      c('OUTROS', 'Outros', 'Outros'),
    ],
    chart: chartFor(
      'conselho profissional',
      {
        cat_04_01: 'Materiais de consumo do atendimento',
        cat_04_02: 'Materiais descartáveis de aplicação',
        cat_04_03: 'Materiais para procedimentos',
        cat_04_04: 'Insumos específicos da especialidade (1)',
        cat_04_05: 'Insumos específicos da especialidade (2)',
        cat_04_06: 'Insumos específicos da especialidade (3)',
        cat_04_07: 'Insumos específicos da especialidade (4)',
        cat_07_01: 'Manutenção de mobiliário e equipamentos principais',
        cat_07_04: 'Manutenção de aparelhos de diagnóstico',
        cat_07_05: 'Equipamentos de atendimento',
        cat_14_01: 'Mobiliário e equipamentos principais (aquisição)',
        cat_14_04: 'Aparelhos de diagnóstico (aquisição)',
        cat_14_05: 'Outros equipamentos da especialidade (aquisição)',
      },
      'conselho e associações da área',
      'sua área'
    ),
  },
};

/** Ordem de exibição na tela de escolha. */
export const SPECIALTY_ORDER: SpecialtyId[] = [
  'ODONTOLOGIA',
  'ENDOCRINOLOGIA',
  'DERMATOLOGIA',
  'CARDIOLOGIA',
  'GINECOLOGIA',
  'PEDIATRIA',
  'ORTOPEDIA',
  'OFTALMOLOGIA',
  'CLINICA_GERAL',
  'PSICOLOGIA',
  'NUTRICAO',
  'FISIOTERAPIA',
  'OUTRA',
];

export function listSpecialties(): { id: SpecialtyId; label: string; council: string }[] {
  return SPECIALTY_ORDER.map((id) => ({ id, label: SPECIALTIES[id].label, council: SPECIALTIES[id].council }));
}

export function getSpecialtyLabel(profile?: Partial<BusinessProfile> | null): string {
  const p = resolveBusinessProfile(profile);
  if (p.specialty === 'OUTRA' && p.customSpecialtyLabel) return p.customSpecialtyLabel;
  return SPECIALTIES[p.specialty].label;
}

/** Sigla do conselho (CRO, CRM, CRP, CRN, CREFITO). */
export function getCouncilLabel(profile?: Partial<BusinessProfile> | null): string {
  return SPECIALTIES[resolveBusinessProfile(profile).specialty].council;
}

export function getCouncilName(profile?: Partial<BusinessProfile> | null): string {
  return SPECIALTIES[resolveBusinessProfile(profile).specialty].councilName;
}

/** "Consulta" ou "Sessão"/"Atendimento", conforme a área. */
export function getEncounterLabel(profile?: Partial<BusinessProfile> | null): string {
  return SPECIALTIES[resolveBusinessProfile(profile).specialty].encounter;
}

// ---------------------------------------------------------------------------
// Vocabulário da profissão (nada de "dentista" fixo nas telas)
// ---------------------------------------------------------------------------

export interface ProfessionalTerms {
  /** Sigla do conselho regional (CRO, CRM, CRP, CRN, CREFITO). */
  council: string;
  /** Conselho federal (CFO, CFM, CFP, CFN, COFFITO). */
  federalCouncil: string;
  /** Nome do profissional por extenso ("Cirurgião(ã)-Dentista", "Médico(a)", "Psicólogo(a)"...). */
  practitioner: string;
  /** Forma curta ("Dentista", "Médico(a)"...). */
  practitionerShort: string;
  /** Plural em minúsculas ("dentistas", "médicos"...). */
  practitionerPlural: string;
  /** "Consulta" | "Sessão" | "Atendimento". */
  encounter: string;
  /** Adjetivo da área no masculino/feminino ("odontológico/odontológica", "médico/médica"...). */
  adjective: string;
  adjectiveFem: string;
  /** Código de ética da profissão, para textos de documentos. */
  ethicsCode: string;
  /** Texto padrão do campo "Especialidade principal" quando o usuário ainda não preencheu. */
  defaultSpecialtyText: string;
}

const MEDICAL_TERMS = {
  council: 'CRM',
  federalCouncil: 'CFM',
  practitioner: 'Médico(a)',
  practitionerShort: 'Médico(a)',
  practitionerPlural: 'médicos',
  adjective: 'médico',
  adjectiveFem: 'médica',
  ethicsCode: 'Código de Ética Médica',
};

const TERMS_BY_FAMILY: Record<string, Omit<ProfessionalTerms, 'encounter' | 'defaultSpecialtyText'>> = {
  ODONTOLOGIA: {
    council: 'CRO',
    federalCouncil: 'CFO',
    practitioner: 'Cirurgião(ã)-Dentista',
    practitionerShort: 'Dentista',
    practitionerPlural: 'dentistas',
    adjective: 'odontológico',
    adjectiveFem: 'odontológica',
    ethicsCode: 'Código de Ética Odontológica',
  },
  MEDICA: MEDICAL_TERMS,
  PSICOLOGIA: {
    council: 'CRP',
    federalCouncil: 'CFP',
    practitioner: 'Psicólogo(a)',
    practitionerShort: 'Psicólogo(a)',
    practitionerPlural: 'psicólogos',
    adjective: 'psicológico',
    adjectiveFem: 'psicológica',
    ethicsCode: 'Código de Ética Profissional do Psicólogo',
  },
  NUTRICAO: {
    council: 'CRN',
    federalCouncil: 'CFN',
    practitioner: 'Nutricionista',
    practitionerShort: 'Nutricionista',
    practitionerPlural: 'nutricionistas',
    adjective: 'nutricional',
    adjectiveFem: 'nutricional',
    ethicsCode: 'Código de Ética e de Conduta do Nutricionista',
  },
  FISIOTERAPIA: {
    council: 'CREFITO',
    federalCouncil: 'COFFITO',
    practitioner: 'Fisioterapeuta',
    practitionerShort: 'Fisioterapeuta',
    practitionerPlural: 'fisioterapeutas',
    adjective: 'fisioterapêutico',
    adjectiveFem: 'fisioterapêutica',
    ethicsCode: 'Código de Ética Profissional de Fisioterapia e Terapia Ocupacional',
  },
  OUTRA: {
    council: 'Conselho',
    federalCouncil: 'Conselho federal',
    practitioner: 'Profissional',
    practitionerShort: 'Profissional',
    practitionerPlural: 'profissionais',
    adjective: 'clínico',
    adjectiveFem: 'clínica',
    ethicsCode: 'código de ética da profissão',
  },
};

function termsFamily(id: SpecialtyId): string {
  if (id === 'ODONTOLOGIA' || id === 'PSICOLOGIA' || id === 'NUTRICAO' || id === 'FISIOTERAPIA' || id === 'OUTRA') return id;
  return 'MEDICA';
}

/**
 * Vocabulário da profissão da clínica. Sem perfil = odontologia (como sempre foi).
 * Use isto em vez de escrever "dentista", "CRO" ou "odontológico" numa tela.
 */
export function getProfessionalTerms(profile?: Partial<BusinessProfile> | null): ProfessionalTerms {
  const p = resolveBusinessProfile(profile);
  const base = TERMS_BY_FAMILY[termsFamily(p.specialty)];
  return {
    ...base,
    // Sigla do conselho vem sempre da própria especialidade (ex.: CRM para todas as médicas).
    council: SPECIALTIES[p.specialty].council === 'Conselho' ? base.council : SPECIALTIES[p.specialty].council,
    encounter: SPECIALTIES[p.specialty].encounter,
    defaultSpecialtyText: p.specialty === 'ODONTOLOGIA' ? 'Cirurgião-Dentista / Clínica Geral' : getSpecialtyLabel(p),
  };
}

/** "CRM-SP 12345" / "CRO-SP 98765"; só o que existir (sem número devolve ''). */
export function formatCouncilRegistration(
  profile: Partial<BusinessProfile> | null | undefined,
  uf?: string | null,
  number?: string | null
): string {
  const n = (number || '').trim();
  if (!n) return '';
  const council = getCouncilLabel(profile);
  const u = (uf || '').trim();
  return `${council}${u ? `-${u}` : ''} ${n}`;
}

// ---------------------------------------------------------------------------
// Categorias de procedimento
// ---------------------------------------------------------------------------

export function procedureCategoriesFor(profile?: Partial<BusinessProfile> | null): ProcedureCategoryDef[] {
  return SPECIALTIES[resolveBusinessProfile(profile).specialty].categories;
}

/** Valor padrão ao abrir "novo procedimento". Odontologia continua em DENTISTICA, como sempre foi. */
export function defaultProcedureCategory(profile?: Partial<BusinessProfile> | null): string {
  if (resolveBusinessProfile(profile).specialty === 'ODONTOLOGIA') return 'DENTISTICA';
  return procedureCategoriesFor(profile)[0].value;
}

/**
 * Nome de um valor de categoria já gravado num procedimento. Procura primeiro na especialidade atual e depois
 * em todas as outras (a clínica pode ter trocado de especialidade, e os procedimentos antigos precisam continuar
 * aparecendo com nome decente). Se nada bater, mostra o valor cru — nunca some.
 */
export function procedureCategoryLabel(
  value: string | undefined | null,
  profile?: Partial<BusinessProfile> | null,
  mode: 'long' | 'short' = 'short'
): string {
  if (!value) return '';
  const pick = (d: ProcedureCategoryDef) => (mode === 'long' ? d.label : d.short);
  const current = procedureCategoriesFor(profile).find((d) => d.value === value);
  if (current) return pick(current);
  for (const id of SPECIALTY_ORDER) {
    const found = SPECIALTIES[id].categories.find((d) => d.value === value);
    if (found) return pick(found);
  }
  return value;
}

/**
 * Opções para um seletor de categoria. Se o procedimento em edição tem uma categoria que não está na lista da
 * especialidade atual, ela é incluída (senão o seletor mostraria vazio e salvaria outro valor sem querer).
 */
export function procedureCategoryOptions(
  profile?: Partial<BusinessProfile> | null,
  currentValue?: string | null,
  mode: 'long' | 'short' = 'long'
): { value: string; label: string }[] {
  const list = procedureCategoriesFor(profile).map((d) => ({ value: d.value, label: mode === 'long' ? d.label : d.short }));
  if (currentValue && !list.some((o) => o.value === currentValue)) {
    list.push({ value: currentValue, label: procedureCategoryLabel(currentValue, profile, mode) });
  }
  return list;
}

// ---------------------------------------------------------------------------
// Plano de contas (despesas)
// ---------------------------------------------------------------------------

/**
 * Descrições dos grupos operacionais para especialidades que não são odontologia. Só texto: códigos, nomes de
 * grupo curtos e cores NÃO mudam (o código do grupo é a chave de relatórios e do DRE).
 */
export interface GroupTextOverride {
  name?: string;
  shortName?: string;
  description?: string;
}

export function groupTextOverridesFor(profile?: Partial<BusinessProfile> | null): Record<string, GroupTextOverride> {
  const p = resolveBusinessProfile(profile);
  if (p.specialty === 'ODONTOLOGIA') return {};
  const council = SPECIALTIES[p.specialty].council;
  return {
    '01': { description: 'Folha de pagamento da recepção e equipe de apoio, 13º salário, férias, FGTS, encargos e pró-labore dos sócios.' },
    '02': { description: 'Aluguel do consultório ou sala comercial, condomínio, IPTU, monitoramento, alarme e conservação predial.' },
    '03': { description: 'Energia elétrica, água e esgoto, internet e telefonia fixa/móvel.' },
    '04': {
      name: '04 - Materiais e Insumos Clínicos',
      shortName: 'Materiais Clínicos (CPV)',
      description: 'Custos variáveis diretos dos atendimentos: descartáveis, medicamentos de uso em consultório e insumos específicos da especialidade.',
    },
    '05': { description: 'EPIs, luvas, máscaras, produtos de limpeza e esterilização, e coleta de resíduos infectantes.' },
    '06': {
      name: '06 - Laboratório e Apoio Clínico (Terceiros)',
      shortName: 'Laboratório e Apoio (CPV)',
      description: 'Custos variáveis diretos de terceiros: laboratórios, exames de imagem e profissionais parceiros.',
    },
    '07': { description: 'Manutenção preventiva e corretiva dos equipamentos e do mobiliário clínico.' },
    '08': { description: 'Honorários de contabilidade, assessoria jurídica, cartório, correios e material de escritório.' },
    '09': {
      name: '09 - Tecnologia e Softwares',
      description: 'Prontuário eletrônico em nuvem, software financeiro, backup, emissor fiscal e WhatsApp Business.',
    },
    '10': { description: 'Investimento em tráfego pago (Google Ads, Meta Ads), agência de marketing, site e fotos profissionais.' },
    '11': {
      name: `11 - Desenvolvimento Profissional e ${council}`,
      shortName: `Profissional e ${council}`,
      description: `Anuidade obrigatória do ${council}, sindicatos, associações científicas, congressos e cursos.`,
    },
    '14': { description: 'Aquisição de bens duráveis e modernização: equipamentos da especialidade, mobiliário e reformas estruturais.' },
  };
}

/**
 * Aplica os nomes da especialidade ao plano de contas. Regras:
 *  - NUNCA mexe em id, código, grupo, flags fiscais (dedutível, Fator R, operacional) nem em "active".
 *  - Só troca o NOME quando o nome atual ainda é um padrão conhecido (odontológico ou de qualquer especialidade
 *    para aquele id). Nome que o usuário personalizou fica como está.
 *  - Voltar para Odontologia restaura os nomes padrão pelo mesmo critério.
 * Devolve a MESMA lista (referência) quando nada mudou, para não disparar gravação à toa.
 */
export function applySpecialtyToChart(
  categories: ExpenseCategory[],
  profile?: Partial<BusinessProfile> | null
): ExpenseCategory[] {
  const p = resolveBusinessProfile(profile);
  const target: Record<string, string> = p.specialty === 'ODONTOLOGIA' ? DENTAL_CHART_NAMES : SPECIALTIES[p.specialty].chart || {};
  const groupOverrides = groupTextOverridesFor(p);
  let changed = false;
  const result = categories.map((cat) => {
    let next = cat;
    const desired = target[cat.id];
    if (desired && cat.name !== desired && isKnownDefaultChartName(cat.id, cat.name)) {
      next = { ...next, name: desired }; // só troca nome ainda padrão; nome personalizado fica como está
    }
    // O nome do grupo é dado derivado (vem da lista de grupos): acompanha a área da clínica.
    const desiredGroup = groupOverrides[cat.groupCode]?.name ?? DEFAULT_OPERATIONAL_GROUP_TEXT[cat.groupCode]?.name;
    if (desiredGroup && cat.groupName !== desiredGroup && isKnownGroupName(cat.groupCode, cat.groupName)) {
      next = { ...next, groupName: desiredGroup };
    }
    if (next !== cat) changed = true;
    return next;
  });
  return changed ? result : categories;
}

function isKnownGroupName(code: string, name: string): boolean {
  if (DEFAULT_OPERATIONAL_GROUP_TEXT[code]?.name === name) return true;
  for (const sid of SPECIALTY_ORDER) {
    const o = groupTextOverridesFor({ specialty: sid })[code];
    if (o?.name === name) return true;
  }
  return false;
}

export function isKnownDefaultChartName(id: string, name: string): boolean {
  if (DENTAL_CHART_NAMES[id] === name) return true;
  // O arquivo do plano de contas original usa vírgulas em alguns nomes (ex.: "(resinas, adesivos)").
  // Compara sem pontuação para tolerar essas variações.
  const norm = (s: string) => s.replace(/[,]/g, '').trim();
  if (DENTAL_CHART_NAMES[id] && norm(DENTAL_CHART_NAMES[id]) === norm(name)) return true;
  for (const sid of SPECIALTY_ORDER) {
    const v = SPECIALTIES[sid].chart?.[id];
    if (v && (v === name || norm(v) === norm(name))) return true;
  }
  return false;
}
