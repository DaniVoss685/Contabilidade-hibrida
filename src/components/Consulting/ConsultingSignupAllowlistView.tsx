import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { MailCheck, Plus, ShieldCheck, Ban, Building2, Clock, RefreshCw } from 'lucide-react';
import { SupabaseService } from '../../lib/supabaseClient';
import {
  type SignupAllowlistEntry,
  getSignupAllowlistStatus,
  isValidSignupEmail,
  normalizeSignupEmail,
  sortSignupAllowlist,
  SIGNUP_ALLOWLIST_STATUS_LABEL,
} from '../../lib/signupAllowlist';
import { Modal } from '../UI/Modal';
import { ConfirmDialog } from '../UI/ConfirmDialog';
import { SuccessDialog } from '../UI/SuccessDialog';
import { EmptyState } from '../UI/EmptyState';
import { LoadingState } from '../UI/LoadingState';
import { ErrorState } from '../UI/ErrorState';

const formatDate = (iso?: string | null) => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
};

const STATUS_STYLE = {
  PENDING: 'bg-amber-50 text-amber-800 border-amber-200',
  USED: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  REVOKED: 'bg-slate-100 text-slate-500 border-slate-200',
} as const;

/**
 * Modo Consultoria → Cadastros autorizados.
 * Só e-mails desta lista conseguem criar uma clínica nova no Clinic Finance
 * (a trava real é no banco: gatilho do Auth + RPC de provisionamento).
 */
