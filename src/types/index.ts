// Types for Clinic Finance - Hybrid Tax & Financial SaaS for Brazilian Dentists

export type TaxOrigin = 'CPF' | 'CNPJ';
export type ExpenseEntity = 'CPF' | 'CNPJ';

export type InstallmentStatus = 'A_RECEBER' | 'RECEBIDO' | 'VENCIDO' | 'EM_ATRASO' | 'CANCELADO';
export type ReceivableOverallStatus = 'A_VENCER' | 'VENCIDO' | 'EM_ATRASO' | 'RECEBIDO' | 
  'PARCIALMENTE_RECEBIDO' | 'CANCELADO';

export type ReceitaSaudeStatus = 'A_EMITIR' | 'EMITIDO' | 'CANCELADO';
export type NfseStatus = 'A_EMITIR' | 'EMITIDA' | 'CANCELADA';

export type LivroCaixaPfDedutibilidade = 'SIM' | 'NAO' | 'CONDICIONAL';
export type SimplesNacionalAnexo = 'ANEXO_III' | 'ANEXO_V';

export type PaymentMethod = 
  | 'PIX'
  | 'CARTAO_CREDITO'
  | 'CARTAO_DEBITO'
  | 'BOLETO'
  | 'DINHEIRO'
  | 'TRANSFERENCIA';

// 1. Organization, Clinic Tenant, User & Auth
export type UserRole =
  | 'OWNER'
  | 'ADMIN'
  | 'PROFESSIONAL'
  | 'DENTIST'
  | 'RECEPTION'
  | 'ASSISTANT'
  | 'PLATFORM_ADMIN'
  | 'SUPER_ADMIN';

export interface ClinicTenant {
  id: string; // e.g. "tenant_demo" or "clinic_uuid"
  name: string;
  tradeName?: string;
  cro: string;
  croUf: string;
  cpfCnpj?: string;
  cnpj?: string;
  phone?: string;
  email?: string;
  city?: string;
  uf?: string;
  isDemo?: boolean;
  isActive?: boolean;
  isTest?: boolean;
  createdAt: string;
}

export interface DentalTenantOption {
  tenant_id: string;
  clinic_name: string;
  trade_name?: string;
  owner_name?: string;
  owner_email?: string;
  total_users: number;
  created_at: string;
}

export type ConsultingHealthStatus = 'HEALTHY' | 'WARNING' | 'CRITICAL';
export type ConsultingSyncStatus = 'SYNCED' | 'PENDING' | 'ERROR' | 'UNLINKED';

export interface ConsultingClientSummary {
  tenant_id: string;
  clinic_name: string;
  trade_name?: string;
  cnpj?: string;
  owner_name: string;
  owner_email?: string;
  owner_phone?: string;
  monthly_revenue: number;
  monthly_expenses: number;
  payroll_amount: number;
  rbt12?: number;
  fs12?: number;
  effective_rate?: number;
  estimated_das?: number;
  r_factor: number;
  annex: 'III' | 'V';
  overdue_receivables: number;
  overdue_payables: number;
  open_receivables: number;
  open_payables: number;
  contaju_sync_status: ConsultingSyncStatus;
  health_status: ConsultingHealthStatus;
  health_reasons: string[];
}

export interface ConsultingPortfolioTotals {
  competency: string;
  total_active_clinics: number;
  total_portfolio_revenue: number;
  total_portfolio_expenses: number;
  total_portfolio_open_receivables: number;
  total_portfolio_open_payables: number;
  total_portfolio_overdue: number;
  healthy_count: number;
  warning_count: number;
  critical_count: number;
  annex_iii_count: number;
  annex_v_count: number;
  estimated_total_das: number;
  pending_closing_count: number;
}

export interface ConsultingPriorityAlert {
  tenant_id: string;
  clinic_name: string;
  severity: 'CRITICAL' | 'WARNING' | 'INFO';
  type: 'FATOR_R' | 'OVERDUE' | 'INTEGRATION' | 'CLOSING';
  message: string;
  action_label?: string;
}

export interface ConsultingPortfolioData {
  portfolio_summary: ConsultingPortfolioTotals;
  clients: ConsultingClientSummary[];
  priority_alerts: ConsultingPriorityAlert[];
}

export type ConsultingNavTab =
  | 'portfolio'
  | 'clients'
  | 'financial_indicators'
  | 'taxes_fator_r'
  | 'overdue_accounts'
  | 'alerts_pending'
  | 'contaju_integrations'
  | 'comparative'
  | 'reports'
  | 'signup_allowlist'
  | 'consulting_settings';

export type ConsultingSupervisedTab =
  | 'summary'
  | 'financial'
  | 'taxes'
  | 'pending'
  | 'contaju';

export interface StoredUserAccount {
  id: string;
  email: string;
  name: string;
  whatsappDisplayName?: string | null;
  role: UserRole;
  passwordHash?: string; // Optional: Supabase Auth handles password hashes
  passwordSalt?: string;
  salt?: string;
  clinicId: string;
  clinicName?: string;
  authUserId?: string; // UUID in auth.users
  emailVerified?: boolean;
  isActive?: boolean;
  isPrimary?: boolean;
  permissions?: string[] | Record<string, boolean> | null;
  createdAt: string;
}

export interface SupportSessionState {
  isSupportMode?: boolean;
  platformAdminId?: string;
  platformAdminName?: string;
  originalAdminUserId?: string;
  originalAdminName?: string;
  originalTenantId?: string;
  targetClinicId?: string;
  targetTenantId?: string;
  targetClinicName?: string;
  targetTenantName?: string;
  reason?: string;
  startedAt: string;
}

export type TenantAuthStatus =
  | 'AUTH_LOADING'
  | 'AUTHENTICATED_WITH_TENANT'
  | 'AUTHENTICATED_WITHOUT_TENANT'
  | 'UNAUTHENTICATED'
  | 'DEMO';

export interface AuthSession {
  token?: string;
  user: User;
  clinic: ClinicTenant;
  tenantId?: string;
  authUserId?: string;
  isDemo: boolean;
  createdAt?: string;
  expiresAt?: string;
  supportSession?: SupportSessionState | null;
}

export interface Organization {
  id: string;
  name: string; // e.g. "Clínica Odontológica Mendes"
  tradeName?: string;
  createdAt: string;
}

export interface User {
  id: string;
  orgId: string;
  name: string;
  whatsappDisplayName?: string | null;
  email: string;
  role: UserRole;
  isPrimary?: boolean;
  permissions?: string[] | Record<string, boolean> | null;
}

