import React, { useState } from 'react';
import {
  Search,
  Plus,
  Settings,
  MessageSquare,
  CheckCheck,
  User,
  Users,
  RefreshCw,
  MoreVertical,
  Menu,
  History,
  ChevronDown,
  X,
  Inbox,
} from 'lucide-react';
import { WhatsAppConversation, WhatsAppContact, WhatsAppContactRelations } from '../../types/whatsapp';
import { formatPhoneDisplay, getContactDisplayName, isWhatsAppGroup } from '../../lib/phoneUtils';
import { resolveAttendantDisplayName } from '../../lib/attendantIdentity';
import { getRoleLabel, hasPermission } from '../../lib/permissions';
import { filterContacts, getContactTags, getContactDisplayNameForList, getContactSearchMatch } from '../../lib/contactsFilter';
import { useContactAvatarUrl, scheduleAvatarSync } from '../../lib/whatsappAvatars';

function formatMessageTime(dateStr?: string | null): string {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return '';
  const now = new Date();
  const isToday = d.toDateString() === now.toDateString();
  if (isToday) {
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) {
    return 'Ontem';
  }
  return d.toLocaleDateString([], { day: '2-digit', month: '2-digit', year: '2-digit' });
}

export type WhatsAppTab = 'em_atendimento' | 'em_fila' | 'historico' | 'contatos';
export type AttendanceFilterMode = 'mine' | 'all' | 'attendant';
/** Seções da navegação do WhatsApp (barra de ícones no computador / botões embaixo no celular). */
export type WhatsAppSection = 'conversas' | 'fila' | 'kanban' | 'contatos' | 'historico';

const SECTION_TITLES: Record<WhatsAppSection, string> = {
  conversas: 'Conversas',
  fila: 'Fila de espera',
  kanban: 'Kanban',
  contatos: 'Contatos',
  historico: 'Histórico',
};

/** Foto padrão cinza do WhatsApp (silhueta), usada quando o contato não tem foto. */
export const WhatsAppAvatar: React.FC<{
  photoUrl?: string | null;
  /** Caminho da foto guardada no storage da clínica (gera link novo; o link gravado vence em 7 dias). */
  storagePath?: string | null;
  /** Contato dono da foto: atualiza sozinho quando a foto é buscada nesta sessão. */
  contactId?: string | null;
  name: string;
  isGroup?: boolean;
  size?: number;
}> = ({ photoUrl: rawPhotoUrl, storagePath, contactId, name, isGroup, size = 49 }) => {
  const photoUrl = useContactAvatarUrl(contactId, storagePath, rawPhotoUrl);
  // Se o link quebrar mesmo assim, mostra a silhueta (nunca o texto do "alt").
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const showPhoto = Boolean(photoUrl) && failedUrl !== photoUrl;
  return (
    <div
      className="rounded-full bg-[#dfe5e7] text-white flex items-center justify-center overflow-hidden shrink-0"
      style={{ width: size, height: size }}
    >
      {showPhoto ? (
        <img
          src={photoUrl!}
          alt=""
          aria-label={name}
          className="w-full h-full object-cover"
          onError={() => setFailedUrl(photoUrl!)}
        />
      ) : isGroup ? (
        <Users style={{ width: size * 0.55, height: size * 0.55 }} strokeWidth={2} />
      ) : (
        <User style={{ width: size * 0.6, height: size * 0.6 }} strokeWidth={2} />
      )}
    </div>
  );
};

interface WhatsAppSidebarProps {
  conversations: WhatsAppConversation[];
  history: WhatsAppConversation[];
  contacts: WhatsAppContact[];
  contactRelations?: Record<string, WhatsAppContactRelations>;
  selectedConversationId?: string | null;
  onSelectConversation: (conv: WhatsAppConversation) => void;
  onSelectContact: (contact: WhatsAppContact) => void;
  activeTab: WhatsAppTab;
  section: WhatsAppSection;
  onChangeSection: (section: WhatsAppSection) => void;
  onOpenNewContact: () => void;
  onOpenSettings: () => void;
  onRefresh?: () => void;
  /** Celular: abre o menu do sistema (o topo do sistema fica escondido na aba WhatsApp). */
  onOpenSystemMenu?: () => void;
  currentUserId?: string;
  currentUserRole?: string;
  staffMembers?: { id: string; name: string; role?: string; whatsapp_display_name?: string | null }[];
  loading?: boolean;
}

