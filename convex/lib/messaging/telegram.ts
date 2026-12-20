// Telegram Bot API: lógica pura do adaptador — configuração, segredo do webhook, leitura do update,
// formatação (HTML escapado), payloads de envio, códigos de vínculo e validação do contato.
// O token NUNCA sai daqui a não ser na URL da Bot API (e nunca vai para log ou mensagem de erro).
import { corta } from "../text";
import { sha256 } from "@oslojs/crypto/sha2";
import { clip, splitMessage, toWhatsappText } from "../whatsapp";
import { LIMITS, utf8Bytes, type InboundEvent, type OutButton, type OutMsg } from "./types";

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
const cut = (s: string | undefined, n: number) => (s ? corta(s, n) : undefined);
const dropUndefined = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, x]) => x !== undefined)) as T;

/**
 * Lê um update do webhook. Só chat PRIVADO com uma pessoa (nada de grupo/canal/bot: um membro que põe o
 * bot num grupo não vaza o negócio para o grupo). Edições e outros tipos são ignorados (null).
 * Botão (callback_query) não tem hora própria: `timestamp` = 0 e o anti-replay não vale para ele
 * (o update_id cobre a repetição e cada clique é revalidado no banco).
 */
const idOf = (x: unknown) => (int(x) === undefined ? undefined : String(int(x)));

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
      payload: dropUndefined({ replyId: data && utf8Bytes(data) <= 64 ? data : undefined, callbackId, replyToId: idOf(obj(cb.message).message_id) }),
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
  const replyToId = idOf(obj(m.reply_to_message).message_id);
  if (str(m.text)) return { ...base, kind: "text", payload: dropUndefined({ text: cut(str(m.text), 4096), replyToId }) };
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
      durationSec: int(f.duration),
      caption,
      replyToId,
      mediaGroup: cut(str(m.media_group_id), 64),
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
  // GIF: o Telegram manda `animation` E `document` (video/mp4). GIF da busca não é mídia do negócio.
  if (Object.keys(obj(m.animation)).length) return { ...base, kind: "other", payload: { rawType: "animation" } };
  if (Object.keys(obj(m.document)).length) {
    const f = obj(m.document);
    const mime = (str(f.mime_type) ?? "").toLowerCase();
    const kind = mime.startsWith("image/") ? "image" : mime.startsWith("video/") ? "video" : "other";
    return { ...base, kind, payload: { ...file(f, mime || undefined), rawType: "document" } };
  }
  const rawType = Object.keys(m).find((k) => !IGNORED_FIELDS.has(k));
  // Mensagem de serviço (fixada, timer, permissão do web app...): silêncio, não é o usuário falando.
  return { ...base, kind: "other", payload: { rawType: rawType && SERVICE_FIELDS.has(rawType) ? "service" : rawType } };
}

/** Campos de toda mensagem (ou de contexto: resposta, encaminhada, entidades) que não dizem o tipo. */
const IGNORED_FIELDS = new Set([
  "message_id", "message_thread_id", "from", "sender_chat", "chat", "date", "edit_date", "forward_origin", "is_automatic_forward",
  "reply_to_message", "external_reply", "quote", "via_bot", "has_protected_content", "author_signature", "entities",
  "caption_entities", "link_preview_options", "reply_markup", "show_caption_above_media", "has_media_spoiler", "effect_id",
  "business_connection_id", "sender_business_bot", "sender_boost_count", "is_from_offline",
]);
const SERVICE_FIELDS = new Set([
  "new_chat_members", "left_chat_member", "new_chat_title", "new_chat_photo", "delete_chat_photo", "group_chat_created",
  "supergroup_chat_created", "channel_chat_created", "message_auto_delete_timer_changed", "migrate_to_chat_id",
  "migrate_from_chat_id", "pinned_message", "write_access_allowed", "users_shared", "chat_shared", "connected_website",
  "proximity_alert_triggered", "boost_added", "chat_background_set", "forum_topic_created", "forum_topic_edited",
  "forum_topic_closed", "forum_topic_reopened", "video_chat_scheduled", "video_chat_started", "video_chat_ended",
  "video_chat_participants_invited", "web_app_data", "gift", "unique_gift", "paid_message_price_changed",
]);

/**
 * my_chat_member: o status do PRÓPRIO bot mudou num chat. No privado só chega quando a pessoa bloqueia
 * (kicked) ou desbloqueia (member); em grupo/canal, quando alguém põe ou tira o bot de lá.
 */
