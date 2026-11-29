// Telegram Bot API: lógica pura do adaptador — configuração, segredo do webhook, leitura do update,
// formatação (HTML escapado), payloads de envio, códigos de vínculo e validação do contato.
// O token NUNCA sai daqui a não ser na URL da Bot API (e nunca vai para log ou mensagem de erro).
import { sha256 } from "@oslojs/crypto/sha2";
import { clip, toWhatsappText } from "../whatsapp";
import { LIMITS, utf8Bytes, type InboundEvent, type OutMsg } from "./types";

export const TELEGRAM_API = "https://api.telegram.org";
export const LINK_CODE_TTL_MS = 15 * 60 * 1000;
/** /start com código errado: até 5 tentativas por usuário em 10 min. */
export const LINK_ATTEMPTS = { max: 5, windowMs: 10 * 60 * 1000 };

export type TelegramConfig = { token: string; secret: string; username: string | null };

/** Segredo do setWebhook: 1-256 caracteres de A-Z, a-z, 0-9, _ e - (regra da Bot API). */
export const isValidWebhookSecret = (s: string | undefined) => typeof s === "string" && /^[A-Za-z0-9_-]{1,256}$/.test(s);
/** @ do bot: 5-32 caracteres (letras, números, _), sem o @. */
export function botUsername(raw: string | undefined): string | null {
  const name = (raw ?? "").trim().replace(/^@/, "");
  return /^[A-Za-z0-9_]{5,32}$/.test(name) ? name : null;
}

/** Configuração completa ou null (integração desligada: webhook 404, nada é enviado). */
export function telegramConfig(): TelegramConfig | null {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
  if (!token || !/^\d+:[A-Za-z0-9_-]+$/.test(token) || !isValidWebhookSecret(secret)) return null;
  return { token, secret: secret!, username: botUsername(process.env.TELEGRAM_BOT_USERNAME) };
}

/** Comparação em tempo constante (não para no primeiro byte diferente; o tamanho também entra no diff). */
export function constantTimeEqual(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  const n = Math.max(x.length, y.length);
  let diff = x.length ^ y.length;
  for (let i = 0; i < n; i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

/** Header X-Telegram-Bot-Api-Secret-Token contra o segredo configurado. Sem segredo ou header: falha fechada. */
export function verifySecretToken(header: string | null, secret: string | undefined): boolean {
  if (!secret || !header) return false;
  return constantTimeEqual(header, secret);
}

// ---------- Update → evento normalizado ----------

type Obj = Record<string, unknown>;
const obj = (x: unknown): Obj => (x && typeof x === "object" && !Array.isArray(x) ? (x as Obj) : {});
const str = (x: unknown): string | undefined => (typeof x === "string" && x ? x : undefined);
const int = (x: unknown): number | undefined => (typeof x === "number" && Number.isSafeInteger(x) ? x : undefined);
const cut = (s: string | undefined, n: number) => (s ? s.slice(0, n) : undefined);
const dropUndefined = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, x]) => x !== undefined)) as T;

/**
 * Lê um update do webhook. Só chat PRIVADO com uma pessoa (nada de grupo/canal/bot: um membro que põe o
 * bot num grupo não vaza o negócio para o grupo). Edições e outros tipos são ignorados (null).
 * Botão (callback_query) não tem hora própria: `timestamp` = 0 e o anti-replay não vale para ele
 * (o update_id cobre a repetição e cada clique é revalidado no banco).
 */
