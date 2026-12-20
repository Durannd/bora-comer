// Adaptador Telegram (rede): Bot API — envio (sendMessage com inline_keyboard, sendPhoto, sendMediaGroup,
// sendVideo por URL), answerCallbackQuery, sendChatAction "typing", getFile + download, e o passo de
// identidade (/start com código, contato compartilhado, /sair). O token só aparece na URL da Bot API:
// toda mensagem de erro passa por `scrub` antes de ir para log ou banco.
import { ConvexError } from "convex/values";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { ActionCtx } from "../_generated/server";
import { HELP_MESSAGE, SIMPLE_HELP_MESSAGE, withConnectLink, UNKNOWN_MESSAGE } from "../lib/messaging/core";
import {
  hashLinkCode,
  inlineKeyboard,
  isBlocked403,
  isFileTooBig,
  isHarmless400,
  isLinkCodeShape,
  isSafeFilePath,
  isSlashCommand,
  mediaFallback,
  retryDelayMs,
  ownContactPhone,
  stripMarkup,
  TELEGRAM_API,
  telegramCommand,
  telegramConfig,
  telegramPreview,
  telegramRequests,
  type TelegramConfig,
} from "../lib/messaging/telegram";
import { LIMITS, type InboundEvent, type OutMsg, type SendResult } from "../lib/messaging/types";
import { clip } from "../lib/whatsapp";
import { telegramBuyerStartSlug } from "../salesAgent";
import type { MessagingProvider } from "./provider";

const CONTACT_BUTTON = "📱 Compartilhar meu número";
export const UNKNOWN_COMMAND_MESSAGE = "Não conheço esse comando. Pode escrever normalmente, do seu jeito, que eu entendo.";
export const OTHER_CONTACT_MESSAGE =
  "Recebi um contato, mas por aqui eu só uso o *seu* número, para conectar a conta. Pode me perguntar o que quiser em texto ou áudio.";

/** Remove o token de qualquer texto (mensagem de erro de rede pode citar a URL). */
const scrub = (text: string, cfg: TelegramConfig | null) => (cfg ? text.split(cfg.token).join("<token>") : text);

type ApiResult<T> = { ok: boolean; result?: T; description?: string; error_code?: number; parameters?: { retry_after?: number } };

/**
 * Chamada à Bot API. Erro: "Telegram <código>: <descrição>" (nunca o token). 429 com espera curta
 * (parameters.retry_after) re-tenta UMA vez; 400 inofensivo ("message is not modified", clique velho)
 * conta como feito.
 */
export async function telegramApi<T = unknown>(
  cfg: TelegramConfig,
  method: string,
  body: Record<string, unknown>,
  retried = false,
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${TELEGRAM_API}/bot${cfg.token}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20000),
    });
  } catch (error) {
    throw new Error(scrub(`Telegram ${method}: ${(error as Error).message}`, cfg));
  }
  const out = (await res.json().catch(() => ({}))) as ApiResult<T>;
  if (res.ok && out.ok) return out.result as T;
  const code = out.error_code ?? res.status;
  const description = scrub(clip(out.description ?? "erro", 160), cfg);
  const wait = retried ? null : retryDelayMs(code, out.parameters?.retry_after);
  if (wait !== null) {
    await new Promise((resolve) => setTimeout(resolve, wait));
    return telegramApi<T>(cfg, method, body, true);
  }
  if (isHarmless400(code, description)) return undefined as T;
  throw new TelegramError(code, description);
}

export class TelegramError extends Error {
  constructor(
    readonly code: number,
    readonly description: string,
  ) {
    super(`Telegram ${code}: ${description}`);
  }
}

const isParseError = (error: unknown) => error instanceof TelegramError && error.code === 400 && /parse entities|can't parse/i.test(error.message);

