// WhatsApp Cloud API (Meta, Graph v23.0): lógica pura do canal do copiloto — configuração, assinatura do
// webhook, leitura do payload, formatação das respostas e limites das mensagens interativas.
import { corta } from "./text";
import { isSuggestionKey } from "./suggestions";
// O token NUNCA é registrado nem devolvido: só sai daqui no cabeçalho Authorization da Graph API.

export const GRAPH_VERSION = "v23.0";
export const GRAPH_BASE = `https://graph.facebook.com/${GRAPH_VERSION}`;

/** Janela de atendimento da Meta: mensagem livre só até 24h depois da última mensagem do usuário. */
export const SERVICE_WINDOW_MS = 24 * 60 * 60 * 1000;
/** Anti-replay: mensagem do webhook com timestamp mais velho que isso (ou no futuro além disso) é descartada. */
export const MAX_MESSAGE_AGE_MS = 5 * 60 * 1000;
/** Rate limit simples por telefone (mensagens recebidas). */
export const RATE_LIMIT = { max: 20, windowMs: 10 * 60 * 1000 };
/** Limite de texto do WhatsApp é 4096; deixamos folga. */
export const MAX_TEXT_CHARS = 4000;
/** A análise da Nina manda o arquivo inline para o Gemini (~14 MB); o WhatsApp aceita vídeo até 16 MB. */
export const MAX_INBOUND_MEDIA_BYTES = 14 * 1024 * 1024;
export const MAX_OUTBOUND_VIDEO_BYTES = 16 * 1024 * 1024;

export type WhatsappConfig = { token: string; phoneNumberId: string; verifyToken: string; appSecret: string };

/** Configuração completa ou null (integração desligada: nada quebra, nada é enviado). */
export function whatsappConfig(): WhatsappConfig | null {
  const token = process.env.WHATSAPP_TOKEN?.trim();
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
  const verifyToken = process.env.WHATSAPP_VERIFY_TOKEN?.trim();
  const appSecret = process.env.WHATSAPP_APP_SECRET?.trim();
  if (!token || !phoneNumberId || !verifyToken || !appSecret) return null;
  return { token, phoneNumberId, verifyToken, appSecret };
}

// ---------- Webhook: handshake e assinatura ----------

/** GET de verificação: devolve o challenge só com hub.mode=subscribe e o verify token certo. */
export function verifyHandshake(params: URLSearchParams, verifyToken: string | undefined): string | null {
  if (!verifyToken) return null;
  if (params.get("hub.mode") !== "subscribe") return null;
  const token = params.get("hub.verify_token") ?? "";
  if (!timingSafeEqual(token, verifyToken)) return null;
  return params.get("hub.challenge") ?? "";
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

const toHex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

/** HMAC-SHA256 do corpo CRU com o app secret, em hex (Web Crypto: roda no runtime padrão do Convex). */
export async function signBody(body: ArrayBuffer | Uint8Array, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const data = body instanceof Uint8Array ? body : new Uint8Array(body);
  return toHex(await crypto.subtle.sign("HMAC", key, data as Uint8Array<ArrayBuffer>));
}

/** Confere o X-Hub-Signature-256 ("sha256=<hex>"). Sem segredo ou sem cabeçalho: falha fechada. */
export async function verifySignature(body: ArrayBuffer, header: string | null, secret: string | undefined): Promise<boolean> {
  if (!secret || !header) return false;
  const match = /^sha256=([0-9a-f]{64})$/i.exec(header.trim());
  if (!match) return false;
  return timingSafeEqual(match[1].toLowerCase(), await signBody(body, secret));
}

// ---------- Payload do webhook ----------

export type InboundMessage = {
  wamid: string;
  from: string;
  type: string;
  timestamp: number;
  /** O mínimo para processar: texto, legenda, id/mime da mídia ou id do botão/linha clicado. */
  payload: InboundPayload;
};

export type InboundPayload = {
  text?: string;
  caption?: string;
  mediaId?: string;
  mimeType?: string;
  filename?: string;
  voice?: boolean;
  replyId?: string;
  replyTitle?: string;
  /** Mensagem nossa em que a pessoa respondeu ou tocou. */
  replyToId?: string;
};

type Obj = Record<string, unknown>;
const obj = (x: unknown): Obj => (x && typeof x === "object" ? (x as Obj) : {});
const str = (x: unknown): string | undefined => (typeof x === "string" && x ? x : undefined);
const arr = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);

