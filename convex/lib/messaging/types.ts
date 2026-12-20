// Camada de provedor de mensagens (WhatsApp, Telegram): tipos e limites comuns. Tudo aqui é puro.
// O núcleo do comportamento (convex/messaging.ts + lib/messaging/core.ts) fala só esta língua; cada
// provedor traduz o webhook para `InboundEvent` e `OutMsg` para a API dele.

export type Provider = "whatsapp" | "telegram";
/** Canal de uma mensagem do copiloto: o app ou um provedor de mensagens. */
export type Channel = "web" | Provider;

export const PROVIDERS: readonly Provider[] = ["whatsapp", "telegram"];
export const PROVIDER_LABEL: Record<Provider, string> = { whatsapp: "WhatsApp", telegram: "Telegram" };

/** O canal é um provedor de mensagens (resposta curta, botões, entrega fora do app)? */
export const isMessagingChannel = (channel: string | undefined | null): channel is Provider =>
  channel === "whatsapp" || channel === "telegram";

// ---------- Entrada normalizada ----------

export type EventKind = "text" | "button" | "image" | "video" | "audio" | "contact" | "other";

export type EventPayload = {
  text?: string;
  caption?: string;
  /** Referência da mídia no provedor (media id da Meta, file_id do Telegram). */
  mediaRef?: string;
  mimeType?: string;
  filename?: string;
  fileSize?: number;
  voice?: boolean;
  /** Duração (s) informada pelo provedor (voz/áudio/vídeo do Telegram): barra o que passa do teto antes de baixar. */
  durationSec?: number;
  /** Botão clicado: o id que nós mesmos geramos (lib/whatsapp.replyId) — dado do usuário, sempre revalidado. */
  replyId?: string;
  replyTitle?: string;
  /** Telegram: id do callback_query (para o answerCallbackQuery). */
  callbackId?: string;
  /** Contato compartilhado: telefone (só dígitos) e o dono do contato no provedor, se veio. */
  contactPhone?: string;
  contactUserId?: string;
  /** Texto que não aceita comando (botão de template do WhatsApp). */
  noCommand?: boolean;
  /** Mensagem do bot em que a pessoa respondeu ou tocou (id no provedor). */
  replyToId?: string;
  /** Telegram: fotos do mesmo álbum trazem o mesmo id. */
  mediaGroup?: string;
  /** Tipo cru do provedor (log e "reaction" ignorada). */
  rawType?: string;
};

export type InboundEvent = {
  provider: Provider;
  /** Quem escreveu: wa_id (WhatsApp) ou from.id (Telegram). É o endereço da resposta. */
  externalUserId: string;
  /** Conversa no provedor (no WhatsApp é o próprio wa_id; no Telegram, o chat privado = from.id). */
  chatId: string;
  /** Id único da mensagem no provedor (wamid, update_id): idempotência. */
  messageId: string;
  /** Hora da mensagem segundo o provedor (ms); 0 = sem hora confiável. */
  timestamp: number;
  kind: EventKind;
  payload: EventPayload;
};

// ---------- Saída normalizada ----------
// Os textos usam a marcação do WhatsApp (*negrito*, _itálico_): o Telegram converte para HTML escapado.

/** Botão de resposta (id nosso) ou, com `url`, botão de link (Telegram: abre a URL; não volta ao bot). */
export type OutButton = { id: string; title: string; url?: string };

export type OutMsg =
  | { kind: "text"; text: string; removeKeyboard?: boolean }
  | { kind: "buttons"; body: string; buttons: OutButton[] }
  | { kind: "list"; body: string; button: string; rows: Array<{ id: string; title: string; description?: string }> }
  /** T9: com `buttons`, a mídia leva o teclado (Telegram); no WhatsApp os botões saem num cartão logo depois. */
  | { kind: "image" | "video"; link: string; caption?: string; buttons?: OutButton[] }
  /** Carrossel: no WhatsApp vira uma imagem por mensagem; no Telegram, um álbum (sendMediaGroup). */
  | { kind: "images"; links: string[]; caption?: string }
  | { kind: "audio"; link: string }
  /** Telegram: teclado "Compartilhar meu número" (no WhatsApp vira texto). */
  | { kind: "contact_request"; body: string; button: string }
  // Template aprovado pela Meta: o único que sai FORA da janela de 24h do WhatsApp.
  | { kind: "template"; name: string; language: string; bodyText: string };

export type SendResult = { sent: number; skipped: number; reason?: string };

// ---------- Limites por provedor ----------

export type ProviderLimits = {
  /** Texto por mensagem (com folga sobre o limite real). */
  maxText: number;
  maxCaption: number;
  /** Botões de resposta por mensagem e caracteres do título de cada um. */
  maxButtons: number;
  maxButtonTitle: number;
  /** Opções numa lista de escolha (negócios). */
  maxChoices: number;
  /** Imagens por carrossel/álbum. */
  maxImagesPerGroup: number;
  /** Vídeo enviado por URL. */
  maxOutboundVideoBytes: number;
  /** Mídia recebida que entra na biblioteca (a análise da Nina manda inline para o Gemini, ~14 MB). */
  maxInboundMediaBytes: number;
  /** Bytes do id de botão (callback_data do Telegram é 1-64 bytes). */
  maxReplyIdBytes: number;
  /** Janela para mensagem livre depois da última mensagem do usuário (null = sem janela). */
  serviceWindowMs: number | null;
};

const MB = 1024 * 1024;

export const LIMITS: Record<Provider, ProviderLimits> = {
  whatsapp: {
    maxText: 4000,
    maxCaption: 1024,
    maxButtons: 3,
    maxButtonTitle: 20,
    maxChoices: 10,
    maxImagesPerGroup: 10,
    maxOutboundVideoBytes: 16 * MB,
    maxInboundMediaBytes: 14 * MB,
    maxReplyIdBytes: 256,
    serviceWindowMs: 24 * 60 * 60 * 1000,
  },
  telegram: {
    maxText: 4000,
    maxCaption: 1024,
    maxButtons: 8,
    maxButtonTitle: 64,
    maxChoices: 10,
    maxImagesPerGroup: 10,
    // Envio por URL: 20 MB para vídeo (50 MB só com upload multipart, que não fazemos).
    maxOutboundVideoBytes: 20 * MB,
    maxInboundMediaBytes: 14 * MB,
    maxReplyIdBytes: 64,
    serviceWindowMs: null,
  },
};

/** Dentro da janela de envio? Sem janela (Telegram): sempre; sem mensagem recebida: nunca. */
export function inServiceWindow(provider: Provider, lastInboundAt: number | null | undefined, now = Date.now()): boolean {
  const window = LIMITS[provider].serviceWindowMs;
  if (window === null) return true;
  return typeof lastInboundAt === "number" && now - lastInboundAt < window;
}

export const utf8Bytes = (s: string) => new TextEncoder().encode(s).length;