/** HTML recusado pelo Telegram (entidade quebrada): reenvia o mesmo conteúdo sem formatação. */
function plain(body: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...body };
  delete out.parse_mode;
  const unhtml = (s: unknown) =>
    typeof s === "string"
      ? stripMarkup(s.replace(/<\/?(b|i|s)>/g, ""))
          .replace(/&lt;/g, "<")
          .replace(/&gt;/g, ">")
          .replace(/&amp;/g, "&")
      : s;
  if ("text" in out) out.text = unhtml(out.text);
  if ("caption" in out) out.caption = unhtml(out.caption);
  if (Array.isArray(out.media))
    out.media = (out.media as Array<Record<string, unknown>>).map((m) => {
      const copy: Record<string, unknown> = { ...m, ...(m.caption ? { caption: unhtml(m.caption) } : {}) };
      delete copy.parse_mode;
      return copy;
    });
  return out;
}

type LogRow = {
  tgUserId: string;
  kind: string;
  status: "enviada" | "erro" | "desligado";
  preview: string;
  messageId?: string;
  error?: string;
  cardRef?: string;
  keepLinks?: string;
  businessId?: Id<"businesses">;
};
type Sent = { message_id?: number } | Array<{ message_id?: number }> | undefined;

/** Uma chamada com os planos B: HTML recusado → texto puro; mídia recusada (400) → texto com o link. */
async function sendRequest(cfg: TelegramConfig, req: { method: string; body: Record<string, unknown> }): Promise<Sent> {
  try {
    return await telegramApi<Sent>(cfg, req.method, req.body);
  } catch (error) {
    if (isParseError(error)) return telegramApi<Sent>(cfg, req.method, plain(req.body));
    const fallback = error instanceof TelegramError && error.code === 400 ? mediaFallback(req) : null;
    if (!fallback) throw error;
    return telegramApi<Sent>(cfg, fallback.method, fallback.body).catch((e: unknown) => {
      if (isParseError(e)) return telegramApi<Sent>(cfg, fallback.method, plain(fallback.body));
      throw e;
    });
  }
}

/**
 * Envia em ordem (sem janela no Telegram). Sem configuração: registra "desligado" e não envia nada.
 * 403 (bot bloqueado): marca a conta e para (o resto não é tentado; avisos deixam de ir para ela até a
 * pessoa escrever ou desbloquear).
 */
async function send(ctx: ActionCtx, to: string, messages: OutMsg[], businessId?: Id<"businesses">): Promise<SendResult> {
  if (!messages.length) return { sent: 0, skipped: 0 };
  const cfg = telegramConfig();
  const rows: LogRow[] = [];
  let sent = 0;
  let blocked = false;
  for (const message of messages) {
    // QA-T4: cartão com botões guarda o id deles (o mesmo dos botões) para tirar os botões depois.
    // T9: mídia com botões (prévia de uma foto/vídeo) também é cartão.
    const first =
      message.kind === "buttons" || ((message.kind === "image" || message.kind === "video") && message.buttons?.length)
        ? message.buttons?.find((b) => b.id && !b.url)?.id
        : undefined;
    const cardRef = first && !first.startsWith("sg:") ? first.split(":")[1] : undefined;
    const links = cardRef && "buttons" in message ? (message.buttons ?? []).filter((b) => b.url) : [];
    const keepLinks = links.length ? JSON.stringify(inlineKeyboard(links).inline_keyboard) : undefined;
    const base = {
      tgUserId: to,
      kind: message.kind,
      preview: telegramPreview(message),
      ...(cardRef ? { cardRef } : {}),
      ...(keepLinks ? { keepLinks } : {}),
      ...(businessId ? { businessId } : {}),
    };
    if (!cfg) {
      rows.push({ ...base, status: "desligado" });
      continue;
    }
    if (blocked) {
      rows.push({ ...base, status: "erro", error: "não enviada: bot bloqueado" });
      continue;
    }
    try {
      let lastId: string | undefined;
      for (const req of telegramRequests(to, message)) {
        const result = await sendRequest(cfg, req);
        const first = Array.isArray(result) ? result[0] : result;
        if (first?.message_id !== undefined) lastId = String(first.message_id);
      }
      rows.push({ ...base, status: "enviada", ...(lastId ? { messageId: lastId } : {}) });
      sent++;
    } catch (error) {
      if (error instanceof TelegramError && isBlocked403(error.code, error.description)) blocked = true;
      rows.push({ ...base, status: "erro", error: clip(scrub((error as Error).message, cfg), 200) });
    }
  }
  await ctx.runMutation(internal.telegram.logOutbound, { rows, ...(blocked ? { blocked: true } : {}) });
  const skipped = messages.length - sent;
  return { sent, skipped, ...(!cfg ? { reason: "integração desligada" } : {}) };
}

