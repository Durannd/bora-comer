// Adaptador Telegram (rede): Bot API — envio (sendMessage com inline_keyboard, sendPhoto, sendMediaGroup,
// sendVideo por URL), answerCallbackQuery, sendChatAction "typing", getFile + download, e o passo de
// identidade (/start com código, contato compartilhado, /sair). O token só aparece na URL da Bot API:
// toda mensagem de erro passa por `scrub` antes de ir para log ou banco.
import { ConvexError } from "convex/values";
import { internal } from "../_generated/api";
import type { ActionCtx } from "../_generated/server";
import { HELP_MESSAGE, UNKNOWN_MESSAGE } from "../lib/messaging/core";
import {
  hashLinkCode,
  isLinkCodeShape,
  isSafeFilePath,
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
import type { MessagingProvider } from "./provider";

const CONTACT_BUTTON = "📱 Compartilhar meu número";

/** Remove o token de qualquer texto (mensagem de erro de rede pode citar a URL). */
const scrub = (text: string, cfg: TelegramConfig | null) => (cfg ? text.split(cfg.token).join("<token>") : text);

type ApiResult<T> = { ok: boolean; result?: T; description?: string; error_code?: number };

/** Chamada à Bot API. Erro: "Telegram <código>: <descrição>" (nunca o token). */
export async function telegramApi<T = unknown>(cfg: TelegramConfig, method: string, body: Record<string, unknown>): Promise<T> {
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
  if (!res.ok || !out.ok) throw new TelegramError(out.error_code ?? res.status, scrub(clip(out.description ?? "erro", 160), cfg));
  return out.result as T;
}

class TelegramError extends Error {
  constructor(
    readonly code: number,
    description: string,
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

type LogRow = { tgUserId: string; kind: string; status: "enviada" | "erro" | "desligado"; preview: string; messageId?: string; error?: string };

/** Envia em ordem (sem janela no Telegram). Sem configuração: registra "desligado" e não envia nada. */
async function send(ctx: ActionCtx, to: string, messages: OutMsg[]): Promise<SendResult> {
  if (!messages.length) return { sent: 0, skipped: 0 };
  const cfg = telegramConfig();
  const rows: LogRow[] = [];
  let sent = 0;
  for (const message of messages) {
    const base = { tgUserId: to, kind: message.kind, preview: telegramPreview(message) };
    if (!cfg) {
      rows.push({ ...base, status: "desligado" });
      continue;
    }
    try {
      let lastId: string | undefined;
      for (const req of telegramRequests(to, message)) {
        const result = await telegramApi<{ message_id?: number } | Array<{ message_id?: number }>>(cfg, req.method, req.body).catch(
          (error: unknown) => {
            if (isParseError(error)) return telegramApi<{ message_id?: number }>(cfg, req.method, plain(req.body));
            throw error;
          },
        );
        const first = Array.isArray(result) ? result[0] : result;
        if (first?.message_id !== undefined) lastId = String(first.message_id);
      }
      rows.push({ ...base, status: "enviada", ...(lastId ? { messageId: lastId } : {}) });
      sent++;
    } catch (error) {
      rows.push({ ...base, status: "erro", error: clip(scrub((error as Error).message, cfg), 200) });
    }
  }
  await ctx.runMutation(internal.telegram.logOutbound, { rows });
  const skipped = messages.length - sent;
  return { sent, skipped, ...(!cfg ? { reason: "integração desligada" } : {}) };
}

/** getFile → confere o tamanho → baixa de api.telegram.org/file/bot<token>/<caminho>. */
async function download(fileId: string, maxBytes: number, tooBig: string): Promise<{ bytes: ArrayBuffer; mime: string }> {
  const cfg = telegramConfig();
  if (!cfg) throw new ConvexError("O Telegram não está configurado.");
  const file = await telegramApi<{ file_path?: string; file_size?: number }>(cfg, "getFile", { file_id: fileId });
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

/**
 * Identidade no Telegram, antes do núcleo: /start <código> (vínculo pelo app), /start sem código (pede o
 * contato), contato compartilhado (só o PRÓPRIO número, que precisa bater com uma membership) e /sair.
 * Qualquer falha responde só a mensagem fixa: nada diz se um número ou código existe.
 */
async function identity(ctx: ActionCtx, event: InboundEvent, linked: boolean): Promise<boolean> {
  const to = event.externalUserId;
  const reply = (...m: OutMsg[]) => send(ctx, to, m);
  const askContact = (body: string) => reply({ kind: "contact_request", body, button: CONTACT_BUTTON });

  if (event.kind === "contact") {
    const phone = ownContactPhone(event);
    const linkedTo = phone ? await ctx.runMutation(internal.telegram.linkByPhone, { tgUserId: to, phone }) : null;
    if (!linkedTo) await reply({ kind: "text", text: UNKNOWN_MESSAGE.telegram, removeKeyboard: true });
    else await reply({ kind: "text", text: welcomeText(linkedTo), removeKeyboard: true });
    return true;
  }
  if (event.kind !== "text") return false;
  const cmd = telegramCommand(event.payload.text);
  if (!cmd) return false;
  if (cmd.cmd === "sair") {
    await ctx.runMutation(internal.telegram.unlinkAccount, { tgUserId: to });
    await reply({
      kind: "text",
      text: "Pronto, desconectei este Telegram do Boca a Boca. Para voltar, use Ajustes → Conectar Telegram no app.",
      removeKeyboard: true,
    });
    return true;
  }
  if (cmd.cmd !== "start") return false;
  if (!cmd.arg) {
    if (linked) await reply({ kind: "text", text: HELP_MESSAGE.telegram });
    else
      await askContact(
        "Oi! Eu sou o *Boca*, o copiloto do seu negócio. Para começar, toque em *Compartilhar meu número* (o mesmo cadastrado na tela Equipe) ou conecte pelo app em Ajustes → Conectar Telegram.",
      );
    return true;
  }
  const result = isLinkCodeShape(cmd.arg)
    ? await ctx.runMutation(internal.telegram.linkByCode, { tgUserId: to, codeHash: hashLinkCode(cmd.arg) })
    : await ctx.runMutation(internal.telegram.failLinkAttempt, { tgUserId: to });
  if (result.ok) await reply({ kind: "text", text: welcomeText(result.names, result.demo), removeKeyboard: true });
  else if (result.reason === "limite") await reply({ kind: "text", text: "Muitas tentativas. Espere uns minutos e gere um novo código no app." });
  else await askContact("Esse código não vale mais (ele expira em 15 min e só funciona uma vez). Gere outro no app ou compartilhe seu número.");
  return true;
}

const welcomeText = (names: string[], demo?: boolean) =>
  demo
    ? `Pronto! Conectei seu Telegram à demo *${names.join("*, *")}*. Esta conversa é só sua (a equipe usa o mesmo negócio, cada um no seu chat): pode perguntar, mandar áudio, fotos e vídeos. Para sair, mande /sair.`
    : `Pronto! Conectei seu Telegram a *${names.join("*, *")}*. A conversa é a mesma do app: pode perguntar, mandar áudio, fotos e vídeos. Para desconectar, mande /sair.`;

export const telegramProvider: MessagingProvider = {
  id: "telegram",
  limits: LIMITS.telegram,
  configured: () => telegramConfig() !== null,
  send,
  download,
  typing,
  acknowledge,
  identity,
};
