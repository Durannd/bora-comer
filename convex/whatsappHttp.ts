// Webhook do WhatsApp Cloud API (Meta). Sem usuário: o GET só responde ao handshake com o verify token e o
// POST só aceita corpo assinado com o app secret (X-Hub-Signature-256, HMAC SHA-256 do corpo cru).
// Sem as variáveis WHATSAPP_* a rota responde 404 (integração desligada). Responde 200 rápido: o trabalho
// roda agendado (convex/whatsapp.ingest → processInbound).
import { internal } from "./_generated/api";
import { httpAction } from "./_generated/server";
import { isFreshMessage, parseStatuses, parseWebhook, verifyHandshake, verifySignature, whatsappConfig } from "./lib/whatsapp";

/** A Meta manda no máximo 3 MB por evento; corpo maior é recusado antes do HMAC e do parse. */
const MAX_BODY_BYTES = 3 * 1024 * 1024;

export const whatsappVerifyHttp = httpAction(async (_ctx, req) => {
  const challenge = verifyHandshake(new URL(req.url).searchParams, whatsappConfig()?.verifyToken);
  if (challenge === null) return new Response("Forbidden", { status: whatsappConfig() ? 403 : 404 });
  return new Response(challenge, { status: 200, headers: { "Content-Type": "text/plain" } });
});

export const whatsappWebhookHttp = httpAction(async (ctx, req) => {
  const cfg = whatsappConfig();
  if (!cfg) return new Response("Not found", { status: 404 });
  // Assinatura sobre os bytes exatos recebidos, antes de qualquer parse.
  const raw = await req.arrayBuffer();
  if (raw.byteLength > MAX_BODY_BYTES) return new Response("Payload too large", { status: 413 });
  if (!(await verifySignature(raw, req.headers.get("x-hub-signature-256"), cfg.appSecret)))
    return new Response("Invalid signature", { status: 401 });
  let body: unknown;
  try {
    body = JSON.parse(new TextDecoder().decode(raw));
  } catch {
    return new Response("Bad request", { status: 400 });
  }
  // Mensagens recebidas viram trabalho; avisos de entrega (entregue/lido/falhou) atualizam o registro de envio.
  // Anti-replay: mensagem com timestamp da Meta fora dos últimos 5 min é ignorada (o wamid cobre o resto).
  const now = Date.now();
  const all = parseWebhook(body, cfg.phoneNumberId);
  const messages = all.filter((m) => isFreshMessage(m.timestamp, now));
  if (messages.length < all.length) console.warn("whatsapp.replay_ignored", all.length - messages.length);
  if (messages.length) await ctx.runMutation(internal.whatsapp.ingest, { messages });
  const statuses = parseStatuses(body, cfg.phoneNumberId);
  if (statuses.length) await ctx.runMutation(internal.whatsapp.recordStatuses, { statuses });
  return new Response("OK", { status: 200 });
});