/**
 * Mensagens do campo "messages" endereçadas ao nosso número (statuses e outros campos são ignorados).
 * Nada aqui é confiável: só extrai campos com o tipo certo, cortados.
 */
export function parseWebhook(body: unknown, phoneNumberId: string): InboundMessage[] {
  const out: InboundMessage[] = [];
  if (obj(body).object !== "whatsapp_business_account") return out;
  for (const entry of arr(obj(body).entry)) {
    for (const change of arr(obj(entry).changes)) {
      if (obj(change).field !== "messages") continue;
      const value = obj(obj(change).value);
      if (str(obj(value.metadata).phone_number_id) !== phoneNumberId) continue;
      for (const raw of arr(value.messages)) {
        const m = obj(raw);
        const wamid = str(m.id);
        const from = str(m.from)?.replace(/\D/g, "");
        const type = str(m.type);
        if (!wamid || !from || !type || wamid.length > 200) continue;
        // Sem timestamp válido fica 0: o anti-replay (isFreshMessage) descarta.
        out.push({ wamid, from, type, timestamp: Number(m.timestamp) * 1000 || 0, payload: dropUndefined({ ...payloadOf(type, m), replyToId: str(obj(m.context).id)?.slice(0, 200) }) });
      }
    }
  }
  return out;
}

/**
 * Anti-replay: só vale mensagem com timestamp da Meta nos últimos 5 min (tolerância igual para relógio
 * adiantado). Um corpo assinado capturado e reenviado depois disso é ignorado.
 */
export function isFreshMessage(timestampMs: number, now = Date.now(), maxAgeMs = MAX_MESSAGE_AGE_MS): boolean {
  if (!Number.isFinite(timestampMs) || timestampMs <= 0) return false;
  return now - timestampMs <= maxAgeMs && timestampMs - now <= maxAgeMs;
}

export type DeliveryStatus = { wamid: string; status: string; error?: string };

/** Avisos de entrega da Meta (sent/delivered/read/failed) das mensagens que NÓS mandamos. */
export function parseStatuses(body: unknown, phoneNumberId: string): DeliveryStatus[] {
  const out: DeliveryStatus[] = [];
  if (obj(body).object !== "whatsapp_business_account") return out;
  for (const entry of arr(obj(body).entry)) {
    for (const change of arr(obj(entry).changes)) {
      if (obj(change).field !== "messages") continue;
      const value = obj(obj(change).value);
      if (str(obj(value.metadata).phone_number_id) !== phoneNumberId) continue;
      for (const raw of arr(value.statuses)) {
        const s = obj(raw);
        const wamid = str(s.id);
        const status = str(s.status);
        if (!wamid || !status || wamid.length > 200) continue;
        const err = obj(arr(s.errors)[0]);
        const detail = [
          str(err.code as unknown as string) ?? (typeof err.code === "number" ? String(err.code) : undefined),
          str(err.title),
          str(obj(err.error_data).details),
        ]
          .filter(Boolean)
          .join(" · ");
        out.push({ wamid, status: corta(status, 20), ...(detail ? { error: corta(detail, 300) } : {}) });
      }
    }
  }
  return out;
}

const dropUndefined = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, x]) => x !== undefined)) as T;