// 2. Professional (Dentist Profile & Tax Settings)
export interface Professional {
  id: string;
  orgId: string;
  name: string;
  cpf: string;
  cro: string;
  croUf: string;
  cnpj?: string;
  razaoSocial?: string;
  nomeFantasia?: string;
  municipio: string;
  regimeTributario: 'SIMPLES_NACIONAL' | 'LUCRO_PRESUMIDO';
  optanteSimples: boolean;
  dataAbertura?: string;
  rbt12Inicial: number;
  folha12MesesInicial: number;
  proLaboreMensal: number;
  baselineConfigured?: boolean; // false para novos tenants até confirmação explícita
  fiscalSourceType?: FiscalSourceType; // 'MANUAL_TOTAL' | 'MANUAL_MONTHLY' | 'CONTABILEX' | 'ACCOUNTING_MANUAL'
  fiscalSnapshots?: FiscalTotalSnapshot[]; // Histórico de snapshots de totais informados
  contabilexClientId?: string; // ID interno futuro do cliente no Contábilex
  initialFiscalHistory?: MonthlyFiscalHistoryEntry[]; // Histórico mês a mês dos 12 meses anteriores
  phone?: string;
  email?: string;
  especialidade?: string;
  anexoPadrao?: 'III' | 'V';
  uf?: string;
  // PF Tax parameters
  numDependentes: number; // Dedução PF ~ R$ 189,59 cada
  inssProprioMensal: number; // Previdência oficial própria (dedutível no Carnê-Leão)
  outrosRendimentosTributaveis: number; // Rendimentos externos que somam na base
}

// 2.0 Profissional CLÍNICO (equipe de dentistas/atendentes) — distinto de Professional acima, que
// é a identidade FISCAL única por tenant (RBT12, regime tributário etc.). USUÁRIO/LOGIN (User) e
// profissional clínico são independentes: duas dentistas podem compartilhar o mesmo login da
// clínica, cada uma com seu próprio ClinicalProfessional (userId as vincula quando coincidem).
export interface ClinicalProfessional {
  id: string;
  tenantId: string;
  name: string;
  cro?: string | null;
  croUf?: string | null;
  especialidade?: string | null;
  color?: string | null;
  isActive: boolean;
  userId?: string | null;
  createdAt: string;
  updatedAt: string;
}

// 2.1 Modos de Origem das Bases Fiscais
export type FiscalSourceType = 'MANUAL_TOTAL' | 'MANUAL_MONTHLY' | 'CONTABILEX' | 'ACCOUNTING_MANUAL';

export interface FiscalTotalSnapshot {
  competence: string; // YYYY-MM de referência
  rbt12: number;
  fs12: number;
  proLaboreMensal?: number;
  sourceType: FiscalSourceType;
  updatedAt: string; // ISO 8601
}

// 2.2 Histórico Fiscal Mensal (12 meses anteriores para RBT12 e FS12)
export interface MonthlyFiscalHistoryEntry {
  month: string; // YYYY-MM
  cnpjRevenue: number; // Receita bruta PJ do mês
  payroll: number; // Folha de salários + encargos + pró-labore do mês
}

// 3. Patient & Payer
export interface Patient {
  id: string;
  tenantId?: string;
  orgId: string;
  name: string;
  // 'CPF' (default, pessoa física) ou 'CNPJ' (pessoa jurídica — empresa que
  // paga a clínica, ex.: convênio/escritório). Quando CNPJ: `cpf` guarda o
  // CNPJ (14 dígitos) e `birthDate` não se aplica (nunca obrigatória nem
  // gravada). Independente de Sale.taxOrigin, que já existia antes e
  // continua sendo escolhido por venda, não derivado deste campo.
  documentType?: 'CPF' | 'CNPJ';
  cpf: string;
  email?: string;
  phone?: string;
  // Contexto do telefone acima: se pertence ao próprio paciente ou a um
  // responsável (mãe/pai/tutor). Telefone repetido entre pacientes é válido
  // (irmãos compartilhando o telefone do responsável) — ver df_patient_guardians.
  phoneOwner?: 'PATIENT' | 'RESPONSIBLE';
  birthDate?: string;
  notes?: string;
  city?: string;
  state?: string;
  allergies?: string[];
  conditions?: string[];
  medications?: string[];
  clinicalNotes?: string;
  photoUrl?: string; // Foto manual cadastrada no paciente
  whatsappPhotoUrl?: string; // Foto obtida da integração autorizada do WhatsApp
  legacyMetadata?: LegacyPatientMetadata; // Dados de migração de sistema anterior ainda não promovidos a campo de UI (somente leitura — não editável pelo formulário manual)
  // Derivado de legacy_metadata.legacyClientUuid na leitura. SOMENTE LEITURA: não é coluna
  // e não entra em mapAppPatientToDb/updatePatient (a regra dos 3 lugares de CLAUDE.md não se
  // aplica a campos derivados). Sobrevive ao cache local mesmo sem o blob legacyMetadata.
  isLegacyImport?: boolean;
  createdAt: string;
}

// Dados capturados de uma migração de sistema anterior (ver
// src/lib/legacyImportMatching.ts e o plano em .claude/plans) que ainda não
// têm campo próprio no cadastro do Dental. Nunca gravado pelo formulário
// manual de paciente — só pela importação legada.
export interface LegacyPatientMetadata {
  sourceSystem?: string;
  legacyClientUuid?: string; // Clientes.identificador
  legacyClientId?: string; // Clientes.id_cliente
  rg?: string;
  sexo?: string;
  profissao?: string;
  phone2?: string;
  phone3?: string;
  rawCpfOriginal?: string; // preservado quando o CPF informado era inválido/placeholder
  legacyCpfRaw?: string; // CPF VÁLIDO do arquivo que NÃO foi gravado como canônico (conflito com outro cadastro) — só auditoria
  legacyBirthDateRaw?: string; // nascimento original quando implausível (patient.birth_date fica vazio) — só auditoria
  cpfClassification?: 'VALID' | 'BLANK' | 'PLACEHOLDER' | 'INVALID';
  rawPhoneOriginal?: string; // preservado quando telefone1 não era VALID (nunca vira patient.phone)
  phoneClassification?: 'VALID' | 'BLANK' | 'PLACEHOLDER' | 'INVALID';
  address?: {
    logradouro?: string;
    numero?: string;
    complemento?: string;
    bairro?: string;
    cidade?: string;
    uf?: string;
    cep?: string;
  };
  responsavel?: {
    nome?: string;
    nascimento?: string;
    grauParentesco?: string;
    profissao?: string;
    sexo?: string;
    rg?: string;
    cpf?: string;
    telefone?: string;
    email?: string;
    endereco?: {
      logradouro?: string;
      numero?: string;
      complemento?: string;
      bairro?: string;
      cidade?: string;
      uf?: string;
      cep?: string;
    };
  };
  reviewFlags?: string[];
  // Campos adicionais do arquivo de origem sem lugar próprio na estrutura acima,
  // preservados por completude (não descartar silenciosamente), ver relatório
  // final da importação para a lista exata do que cada chave contém.
  extra?: Record<string, string>;
}

