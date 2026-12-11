/**
 * Horário REAL de uma mensagem do WhatsApp (data.messageTimestamp enviado pela Evolution).
 *
 * Por quê: o webhook gravava `df_wa_messages.created_at = agora`. Quando a Evolution entrega uma
 * mensagem com atraso (fila acumulada depois de reconexão), a mensagem aparecia com o horário
 * em que CHEGOU, não com o horário em que foi escrita — data e ordem erradas na tela.
 *
 * Regras (espelhadas em supabase/functions/dental-whatsapp-webhook/index.ts — edge functions
 * não importam src/lib; o teste tests/functional/whatsappMessageTime.test.ts garante que o
 * bloco entre os marcadores é IDÊNTICO nos dois arquivos):
 *  - mensagem em dia (atraso de até 2 min) mantém o horário de chegada: caminho saudável
 *    não muda nada, e mensagens do mesmo segundo continuam desempatando por ordem de chegada;
 *  - atraso maior que 2 min usa o horário real;
 *  - horário ausente, inválido, no futuro ou com mais de 30 dias cai para o horário de chegada.
 */

// >>> BEGIN whatsapp-message-time (manter idêntico ao webhook)
const WA_MIN_DELAY_TO_USE_REAL_TIME_MS = 2 * 60 * 1000;
const WA_MAX_MESSAGE_AGE_MS = 30 * 24 * 60 * 60 * 1000;

function parseWhatsAppTimestampMs(raw: unknown): number | null {
  let n: number | null = null;
  if (typeof raw === 'number') {
    n = raw;
  } else if (typeof raw === 'string' && /^\d{9,13}$/.test(raw.trim())) {
    n = Number(raw.trim());
  } else if (raw && typeof raw === 'object') {
    const low = (raw as { low?: unknown }).low;
    const high = (raw as { high?: unknown }).high;
    if (typeof low === 'number' && typeof high === 'number') {
      n = (high >>> 0) * 4294967296 + (low >>> 0);
    }
  }
  if (n === null || !Number.isFinite(n) || n <= 0) return null;
  // Segundos (padrão do WhatsApp) ou milissegundos.
  return n < 1e11 ? n * 1000 : n;
}

function resolveWhatsAppMessageTimeIso(raw: unknown, nowMs: number = Date.now()): string {
  const realMs = parseWhatsAppTimestampMs(raw);
  if (realMs === null) return new Date(nowMs).toISOString();
  const ageMs = nowMs - realMs;
  if (ageMs < WA_MIN_DELAY_TO_USE_REAL_TIME_MS) return new Date(nowMs).toISOString();
  if (ageMs > WA_MAX_MESSAGE_AGE_MS) return new Date(nowMs).toISOString();
  return new Date(realMs).toISOString();
}
// <<< END whatsapp-message-time

export { resolveWhatsAppMessageTimeIso, parseWhatsAppTimestampMs, WA_MIN_DELAY_TO_USE_REAL_TIME_MS, WA_MAX_MESSAGE_AGE_MS };