export function parseUpdate(body: unknown): InboundEvent | null {
  const update = obj(body);
  const updateId = int(update.update_id);
  if (updateId === undefined || updateId < 0) return null;
  const messageId = String(updateId);

  const cb = obj(update.callback_query);
  if (Object.keys(cb).length) {
    const from = obj(cb.from);
    const fromId = int(from.id);
    const chat = obj(obj(cb.message).chat);
    if (fromId === undefined || from.is_bot === true || chat.type !== "private" || int(chat.id) !== fromId) return null;
    const data = str(cb.data);
    const callbackId = cut(str(cb.id), 100);
    if (!callbackId) return null;
    return {
      provider: "telegram",
      externalUserId: String(fromId),
      chatId: String(fromId),
      messageId,
      timestamp: 0,
      kind: "button",
      payload: dropUndefined({ replyId: data && utf8Bytes(data) <= 64 ? data : undefined, callbackId }),
    };
  }

  const m = obj(update.message);
  if (!Object.keys(m).length) return null;
  const from = obj(m.from);
  const fromId = int(from.id);
  const chat = obj(m.chat);
  if (fromId === undefined || from.is_bot === true || chat.type !== "private" || int(chat.id) !== fromId) return null;
  const base = {
    provider: "telegram" as const,
    externalUserId: String(fromId),
    chatId: String(fromId),
    messageId,
    timestamp: (int(m.date) ?? 0) * 1000,
  };
  const caption = cut(str(m.caption), 1024);
  if (str(m.text)) return { ...base, kind: "text", payload: { text: cut(str(m.text), 4096) } };
  if (Object.keys(obj(m.contact)).length) {
    const c = obj(m.contact);
    const userId = int(c.user_id);
    return {
      ...base,
      kind: "contact",
      payload: dropUndefined({
        contactPhone: cut(str(c.phone_number)?.replace(/\D/g, ""), 20),
        contactUserId: userId === undefined ? undefined : String(userId),
      }),
    };
  }
  const file = (f: Obj, mime: string | undefined, extra: Partial<InboundEvent["payload"]> = {}) =>
    dropUndefined({
      mediaRef: cut(str(f.file_id), 200),
      mimeType: cut(mime, 100),
      fileSize: int(f.file_size),
      filename: cut(str(f.file_name), 200),
      caption,
      ...extra,
    });
  if (Object.keys(obj(m.voice)).length) {
    const f = obj(m.voice);
    return { ...base, kind: "audio", payload: file(f, str(f.mime_type) ?? "audio/ogg", { voice: true }) };
  }
  if (Object.keys(obj(m.audio)).length) {
    const f = obj(m.audio);
    return { ...base, kind: "audio", payload: file(f, str(f.mime_type) ?? "audio/mpeg", { voice: false }) };
  }
  if (Array.isArray(m.photo) && m.photo.length) {
    return { ...base, kind: "image", payload: file(pickPhoto(m.photo, LIMITS.telegram.maxInboundMediaBytes), "image/jpeg") };
  }
  if (Object.keys(obj(m.video)).length) {
    const f = obj(m.video);
    return { ...base, kind: "video", payload: file(f, str(f.mime_type) ?? "video/mp4") };
  }
  if (Object.keys(obj(m.document)).length) {
    const f = obj(m.document);
    const mime = (str(f.mime_type) ?? "").toLowerCase();
    const kind = mime.startsWith("image/") ? "image" : mime.startsWith("video/") ? "video" : "other";
    return { ...base, kind, payload: { ...file(f, mime || undefined), rawType: "document" } };
  }
  return { ...base, kind: "other", payload: { rawType: Object.keys(m).find((k) => !["message_id", "from", "chat", "date"].includes(k)) } };
}

/** Foto: o Telegram manda vários tamanhos; fica o maior que cabe no teto (ou o menor, se nenhum couber). */
export function pickPhoto(sizes: unknown[], maxBytes: number): Obj {
  const all = sizes.map(obj).filter((s) => str(s.file_id));
  const fitting = all.filter((s) => (int(s.file_size) ?? 0) <= maxBytes);
  const area = (s: Obj) => (int(s.width) ?? 0) * (int(s.height) ?? 0);
  const pool = fitting.length ? fitting : all.slice(0, 1);
  return pool.sort((a, b) => area(b) - area(a))[0] ?? {};
}