// Linha de df_legacy_import_map — idempotência da migração de sistema anterior
// (ver supabase/migrations/20260922180000_legacy_import_infrastructure.sql).
export interface LegacyImportMapEntry {
  entityType: 'patient' | 'clinical_record' | 'professional';
  legacyId: string;
  legacySecondaryId?: string; // Clientes.id_cliente (pacientes)
  matchKind?: 'CREATED' | 'CREATED_REVIEW' | 'LINKED_CPF' | 'LINKED_STRONG' | 'MERGED_MANUAL' | 'USER_CONFIRMED';
  // ACTIVE = vale; DELETED/IGNORED/REJECTED = o registro legado foi revisado e NÃO deve ser recriado.
  status?: 'ACTIVE' | 'DELETED' | 'IGNORED' | 'REJECTED';
  details?: Record<string, unknown>;
  targetId: string;
  importSessionId?: string;
  importedAt: string;
}

export type LegacyImportSessionStatus =
  | 'DRY_RUN_PENDING'
  | 'DRY_RUN_COMPLETE'
  | 'IMPORT_IN_PROGRESS'
  | 'IMPORT_COMPLETE'
  | 'INVALIDATED';

// Espelha df_legacy_import_sessions — retornado pela Edge Function
// dental-legacy-patient-import (action=create_session).
export interface LegacyImportSession {
  id: string;
  tenantId: string;
  targetTenantName: string | null;
  sourceSystem: string;
  status: LegacyImportSessionStatus;
  clientsFileName?: string | null;
  clientsFileChecksum?: string | null;
  recordsFileName?: string | null;
  recordsFileChecksum?: string | null;
  drySummary?: Record<string, any> | null;
  professionalMapping?: Record<string, any> | null;
  procedureMapping?: Record<string, any> | null;
  createdBy?: string | null;
  createdByName?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Payer {
  id: string;
  orgId: string;
  patientId: string;
  isSelf: boolean;
  name: string;
  cpf: string;
}

// 4. Procedures & Pricing (Precificação Odontológica)
export type InputUsageUnit = 'tubete' | 'ml' | 'g' | 'dose' | 'kit' | 'un';

export interface ClinicalInput {
  id: string;
  name: string;
  brand?: string;
  category: string; // Dentística, Biossegurança, Anestésicos, Cirurgia, Moldagem, Endodontia, Prótese, Implantodontia, Ortodontia, Geral
  
  // COMO O INSUMO É COMPRADO (embalagem do fornecedor)
  packageType?: string; // Tipo de embalagem: "Caixa", "Embalagem", "Frasco"... (ausente em cadastros antigos)
  purchasePackageName: string; // Descrição gerada da embalagem, ex.: "Caixa com 100 un" (legado: texto livre)
  packageQuantity: number; // Quantidade contida na embalagem, EM UNIDADE BASE
  purchasePrice: number; // Preço pago na embalagem (R$)
  purchaseUnitType?: 'tubete' | 'L' | 'ml' | 'kg' | 'g' | 'dose' | 'kit' | 'un'; // Legado (não usado pela UI atual)

  // UNIDADE BASE de consumo e custo unitário. O procedimento herda a unidade base daqui — nunca a escolhe de novo.
  usageUnit: InputUsageUnit; // Unidade base: 'tubete' | 'ml' | 'g' | 'dose' | 'kit' | 'un'
  unitCost: number; // Custo por unidade base = purchasePrice / packageQuantity (precisão de até 6 casas; a UI arredonda só na exibição)
  
  active: boolean;
  notes?: string;
  createdAt?: string;

  // ESTOQUE REAL (Fase C) — nunca alterado diretamente; só via movimentação (StockMovement),
  // gravada em df_stock_movements e aplicada por trigger no banco. minimumQuantity <= 0 = estoque
  // "não configurado" para este insumo (nunca alerta sozinho — zero disrupção para quem não migrou).
  quantityOnHand?: number;
  minimumQuantity?: number;
  updatedAt?: string;
}

export type StockMovementType = 'ENTRY' | 'PROCEDURE_CONSUMPTION' | 'ADJUSTMENT_PLUS' | 'ADJUSTMENT_MINUS' | 'REVERSAL';

export interface StockMovement {
  id: string;
  tenantId: string;
  inputId: string;
  movementType: StockMovementType;
  quantity: number; // sempre positivo — a direção vem de movementType
  balanceAfter: number; // calculado pelo trigger no banco, nunca enviado pelo cliente
  clinicalRecordId?: string | null; // origem do consumo (PROCEDURE_CONSUMPTION) ou da reversão
  reason?: string | null;
  createdBy?: string | null;
  createdByName?: string | null;
  createdAt: string;
}

export interface ProcedureInputItem {
  id: string;
  inputId?: string; // Vínculo com ClinicalInput, se selecionado do catálogo
  name: string;
  unit: string; // 'tubete', 'ml', 'g', 'dose', 'kit', 'un'
  quantity: number;
  unitCost: number;
  totalCost: number;
}

export interface DentalProcedure {
  id: string;
  code: string;
  name: string;
  category: any; // Dentística, Endodontia, Cirurgia, Prótese, Periodontia, Ortodontia, Estética, Implantodontia, Preventiva, etc.
  description?: string;

  // Precificação / Custos
  clinicalDurationMinutes: number; // Duração clínica em minutos (ex: 45 min)
  professionalHourlyRate: number; // Custo hora clínica do dentista (ex: R$ 150/h)
  professionalCost?: number; // Calculado: (clinicalDurationMinutes / 60) * professionalHourlyRate
  costProfessionalTime?: number;

  inputs: ProcedureInputItem[]; // Insumos / Materiais diretos
  inputsCost?: number; // Soma dos insumos
  costInputsTotal?: number;

  labCost: number; // Custo de laboratório / protético (ex: R$ 350)
  otherCosts?: number; // Custos indiretos / biossegurança / esterilização
  otherDirectCosts?: number;

  totalCost?: number; // professionalCost + inputsCost + labCost + otherCosts
  totalDirectCost?: number;

