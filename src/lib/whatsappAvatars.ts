/**
 * Fotos dos contatos do WhatsApp.
 *
 * Por quê: a foto é baixada do WhatsApp e guardada no bucket PRIVADO `dental-private`
 * (`{tenant}/whatsapp/avatars/{contato}.jpg`). O link gravado em `df_wa_contacts.profile_pic_url`
 * é um link assinado de 7 dias — depois disso a foto "quebrava" na tela. Aqui a tela gera um link
 * novo a partir do CAMINHO guardado (`profile_pic_storage_path`), em lote e com cache, e busca
 * sozinha (aos poucos) a foto de quem ainda não tem, quando o WhatsApp da clínica está conectado.
 */
import { useEffect, useState } from 'react';
import { supabase } from './supabaseClient';
import { DENTAL_STORAGE_BUCKET } from './storageService';
import { DentalWhatsAppService } from '../services/dentalWhatsAppService';

// ---------------------------------------------------------------------------
// 1) Links assinados em lote, com cache
// ---------------------------------------------------------------------------
const SIGN_SECONDS = 60 * 60; // 1 h
const CACHE_MS = 50 * 60 * 1000; // reusa por 50 min (antes de vencer)
const BATCH_SIZE = 100;

const urlCache = new Map<string, { url: string | null; at: number }>();
const waiting = new Map<string, Array<(url: string | null) => void>>();
let flushTimer: ReturnType<typeof setTimeout> | null = null;

async function flush() {
  flushTimer = null;
  const paths = Array.from(waiting.keys());
  for (let i = 0; i < paths.length; i += BATCH_SIZE) {
    const chunk = paths.slice(i, i + BATCH_SIZE);
    let results: Record<string, string | null> = {};
    try {
      const { data, error } = await supabase.storage.from(DENTAL_STORAGE_BUCKET).createSignedUrls(chunk, SIGN_SECONDS);
      if (!error && Array.isArray(data)) {
        for (const row of data) {
          if (row.path) results[row.path] = row.signedUrl || null;
        }
      }
    } catch {
      results = {};
    }
    const now = Date.now();
    for (const path of chunk) {
      const url = results[path] ?? null;
      urlCache.set(path, { url, at: now });
      const callbacks = waiting.get(path) || [];
      waiting.delete(path);
      callbacks.forEach((cb) => cb(url));
    }
  }
}

/** Link (temporário) para a foto guardada no caminho informado. Junta pedidos próximos numa só chamada. */
export function resolveAvatarUrl(storagePath: string): Promise<string | null> {
  const cached = urlCache.get(storagePath);
  if (cached && Date.now() - cached.at < CACHE_MS) return Promise.resolve(cached.url);
  return new Promise((resolve) => {
    const list = waiting.get(storagePath) || [];
    list.push(resolve);
    waiting.set(storagePath, list);
    if (!flushTimer) flushTimer = setTimeout(flush, 40);
  });
}

/** Esquece o link de uma foto (ex.: a foto foi atualizada). */
export function invalidateAvatarUrl(storagePath: string) {
  urlCache.delete(storagePath);
}

/** Link assinado do NOSSO storage (vence) — não deve ser usado direto quando há o caminho guardado. */
export function isOurSignedStorageUrl(url?: string | null): boolean {
  return Boolean(url && url.includes('/storage/v1/object/sign/'));
}

/**
 * Qual endereço mostrar para a foto:
 * - com caminho guardado → link novo gerado a partir do caminho (nunca o link antigo que venceu);
 * - sem caminho → o endereço gravado, se não for um link assinado nosso (esses vencem).
 */