/** Comandos do bot: /start [código], /sair, /ajuda (aceita /cmd@NomeDoBot). */
export function telegramCommand(text: string | undefined): { cmd: "start" | "sair" | "ajuda"; arg: string } | null {
  const m = /^\/([a-z]+)(?:@[A-Za-z0-9_]+)?(?:\s+(\S+))?\s*$/i.exec((text ?? "").trim());
  if (!m) return null;
  const name = m[1].toLowerCase();
  const cmd = name === "start" ? "start" : name === "sair" || name === "stop" ? "sair" : name === "ajuda" || name === "help" ? "ajuda" : null;
  return cmd ? { cmd, arg: m[2] ?? "" } : null;
}

// ---------- Identidade: código de vínculo e contato ----------

const base64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** Código de uso único: 192 bits aleatórios em base64url (32 caracteres, cabe no parâmetro do /start). */
export function newLinkCode(): string {
  return base64url(crypto.getRandomValues(new Uint8Array(24)));
}

export const isLinkCodeShape = (code: string | undefined): code is string => typeof code === "string" && /^[A-Za-z0-9_-]{32}$/.test(code);

/**
 * O banco guarda só o SHA-256 do código (quem lê o banco não consegue vincular). SHA-256 síncrono
 * (@oslojs, o mesmo do Convex Auth): roda dentro de mutation, sem depender do crypto.subtle.
 */