export const ConsultingSignupAllowlistView: React.FC = () => {
  const [entries, setEntries] = useState<SignupAllowlistEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [isAddOpen, setIsAddOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [note, setNote] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [successEmail, setSuccessEmail] = useState<string | null>(null);

  const [revoking, setRevoking] = useState<SignupAllowlistEntry | null>(null);
  const [revokeError, setRevokeError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    const res = await SupabaseService.listSignupAllowlist();
    if (!res.success) {
      setLoadError(
        res.error?.includes('Acesso negado')
          ? 'Apenas o escritório pode ver os cadastros autorizados.'
          : 'Não foi possível carregar a lista agora. Tente novamente.'
      );
    } else {
      setEntries(res.entries);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const sorted = useMemo(() => sortSignupAllowlist(entries), [entries]);
  const pendingCount = useMemo(
    () => entries.filter((e) => getSignupAllowlistStatus(e) === 'PENDING').length,
    [entries]
  );

  const openAdd = () => {
    setEmail('');
    setNote('');
    setFormError(null);
    setIsAddOpen(true);
  };

  const handleAdd = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const clean = normalizeSignupEmail(email);
    if (!isValidSignupEmail(clean)) {
      setFormError('Informe um e-mail válido.');
      return;
    }
    setSaving(true);
    setFormError(null);
    const res = await SupabaseService.addSignupAllowlist(clean, note.trim() || undefined);
    setSaving(false);
    if (!res.success) {
      setFormError(res.error || 'Não foi possível autorizar este e-mail.');
      return;
    }
    setIsAddOpen(false);
    setSuccessEmail(clean);
    load();
  };

  const handleRevoke = async () => {
    if (!revoking) return;
    const res = await SupabaseService.revokeSignupAllowlist(revoking.id);
    if (!res.success) {
      setRevokeError(res.error || 'Não foi possível revogar.');
      setRevoking(null);
      return;
    }
    setRevoking(null);
    load();
  };

  return (
    <div className="space-y-6 pb-12">
      {/* Cabeçalho */}
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2 mb-1">
            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase bg-amber-50 text-amber-800 border border-amber-200/80">
              Segurança de acesso
            </span>
          </div>
          <h2 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">Cadastros autorizados</h2>
          <p className="text-xs sm:text-sm text-slate-500 mt-1 max-w-2xl">
            Só os e-mails desta lista conseguem criar uma clínica nova no sistema. Cada autorização vale para
            uma clínica. Quem entra na equipe de uma clínica já existente é convidado pela própria clínica.
          </p>
        </div>
        <button
          type="button"
          onClick={openAdd}
          className="inline-flex items-center justify-center gap-2 px-4 h-11 rounded-xl bg-slate-900 text-white text-sm font-bold hover:bg-slate-800 transition-colors shrink-0"
        >
          <Plus className="w-4 h-4" />
          Autorizar e-mail
        </button>
      </div>

      {revokeError && (
        <div className="p-3 rounded-xl border border-rose-200 bg-rose-50 text-rose-800 text-xs flex items-start justify-between gap-3">
          <span>{revokeError}</span>
          <button type="button" className="font-bold shrink-0" onClick={() => setRevokeError(null)}>
            Fechar
          </button>
        </div>
      )}

      {loading ? (
        <LoadingState message="Carregando cadastros autorizados..." />
      ) : loadError ? (
        <ErrorState title="Lista indisponível" message={loadError} onRetry={load} />
      ) : sorted.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200/80 p-6">
          <EmptyState
            icon={MailCheck}
            title="Nenhum e-mail autorizado ainda"
            description="Autorize o e-mail do dentista ou da clínica antes de ele criar a conta. Sem autorização, o cadastro é recusado."
            action={{ label: 'Autorizar e-mail', onClick: openAdd, icon: Plus }}
          />
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
            <p className="text-xs text-slate-500">
              <strong className="text-slate-800">{pendingCount}</strong> aguardando cadastro ·{' '}
              <strong className="text-slate-800">{entries.length}</strong> no total
            </p>
            <button
              type="button"
              onClick={load}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-800 h-9 px-2"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Atualizar
            </button>
          </div>
          <ul className="divide-y divide-slate-100">
            {sorted.map((entry) => {
              const status = getSignupAllowlistStatus(entry);
              return (
                <li key={entry.id} className="px-5 py-4 flex flex-col sm:flex-row sm:items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`text-sm font-bold break-all ${
                          status === 'REVOKED' ? 'text-slate-400 line-through' : 'text-slate-900'
                        }`}
                      >
                        {entry.email}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold border ${STATUS_STYLE[status]}`}
                      >
                        {SIGNUP_ALLOWLIST_STATUS_LABEL[status]}
                      </span>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3 h-3" /> Autorizado em {formatDate(entry.createdAt)}
                        {entry.createdByName ? ` por ${entry.createdByName}` : ''}
                      </span>
                      {status === 'USED' && (
                        <span className="inline-flex items-center gap-1">
                          <Building2 className="w-3 h-3" /> Clínica criada em {formatDate(entry.usedAt)}
                          {entry.usedTenantName ? ` · ${entry.usedTenantName}` : ''}
                        </span>
                      )}
                      {status === 'REVOKED' && <span>Revogado em {formatDate(entry.revokedAt)}</span>}
                    </div>
                    {entry.note && <p className="mt-1.5 text-xs text-slate-600">{entry.note}</p>}
                  </div>
                  {status === 'PENDING' && (
                    <button
                      type="button"
                      onClick={() => setRevoking(entry)}
                      className="inline-flex items-center justify-center gap-1.5 h-10 px-3 rounded-xl border border-slate-200 text-xs font-bold text-rose-700 hover:bg-rose-50 hover:border-rose-200 transition-colors shrink-0 self-start sm:self-center"
                    >
                      <Ban className="w-3.5 h-3.5" /> Revogar
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <Modal
        isOpen={isAddOpen}
        onClose={() => !saving && setIsAddOpen(false)}
        title="Autorizar e-mail"
        subtitle="A pessoa poderá criar uma clínica nova com este e-mail."
        icon={<ShieldCheck className="w-5 h-5" />}
        maxWidth="md"
        isDirty={Boolean(email || note) && !saving}
        footer={
          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
            <button
              type="button"
              onClick={() => setIsAddOpen(false)}
              disabled={saving}
              className="h-11 px-4 rounded-xl border border-slate-200 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              form="signup-allowlist-form"
              disabled={saving}
              className="h-11 px-5 rounded-xl bg-slate-900 text-white text-sm font-bold hover:bg-slate-800 disabled:opacity-60 inline-flex items-center justify-center gap-2"
            >
              {saving && <RefreshCw className="w-4 h-4 animate-spin" />}
              Autorizar
            </button>
          </div>
        }
      >
        <form id="signup-allowlist-form" onSubmit={handleAdd} className="space-y-4">
          <div>
            <label htmlFor="allow-email" className="block text-xs font-bold text-slate-700 mb-1.5">
              E-mail
            </label>
            <input
              id="allow-email"
              type="email"
              autoFocus
              autoComplete="off"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                setFormError(null);
              }}
              placeholder="dentista@clinica.com.br"
              className="w-full h-11 px-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-amber-400/60 focus:border-amber-400"
            />
          </div>
          <div>
            <label htmlFor="allow-note" className="block text-xs font-bold text-slate-700 mb-1.5">
              Observação <span className="font-normal text-slate-400">(opcional)</span>
            </label>
            <input
              id="allow-note"
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Ex.: Clínica Sorriso — contrato assinado"
              maxLength={200}
              className="w-full h-11 px-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-amber-400/60 focus:border-amber-400"
            />
          </div>
          {formError && (
            <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">{formError}</p>
          )}
        </form>
      </Modal>

      <ConfirmDialog
        isOpen={Boolean(revoking)}
        onClose={() => setRevoking(null)}
        onConfirm={handleRevoke}
        title="Revogar autorização?"
        message={revoking ? `${revoking.email} não poderá mais criar uma clínica.` : ''}
        consequence="Você pode autorizar este e-mail de novo depois, se precisar."
        confirmLabel="Revogar"
        variant="danger"
      />

      <SuccessDialog
        isOpen={Boolean(successEmail)}
        onClose={() => setSuccessEmail(null)}
        title="E-mail autorizado"
        message={`${successEmail || ''} já pode criar a conta na tela de cadastro do Clinic Finance.`}
      />
    </div>
  );
};
