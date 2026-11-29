// Webhook do Telegram (Bot API). Sem usuário: só aceita a requisição com o header
// X-Telegram-Bot-Api-Secret-Token igual a TELEGRAM_WEBHOOK_SECRET (comparação em tempo constante).
// Sem as variáveis TELEGRAM_* a rota responde 404 (integração desligada). Responde 200 rápido: o trabalho
// roda agendado (telegram.ingest → messaging.processInbound), com idempotência pelo update_id.
import { internal } from "./_generated/api";
import { httpAction } from "./_generated/server";
import { parseChatMember, parseUpdate, telegramConfig, verifySecretToken } from "./lib/messaging/telegram";
import { isFreshMessage } from "./lib/whatsapp";

/** Update do Telegram é pequeno (texto, ids); corpo maior que isso é recusado antes do parse. */
const MAX_BODY_BYTES = 256 * 1024;

export const telegramWebhookHttp = httpAction(async (ctx, req) => {
  const cfg = telegramConfig();
  if (!cfg) return new Response("Not found", { status: 404 });
  if (!verifySecretToken(req.headers.get("x-telegram-bot-api-secret-token"), cfg.secret))
    return new Response("Unauthorized", { status: 401 });
  const raw = await req.arrayBuffer();
  if (raw.byteLength > MAX_BODY_BYTES) return new Response("Payload too large", { status: 413 });
  let body: unknown;
  try {
    body = JSON.parse(new TextDecoder().decode(raw));
  } catch {
    return new Response("Bad request", { status: 400 });
  }
  // Bloqueio/desbloqueio no privado e o bot posto num grupo (avisa e sai). Nada vai para o copiloto.
  const member = parseChatMember(body);
  if (member) {
    await ctx.runMutation(internal.telegram.memberUpdate, {
      updateId: member.updateId,
      kind: member.kind,
      ...(member.kind === "group_added" ? { chatId: member.chatId } : { tgUserId: member.tgUserId }),
    });
    return new Response("OK", { status: 200 });
  }
  // Tipos que não tratamos (edição, canal, enquete, reação...) e qualquer coisa fora do privado: 200 e silêncio.
  const event = parseUpdate(body);
  if (!event) return new Response("OK", { status: 200 });
  // Anti-replay: mensagem com `date` fora dos últimos 5 min é ignorada. Clique de botão não tem hora
  // própria (valem o update_id e a revalidação de cada clique no banco).
  if (event.kind !== "button" && !isFreshMessage(event.timestamp)) {
    console.warn("telegram.replay_ignored");
    return new Response("OK", { status: 200 });
  }
  await ctx.runMutation(internal.telegram.ingest, {
    events: [{ updateId: event.messageId, tgUserId: event.externalUserId, kind: event.kind, payload: JSON.stringify(event.payload) }],
  });
  return new Response("OK", { status: 200 });
});