export function hashLinkCode(code: string): string {
  return [...sha256(new TextEncoder().encode(code))].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Código ainda vale? Não usado e não vencido (15 min). */
export function linkCodeUsable(row: { usedAt?: number; expiresAt: number } | null | undefined, now = Date.now()): boolean {
  return Boolean(row && row.usedAt === undefined && row.expiresAt > now);
}

export function deepLink(username: string, code: string): string {
  return `https://t.me/${username}?start=${code}`;
}

/**
 * Contato compartilhado vale só se for o PRÓPRIO número de quem escreveu (contact.user_id === from.id):
 * um contato qualquer da agenda não vincula. Devolve o telefone em dígitos, ou null.
 */
export function ownContactPhone(event: Pick<InboundEvent, "kind" | "externalUserId" | "payload">): string | null {
  if (event.kind !== "contact") return null;
  const { contactPhone, contactUserId } = event.payload;
  if (!contactUserId || contactUserId !== event.externalUserId) return null;
  return contactPhone && /^\d{10,15}$/.test(contactPhone) ? contactPhone : null;
}

// ---------- Formatação: marcação do WhatsApp → HTML do Telegram (escapado) ----------

export const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * Converte o texto (já na marcação do WhatsApp: *negrito*, _itálico_, ~riscado~) para o HTML do Telegram.
 * Escapa TUDO primeiro: nada que veio do modelo ou do usuário vira tag; só as nossas <b>, <i> e <s>,
 * sempre em par e dentro de uma linha (o conteúdo não atravessa outra tag).
 */
export function waToTelegramHtml(text: string): string {
  return escapeHtml(text)
    .replace(/(^|[^\w*])\*([^*\n<>]+?)\*(?=[^\w*]|$)/g, "$1<b>$2</b>")
    .replace(/(^|[^\w_])_([^_\n<>]+?)_(?=[^\w_]|$)/g, "$1<i>$2</i>")
    .replace(/(^|[^\w~])~([^~\n<>]+?)~(?=[^\w~]|$)/g, "$1<s>$2</s>");
}

/** Markdown do copiloto → HTML do Telegram (o mesmo caminho do WhatsApp, depois o escape). */
export const toTelegramHtml = (markdown: string) => waToTelegramHtml(toWhatsappText(markdown));

/** Sem formatação: para o reenvio quando o Telegram recusa o HTML (400 "can't parse entities"). */
export const stripMarkup = (text: string) => text.replace(/(^|[^\w])[*_~]([^*_~\n]+)[*_~](?=[^\w]|$)/g, "$1$2");

// ---------- Payloads da Bot API ----------

export type TelegramRequest = { method: string; body: Record<string, unknown> };

/** Botões viram inline_keyboard (um por linha). callback_data acima de 64 bytes não é enviado (seria recusado). */
export function inlineKeyboard(buttons: Array<{ id: string; title: string }>, max = LIMITS.telegram.maxButtons) {
  const rows = buttons
    .filter((b) => b.id && utf8Bytes(b.id) <= LIMITS.telegram.maxReplyIdBytes)
    .slice(0, max)
    .map((b) => [{ text: clip(b.title, LIMITS.telegram.maxButtonTitle), callback_data: b.id }]);
  return { inline_keyboard: rows };
}

const html = (text: string, max: number) => ({ text: waToTelegramHtml(clip(text, max)), parse_mode: "HTML" });
const caption = (text: string | undefined) =>
  text ? { caption: waToTelegramHtml(clip(text, LIMITS.telegram.maxCaption)), parse_mode: "HTML" } : {};

/** Uma mensagem normalizada → chamadas da Bot API, na ordem. */
export function telegramRequests(chatId: string, message: OutMsg): TelegramRequest[] {
  const chat_id = chatId;
  const L = LIMITS.telegram;
  switch (message.kind) {
    case "text":
      return [
        {
          method: "sendMessage",
          body: {
            chat_id,
            ...html(message.text, 4096),
            link_preview_options: { is_disabled: true },
            ...(message.removeKeyboard ? { reply_markup: { remove_keyboard: true } } : {}),
          },
        },
      ];
    case "buttons":
      return [{ method: "sendMessage", body: { chat_id, ...html(message.body, 4096), reply_markup: inlineKeyboard(message.buttons) } }];
    case "list":
      return [
        {
          method: "sendMessage",
          body: { chat_id, ...html(message.body, 4096), reply_markup: inlineKeyboard(message.rows, L.maxChoices) },
        },
      ];
    case "image":
      return [{ method: "sendPhoto", body: { chat_id, photo: message.link, ...caption(message.caption) } }];
    case "video":
      return [{ method: "sendVideo", body: { chat_id, video: message.link, supports_streaming: true, ...caption(message.caption) } }];
    case "audio":
      return [{ method: "sendAudio", body: { chat_id, audio: message.link } }];
    case "images": {
      const links = message.links.slice(0, L.maxImagesPerGroup);
      if (!links.length) return message.caption ? telegramRequests(chatId, { kind: "text", text: message.caption }) : [];
      if (links.length === 1) return telegramRequests(chatId, { kind: "image", link: links[0], caption: message.caption });
      return [
        {
          method: "sendMediaGroup",
          body: { chat_id, media: links.map((media, i) => ({ type: "photo", media, ...(i === 0 ? caption(message.caption) : {}) })) },
        },
      ];
    }
    case "contact_request":
      return [
        {
          method: "sendMessage",
          body: {
            chat_id,
            ...html(message.body, 4096),
            reply_markup: {
              keyboard: [[{ text: clip(message.button, 64), request_contact: true }]],
              one_time_keyboard: true,
              resize_keyboard: true,
            },
          },
        },
      ];
    case "template": // sem janela de 24h no Telegram: vai como texto
      return telegramRequests(chatId, { kind: "text", text: message.bodyText });
  }
}

/** Prévia curta para o registro de envios (nunca o token; texto cortado). */
export function telegramPreview(message: OutMsg): string {
  switch (message.kind) {
    case "text":
      return clip(message.text, 80);
    case "buttons":
    case "list":
    case "contact_request":
      return clip(message.body, 80);
    case "template":
      return clip(message.bodyText, 80);
    case "images":
      return clip(message.caption ?? `${message.links.length} imagens`, 80);
    case "audio":
      return "audio";
    default:
      return clip(message.caption ?? message.kind, 80);
  }
}

/** Caminho de download do getFile: relativo, sem "..", sem esquema (o host é sempre api.telegram.org). */
export const isSafeFilePath = (path: string | undefined): path is string =>
  typeof path === "string" && /^[A-Za-z0-9_\-./]{1,300}$/.test(path) && !path.includes("..") && !path.startsWith("/");