const chipClass = (active: boolean) =>
  `shrink-0 px-3 py-1.5 rounded-full text-[13px] leading-none flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
    active ? 'bg-[#d8fdd2] text-[#008069] font-medium' : 'bg-[#f0f2f5] text-[#54656f] hover:bg-[#e9edef]'
  }`;

export const WhatsAppSidebar: React.FC<WhatsAppSidebarProps> = ({
  conversations,
  history,
  contacts,
  contactRelations = {},
  selectedConversationId,
  onSelectConversation,
  onSelectContact,
  activeTab,
  section,
  onChangeSection,
  onOpenNewContact,
  onOpenSettings,
  onRefresh,
  onOpenSystemMenu,
  currentUserId,
  currentUserRole,
  staffMembers = [],
  loading,
}) => {
  const [search, setSearch] = useState('');
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  // Perfil gestor (OWNER/ADMIN) inicia em visão geral ("all"), outros iniciam em "mine"
  const isManager =
    currentUserRole === 'OWNER' ||
    currentUserRole === 'ADMIN' ||
    currentUserRole === 'SUPER_ADMIN' ||
    currentUserRole === 'PLATFORM_ADMIN';

  const [filterMode, setFilterMode] = useState<AttendanceFilterMode>(isManager ? 'all' : 'mine');
  const [selectedAttendantId, setSelectedAttendantId] = useState<string>('');

  // Membros elegíveis para atendimento de WhatsApp
  const eligibleStaff = staffMembers.filter((s) => hasPermission(s.role, 'whatsapp:chat'));

  // 1. REGRA CANÔNICA — EM FILA: assigned_to IS NULL/vazio (compartilhada entre todos da clínica)
  const emFilaConvs = conversations.filter(
    (c) =>
      (!c.assigned_to || c.assigned_to === '') &&
      c.status !== 'finalizado' &&
      c.status !== 'arquivado'
  );

  // 2. REGRA CANÔNICA — EM ATENDIMENTO: assigned_to IS NOT NULL
  const allEmAtendimentoConvs = conversations.filter(
    (c) =>
      Boolean(c.assigned_to) &&
      c.status !== 'finalizado' &&
      c.status !== 'arquivado'
  );

  const mineConvs = allEmAtendimentoConvs.filter((c) => c.assigned_to === currentUserId);
  const attendantConvs = allEmAtendimentoConvs.filter(
    (c) => c.assigned_to === selectedAttendantId
  );

  // Mapa de contagem de atendimentos ativos por atendente
  const attendantCounts = React.useMemo(() => {
    const counts: Record<string, number> = {};
    allEmAtendimentoConvs.forEach((c) => {
      if (c.assigned_to) {
        counts[c.assigned_to] = (counts[c.assigned_to] || 0) + 1;
      }
    });
    return counts;
  }, [allEmAtendimentoConvs]);

  const [attendantDropdownOpen, setAttendantDropdownOpen] = useState(false);
  const selectedAttendant = eligibleStaff.find((s) => s.id === selectedAttendantId);

  // Filtragem da lista pela seção ativa
  let listToDisplay: WhatsAppConversation[] = [];
  if (activeTab === 'em_atendimento') {
    if (filterMode === 'mine') {
      listToDisplay = mineConvs;
    } else if (filterMode === 'all') {
      listToDisplay = allEmAtendimentoConvs;
    } else {
      listToDisplay = attendantConvs;
    }
  } else if (activeTab === 'em_fila') {
    listToDisplay = emFilaConvs;
  } else if (activeTab === 'historico') {
    listToDisplay = history;
  }

  if (unreadOnly && activeTab !== 'historico') {
    listToDisplay = listToDisplay.filter((c) => (c.unread_count || 0) > 0);
  }

  // Filtragem por busca (respeitando estritamente a seção e o filtro ativo)
  if (search.trim()) {
    const term = search.toLowerCase();
    listToDisplay = listToDisplay.filter((c) => {
      const displayName = getContactDisplayName(c.contact).toLowerCase();
      const phoneMatch = c.contact?.whatsapp_number?.includes(term);
      const msgMatch = c.last_message_content?.toLowerCase().includes(term);
      const attendantName = (c.assigned_user?.name || '').toLowerCase();
      const attendantDisplayName = (c.assigned_user?.whatsapp_display_name || '').toLowerCase();
      return (
        displayName.includes(term) ||
        phoneMatch ||
        msgMatch ||
        attendantName.includes(term) ||
        attendantDisplayName.includes(term)
      );
    });
  }

  // Ordenação estrita por last_message_at DESC
  listToDisplay.sort((a, b) => {
    const timeA = new Date(a.last_message_at || a.created_at).getTime();
    const timeB = new Date(b.last_message_at || b.created_at).getTime();
    return timeB - timeA;
  });

  const filteredContacts = filterContacts(contacts, search, contactRelations);

  // Busca automática (aos poucos) da foto de quem aparece na lista e ainda não tem foto guardada.
  const tenantForAvatars = (conversations[0] || history[0])?.tenant_id || contacts[0]?.tenant_id || '';
  const avatarCandidates =
    activeTab === 'contatos'
      ? filteredContacts.slice(0, 60)
      : listToDisplay
          .slice(0, 60)
          .map((c) => c.contact)
          .filter((c): c is WhatsAppContact => Boolean(c) && !isWhatsAppGroup(c?.whatsapp_number));
  const avatarCandidatesKey = avatarCandidates.map((c) => c.id).join(',');
  React.useEffect(() => {
    if (tenantForAvatars && avatarCandidates.length > 0) scheduleAvatarSync(tenantForAvatars, avatarCandidates);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenantForAvatars, avatarCandidatesKey]);

  // Status discreto na linha (nunca "Transferido"; nunca redundante com a seção aberta)
  const getStatusLabel = (status: string): { label: string; dot: string } | null => {
    if (status === 'transferido') return null;
    if (activeTab === 'em_atendimento' && status === 'em_atendimento') return null;
    if (activeTab === 'em_fila' && status === 'na_fila') return null;
    switch (status) {
      case 'aguardando_cliente':
        return { label: 'Aguardando paciente', dot: 'bg-blue-500' };
      case 'aguardando_interno':
        return { label: 'Aguardando interno', dot: 'bg-purple-500' };
      case 'finalizado':
        return activeTab === 'historico' ? null : { label: 'Finalizado', dot: 'bg-[#8696a0]' };
      default:
        return null;
    }
  };

  const title = section === 'conversas' ? 'Conversas' : SECTION_TITLES[section];
  const searchPlaceholder =
    section === 'contatos' ? 'Pesquisar contato, telefone ou paciente' : 'Pesquisar';

  const emptyText =
    activeTab === 'em_atendimento'
      ? unreadOnly
        ? 'Nenhuma conversa não lida.'
        : filterMode === 'mine'
        ? 'Você não tem conversas em atendimento agora.'
        : filterMode === 'attendant'
        ? 'Nenhuma conversa com este atendente.'
        : 'Nenhuma conversa em atendimento agora.'
      : activeTab === 'em_fila'
      ? unreadOnly
        ? 'Nenhuma conversa não lida na fila.'
        : 'A fila de espera está vazia.'
      : activeTab === 'historico'
      ? 'Nenhuma conversa no histórico.'
      : 'Nenhuma conversa encontrada.';

  const closeMenuAnd = (fn?: () => void) => () => {
    setMenuOpen(false);
    fn?.();
  };

  return (
    <div className="w-full bg-white border-r border-[#d1d7db] flex flex-col h-full min-h-0 shrink-0 overflow-hidden pt-safe lg:pt-0">
      {/* Cabeçalho — como o do WhatsApp */}
      <div className="flex items-center justify-between gap-2 px-3 lg:px-4 pt-3 pb-2 shrink-0">
        <div className="flex items-center gap-1 min-w-0">
          {onOpenSystemMenu && (
            <button
              type="button"
              onClick={onOpenSystemMenu}
              className="lg:hidden w-10 h-10 -ml-1 rounded-full flex items-center justify-center text-[#54656f] hover:bg-[#f0f2f5] cursor-pointer"
              aria-label="Abrir o menu do sistema"
              title="Menu do sistema"
            >
              <Menu className="w-6 h-6" />
            </button>
          )}
          <h2
            className={`text-[22px] font-bold truncate ${
              section === 'conversas' ? 'text-[#008069] lg:text-[#111b21]' : 'text-[#111b21]'
            }`}
          >
            <span className="lg:hidden">{section === 'conversas' ? 'WhatsApp' : title}</span>
            <span className="hidden lg:inline">{title}</span>
          </h2>
        </div>

        <div className="flex items-center gap-0.5 shrink-0 relative">
          <button
            type="button"
            onClick={onOpenNewContact}
            className="w-10 h-10 rounded-full flex items-center justify-center text-[#54656f] hover:bg-[#f0f2f5] transition-colors cursor-pointer"
            title="Nova conversa"
            aria-label="Nova conversa"
          >
            <Plus className="w-6 h-6" />
          </button>
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            className={`w-10 h-10 rounded-full flex items-center justify-center text-[#54656f] transition-colors cursor-pointer ${
              menuOpen ? 'bg-[#e9edef]' : 'hover:bg-[#f0f2f5]'
            }`}
            title="Mais opções"
            aria-label="Mais opções"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
          >
            <MoreVertical className="w-5 h-5" />
          </button>

          {menuOpen && (
            <>
              <div className="fixed inset-0 z-20" onClick={() => setMenuOpen(false)} />
              <div
                role="menu"
                className="absolute right-0 top-full mt-1 w-60 bg-white rounded-xl shadow-[0_4px_20px_rgba(11,20,26,0.18)] py-2 z-30 animate-in fade-in zoom-in-95 duration-100"
              >
                <button role="menuitem" type="button" onClick={closeMenuAnd(onOpenNewContact)} className="w-full px-5 py-2.5 text-left text-[14.5px] text-[#3b4a54] hover:bg-[#f5f6f6] flex items-center gap-3 cursor-pointer">
                  <Plus className="w-[18px] h-[18px] text-[#54656f]" /> Nova conversa
                </button>
                {section !== 'historico' && (
                  <button role="menuitem" type="button" onClick={closeMenuAnd(() => onChangeSection('historico'))} className="w-full px-5 py-2.5 text-left text-[14.5px] text-[#3b4a54] hover:bg-[#f5f6f6] flex items-center gap-3 cursor-pointer">
                    <History className="w-[18px] h-[18px] text-[#54656f]" /> Histórico de atendimentos
                  </button>
                )}
                {onRefresh && (
                  <button role="menuitem" type="button" onClick={closeMenuAnd(onRefresh)} className="w-full px-5 py-2.5 text-left text-[14.5px] text-[#3b4a54] hover:bg-[#f5f6f6] flex items-center gap-3 cursor-pointer">
                    <RefreshCw className="w-[18px] h-[18px] text-[#54656f]" /> Atualizar lista
                  </button>
                )}
                <button role="menuitem" type="button" onClick={closeMenuAnd(onOpenSettings)} className="w-full px-5 py-2.5 text-left text-[14.5px] text-[#3b4a54] hover:bg-[#f5f6f6] flex items-center gap-3 cursor-pointer">
                  <Settings className="w-[18px] h-[18px] text-[#54656f]" /> Conexão do WhatsApp
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Busca em pílula */}
      <div className="px-3 lg:px-4 pb-2 shrink-0">
        <div className="relative flex items-center">
          <Search className="w-[18px] h-[18px] absolute left-3.5 text-[#54656f] pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
            className="w-full h-10 pl-11 pr-9 text-[15px] bg-[#f0f2f5] text-[#111b21] placeholder:text-[#667781] rounded-full lg:rounded-lg focus:outline-hidden focus:ring-2 focus:ring-[#00a884]/40"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              className="absolute right-2.5 w-6 h-6 rounded-full flex items-center justify-center text-[#54656f] hover:bg-[#e9edef] cursor-pointer"
              aria-label="Limpar pesquisa"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Filtros em chips — como "Tudo / Não lidas / Grupos" do WhatsApp */}
      {(section === 'conversas' || section === 'fila') && (
        <div className="px-3 lg:px-4 pb-2 shrink-0 relative">
          <div className="flex items-center gap-2 overflow-x-auto scroll-x-touch pb-0.5">
            {section === 'conversas' && (
              <>
                <button
                  type="button"
                  className={chipClass(filterMode === 'mine')}
                  onClick={() => {
                    setFilterMode('mine');
                    setSelectedAttendantId('');
                    setAttendantDropdownOpen(false);
                  }}
                  title="Só as conversas que estão com você"
                >
                  Meus <span className="opacity-70">{mineConvs.length}</span>
                </button>
                <button
                  type="button"
                  className={chipClass(filterMode === 'all')}
                  onClick={() => {
                    setFilterMode('all');
                    setSelectedAttendantId('');
                    setAttendantDropdownOpen(false);
                  }}
                  title="Todas as conversas em atendimento na clínica"
                >
                  Todos <span className="opacity-70">{allEmAtendimentoConvs.length}</span>
                </button>
                <button
                  type="button"
                  className={chipClass(filterMode === 'attendant')}
                  onClick={() => setAttendantDropdownOpen((prev) => !prev)}
                  title="Ver as conversas de um atendente"
                  aria-haspopup="menu"
                  aria-expanded={attendantDropdownOpen}
                >
                  <span className="truncate max-w-[9rem]">
                    {filterMode === 'attendant' && selectedAttendant
                      ? selectedAttendant.whatsapp_display_name || selectedAttendant.name
                      : 'Por atendente'}
                  </span>
                  {filterMode === 'attendant' && <span className="opacity-70">{attendantConvs.length}</span>}
                  <ChevronDown className="w-3.5 h-3.5 opacity-70" />
                </button>
              </>
            )}
            <button
              type="button"
              className={chipClass(unreadOnly)}
              onClick={() => setUnreadOnly((v) => !v)}
              aria-pressed={unreadOnly}
            >
              Não lidas
            </button>
          </div>

          {/* Escolher atendente */}
          {attendantDropdownOpen && section === 'conversas' && (
            <>
              <div className="fixed inset-0 z-20" onClick={() => setAttendantDropdownOpen(false)} />
              <div
                role="menu"
                className="absolute top-full left-3 right-3 lg:left-4 lg:right-auto lg:w-72 mt-1 bg-white rounded-xl shadow-[0_4px_20px_rgba(11,20,26,0.18)] z-30 py-2 animate-in fade-in zoom-in-95 duration-100"
              >
                <div className="flex items-center justify-between px-4 pb-2 mb-1 border-b border-[#e9edef]">
                  <span className="text-[13px] font-medium text-[#008069]">Ver conversas de</span>
                  {selectedAttendantId && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedAttendantId('');
                        setFilterMode('all');
                        setAttendantDropdownOpen(false);
                      }}
                      className="text-[12px] text-[#54656f] hover:text-[#111b21] cursor-pointer"
                    >
                      Limpar
                    </button>
                  )}
                </div>
                <div className="max-h-64 overflow-y-auto">
                  {eligibleStaff.length === 0 ? (
                    <div className="px-4 py-3 text-center text-[#667781] text-sm">Nenhum atendente disponível</div>
                  ) : (
                    eligibleStaff.map((s) => {
                      const count = attendantCounts[s.id] || 0;
                      const isSelected = filterMode === 'attendant' && selectedAttendantId === s.id;
                      return (
                        <button
                          key={s.id}
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setSelectedAttendantId(s.id);
                            setFilterMode('attendant');
                            setAttendantDropdownOpen(false);
                          }}
                          className={`w-full px-4 py-2 flex items-center justify-between gap-3 text-left cursor-pointer ${
                            isSelected ? 'bg-[#f0f2f5]' : 'hover:bg-[#f5f6f6]'
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <WhatsAppAvatar name={s.whatsapp_display_name || s.name} size={36} />
                            <div className="min-w-0">
                              <p className="text-[15px] text-[#111b21] truncate">{s.whatsapp_display_name || s.name}</p>
                              <p className="text-[12px] text-[#667781] truncate">{getRoleLabel(s.role)}</p>
                            </div>
                          </div>
                          <span className="text-[12px] text-[#667781] shrink-0">{count}</span>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* Lista */}
      <div className="flex-1 min-h-0 overflow-y-auto">
        {loading ? (
          <div className="flex flex-col">
            {Array.from({ length: 7 }).map((_, i) => (
              <div key={i} className="flex items-center gap-3 px-3 lg:px-4 h-[72px] animate-pulse">
                <div className="w-[49px] h-[49px] rounded-full bg-[#f0f2f5] shrink-0" />
                <div className="flex-1 space-y-2">
                  <div className="h-3.5 w-2/5 rounded bg-[#f0f2f5]" />
                  <div className="h-3 w-3/4 rounded bg-[#f0f2f5]" />
                </div>
              </div>
            ))}
          </div>
        ) : activeTab === 'contatos' ? (
          filteredContacts.length === 0 ? (
            <div className="px-8 py-16 text-center">
              <Users className="w-10 h-10 mx-auto text-[#c4ccd1] mb-3" />
              <p className="text-sm text-[#667781]">Nenhum contato encontrado.</p>
            </div>
          ) : (
            filteredContacts.map((ctc) => {
              const relation = contactRelations[ctc.id];
              const displayName = getContactDisplayNameForList(ctc, relation);
              const searchMatch = getContactSearchMatch(ctc, search, relation);
              const tags = getContactTags(ctc, relation);
              return (
                <button
                  key={ctc.id}
                  type="button"
                  onClick={() => onSelectContact(ctc)}
                  className="w-full flex items-center gap-3 pl-3 lg:pl-4 text-left hover:bg-[#f5f6f6] active:bg-[#f0f2f5] transition-colors cursor-pointer"
                  title="Abrir conversa com este contato"
                >
                  <WhatsAppAvatar
                    photoUrl={ctc.profile_pic_url}
                    storagePath={ctc.profile_pic_storage_path}
                    contactId={ctc.id}
                    name={displayName}
                    isGroup={isWhatsAppGroup(ctc.whatsapp_number)}
                  />
                  <div className="flex-1 min-w-0 py-3 pr-3 lg:pr-4 border-b border-[#e9edef]">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <p className="text-[16px] text-[#111b21] truncate">{displayName}</p>
                      {tags.map((tag) => (
                        <span
                          key={tag.label}
                          className={`shrink-0 px-1.5 py-px rounded text-[11px] font-medium ${
                            tag.variant === 'group'
                              ? 'bg-purple-50 text-purple-700'
                              : tag.variant === 'patient'
                              ? 'bg-[#e7fce3] text-[#008069]'
                              : tag.variant === 'guardian'
                              ? 'bg-blue-50 text-blue-700'
                              : 'bg-amber-50 text-amber-700'
                          }`}
                        >
                          {tag.label}
                        </span>
                      ))}
                    </div>
                    <p className="text-[14px] text-[#667781] truncate">{formatPhoneDisplay(ctc.whatsapp_number)}</p>
                    {relation?.isGuardianPhone && relation.patientNames.length > 0 && (
                      <p className="text-[12px] text-[#667781] truncate">
                        Responsável por:{' '}
                        {relation.patientNames.map((name, idx) => (
                          <React.Fragment key={`${name}-${idx}`}>
                            {idx > 0 && ', '}
                            <span
                              className={
                                searchMatch?.via === 'patientName' && searchMatch.matchedName === name
                                  ? 'font-semibold text-amber-700 bg-amber-100 px-0.5 rounded'
                                  : undefined
                              }
                            >
                              {name}
                            </span>
                          </React.Fragment>
                        ))}
                      </p>
                    )}
                    {searchMatch && (
                      <p className="text-[12px] text-amber-700 mt-0.5 flex items-center gap-1">
                        <Search className="w-3 h-3 shrink-0" />
                        <span className="truncate">
                          Encontrado pelo paciente <strong className="font-semibold">{searchMatch.matchedName}</strong>
                        </span>
                      </p>
                    )}
                  </div>
                </button>
              );
            })
          )
        ) : listToDisplay.length === 0 ? (
          <div className="px-8 py-16 text-center">
            {activeTab === 'em_fila' ? (
              <Inbox className="w-10 h-10 mx-auto text-[#c4ccd1] mb-3" />
            ) : activeTab === 'historico' ? (
              <History className="w-10 h-10 mx-auto text-[#c4ccd1] mb-3" />
            ) : (
              <MessageSquare className="w-10 h-10 mx-auto text-[#c4ccd1] mb-3" />
            )}
            <p className="text-sm text-[#667781]">{emptyText}</p>
            {(unreadOnly || search) && (
              <button
                type="button"
                onClick={() => {
                  setUnreadOnly(false);
                  setSearch('');
                }}
                className="mt-3 text-sm font-medium text-[#008069] hover:underline cursor-pointer"
              >
                Limpar filtros
              </button>
            )}
          </div>
        ) : (
          listToDisplay.map((conv) => {
            const isSelected = conv.id === selectedConversationId;
            const ctc = conv.contact;
            const isGroup = isWhatsAppGroup(ctc?.whatsapp_number);
            const unread = conv.unread_count || 0;
            const status = getStatusLabel(conv.status);
            const showAttendant =
              Boolean(conv.assigned_to) &&
              (activeTab !== 'em_atendimento' || filterMode !== 'mine' || conv.assigned_to !== currentUserId);
            const attendantName = conv.assigned_to
              ? conv.assigned_to === currentUserId
                ? 'Você'
                : resolveAttendantDisplayName(
                    conv.assigned_user || staffMembers.find((s) => s.id === conv.assigned_to)
                  )
              : '';
            const notRegistered = !isGroup && !ctc?.patient && !ctc?.patient_id;
            const hasMeta = Boolean(status) || isGroup || notRegistered || showAttendant;

            return (
              <button
                key={conv.id}
                type="button"
                onClick={() => onSelectConversation(conv)}
                aria-current={isSelected ? 'true' : undefined}
                className={`w-full flex items-center gap-3 pl-3 lg:pl-4 text-left transition-colors cursor-pointer ${
                  isSelected ? 'bg-[#f0f2f5]' : 'hover:bg-[#f5f6f6] active:bg-[#f0f2f5]'
                }`}
              >
                <WhatsAppAvatar
                  photoUrl={ctc?.profile_pic_url}
                  storagePath={ctc?.profile_pic_storage_path}
                  contactId={ctc?.id}
                  name={getContactDisplayName(ctc)}
                  isGroup={isGroup}
                />

                <div className="flex-1 min-w-0 py-3 pr-3 lg:pr-4 border-b border-[#e9edef]">
                  <div className="flex items-baseline justify-between gap-2">
                    <h4 className="text-[16px] text-[#111b21] truncate">{getContactDisplayName(ctc)}</h4>
                    <span
                      className={`text-[12px] whitespace-nowrap shrink-0 ${
                        unread > 0 ? 'text-[#1fa855] font-medium' : 'text-[#667781]'
                      }`}
                    >
                      {formatMessageTime(conv.last_message_at || conv.created_at)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2 mt-0.5">
                    <p className="text-[14px] text-[#667781] truncate flex items-center gap-1 min-w-0">
                      {conv.last_message_from_me && (
                        <CheckCheck className="w-4 h-4 shrink-0 text-[#8696a0]" aria-label="Enviada por você" />
                      )}
                      <span className="truncate">{conv.last_message_content || 'Nenhuma mensagem ainda'}</span>
                    </p>
                    {unread > 0 && (
                      <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-[#25d366] text-white text-[12px] font-semibold flex items-center justify-center shrink-0">
                        {unread > 99 ? '99+' : unread}
                      </span>
                    )}
                  </div>

                  {/* Informações do atendimento (o que o WhatsApp não tem), discretas */}
                  {hasMeta && (
                    <div className="flex items-center gap-x-2 gap-y-0.5 mt-1 flex-wrap text-[12px] text-[#667781]">
                      {status && (
                        <span className="flex items-center gap-1">
                          <span className={`w-1.5 h-1.5 rounded-full ${status.dot}`} />
                          {status.label}
                        </span>
                      )}
                      {isGroup && <span className="text-purple-700">Grupo</span>}
                      {notRegistered && <span className="text-amber-700">Não cadastrado</span>}
                      {showAttendant && (
                        <span className="flex items-center gap-1 truncate max-w-[200px]">
                          <User className="w-3 h-3 shrink-0" />
                          <span className="truncate">{attendantName}</span>
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
};