export type ChatMemberEvent =
  | { kind: "blocked" | "unblocked"; updateId: string; tgUserId: string }
  | { kind: "group_added"; updateId: string; chatId: string; byUserId: string | null };

export function parseChatMember(body: unknown): ChatMemberEvent | null {
  const update = obj(body);
  const updateId = int(update.update_id);
  const cm = obj(update.my_chat_member);
  if (updateId === undefined || updateId < 0 || !Object.keys(cm).length) return null;
  const chat = obj(cm.chat);
  const chatId = int(chat.id);
  const fromId = int(obj(cm.from).id);
  const status = str(obj(cm.new_chat_member).status);
  if (chatId === undefined || !status) return null;
  if (chat.type === "private") {
    if (fromId !== chatId) return null;
    if (status === "kicked") return { kind: "blocked", updateId: String(updateId), tgUserId: String(chatId) };
    if (status === "member") return { kind: "unblocked", updateId: String(updateId), tgUserId: String(chatId) };
    return null;
  }
  if ((chat.type === "group" || chat.type === "supergroup" || chat.type === "channel") && (status === "member" || status === "administrator"))
    return { kind: "group_added", updateId: String(updateId), chatId: String(chatId), byUserId: fromId === undefined ? null : String(fromId) };
  return null;
}

/** Aviso único ao ser posto num grupo: o bot sai logo depois (nada do negócio aparece para o grupo). */
export const GROUP_NOTICE =
  "Oi! Eu sou o Ravi, o assistente do seu negócio. Eu só converso no privado, porque falo dos dados do seu negócio. Vou sair do grupo: me chame direto em uma conversa comigo.";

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

/** Texto com cara de comando (/algo) que não é um dos nossos: responde curto, sem gastar o copiloto. */
export const isSlashCommand = (text: string | undefined) => /^\/[A-Za-z][A-Za-z0-9_]{0,31}(?:@[A-Za-z0-9_]+)?(?:\s|$)/.test((text ?? "").trim());

/** Menu de comandos do bot (setMyCommands): nome 1-32 em minúsculas/dígitos/_, descrição 1-256. */
export const BOT_COMMANDS = [
  { command: "start", description: "Começar ou conectar com o código do app" },
  { command: "ajuda", description: "O que eu sei fazer por aqui" },
  { command: "sair", description: "Desconectar este Telegram" },
] as const;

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
 * Troca cada URL por um marcador (para a marcação não mexer nela). Pontuação e marcação coladas no fim
 * (`*`, `_`, `~`, `.`, `,`, `)` sem `(` na URL...) ficam FORA: `*veja https://x.com*` continua negrito.
 */
function maskUrls(text: string, urls: string[]): string {
  return text.replace(/https?:\/\/[^\s<>]+/g, (raw) => {
    let url = raw;
    let tail = "";
    for (;;) {
      const last = url.at(-1) ?? "";
      if (/[*_~.,;:!?]/.test(last) || (last === ")" && !url.includes("("))) {
        tail = last + tail;
        url = url.slice(0, -1);
      } else break;
    }
    return `\u0000${urls.push(url) - 1}\u0000${tail}`;
  });
}

/**
 * Converte o texto (já na marcação do WhatsApp: *negrito*, _itálico_, ~riscado~) para o HTML do Telegram.
 * Escapa TUDO primeiro: nada que veio do modelo ou do usuário vira tag; só as nossas <b>, <i> e <s>,
 * sempre em par e dentro de uma linha (o conteúdo não atravessa outra tag).
 */
export function waToTelegramHtml(text: string): string {
  // Links ficam intactos: um `_x_` ou `*` dentro da URL não pode virar tag (o link quebraria).
  const urls: string[] = [];
  const masked = maskUrls(escapeHtml(text), urls);
  return masked
    .replace(/(^|[^\w*])\*([^*\n<>]+?)\*(?=[^\w*]|$)/g, "$1<b>$2</b>")
    .replace(/(^|[^\w_])_([^_\n<>]+?)_(?=[^\w_]|$)/g, "$1<i>$2</i>")
    .replace(/(^|[^\w~])~([^~\n<>]+?)~(?=[^\w~]|$)/g, "$1<s>$2</s>")
    .replace(/\u0000(\d+)\u0000/g, (_, i: string) => urls[Number(i)]);
}