function payloadOf(type: string, m: Obj): InboundPayload {
  const cut = (s: string | undefined, n: number) => (s ? corta(s, n) : undefined);
  switch (type) {
    case "text":
      return { text: cut(str(obj(m.text).body), 4096) };
    case "image":
    case "video":
    case "document":
    case "audio": {
      const media = obj(m[type]);
      return {
        mediaId: cut(str(media.id), 200),
        mimeType: cut(str(media.mime_type), 100),
        caption: cut(str(media.caption), 1024),
        filename: cut(str(media.filename), 200),
        voice: type === "audio" ? media.voice === true : undefined,
      };
    }
    case "interactive": {
      const i = obj(m.interactive);
      const reply = obj(i.type === "list_reply" ? i.list_reply : i.button_reply);
      return { replyId: cut(str(reply.id), 256), replyTitle: cut(str(reply.title), 100) };
    }
    case "button": // botão de template (fora da janela): vale o texto
      return { text: cut(str(obj(m.button).text), 256) };
    default:
      return {};
  }
}

// ---------- Identidade ----------

/**
 * Formas do mesmo telefone a procurar em memberships.by_phone. No Brasil, o wa_id de muitos celulares vem
 * SEM o nono dígito (55 41 9999-0000) enquanto o cadastro tem 55 41 9 9999-0000 — e vice-versa.
 */
export function phoneVariants(phone: string): string[] {
  const digits = phone.replace(/\D/g, "");
  const out = new Set<string>([digits]);
  if (digits.startsWith("55")) {
    const ddd = digits.slice(2, 4);
    const rest = digits.slice(4);
    if (rest.length === 8 && /^[6-9]/.test(rest)) out.add(`55${ddd}9${rest}`);
    if (rest.length === 9 && rest.startsWith("9")) out.add(`55${ddd}${rest.slice(1)}`);
  }
  return [...out];
}