  targetMarginPercent?: number; // Margem de lucro desejada (ex: 50%)
  suggestedMarginPercent?: number;
  estimatedTaxesPercent?: number; // Estimativa de impostos (ex: 6% Simples ou 15% Carnê-Leão)
  suggestedPrice?: number; // Preço sugerido calculado
  /** Custo/hora da estrutura (cadeira) usado neste procedimento — snapshot dos parâmetros da clínica; ausente = 0. */
  structureCostPerHour?: number;
  defaultPrice: number; // Preço de tabela / Venda praticado

  active: boolean;
  isIncomplete?: boolean;
  notes?: string;

  // Mensagem de acompanhamento pós-procedimento (padrão: desligada; nada é enviado sem a chave geral da clínica)
  followupEnabled?: boolean;
  followupDays?: number | null;
  followupMessage?: string | null;
  followupTemplateId?: string | null;
  /** Quando foi ligado: consultas anteriores nunca recebem mensagem retroativa. */
  followupEnabledAt?: string | null;
}

// Classificação fiscal do recebimento — dimensão INDEPENDENTE da forma de
// pagamento e da solicitação de documento. Default TRIBUTAVEL (ausência do
// campo = TRIBUTAVEL, comportamento idêntico ao anterior a este campo
// existir). NAO_TRIBUTAVEL/EXCLUIDO_DA_BASE exigem motivo + fundamento +
// responsável + data/hora (ver SaleInstallment.fiscalClassification* abaixo
// e db.updateFiscalClassification). NUNCA derivar automaticamente de
// documentRequested — são campos sem nenhum acoplamento entre si.
export type FiscalClassification = 'TRIBUTAVEL' | 'NAO_TRIBUTAVEL' | 'EXCLUIDO_DA_BASE';

// 5. Sales & Installments
export interface SaleInstallment {
  id: string;
  saleId: string;
  installmentNumber: number;
  totalInstallments: number;
  value: number;
  dueDate: string; // Vencimento YYYY-MM-DD
  paymentDate?: string; // Data de recebimento YYYY-MM-DD
  amountReceived?: number;
  status: InstallmentStatus;

  // Receita Saúde (per payment for CPF)
  receitaSaudeStatus?: ReceitaSaudeStatus;
  receitaSaudeId?: string; // External identifier / registration
  receitaSaudeEmittedAt?: string;

  // O paciente solicitou recibo/documento para este recebimento? Relevante
  // principalmente para DINHEIRO (nas demais formas o comportamento de
  // alerta de Receita Saúde não muda). true = solicitou (alertas normais de
  // pendência de emissão continuam); false = não solicitou (nenhum alerta
  // operacional de "documento pendente" deve aparecer — o valor continua
  // integralmente em Receitas Efetivadas e no faturamento gerencial);
  // undefined = não aplicável / registro legado (comportamento inalterado,
  // idêntico a antes deste campo existir — nunca inferir/inventar).
  // NUNCA usar isoladamente para alterar fiscalClassification.
  documentRequested?: boolean;

  // Classificação fiscal explícita — ver FiscalClassification acima.
  fiscalClassification?: FiscalClassification;
  fiscalClassificationReason?: string; // motivo (obrigatório se != TRIBUTAVEL)
  fiscalClassificationCategory?: string; // fundamento/categoria (obrigatório se != TRIBUTAVEL)
  fiscalClassificationBy?: string; // userId responsável pela última alteração
  fiscalClassificationByName?: string;
  fiscalClassificationAt?: string; // ISO timestamp da última alteração

  paymentMethod?: PaymentMethod;
  bankAccountId?: string;
  cardFeePercent?: number;
  cardFeeAmount?: number;
  // Snapshot da regra aplicada no momento do lançamento (não muda retroativamente)
  cardBrandId?: string;
  cardBrandName?: string;
  cardFeeType?: CardFeeType;
  cardFeeValue?: number;
  customerInstallments?: number; // parcelas do paciente (metadata comercial)
  settlementProfile?: SettlementProfileId; // prazo de recebimento da clínica na época
  receivingMode?: ReceivingMode; // ANTICIPATED (1 recebível D+N) ou NORMAL (cronograma das parcelas), snapshot da venda
  // Pagamento dividido: alocação (forma de pagamento) à qual a parcela pertence. Ausente = alocação única (venda antiga).
  allocationNumber?: number;
  allocationAmount?: number; // bruto total da alocação (soma das parcelas dela)
  // Cobertura do documento fiscal: quanto DESTA parcela o documento cobre. Ausente = coberta integralmente (padrão).
  // Decisão explícita do usuário — nunca derivada da forma de pagamento.
  fiscalCoveredAmount?: number;
  netValue?: number;
}

// Orçamentos (Fase D). Criar/editar NUNCA gera efeito financeiro/fiscal/estoque — só a conversão
// explícita em venda (ação separada) passa a gerar Sale de verdade, por um fluxo próprio.
export type BudgetStatus = 'RASCUNHO' | 'APRESENTADO' | 'APROVADO' | 'RECUSADO' | 'EXPIRADO' | 'CONVERTIDO';

export interface BudgetItem {
  id: string;
  procedureId?: string;
  procedureName: string;
  professionalId?: string;
  professionalName?: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
}

export interface Budget {
  id: string;
  tenantId: string;
  patientId: string;
  patientName: string;
  status: BudgetStatus;
  items: BudgetItem[];
  subtotal: number;
  discountType?: 'PERCENT' | 'FIXED' | null;
  discountValue: number;
  total: number;
  validUntil?: string | null; // YYYY-MM-DD
  notes?: string;
  // Preenchido UMA vez ao converter — nunca sobrescrito (garante nunca gerar venda 2x do mesmo orçamento).
  convertedSaleId?: string | null;
  convertedAt?: string | null;
  presentedAt?: string | null;
  decidedAt?: string | null;
  createdBy?: string;
  createdByName?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Sale {
  id: string;
  orgId: string;
  taxOrigin: TaxOrigin; // CPF ou CNPJ
  patientId: string;
  patientName: string;
  patientCpf: string;
  
  // Payer details (mandatory for CPF if different from patient)
  payerIsBeneficiary: boolean;
  payerName?: string;
  payerCpf?: string;

  procedureId?: string;
  procedureName: string;
  description: string;
  totalValue: number;
  serviceDate: string; // Competência YYYY-MM-DD
  paymentMethod: PaymentMethod;
  installmentsCount: number;

  // Cartão / Taxa de Maquininha
  cardFeePercent?: number;
  cardFeeAmount?: number;
  netValue?: number;
  bankAccountId?: string;

  // CNPJ NFS-e details
  nfseStatus?: NfseStatus;
  nfseNumber?: string;
  nfseVerificationCode?: string;
  nfseEmittedAt?: string;

  installments: SaleInstallment[];
  createdAt: string;
  notes?: string;
  appointmentId?: string;
  /** Orçamento de origem, quando a venda nasceu de uma conversão (aba Orçamentos). */
  budgetId?: string;
  origin?: 'AGENDA' | 'MANUAL' | 'ORCAMENTO';
  originalEstimatedValue?: number;
  priceHistory?: Array<{ date: string; from: number; to: number; note?: string }>;
}

// 6. Accounts Receivable View
export interface AccountReceivableItem {
  installmentId: string;
  saleId: string;
  patientName: string;
  taxOrigin: TaxOrigin;
  documentSummary: string; // "Receita Saúde #..." or "NFS-e #..."
  procedureName: string;
  competenceDate: string;
  dueDate: string;
  paymentDate?: string;
  value: number;
  amountReceived: number;
  balance: number;
  status: ReceivableOverallStatus;
  receitaSaudeStatus?: ReceitaSaudeStatus;
  receitaSaudeId?: string;
  installmentNumber: number;
  totalInstallments: number;
  notes?: string;
  appointmentId?: string;
  origin?: 'AGENDA' | 'MANUAL' | 'ORCAMENTO';
  serviceDate?: string;
  cardFeePercent?: number;
  cardFeeAmount?: number;
  // Snapshot da regra aplicada no momento do lançamento (não muda retroativamente)
  cardBrandId?: string;
  cardBrandName?: string;
  cardFeeType?: CardFeeType;
  cardFeeValue?: number;
  customerInstallments?: number; // parcelas do paciente (metadata comercial)
  settlementProfile?: SettlementProfileId; // prazo de recebimento da clínica na época
  receivingMode?: ReceivingMode; // ANTICIPATED (1 recebível D+N) ou NORMAL (cronograma das parcelas), snapshot da venda
  // Pagamento dividido: alocação (forma de pagamento) à qual a parcela pertence. Ausente = alocação única (venda antiga).
  allocationNumber?: number;
  allocationAmount?: number; // bruto total da alocação (soma das parcelas dela)
  // Cobertura do documento fiscal: quanto DESTA parcela o documento cobre. Ausente = coberta integralmente (padrão).
  // Decisão explícita do usuário — nunca derivada da forma de pagamento.
  fiscalCoveredAmount?: number;
  netValue?: number;
  paymentMethod?: PaymentMethod;
  bankAccountId?: string;
  originalEstimatedValue?: number;
  priceHistory?: Array<{ date: string; from: number; to: number; note?: string }>;