/** Markdown do copiloto → HTML do Telegram (o mesmo caminho do WhatsApp, depois o escape). */
export const toTelegramHtml = (markdown: string) => waToTelegramHtml(toWhatsappText(markdown));

/** Sem formatação: para o reenvio quando o Telegram recusa o HTML (400 "can't parse entities"). */
export function stripMarkup(text: string): string {
  const urls: string[] = [];
  return maskUrls(text, urls)
    .replace(/(^|[^\w])[*_~]([^*_~\n]+)[*_~](?=[^\w]|$)/g, "$1$2")
    .replace(/\u0000(\d+)\u0000/g, (_, i: string) => urls[Number(i)]);
}

// ---------- Payloads da Bot API ----------

export type TelegramRequest = { method: string; body: Record<string, unknown> };

/** Botões viram inline_keyboard (um por linha). callback_data acima de 64 bytes não é enviado (seria recusado). */
export function inlineKeyboard(buttons: Array<{ id: string; title: string; url?: string }>, max = LIMITS.telegram.maxButtons) {
  const rows: Array<Array<{ text: string; callback_data?: string; url?: string }>> = buttons
    .filter((b) => !b.url && b.id && utf8Bytes(b.id) <= LIMITS.telegram.maxReplyIdBytes)
    .slice(0, max)
    .map((b) => [{ text: clip(b.title, LIMITS.telegram.maxButtonTitle), callback_data: b.id }]);
  // T9: botões de link (⬇️ Baixar) no fim, até 5 por linha (só https).
  const links = buttons.filter((b) => b.url && /^https:\/\//.test(b.url)).slice(0, 10);
  for (let i = 0; i < links.length; i += 5)
    rows.push(links.slice(i, i + 5).map((b) => ({ text: clip(b.title, LIMITS.telegram.maxButtonTitle), url: b.url! })));
  return { inline_keyboard: rows };
}

/** Texto da Bot API: 1-4096 caracteres DEPOIS do parse (o escape não conta). Acima disso, divide. */
const MAX_TEXT = 4096;
const html = (text: string) => ({ text: waToTelegramHtml(text), parse_mode: "HTML" });

/** Texto longo em várias sendMessage; o teclado (se houver) vai só na última. */
function textChunks(chat_id: string, text: string, extra: Record<string, unknown> = {}, last: Record<string, unknown> = {}): TelegramRequest[] {
  const parts = splitMessage(text, MAX_TEXT);
  if (!parts.length) parts.push(text.trim() || "…");
  return parts.map((part, i) => ({
    method: "sendMessage",
    body: { chat_id, ...html(part), ...extra, ...(i === parts.length - 1 ? last : {}) },
  }));
}

/**
 * Legenda de mídia: 0-1024 caracteres depois do parse. Cabe: vai na mídia. Não cabe: a mídia sai sem
 * legenda e o texto inteiro vem logo depois em mensagem(ns) própria(s) (nada é cortado).
 */
function withCaption(
  chat_id: string,
  text: string | undefined,
  media: (cap: Record<string, unknown>) => TelegramRequest,
  keyboard: Record<string, unknown> = {},
): TelegramRequest[] {
  const t = text?.trim();
  if (!t) return [media(keyboard)];
  if (t.length <= LIMITS.telegram.maxCaption) return [media({ caption: waToTelegramHtml(t), parse_mode: "HTML", ...keyboard })];
  // Não coube: o teclado (se houver) vai na última parte do texto.
  return [media({}), ...textChunks(chat_id, t, { link_preview_options: { is_disabled: true } }, keyboard)];
}

/** T9: teclado de uma mídia com botões (sem botões: nada). */
const mediaKeyboard = (buttons: OutButton[] | undefined) =>
  buttons && buttons.length ? { reply_markup: inlineKeyboard(buttons) } : {};

/** Uma mensagem normalizada → chamadas da Bot API, na ordem. */
export function telegramRequests(chatId: string, message: OutMsg): TelegramRequest[] {
  const chat_id = chatId;
  const L = LIMITS.telegram;
  switch (message.kind) {
    case "text":
      return textChunks(
        chat_id,
        message.text,
        { link_preview_options: { is_disabled: true } },
        message.removeKeyboard ? { reply_markup: { remove_keyboard: true } } : {},
      );
    case "buttons":
      return textChunks(chat_id, message.body, {}, { reply_markup: inlineKeyboard(message.buttons) });
    case "list":
      return textChunks(chat_id, message.body, {}, { reply_markup: inlineKeyboard(message.rows, L.maxChoices) });
    case "image":
      return withCaption(
        chat_id,
        message.caption,
        (cap) => ({ method: "sendPhoto", body: { chat_id, photo: message.link, ...cap } }),
        mediaKeyboard(message.buttons),
      );
    case "video":
      return withCaption(
        chat_id,
        message.caption,
        (cap) => ({ method: "sendVideo", body: { chat_id, video: message.link, supports_streaming: true, ...cap } }),
        mediaKeyboard(message.buttons),
      );
    case "audio":
      return [{ method: "sendAudio", body: { chat_id, audio: message.link } }];
    case "images": {
      // Álbum: 2-10 itens (acima de 10, ficam os 10 primeiros; 1 vira foto; nenhum, só o texto).
      const links = message.links.slice(0, L.maxImagesPerGroup);
      if (!links.length) return message.caption ? telegramRequests(chatId, { kind: "text", text: message.caption }) : [];
      if (links.length === 1) return telegramRequests(chatId, { kind: "image", link: links[0], caption: message.caption });
      return withCaption(chat_id, message.caption, (cap) => ({
        method: "sendMediaGroup",
        body: { chat_id, media: links.map((media, i) => ({ type: "photo", media, ...(i === 0 ? cap : {}) })) },
      }));
    }
    case "contact_request":
      return textChunks(
        chat_id,
        message.body,
        {},
        {
          reply_markup: {
            keyboard: [[{ text: clip(message.button, 64), request_contact: true }]],
            one_time_keyboard: true,
            resize_keyboard: true,
          },
        },
      );
    case "template": // sem janela de 24h no Telegram: vai como texto
      return telegramRequests(chatId, { kind: "text", text: message.bodyText });
  }
}

/** Mídia recusada pelo Telegram (URL inacessível, foto > 5 MB, vídeo > 20 MB): vira texto com o link. */
export function mediaFallback(req: TelegramRequest): TelegramRequest | null {
  const b = req.body;
  const links =
    req.method === "sendVideo"
      ? [b.video]
      : req.method === "sendPhoto"
        ? [b.photo]
        : req.method === "sendMediaGroup" && Array.isArray(b.media)
          ? (b.media as Array<Record<string, unknown>>).map((m) => m.media)
          : null;
  if (!links) return null;
  const caption = req.method === "sendMediaGroup" ? (b.media as Array<Record<string, unknown>>)[0]?.caption : b.caption;
  const label = req.method === "sendVideo" ? "🎬 Vídeo" : req.method === "sendPhoto" ? "🖼️ Imagem" : "🖼️ Imagens";
  const text = [typeof caption === "string" ? caption : "", `${label}: ${links.filter((l): l is string => typeof l === "string").map(escapeHtml).join("\n")}`]
    .filter(Boolean)
    .join("\n\n");
  // T9: os botões da mídia seguem no texto de reserva (senão o "Aprovar" some junto com a mídia).
  return { method: "sendMessage", body: { chat_id: b.chat_id, text, parse_mode: "HTML", ...(b.reply_markup ? { reply_markup: b.reply_markup } : {}) } };
}

/**
 * Espera do 429 (parameters.retry_after, em segundos). Só re-tenta uma vez e só se a espera for curta
 * (a action não fica presa); acima disso, o envio fica como erro no registro.
 */
export function retryDelayMs(code: number, retryAfterSec: number | undefined, maxWaitMs = 5000): number | null {
  if (code !== 429) return null;
  const ms = Math.max(0, Math.ceil((retryAfterSec ?? 1) * 1000));
  return ms <= maxWaitMs ? ms : null;
}

/** 400 que não é falha de verdade: editar com o mesmo conteúdo ou responder clique velho (sem efeito). */
export const isHarmless400 = (code: number, description: string) =>
  code === 400 && /message is not modified|query is too old|query ID is invalid/i.test(description);

/** O bot foi bloqueado (ou a conta sumiu): 403 do sendMessage. Para de mandar para essa conta. */
export const isBlocked403 = (code: number, description: string) =>
  code === 403 && /blocked by the user|user is deactivated|bot can't initiate/i.test(description);

/** getFile acima de 20 MB: o Telegram recusa ("file is too big") — é mídia grande, não erro nosso. */
export const isFileTooBig = (code: number, description: string) => code === 400 && /file is too big/i.test(description);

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