/** Comandos de texto do canal (sem acento, minúsculo). */
export function command(text: string | undefined): "trocar_negocio" | "ajuda" | null {
  const t = (text ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (/^(trocar|mudar|escolher) (de )?(negocio|empresa|loja)$/.test(t)) return "trocar_negocio";
  if (t === "ajuda" || t === "menu") return "ajuda";
  return null;
}

// ---------- Botões e listas (ids carregam a intenção + o id do documento) ----------

export type ReplyAction =
  | { kind: "confirmar" | "cancelar" | "confirmar_final"; messageId: string }
  // P1: as 3 opções do cartão de aprovação (quando publicar).
  | { kind: "quando_agora" | "quando_sugerido" | "quando_agendar"; messageId: string }
  | { kind: "negocio"; businessId: string }
  // Aviso da sugestão automática das cores: usar nos posts ou "não gostei" (volta ao padrão).
  | { kind: "marca_usar" | "marca_nao"; businessId: string }
  // Cuida de mais de um negócio: o que ela mandou (loteId = a primeira mensagem) é deste aqui (`seen` = a chave dele).
  | { kind: "lote"; loteId: string; seen: string }
  // `seen`: o que foi mostrado junto do botão (lib/shownKey); post mudado não é aprovado por botão velho.
  | { kind: "aprovar_post"; postId: string; seen?: string }
  // A prévia mostrou que sai também um story. Botão antigo (aprovar_post) nunca publica story.
  | { kind: "aprovar_com_story"; postId: string; seen?: string }
  // Story avulso: `seen` é a versão mostrada na prévia.
  | { kind: "aprovar_story" | "mudar_story" | "cancelar_story"; storyId: string; seen: string }
  | { kind: "editar_post" | "rejeitar_post"; postId: string }
  // QA-T6: depois de editar pela conversa: a prévia atualizada e "o que mais mudar".
  | { kind: "ver_previa" | "mudar_mais"; postId: string }
  // S1: resposta à sugestão de formato (o id é o próprio formato: vira o texto "Fazer carrossel"/"Manter Reel").
  | { kind: "formato_fazer" | "formato_manter"; format: string }
  // QA-F1: saídas do post bloqueado pela trava anti-promessa.
  | { kind: "oferta_post"; postId: string; seen?: string }
  | { kind: "reescrever_post" | "forcar_post" | "forcar_post_final"; postId: string }
  // QA-T4: botão de sugestão (o id é a chave do catálogo em lib/suggestions; o texto nunca vai no botão).
  | { kind: "sugestao"; key: string };

const PREFIX: Record<ReplyAction["kind"], string> = {
  confirmar: "ok",
  cancelar: "no",
  confirmar_final: "fin",
  quando_agora: "qag",
  quando_sugerido: "qsg",
  quando_agendar: "qad",
  negocio: "biz",
  marca_usar: "mku",
  marca_nao: "mkn",
  lote: "lt",
  aprovar_post: "pub",
  aprovar_com_story: "pubs",
  aprovar_story: "stok",
  mudar_story: "sted",
  cancelar_story: "stno",
  editar_post: "edit",
  rejeitar_post: "rej",
  formato_fazer: "fz",
  formato_manter: "mt",
  oferta_post: "pof",
  reescrever_post: "prw",
  forcar_post: "pov",
  forcar_post_final: "povf",
  sugestao: "sg",
  ver_previa: "prv",
  mudar_mais: "mais",
};
const FORMAT_IDS = ["reel", "carrossel", "foto", "post"];

export function replyId(action: ReplyAction): string {
  const id =
    "messageId" in action
      ? action.messageId
      : "businessId" in action
        ? action.businessId
        : "format" in action
          ? action.format
          : "key" in action
            ? action.key
            : "storyId" in action
              ? action.storyId
              : "loteId" in action
                ? action.loteId
                : action.postId;
  // Prefixo + id (32) + valor (até 14): 51 bytes, dentro dos 64 do callback_data do Telegram.
  return `${PREFIX[action.kind]}:${id}${"seen" in action && action.seen ? `:${action.seen}` : ""}`;
}

/** Lê o id de um botão/linha clicado. O id é dado do usuário: quem usa revalida tudo no banco. */
export function parseReplyId(raw: string | undefined): ReplyAction | null {
  const m = /^([a-z]+):([A-Za-z0-9_-]{1,64})(?::([a-z0-9]{1,14}))?$/.exec(raw ?? "");
  if (!m) return null;
  const [, prefix, id, seen] = m;
  const kind = (Object.keys(PREFIX) as ReplyAction["kind"][]).find((k) => PREFIX[k] === prefix);
  if (!kind) return null;
  if (kind === "aprovar_post" || kind === "aprovar_com_story" || kind === "oferta_post") return { kind, postId: id, ...(seen ? { seen } : {}) };
  if (kind === "aprovar_story" || kind === "mudar_story" || kind === "cancelar_story") return seen && /^\d+$/.test(seen) ? { kind, storyId: id, seen } : null;
  if (kind === "lote") return seen ? { kind, loteId: id, seen } : null;
  if (seen) return null;
  if (
    kind === "confirmar" ||
    kind === "cancelar" ||
    kind === "confirmar_final" ||
    kind === "quando_agora" ||
    kind === "quando_sugerido" ||
    kind === "quando_agendar"
  )
    return { kind, messageId: id };
  if (kind === "negocio" || kind === "marca_usar" || kind === "marca_nao") return { kind, businessId: id };
  if (kind === "formato_fazer" || kind === "formato_manter") return FORMAT_IDS.includes(id) ? { kind, format: id } : null;
  if (kind === "sugestao") return isSuggestionKey(id) ? { kind, key: id } : null;
  return { kind, postId: id };
}

// ---------- Formatação ----------

/** Markdown do copiloto → formatação do WhatsApp (*negrito*, _itálico_, listas com •). */
export function toWhatsappText(markdown: string): string {
  return markdown
    .replace(/\r\n/g, "\n")
    .replace(/^#{1,6}\s+(.+)$/gm, "*$1*")
    .replace(/\*\*(.+?)\*\*/g, "*$1*")
    .replace(/__(.+?)__/g, "*$1*")
    .replace(/^(\s*)[-*+]\s+/gm, "$1• ")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, "$1 ($2)")
    .replace(/`{1,3}([^`]+)`{1,3}/g, "$1")
    .replace(/\bno cartão abaixo\b/g, "nos botões abaixo")
    .replace(/\bno cartão\b/g, "nos botões")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Quebra textos longos em pedaços de até `max` caracteres, preferindo parágrafo, linha e espaço. */
export function splitMessage(text: string, max = MAX_TEXT_CHARS): string[] {
  const parts: string[] = [];
  let rest = text.trim();
  while (rest.length > max) {
    const window = corta(rest, max);
    let cut = window.lastIndexOf("\n\n");
    if (cut < max * 0.5) cut = window.lastIndexOf("\n");
    if (cut < max * 0.5) cut = window.lastIndexOf(" ");
    if (cut <= 0) cut = window.length;
    parts.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) parts.push(rest);
  return parts;
}

export const clip = (text: string, max: number) => (text.length <= max ? text : `${corta(text, max - 1).trimEnd()}…`);

// ---------- Payloads de envio (Graph API /{phone-number-id}/messages) ----------

export type OutboundMessage =
  | { kind: "text"; text: string }
  | { kind: "buttons"; body: string; buttons: Array<{ id: string; title: string }> }
  | { kind: "list"; body: string; button: string; rows: Array<{ id: string; title: string; description?: string }> }
  | { kind: "image" | "video"; link: string; caption?: string }
  // Template aprovado pela Meta: o único que sai FORA da janela de 24h (um parâmetro de texto no corpo).
  | { kind: "template"; name: string; language: string; bodyText: string };

/** Corpo JSON da Graph API, já dentro dos limites (corpo 1024, botão 20, até 3 botões, lista até 10 linhas). */
export function graphPayload(to: string, message: OutboundMessage): Record<string, unknown> {
  const base = { messaging_product: "whatsapp", recipient_type: "individual", to };
  switch (message.kind) {
    case "text":
      return { ...base, type: "text", text: { body: clip(message.text, 4096), preview_url: false } };
    case "image":
    case "video":
      return {
        ...base,
        type: message.kind,
        [message.kind]: { link: message.link, ...(message.caption ? { caption: clip(message.caption, 1024) } : {}) },
      };
    case "buttons":
      return {
        ...base,
        type: "interactive",
        interactive: {
          type: "button",
          body: { text: clip(message.body, 1024) },
          action: {
            buttons: message.buttons
              .slice(0, 3)
              .map((b) => ({ type: "reply", reply: { id: corta(b.id, 256), title: clip(b.title, 20) } })),
          },
        },
      };
    case "template":
      return {
        ...base,
        type: "template",
        template: {
          name: message.name,
          language: { code: message.language },
          components: [{ type: "body", parameters: [{ type: "text", text: templateParam(message.bodyText) }] }],
        },
      };
    case "list":
      return {
        ...base,
        type: "interactive",
        interactive: {
          type: "list",
          body: { text: clip(message.body, 1024) },
          action: {
            button: clip(message.button, 20),
            sections: [
              {
                title: "Negócios",
                rows: message.rows.slice(0, 10).map((r) => ({
                  id: corta(r.id, 200),
                  title: clip(r.title, 24),
                  ...(r.description ? { description: clip(r.description, 72) } : {}),
                })),
              },
            ],
          },
        },
      };
  }
}

/** Prévia curta para o registro de envios (nunca o token; texto cortado). */
export function previewOf(message: OutboundMessage): string {
  switch (message.kind) {
    case "text":
      return clip(message.text, 80);
    case "buttons":
    case "list":
      return clip(message.body, 80);
    case "template":
      return clip(`[${message.name}] ${message.bodyText}`, 80);
    default:
      return clip(message.caption ?? message.kind, 80);
  }
}

/** Parâmetro de template: a Meta recusa quebra de linha, tab e mais de 4 espaços seguidos (e corta em 1024). */
export function templateParam(text: string): string {
  return clip(
    text
      .replace(/[\r\n\t]+/g, " · ")
      .replace(/ {4,}/g, "   ")
      .replace(/(?: · ){2,}/g, " · ")
      .trim(),
    1000,
  );
}

/** URL de download da mídia só de host da Meta (o token vai junto no cabeçalho). */
export function isMetaMediaUrl(raw: string | undefined): boolean {
  try {
    const url = new URL(raw ?? "");
    return url.protocol === "https:" && /(^|\.)(fbsbx\.com|facebook\.com|fbcdn\.net|whatsapp\.net)$/.test(url.hostname);
  } catch {
    return false;
  }
}