/** getFile → confere o tamanho → baixa de api.telegram.org/file/bot<token>/<caminho>. */
async function download(fileId: string, maxBytes: number, tooBig: string): Promise<{ bytes: ArrayBuffer; mime: string }> {
  const cfg = telegramConfig();
  if (!cfg) throw new ConvexError("O Telegram não está configurado.");
  const file = await telegramApi<{ file_path?: string; file_size?: number }>(cfg, "getFile", { file_id: fileId }).catch((error: unknown) => {
    // Acima de 20 MB o getFile nem devolve o caminho: é o aviso de "grande demais", não erro genérico.
    if (error instanceof TelegramError && isFileTooBig(error.code, error.description)) throw new ConvexError(tooBig);
    throw error;
  });
  if (!file) throw new Error("getFile sem resultado");
  // O bot só baixa até 20 MB; o nosso teto (14 MB) é menor.
  if (Number(file.file_size) > maxBytes) throw new ConvexError(tooBig);
  if (!isSafeFilePath(file.file_path)) throw new Error("caminho de arquivo inesperado");
  let res: Response;
  try {
    res = await fetch(`${TELEGRAM_API}/file/bot${cfg.token}/${file.file_path}`, { signal: AbortSignal.timeout(60000) });
  } catch (error) {
    throw new Error(scrub(`download: ${(error as Error).message}`, cfg));
  }
  if (!res.ok) throw new Error(`download ${res.status}`);
  if (Number(res.headers.get("content-length") ?? 0) > maxBytes) throw new ConvexError(tooBig);
  const bytes = await res.arrayBuffer();
  if (bytes.byteLength > maxBytes) throw new ConvexError(tooBig);
  if (!bytes.byteLength) throw new Error("mídia vazia");
  return { bytes, mime: res.headers.get("content-type") ?? "" };
}

/** QA-T4: editMessageReplyMarkup sem teclado em cada cartão ainda vivo com estes ids. Melhor esforço. */
async function retire(ctx: ActionCtx, refs: string[]): Promise<void> {
  const cfg = telegramConfig();
  if (!cfg || !refs.length) return;
  const rows = await ctx.runQuery(internal.telegram.liveCards, { refs });
  for (const r of rows)
    await telegramApi(cfg, "editMessageReplyMarkup", {
      chat_id: r.tgUserId,
      message_id: Number(r.messageId),
      // T9: o ⬇️ Baixar fica (o dono baixa o vídeo/imagens para o Status/TikTok depois de aprovar).
      reply_markup: { inline_keyboard: r.keepLinks ? (JSON.parse(r.keepLinks) as unknown[]) : [] },
    }).catch(() => undefined);
  if (rows.length) await ctx.runMutation(internal.telegram.markRetired, { ids: rows.map((r) => r.id) });
}

async function typing(event: InboundEvent): Promise<void> {
  const cfg = telegramConfig();
  if (!cfg) return;
  await telegramApi(cfg, "sendChatAction", { chat_id: event.chatId, action: "typing" }).catch(() => undefined);
}

async function acknowledge(event: InboundEvent): Promise<void> {
  const cfg = telegramConfig();
  if (!cfg || !event.payload.callbackId) return;
  await telegramApi(cfg, "answerCallbackQuery", { callback_query_id: event.payload.callbackId }).catch(() => undefined);
}