  // Ver SaleInstallment acima — mesmas três dimensões independentes,
  // propagadas em db.getAccountsReceivable().
  documentRequested?: boolean;
  fiscalClassification?: FiscalClassification;
  fiscalClassificationReason?: string;
  fiscalClassificationCategory?: string;
  fiscalClassificationBy?: string;
  fiscalClassificationByName?: string;
  fiscalClassificationAt?: string;
}

// 7. Chart of Accounts (Plano de Contas)
export interface ExpenseCategory {
  id: string;
  code: string; // e.g. "01.01", "04.01"
  groupCode: string; // "01", "04"
  groupName: string; // "PESSOAL", "MATERIAIS ODONTOLÓGICOS"
  name: string; // "Salários", "Anestésicos"
  
  // 3 Essential Attributes
  dedutivelLivroCaixaPf: LivroCaixaPfDedutibilidade;
  impactaFatorRPj: boolean;
  despesaOperacionalPj: boolean;
  
  active: boolean;
  noticeText?: string;
}

// 8.1 Attachment & Receipts Metadata
export type AllowedReceiptExtension = 'pdf' | 'png' | 'jpg' | 'jpeg';

export interface AttachmentMetadata {
  id?: string;
  name: string;
  size: number; // tamanho em bytes
  formattedSize: string; // ex: "245 KB", "1.8 MB"
  type: string; // MIME type, ex: "application/pdf", "image/png"
  extension: AllowedReceiptExtension;
  dataUrl?: string; // payload base64 para preview imediato
  url?: string; // URL externa ou blob URL
  storagePath?: string; // Caminho seguro no bucket dental-private (ex: tenant_id/expenses/xxx.pdf)
  signedUrl?: string; // Signed URL temporária autenticada
  uploadedAt?: string; // ISO 8601
}

// 8. Expenses / Contas a Pagar

/**
 * Série de despesa RECORRENTE (template aberto) — separado da ocorrência (`Expense`).
 * Enquanto `status==='ACTIVE'` a série continua gerando novas ocorrências; `ENDED` para a geração
 * sem apagar nada do que já existe. Ver src/lib/expenseRecurrence.ts (motor puro) e CLAUDE.md.
 */
export interface ExpenseRecurrenceSeries {
  id: string;
  tenantId: string;
  description: string;
  supplierName?: string;
  supplierCpfCnpj?: string;
  categoryId: string;
  categoryCode?: string;
  categoryName?: string;
  groupCode?: string;
  groupName?: string;
  subCategory?: string;
  value: number;
  entity: ExpenseEntity;
  splitPercentageCpf?: number;
  splitPercentageCnpj?: number;
  paymentMethod?: PaymentMethod;
  bankAccountId?: string;
  documentNumber?: string;
  notes?: string;
  dedutivelLivroCaixaPf: LivroCaixaPfDedutibilidade;
  impactaFatorRPj: boolean;
  despesaOperacionalPj: boolean;
  isOverridden?: boolean;
  overrideJustification?: string;
  startDate: string;
  intervalMonths: number;
  status: 'ACTIVE' | 'ENDED';
  endedAt?: string;
  endedBy?: string;
  endedByName?: string;
  lastGeneratedDueDate: string;
  createdAt: string;
  updatedAt: string;
}

export interface Expense {
  id: string;
  orgId: string;
  supplierName: string;
  supplierCpfCnpj: string;
  description: string;
  categoryId: string;
  categoryCode: string;
  categoryName: string;
  groupCode?: string;
  groupName?: string;
  subCategory?: string;
  value: number;
  competenceDate: string;
  dueDate: string;
  paymentDate?: string;
  paymentMethod?: PaymentMethod;
  bankAccountId?: string;
  documentNumber?: string;
  attachmentName?: string;
  attachment?: AttachmentMetadata | null;
  notes?: string;

  // Entity separation
  entity: ExpenseEntity;
  splitPercentageCpf?: number; // e.g. 50 (50% CPF, 50% CNPJ)
  splitPercentageCnpj?: number;

