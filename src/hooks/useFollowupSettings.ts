import { useEffect, useState } from 'react';
import { db } from '../lib/db';
import type { FollowupSettings } from '../lib/followupTemplates';

/** Chave geral do acompanhamento + modelos da clínica, sempre atualizados. Sem configuração = desligado. */
export function useFollowupSettings(): FollowupSettings {
  const [settings, setSettings] = useState<FollowupSettings>(() => db.getFollowupSettings());
  useEffect(() => {
    const sync = () =>
      setSettings((prev) => {
        const next = db.getFollowupSettings();
        return JSON.stringify(prev) === JSON.stringify(next) ? prev : next;
      });
    sync();
    return db.subscribe(sync);
  }, []);
  return settings;
}