const BUYER_CONFIRM_ID = "tb:confirm";
const BUYER_LEAVE_ID = "tb:sair";
/** A saída da loja fica à vista em toda mensagem dela: quem cuida do negócio volta ao Ravi com um toque. */
const leaveButton = (linked: boolean) => ({ id: BUYER_LEAVE_ID, title: linked ? "Voltar para o Ravi" : "Sair da loja" });
/** Dono que abriu o link da própria loja e parou: 10 min depois, o que ele escrever já é para o Ravi. */
const LINKED_BUYER_IDLE_MS = 10 * 60 * 1000;
const siteBase = () => (process.env.APP_URL || process.env.SITE_URL || "").replace(/\/+$/, "");

const fold = (text: string) =>
  text
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/\s+/g, " ")
    .trim();

const isBuyerConfirmation = (text: string) => /^(confirmar|confirmo|pode confirmar|confirmar e pagar)$/.test(fold(text));

const buyerWelcome = (businessName: string, checkoutEnabled: boolean, linked = false) => {
  const base = checkoutEnabled
    ? `Você está falando com o agente de *${businessName}*. Me diga o que quer, por exemplo: “quero 1 molho”. Eu confirmo o pedido aqui e te mando o link seguro de pagamento.`
    : `Você está falando com o agente de *${businessName}*. Posso responder cardápio, horário, endereço e disponibilidade confirmados. Esta vitrine não cobra online.`;
  return linked ? `Você abriu a página da loja como cliente. Para voltar a cuidar do seu negócio, toque em *Voltar para o Ravi*.\n\n${base}` : base;
};

async function confirmBuyerCheckout(ctx: ActionCtx, reply: (...m: OutMsg[]) => Promise<SendResult>, tgUserId: string, linked: boolean): Promise<void> {
  const out = await ctx.runAction(internal.salesAgent.confirmTelegramCheckout, { tgUserId });
  if (!out.ok) {
    await reply({ kind: "buttons", body: out.error, buttons: [leaveButton(linked)] });
    return;
  }
  const body = `${out.reused ? "Você já tem este pedido aberto." : "Pedido criado."}\n\nToque em *Abrir pagamento*. Confira valor, cotação e QR na página; pague com sua carteira Solana. A confirmação acontece na rede.`;
  if (out.url.startsWith("https://")) await reply({ kind: "buttons", body, buttons: [{ id: "tb:open", title: "Abrir pagamento", url: out.url }, leaveButton(linked)] });
  else await reply({ kind: "text", text: `${body}\n\n${out.url}` });
}

async function answerBuyerMessage(ctx: ActionCtx, reply: (...m: OutMsg[]) => Promise<SendResult>, tgUserId: string, text: string, linked: boolean): Promise<void> {
  const out = await ctx.runAction(internal.salesAgent.sendTelegramBuyerMessage, { tgUserId, text });
  if (!out.ok) {
    await reply({ kind: "buttons", body: out.error, buttons: [leaveButton(linked)] });
    return;
  }
  if (out.checkout)
    await reply({
      kind: "buttons",
      body: `${out.answer}\n\nConfira o pedido antes de pagar.`,
      buttons: [{ id: BUYER_CONFIRM_ID, title: "Confirmar e pagar" }, leaveButton(linked)],
    });
  else await reply({ kind: "buttons", body: out.answer, buttons: [leaveButton(linked)] });
}

/**
 * Identidade no Telegram, antes do núcleo: comprador por deep link público, depois /start <código>
 * (vínculo pelo app), /start sem código (pede o contato), contato compartilhado e /sair. O código do app
 * vale mesmo com uma conversa de loja aberta, e mídia de quem já é vinculado encerra o modo comprador:
 * quem cuida do negócio nunca fica preso no agente de vendas. A sessão de
 * comprador nunca vira membership nem abre dados internos; qualquer falha de vínculo responde só a
 * mensagem fixa: nada diz se um número ou código existe.
 */
