import React from 'react';
import { Building2, Check, Stethoscope } from 'lucide-react';
import {
  RECEIVING_MODE_OPTIONS,
  getCouncilLabel,
  listSpecialties,
  type ReceivingMode,
  type SpecialtyId,
} from '../../lib/businessProfile';

export interface BusinessProfileDraft {
  receivingMode: ReceivingMode;
  specialty: SpecialtyId;
  customSpecialtyLabel: string;
}

/**
 * Formulário único do perfil do negócio — usado na tela de primeiro acesso e em Configurações,
 * para as duas telas nunca divergirem. Só desenha e devolve o rascunho; quem salva é quem chama.
 */
export const BusinessProfileForm: React.FC<{
  value: BusinessProfileDraft;
  onChange: (next: BusinessProfileDraft) => void;
  disabled?: boolean;
  idPrefix?: string;
}> = ({ value, onChange, disabled = false, idPrefix = 'bp' }) => {
  const specialties = listSpecialties();

  return (
    <div className="space-y-7">
      {/* 1. Como recebe */}
      <fieldset disabled={disabled} className="space-y-3">
        <legend className="flex items-center gap-2 text-sm font-bold text-slate-900 mb-1">
          <Building2 className="w-4 h-4 text-emerald-600" />
          1. Como você recebe dos clientes?
        </legend>
        <p className="text-xs text-slate-500 leading-relaxed -mt-1">
          Isso define se o sistema mostra a opção de pessoa física (CPF) ao lançar uma receita ou conta a receber.
        </p>
        <div role="radiogroup" aria-label="Como você recebe" className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {RECEIVING_MODE_OPTIONS.map((opt) => {
            const selected = value.receivingMode === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                role="radio"
                aria-checked={selected}
                data-testid={`${idPrefix}-mode-${opt.value}`}
                onClick={() => onChange({ ...value, receivingMode: opt.value })}
                className={`relative text-left rounded-2xl border p-4 sm:p-5 transition-all cursor-pointer min-h-[96px] focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40 disabled:cursor-not-allowed disabled:opacity-60 ${
                  selected
                    ? 'border-emerald-500 bg-emerald-50/60 shadow-xs ring-1 ring-emerald-500/20'
                    : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/60'
                }`}
              >
                <span
                  className={`absolute top-3.5 right-3.5 w-5 h-5 rounded-full border flex items-center justify-center ${
                    selected ? 'bg-emerald-600 border-emerald-600 text-white' : 'border-slate-300 bg-white'
                  }`}
                >
                  {selected && <Check className="w-3 h-3" strokeWidth={3} />}
                </span>
                <span className="block text-sm font-bold text-slate-900 pr-7">{opt.label}</span>
                <span className="block text-xs text-slate-500 leading-relaxed mt-1.5 pr-2">{opt.description}</span>
              </button>
            );
          })}
        </div>
      </fieldset>

      {/* 2. Especialidade */}
      <fieldset disabled={disabled} className="space-y-3">
        <legend className="flex items-center gap-2 text-sm font-bold text-slate-900 mb-1">
          <Stethoscope className="w-4 h-4 text-emerald-600" />
          2. Qual é a sua área de atuação?
        </legend>
        <p className="text-xs text-slate-500 leading-relaxed -mt-1">
          As categorias de procedimentos e o plano de contas passam a usar o vocabulário da sua profissão.
        </p>
        <div role="radiogroup" aria-label="Área de atuação" className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
          {specialties.map((s) => {
            const selected = value.specialty === s.id;
            return (
              <button
                key={s.id}
                type="button"
                role="radio"
                aria-checked={selected}
                data-testid={`${idPrefix}-specialty-${s.id}`}
                onClick={() => onChange({ ...value, specialty: s.id })}
                className={`text-left rounded-xl border px-3.5 py-3 min-h-[52px] transition-all cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40 disabled:cursor-not-allowed disabled:opacity-60 ${
                  selected
                    ? 'border-emerald-500 bg-emerald-50/60 ring-1 ring-emerald-500/20'
                    : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/60'
                }`}
              >
                <span className={`block text-xs font-bold leading-snug ${selected ? 'text-emerald-900' : 'text-slate-800'}`}>{s.label}</span>
                {s.id !== 'OUTRA' && <span className="block text-[10px] text-slate-400 font-medium mt-0.5">{s.council}</span>}
              </button>
            );
          })}
        </div>

        {value.specialty === 'OUTRA' && (
          <div className="pt-1">
            <label htmlFor={`${idPrefix}-custom-label`} className="block text-xs font-semibold text-slate-700 mb-1.5">
              Qual é a sua especialidade?
            </label>
            <input
              id={`${idPrefix}-custom-label`}
              data-testid={`${idPrefix}-custom-label`}
              type="text"
              maxLength={60}
              value={value.customSpecialtyLabel}
              onChange={(e) => onChange({ ...value, customSpecialtyLabel: e.target.value })}
              placeholder="Ex.: Reumatologia, Fonoaudiologia, Estética"
              className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
            />
            <p className="text-[11px] text-slate-500 mt-1.5">Usamos categorias neutras. Você pode renomear qualquer uma depois.</p>
          </div>
        )}

        {value.specialty !== 'OUTRA' && (
          <p className="text-[11px] text-slate-500">
            Conselho profissional da área: <strong className="text-slate-700">{getCouncilLabel({ specialty: value.specialty })}</strong>
          </p>
        )}
      </fieldset>
    </div>
  );
};