export function useWhatsAppAvatarUrl(storagePath?: string | null, photoUrl?: string | null): string | null {
  const direct = !storagePath && photoUrl && !isOurSignedStorageUrl(photoUrl) ? photoUrl : null;
  const cached = storagePath ? urlCache.get(storagePath) : undefined;
  const [url, setUrl] = useState<string | null>(
    direct ?? (cached && Date.now() - cached.at < CACHE_MS ? cached.url : null)
  );

  useEffect(() => {
    let alive = true;
    if (!storagePath) {
      setUrl(direct);
      return;
    }
    resolveAvatarUrl(storagePath).then((u) => {
      if (alive) setUrl(u);
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storagePath, direct]);

  return url;
}

// ---------------------------------------------------------------------------
// 2) Busca automática das fotos que faltam (aos poucos, só com o WhatsApp conectado)
// ---------------------------------------------------------------------------
export interface AvatarSyncCandidate {
  id: string;
  whatsapp_number?: string | null;
  profile_pic_storage_path?: string | null;
  profile_pic_status?: string | null;
  profile_pic_last_attempt_at?: string | null;
}

const RETRY_PENDING_MS = 24 * 60 * 60 * 1000; // tentou e não deu: tenta de novo depois de 1 dia
const RETRY_NO_PHOTO_MS = 7 * 24 * 60 * 60 * 1000; // pessoa sem foto: confere de novo em 7 dias
const RETRY_SYNCED_MS = 30 * 24 * 60 * 60 * 1000; // foto guardada: atualiza a cada 30 dias
const MAX_PER_SESSION = 300;
const CONCURRENCY = 2;

/** Regra pura (testada): este contato precisa buscar a foto agora? */
export function needsAvatarSync(c: AvatarSyncCandidate, nowMs: number = Date.now()): boolean {
  if (!c.id || !c.whatsapp_number) return false;
  const digits = c.whatsapp_number.replace(/\D/g, '');
  if (digits.length < 10 || digits.length > 13) return false; // grupo/identificador estranho: não tem foto de pessoa
  const last = c.profile_pic_last_attempt_at ? new Date(c.profile_pic_last_attempt_at).getTime() : 0;
  const age = Number.isFinite(last) ? nowMs - last : Infinity;
  if (c.profile_pic_storage_path) return c.profile_pic_status === 'synced' ? age > RETRY_SYNCED_MS : age > RETRY_PENDING_MS;
  if (c.profile_pic_status === 'no_photo') return age > RETRY_NO_PHOTO_MS;
  return age > RETRY_PENDING_MS || last === 0;
}

const syncQueue: Array<{ tenantId: string; contact: AvatarSyncCandidate }> = [];
const queuedIds = new Set<string>();
let running = 0;
let sessionCount = 0;
const connectedCache = new Map<string, { connected: boolean; at: number }>();
const listeners = new Set<(contactId: string) => void>();
/** Fotos buscadas nesta sessão (contato → caminho no storage), para aparecer sem recarregar a lista. */
const syncedPaths = new Map<string, string>();

/** Foto de um contato com atualização automática quando a busca da foto termina nesta sessão. */
export function useContactAvatarUrl(
  contactId?: string | null,
  storagePath?: string | null,
  photoUrl?: string | null
): string | null {
  const [overridePath, setOverridePath] = useState<string | null>(
    contactId ? syncedPaths.get(contactId) || null : null
  );
  useEffect(() => {
    if (!contactId) return;
    setOverridePath(syncedPaths.get(contactId) || null);
    return onAvatarSynced((id) => {
      if (id === contactId) setOverridePath(syncedPaths.get(id) || null);
    });
  }, [contactId]);
  return useWhatsAppAvatarUrl(overridePath || storagePath, overridePath ? null : photoUrl);
}

/** Avisa a tela quando a foto de um contato foi buscada (para recarregar a lista). */
export function onAvatarSynced(cb: (contactId: string) => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

async function isInstanceConnected(tenantId: string): Promise<boolean> {
  const cached = connectedCache.get(tenantId);
  if (cached && Date.now() - cached.at < 60_000) return cached.connected;
  const inst = await DentalWhatsAppService.getInstanceConfig(tenantId);
  const connected = (inst as any)?.status === 'connected';
  connectedCache.set(tenantId, { connected, at: Date.now() });
  return connected;
}

async function pump() {
  while (running < CONCURRENCY && syncQueue.length > 0) {
    const job = syncQueue.shift()!;
    running++;
    (async () => {
      try {
        // Com o WhatsApp desconectado a busca falharia e marcaria "sem foto" à toa: espera reconectar.
        if (!(await isInstanceConnected(job.tenantId))) return;
        const url = await DentalWhatsAppService.syncProfilePic(job.contact.id, job.tenantId, job.contact.whatsapp_number || '');
        if (url) markAvatarSynced(job.tenantId, job.contact.id);
      } catch {
        /* silencioso: tenta de novo em outra sessão */
      } finally {
        running--;
        pump();
      }
    })();
  }
}

/** Coloca na fila (sem repetir) os contatos que precisam buscar a foto. */
export function scheduleAvatarSync(tenantId: string, contacts: AvatarSyncCandidate[]) {
  if (!tenantId) return;
  const now = Date.now();
  for (const c of contacts) {
    if (sessionCount >= MAX_PER_SESSION) break;
    if (!c || queuedIds.has(c.id) || !needsAvatarSync(c, now)) continue;
    queuedIds.add(c.id);
    sessionCount++;
    syncQueue.push({ tenantId, contact: c });
  }
  pump();
}

/**
 * A foto deste contato acabou de ser buscada (automática ou pelo botão "Atualizar foto"):
 * o servidor sempre guarda no mesmo caminho, então a tela passa a usar esse caminho na hora.
 */
export function markAvatarSynced(tenantId: string, contactId: string) {
  if (!tenantId || !contactId) return;
  const path = `${tenantId}/whatsapp/avatars/${contactId}.jpg`;
  invalidateAvatarUrl(path);
  syncedPaths.set(contactId, path);
  listeners.forEach((cb) => cb(contactId));
}