  // Parcelamento & Recorrência
  expenseType?: 'UNICA' | 'PARCELADA' | 'RECORRENTE';
  installmentNumber?: number;
  totalInstallments?: number;
  installmentGroupId?: string;
  recurrenceId?: string;
  recurrenceFrequency?: 'MENSAL' | 'SEMANAL' | 'ANUAL';
  recurrenceCount?: number;
  recurrenceIndex?: number;
  /** Novo modelo (série aberta): meses entre ocorrências desta despesa (1=Mensal, 3=Trimestral...). Ausente = despesa legada ainda não migrada/parcelada. */
  intervalMonths?: number;

  // Attributes snapshot with manual override & justification
  dedutivelLivroCaixaPf: LivroCaixaPfDedutibilidade;
  impactaFatorRPj: boolean;
  despesaOperacionalPj: boolean;
  isOverridden?: boolean;
  overrideJustification?: string;

  status: 'A_PAGAR' | 'PAGO' | 'VENCIDO' | 'EM_ATRASO' | 'CANCELADO';
  createdAt: string;
}

// 9. Bank Accounts
export interface BankAccount {
  id: string;
  orgId: string;
  name: string;
  bankName: string;
  accountType: 'CORRENTE_PF' | 'CORRENTE_PJ' | 'POUPANCA' | 'INVESTIMENTO' | 'CAIXA';
  initialBalance: number;
  currentBalance: number;
  isActive?: boolean;
  isPreferred?: boolean;
}

// 10. Tax Brackets & Rules (Parametrized by Year)
export interface IrpfBracket {
  min: number;
  max: number;
  rate: number; // e.g. 0, 0.075, 0.15, 0.225, 0.275
  deduction: number;
}

export interface TaxRulesPf {
  year: number;
  brackets: IrpfBracket[];
  dependentDeductionMonthly: number; // e.g. 189.59
  simplifiedDiscountLimitMonthly: number; // e.g. 564.80
  effectiveDate: string;
  descontoSimplificadoMensal?: number;
  deducaoDependenteMensal?: number;
}

export interface SimplesAnnexRange {
  rangeNumber: number;
  rangeStart: number;
  rangeEnd: number;
  nominalRate: number; // e.g. 0.06
  deduction: number; // parcela a deduzir
}

export interface TaxRulesSimples {
  year: number;
  annexIII: SimplesAnnexRange[];
  annexV: SimplesAnnexRange[];
  fatorRThreshold: number; // 0.28 (28%)
  effectiveDate: string;
  anexoIII?: SimplesAnnexRange[];
  anexoV?: SimplesAnnexRange[];
}

// 11. Payroll & Pró-labore history (12-month window for Fator R)
export interface PayrollHistoryEntry {
  month: string; // YYYY-MM
  salaries: number;
  charges: number; // INSS patronal, FGTS, etc.
  proLabore: number;
  totalPayroll: number;
}

// 12. Monthly Tax Calculation Output
export interface MonthlyPfTaxSummary {
  month: string; // YYYY-MM
  year: number;
  receivedGrossCpf: number;
  projectedGrossCpf: number;
  deductibleLivroCaixaPaid: number;
  nonDeductiblePaid: number;
  conditionalPaid: number;
  inssProprioDeduction: number;
  dependentDeduction: number;
  simplifiedDiscountUsed: boolean;
  simplifiedDiscountValue?: number;
  legalDeductionsValue?: number;
  selectedDeductionType?: 'SIMPLIFICADO' | 'LEGAL';
  additionalReduction2026?: number;
  irpfBeforeReduction?: number;
  reductionFormulaDescription?: string;
  effectiveDeductions: number;
  taxableBaseRealized: number;
  taxableBaseProjected: number;
  irpfRealized: number;
  irpfProjected: number;
  effectiveRate: number;
  exemptionLimitMonthly: number; // Limite Atual (para compatibilidade)
  remainingExemptionBalance: number;
  isExemptionLimitReached: boolean;
  exemptionUsagePercent: number;

  // Limite Atual vs. Previsto (Projetado) & Despesas Dedutíveis a Pagar
  baseExemptionFloor?: number;
  exemptionLimitCurrent?: number;
  deductibleExpensesToPay?: number;
  deductibleExpensesProjected?: number;
  grossRevenueToReceive?: number;
  exemptionLimitProjected?: number;
  remainingExemptionProjected?: number;
  isExemptionLimitReachedProjected?: boolean;
  exemptionUsagePercentProjected?: number;
  // Livro Caixa e deduções da apuração centralizada do Carnê-Leão.
  excessLivroCaixaPrevious?: number;
  livroCaixaAvailable?: number;
  livroCaixaUsed?: number;
  excessLivroCaixaNext?: number;
  legalDeductionsTotal?: number;
  appliedDeduction?: number;
  reductionBand2026?: 'INTEGRAL' | 'PARCIAL' | 'SEM_REDUCAO' | 'NAO_APLICAVEL';
}

export interface MonthlyPjTaxSummary {
  month: string; // YYYY-MM
  year: number;
  grossRevenueRealized: number; // faturamento do mês
  grossRevenueProjected: number;
  rbt12: number; // Receita Bruta dos últimos 12 meses
  fs12: number; // Folha dos últimos 12 meses
  fatorR: number; // FS12 / RBT12
  isAnexoIII: boolean;
  annex: SimplesNacionalAnexo;
  nominalRate: number;
  deductionRange: number;
  effectiveRate: number;
  dasRealized: number;
  dasProjected: number;
}

// 13. Audit Log
export interface AuditLog {
  id: string;
  timestamp: string;
  userId: string;
  userName: string;
  action: string;
  entityType: string;
  entityId: string;
  details: string;
}

// 14. Saved Fiscal Scenarios (Central de Simulações)
export interface SavedFiscalScenario {
  id: string;
  name: string;
  description?: string;
  createdAt: string;
  parameters: {
    rbt12: number;
    fs12: number;
    monthlyRevenueNfse: number;
    monthlyProLabore: number;
  };
  results: {
    fatorR: number;
    fatorRPercent: number;
    effectiveAnnex: 'ANEXO_III' | 'ANEXO_V';
    bracketNumber: number;
    nominalRate: number;
    deductionAmount: number;
    effectiveTaxRate: number;
    dasEstimated: number;
    potentialMonthlySavings: number;
  };
}

// 15. Clinical Appointments & Scheduling (Agenda Clínica)
export type AppointmentStatus =
  | 'AGENDADA'
  | 'CONFIRMADA'
  | 'CHEGOU'
  | 'PENDENTE'
  | 'AGUARDANDO'
  | 'EM_ATENDIMENTO'
  | 'FINALIZADA'
  | 'CANCELADA'
  | 'FALTOU';

export type AppointmentOrigin =
  | 'WHATSAPP'
  | 'TELEFONE'
  | 'PRESENCIAL'
  | 'RECEPCAO'
  | 'ONLINE'
  | 'RETORNO'
  | 'INDICACAO'
  | 'OUTRO';

export interface Appointment {
  id: string;
  tenantId?: string;
  orgId: string;
  patientId: string;
  patientName: string;
  patientPhone?: string;
  patientCpf?: string;
  date: string; // YYYY-MM-DD
  startTime: string; // HH:mm (e.g. "09:00")
  durationMinutes: number; // e.g. 30, 45, 60, 90
  endTime: string; // HH:mm (e.g. "09:45")
  dentistName: string;
  professionalId?: string;
  professionalName?: string;
  procedureName: string;
  procedureId?: string;
  status: AppointmentStatus;
  notes?: string;
  sendWhatsappReminder?: boolean;
  origin?: AppointmentOrigin;
  saleId?: string;
  /** Orçamento que originou este agendamento (ação "Agendar tratamento"), quando aplicável. Um
   * orçamento pode ter N consultas vinculadas — este campo vive só do lado do Appointment, sem
   * precisar de tabela de junção nem de um campo "N" equivalente no Budget. */
  budgetId?: string;

