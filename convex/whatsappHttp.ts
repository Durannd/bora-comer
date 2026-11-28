// Webhook do WhatsApp Cloud API (Meta). Sem usuário: o GET só responde ao handshake com o verify token e o
// POST só aceita corpo assinado com o app secret (X-Hub-Signature-256, HMAC SHA-256 do corpo cru).
// Sem as variáveis WHATSAPP_* a rota responde 404 (integração desligada). Responde 200 rápido: o trabalho
// roda agendado (convex/whatsapp.ingest → processInbound).
import { internal } from "./_generated/api";
import { httpAction } from "./_generated/server";
import { parseStatuses, parseWebhook, verifyHandshake, verifySignature, whatsappConfig } from "./lib/whatsapp";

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
  if (!(await verifySignature(raw, req.headers.get("x-hub-signature-256"), cfg.appSecret)))
    return new Response("Invalid signature", { status: 401 });
  let body: unknown;
  try {
    body = JSON.parse(new TextDecoder().decode(raw));
  } catch {
    return new Response("Bad request", { status: 400 });
  }
  // Mensagens recebidas viram trabalho; avisos de entrega (entregue/lido/falhou) atualizam o registro de envio.
  const messages = parseWebhook(body, cfg.phoneNumberId);
  if (messages.length) await ctx.runMutation(internal.whatsapp.ingest, { messages });
  const statuses = parseStatuses(body, cfg.phoneNumberId);
  if (statuses.length) await ctx.runMutation(internal.whatsapp.recordStatuses, { statuses });
  return new Response("OK", { status: 200 });
});
