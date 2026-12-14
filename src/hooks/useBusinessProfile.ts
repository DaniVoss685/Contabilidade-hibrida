import { useEffect, useState } from 'react';
import { db } from '../lib/db';
import type { BusinessProfile } from '../lib/businessProfile';

/**
 * Perfil do negócio da clínica ativa (como recebe + especialidade), sempre atualizado.
 * Sem perfil gravado devolve o padrão histórico (Odontologia + Híbrido). Só re-renderiza quando o perfil muda de verdade.
 */
export function useBusinessProfile(): BusinessProfile {
  const [profile, setProfile] = useState<BusinessProfile>(() => db.getBusinessProfile());

  useEffect(() => {
    const sync = () =>
      setProfile((prev) => {
        const next = db.getBusinessProfile();
        return JSON.stringify(prev) === JSON.stringify(next) ? prev : next;
      });
    sync();
    return db.subscribe(sync);
  }, []);

  return profile;
}