async function identity(ctx: ActionCtx, event: InboundEvent, linked: boolean, real = false): Promise<boolean> {
  const to = event.externalUserId;
  const reply = (...m: OutMsg[]) => send(ctx, to, m);
  const askContact = (body: string) => reply({ kind: "contact_request", body, button: CONTACT_BUTTON });
  const closeBuyer = () => ctx.runMutation(internal.salesAgent.closeTelegramBuyer, { tgUserId: to });

  if (event.kind === "button" && event.payload.replyId === BUYER_CONFIRM_ID) {
    const buyer = await ctx.runQuery(internal.salesAgent.telegramBuyerContext, { tgUserId: to });
    if (!buyer) await reply({ kind: "text", text: "Esta conversa da loja não está mais aberta. Entre de novo pelo link da loja." });
    else await confirmBuyerCheckout(ctx, reply, to, linked);
    return true;
  }
  if (event.kind === "button" && event.payload.replyId === BUYER_LEAVE_ID) {
    await closeBuyer();
    await reply({
      kind: "text",
      text: linked
        ? "Pronto, voltei. Pode falar comigo sobre o seu negócio."
        : withConnectLink("Pronto, você saiu da loja. Para comprar de novo, é só abrir o link da loja.\n\nSe a loja é sua, abra o Ravi e toque em *Conectar Telegram*.", siteBase()),
    });
    return true;
  }

  if (event.kind === "contact") {
    const phone = ownContactPhone(event);
    // Já vinculado e mandou o contato de OUTRA pessoa: não é pedido de vínculo (e não diz nada do número).
    if (!phone && linked) {
      await reply({ kind: "text", text: OTHER_CONTACT_MESSAGE, removeKeyboard: true });
      return true;
    }
    const linkedTo = phone ? await ctx.runMutation(internal.telegram.linkByPhone, { tgUserId: to, phone }) : null;
    if (!linkedTo) await reply({ kind: "text", text: withConnectLink(UNKNOWN_MESSAGE.telegram, siteBase()), removeKeyboard: true });
    else {
      await closeBuyer();
      await reply({ kind: "text", text: welcomeText(linkedTo), removeKeyboard: true });
    }
    return true;
  }
  if (event.kind !== "text") {
    // Foto, vídeo ou áudio vai para o negócio de quem é vinculado: o texto seguinte tem de ir junto.
    if (linked && event.kind !== "button") await closeBuyer();
    return false;
  }
  const cmd = telegramCommand(event.payload.text);
  const buyerSlug = cmd?.cmd === "start" && cmd.arg ? telegramBuyerStartSlug(cmd.arg) : null;
  if (buyerSlug) {
    try {
      const started = await ctx.runMutation(internal.salesAgent.startTelegramBuyer, { slug: buyerSlug, tgUserId: to });
      await reply({ kind: "buttons", body: buyerWelcome(started.businessName, started.checkoutEnabled, linked), buttons: [leaveButton(linked)] });
    } catch (error) {
      await reply({ kind: "text", text: error instanceof ConvexError ? String(error.data) : "Esta loja não está disponível agora." });
    }
    return true;
  }

  // Código de "Conectar Telegram": antes da conversa de loja, senão o agente de vendas engole o vínculo.
  if (cmd?.cmd === "start" && cmd.arg) {
    const result = isLinkCodeShape(cmd.arg)
      ? await ctx.runMutation(internal.telegram.linkByCode, { tgUserId: to, codeHash: hashLinkCode(cmd.arg) })
      : await ctx.runMutation(internal.telegram.failLinkAttempt, { tgUserId: to });
    if (result.ok) {
      await closeBuyer();
      await reply({ kind: "text", text: welcomeText(result.names, result.demo), removeKeyboard: true });
    } else if (result.reason === "limite") await reply({ kind: "text", text: "Muitas tentativas. Espere uns minutos, abra o Ravi e toque em *Conectar Telegram* de novo." });
    else await askContact(withConnectLink("Esse link já venceu. Abra o Ravi e toque em *Conectar Telegram* de novo: ele te traz para cá já ligado.", siteBase()));
    return true;
  }

  let buyer = await ctx.runQuery(internal.salesAgent.telegramBuyerContext, { tgUserId: to });
  // Dono que mandou /start ou /ajuda, ou que parou de falar com a loja: volta ao Ravi.
  if (buyer && linked && (cmd?.cmd === "start" || cmd?.cmd === "ajuda" || Date.now() - buyer.lastActivityAt > LINKED_BUYER_IDLE_MS)) {
    await closeBuyer();
    buyer = null;
  }
  if (buyer) {
    if (cmd?.cmd === "sair") {
      await ctx.runMutation(internal.salesAgent.closeTelegramBuyer, { tgUserId: to });
      await reply({ kind: "text", text: linked ? "Pronto, voltei. Pode falar comigo sobre o seu negócio." : "Pronto, você saiu da loja. Para comprar de novo, é só abrir o link da loja.", removeKeyboard: true });
      return true;
    }
    if (cmd) {
      await reply({ kind: "buttons", body: buyerWelcome(buyer.businessName, buyer.checkoutEnabled, linked), buttons: [leaveButton(linked)] });
      return true;
    }
    const text = event.payload.text?.trim() ?? "";
    if (!text) return true;
    if (isBuyerConfirmation(text)) await confirmBuyerCheckout(ctx, reply, to, linked);
    else await answerBuyerMessage(ctx, reply, to, text, linked);
    return true;
  }

  if (!cmd) {
    // /comando que não é nosso (ou /start com sobra): resposta fixa, sem gastar o copiloto.
    if (!isSlashCommand(event.payload.text)) return false;
    await reply({ kind: "text", text: UNKNOWN_COMMAND_MESSAGE });
    return true;
  }
  if (cmd.cmd === "sair") {
    await ctx.runMutation(internal.telegram.unlinkAccount, { tgUserId: to });
    await reply({
      kind: "text",
      text: "Pronto, desliguei este Telegram. Para ligar de novo, abra o Ravi e toque em *Conectar Telegram*.",
      removeKeyboard: true,
    });
    return true;
  }
  if (cmd.cmd !== "start") return false;
  if (linked) await reply({ kind: "text", text: real ? SIMPLE_HELP_MESSAGE : HELP_MESSAGE.telegram });
  else
    await askContact(
      withConnectLink(
        "Oi! Eu sou o *Ravi* e cuido dos posts do seu negócio. Para começar, abra o Ravi e toque em *Conectar Telegram*: ele te traz para cá já ligado.\n\nSe alguém da loja já cadastrou o seu número, toque em *Compartilhar meu número*.",
        siteBase(),
      ),
    );
  return true;
}

const welcomeText = (names: string[], demo?: boolean) =>
  demo
    ? `Pronto! Conectei seu Telegram à demo *${names.join("*, *")}*. Esta conversa é só sua (a equipe usa o mesmo negócio, cada um no seu chat): pode perguntar, mandar áudio, fotos e vídeos. Para sair, mande /sair.`
    : names.length > 1
      ? `Pronto! Por aqui eu cuido de *${names.slice(0, -1).join("*, *")}* e *${names.at(-1)}*.\n\nMe mande uma foto do que você vende, diga de qual negócio é, e eu faço um post. Eu sempre pergunto antes de postar.`
      : `Pronto! Este é o Ravi da *${names.join("*, *")}*.\n\nMe mande uma foto do que você vende e eu faço um post. Eu sempre pergunto antes de postar.`;

export const telegramProvider: MessagingProvider = {
  id: "telegram",
  limits: LIMITS.telegram,
  configured: () => telegramConfig() !== null,
  send,
  download,
  typing,
  acknowledge,
  identity,
  retire,
};