  // Rescheduling & Attendance Link
  rescheduledToId?: string;
  rescheduledToDate?: string;
  rescheduledToTime?: string;
  rescheduledFromId?: string;
  rescheduledFromDate?: string;
  missedAt?: string;

  createdAt: string;
  updatedAt: string;
}

// 16. Sale Payment Progress & Settlement Status
export type SaleOverallPaymentStatus =
  | 'TOTALMENTE_RECEBIDA'
  | 'PARCIALMENTE_RECEBIDA'
  | 'PENDENTE'
  | 'VENCIDA'
  | 'CANCELADA';

export interface SalePaymentSummary {
  overallStatus: SaleOverallPaymentStatus;
  status: SaleOverallPaymentStatus;
  totalValue: number;
  receivedValue: number;
  pendingValue: number;
  totalInstallments: number;
  receivedInstallments: number;
  receivedCount: number;
  pendingInstallments: number;
  pendingCount: number;
  overdueInstallments: number;
  nextDueDate?: string;
  lastPaymentDate?: string;
}

// 17. Official Legal & Fiscal Versioned Parameters
export type FiscalParameterType =
  | 'SALARIO_MINIMO'
  | 'TETO_INSS'
  | 'FAIXA_ISENCAO_IRPF'
  | 'ALIQUOTA_BASE_SIMPLES';

export interface FiscalParameter {
  id: string;
  type: FiscalParameterType;
  name: string;
  value: number;
  effectiveFrom: string; // YYYY-MM-DD
  effectiveTo?: string; // YYYY-MM-DD
  sourceLaw: string; // e.g. "Decreto nº 12.797/2025"
  status: 'ATIVO' | 'REVOGADO' | 'PREVISTO';
  updatedAt: string;
  updatedBy: string;
  notes?: string;
}

export type CardFeeType = 'PERCENTAGE' | 'FIXED';

export interface CardFeeRule {
  type: CardFeeType;
  value: number; // % (0-100) quando PERCENTAGE; R$ (taxa TOTAL da transação) quando FIXED
}

// Bandeira customizável por tenant. Regra ausente = "não configurada";
// regra com value 0 = configurada como zero.
export interface CardBrand {
  id: string;
  name: string;
  active: boolean;
  debit?: CardFeeRule;
  credit?: Record<number, CardFeeRule>; // chave = parcelas (1..12)
  // Tabela do recebimento NORMAL (sem antecipação). `debit`/`credit` acima são a tabela ANTECIPADA
  // (D+1 na Odonto Minas) — nunca reaproveitar uma pela outra.
  normal?: { debit?: CardFeeRule; credit?: Record<number, CardFeeRule> };
}

export type ReceivingMode = 'ANTICIPATED' | 'NORMAL';

export type SettlementProfileId = 'D0' | 'D1' | 'D14' | 'D30';

export interface CardFeeSettings {
  // Perfil de recebimento (prazo) ao qual a tabela de taxas abaixo pertence. Padrão: D1 (1 dia útil).
  settlementProfile?: SettlementProfileId;
  // A clínica antecipa recebíveis? (por tenant; ausente = NÃO). Só registra a condição — sem integração com adquirente.
  anticipationEnabled?: boolean;
  // Forma padrão de novas vendas quando a antecipação está ativada.
  defaultReceivingMode?: ReceivingMode;
  // Legado (antes das bandeiras): taxa global % preservada como "Padrão / Sem bandeira".
  debit?: number;
  credit?: Record<number, number>;
  brands?: CardBrand[];
}

// 18. System Operational Preferences & Privacy
/**
 * Parâmetros de precificação da CLÍNICA (Configurações). Alimentam todo procedimento novo; ninguém redigita
 * hora clínica/margem em cada cadastro. Ausente = a clínica ainda não configurou (valem os padrões históricos
 * do sistema e NENHUM julgamento de margem é exibido).
 */
export interface PricingSettings {
  clinicalHourRate: number; // Valor da hora clínica do dentista (R$/h)
  structureCostPerHour: number; // Custo/hora da estrutura ou cadeira (R$/h), somado à hora clínica
  targetMarginPercent: number; // Margem padrão desejada (% sobre o preço)
  updatedAt?: string;
}

/** Ajustes do Carnê-Leão da clínica (persistidos em df_system_preferences.carne_leao_settings). */
export interface CarneLeaoSettings {
  /**
   * Meses (YYYY-MM) DESATIVADOS no excesso de Livro Caixa. Usado enquanto as receitas de um mês ainda não
   * foram lançadas, para o excesso não ficar inflado; reativar o mês volta a considerá-lo.
   */
  excessIgnoredMonths?: string[];
}

export interface SystemPreferences {
  hideCpf?: boolean; // Legado; CPF agora é exibido integralmente por padrão
  alertFatorR: boolean; // default: true
  alertDueDates: boolean; // default: true
  operationalReminders: boolean; // default: true
  lunchBreakEnabled?: boolean; // default: false para novos tenants
  lunchBreakStart?: string; // ex: '11:00'
  lunchBreakEnd?: string; // ex: '13:00'
  cardFees?: CardFeeSettings;
  pricing?: PricingSettings; // Parâmetros de precificação (Configurações → Precificação)
  carneLeaoSettings?: CarneLeaoSettings; // Meses desativados no excesso de Livro Caixa
  dismissedOnboarding?: boolean; // Se o checklist de primeiros passos foi fechado manualmente pelo usuário
  /**
   * Perfil do negócio: como a clínica recebe (100% PJ ou PF+PJ) e qual a especialidade.
   * Ausente = Odontologia + Híbrido (comportamento histórico). Persistido em df_system_preferences.business_profile.
   */
  businessProfile?: import('../lib/businessProfile').BusinessProfile;
  /** Mensagens de acompanhamento pós-procedimento: chave geral (padrão desligada) + modelos salvos pela recepção. */
  followupSettings?: import('../lib/followupTemplates').FollowupSettings;
}

export type NavTab =
  | 'dashboard'
  | 'whatsapp'
  | 'sales'
  | 'procedures'
  | 'supplies'
  | 'receivables'
  | 'expenses'
  | 'recurrent_expenses'
  | 'financial'
  | 'bank_accounts'
  | 'patients'
  | 'agenda'
  | 'budgets'
  | 'chart_of_accounts'
  | 'taxes'
  | 'fiscal_simulator'
  | 'reports'
  | 'settings';

export * from './whatsapp';

// 19. Prontuário Clínico Odontológico (Clinical Records, Attachments, Before/After & Import/Export)
export type ClinicalRecordType =
  | 'CONSULTA_INICIAL'
  | 'AVALIACAO'
  | 'EVOLUCAO'
  | 'PROCEDIMENTO'
  | 'RETORNO'
  | 'INTERCORRENCIA'
  | 'OBSERVACAO'
  | 'CONCLUSAO'
  | 'PLANO_TRATAMENTO'
  | 'OUTRO';

export type ClinicalRecordStatus = 'DRAFT' | 'FINALIZED' | 'AMENDED' | 'VOIDED';

export interface ClinicalRecordAmendment {
  id: string;
  tenantId: string;
  clinicalRecordId: string;
  reason: string;
  content: string;
  createdBy: string;
  createdByName: string;
  createdAt: string;
}

export type ClinicalAttachmentType =
  | 'PHOTO_BEFORE'
  | 'PHOTO_AFTER'
  | 'RADIOGRAPHY'
  | 'EXAM'
  | 'DOCUMENT'
  | 'CONSENT_FORM'
  | 'REPORT'
  | 'OTHER';

export interface ClinicalAttachment {
  id: string;
  tenantId: string;
  patientId: string;
  clinicalRecordId?: string;
  storagePath: string;
  originalFilename: string;
  mimeType: string;
  sizeBytes: number;
  attachmentType: ClinicalAttachmentType;
  caption?: string;
  date?: string;
  procedureId?: string;
  procedureName?: string;
  beforeAfterPairId?: string;
  createdBy: string;
  createdAt: string;
  signedUrl?: string;
  source?: 'whatsapp' | null;
  sourceMessageId?: string | null;
  sourceContactId?: string | null;
  sourceConversationId?: string | null;
}

export interface ClinicalRecord {
  id: string;
  tenantId: string;
  patientId: string;
  professionalId: string;
  professionalName?: string;
  professionalCro?: string;
  recordType: ClinicalRecordType;
  procedureId?: string;
  procedureName?: string;
  recordDate: string; // YYYY-MM-DD
  recordTime?: string; // HH:mm
  complaint?: string; // Queixa / Motivo
  assessment?: string; // Avaliação / Situação encontrada
  conduct?: string; // Conduta / Procedimento realizado (legado ou incorporado na evolução)
  evolution: string; // Evolução principal (concentra conduta, técnicas, materiais e desfecho)
  conclusion?: string; // Conclusão do atendimento / tratamento (quando tipo Conclusão)
  guidance?: string; // Orientações ao paciente
  returnDate?: string; // Retorno recomendado (data ou prazo)
  status: ClinicalRecordStatus;
  attachmentsCount?: number;
  attachments?: ClinicalAttachment[];
  amendments?: ClinicalRecordAmendment[];
  origin?: 'MANUAL' | 'IMPORT';
  importMetadata?: {
    filename?: string;
    importedAt?: string;
    importedBy?: string;
    [key: string]: any; // migração legada preserva campos adicionais (data_abertura, guia, etc.)
  };
  // Campos de histórico de procedimento legado (migração de sistema anterior) —
  // só preenchidos quando origin='IMPORT'. legacyStatus preserva o status original
  // do sistema anterior ("Finalizado"/"Em Execução"); o status técnico continua
  // sempre FINALIZED (ver regra de exibição em PatientClinicalTimeline.tsx).
  toothNumber?: string;
  toothFace?: string;
  legacyTussCode?: string;
  legacyProcedureName?: string;
  legacyDentistName?: string;
  legacyStatus?: string;
  continuationOfRecordId?: string; // Referência a registro clínico anterior quando nova evolução
  continuationDate?: string;
  createdBy: string;
  createdByName?: string;
  createdAt: string;
  updatedAt?: string;
  finalizedBy?: string;
  finalizedByName?: string;
  finalizedAt?: string;
  voidedBy?: string;
  voidedByName?: string;
  voidedAt?: string;
  voidReason?: string; // Motivo obrigatório da invalidação
}

export interface ClinicalBeforeAfterPair {
  id: string;
  tenantId: string;
  patientId: string;
  title: string;
  procedureId?: string;
  procedureName?: string;
  observation?: string;
  beforeAttachmentId: string;
  afterAttachmentId: string;
  beforeAttachment?: ClinicalAttachment;
  afterAttachment?: ClinicalAttachment;
  beforeDate?: string;
  afterDate?: string;
  beforePositionX?: number;
  beforePositionY?: number;
  beforeZoom?: number;
  afterPositionX?: number;
  afterPositionY?: number;
  afterZoom?: number;
  dividerPosition?: number;
  createdBy: string;
  createdAt: string;
}

export interface ColumnMapping {
  sourceColumn: string;
  targetField: string;
}

export interface ImportPreviewRow {
  rowNumber: number;
  data: Record<string, string>;
  mappedPatient: Partial<Patient>;
  mappedRecord?: Partial<ClinicalRecord>;
  status: 'VALID' | 'WARNING' | 'ERROR';
  messages: string[];
  duplicateAction?: 'IGNORE' | 'UPDATE' | 'MERGE';
  existingPatientId?: string;
}

export interface ImportReportSummary {
  totalRows: number;
  validRows: number;
  warningRows: number;
  errorRows: number;
  importedCount: number;
  updatedCount: number;
  ignoredCount: number;
  errorCount: number;
  errors: Array<{ rowNumber: number; reason: string; dataSample: string }>;
}
