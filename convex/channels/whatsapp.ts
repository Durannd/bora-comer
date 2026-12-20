// Adaptador WhatsApp (rede): Graph API da Meta — envio com janela de 24h, download de mídia, "visto".
// Comportamento idêntico ao de antes da camada de provedores (mesmos payloads, mesmo registro de envios).
import { ConvexError } from "convex/values";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { ActionCtx } from "../_generated/server";
import { whatsappMessages } from "../lib/messaging/whatsapp";
import { LIMITS, type InboundEvent, type OutMsg, type SendResult } from "../lib/messaging/types";
import {
  clip,
  GRAPH_BASE,
  graphPayload,
  isMetaMediaUrl,
  previewOf,
  SERVICE_WINDOW_MS,
  whatsappConfig,
  type OutboundMessage,
  type WhatsappConfig,
} from "../lib/whatsapp";
import type { MessagingProvider } from "./provider";

type LogRow = {
  phone: string;
  kind: string;
  status: "enviada" | "fora_da_janela" | "erro" | "desligado";
  preview: string;
  wamid?: string;
  error?: string;
  businessId?: Id<"businesses">;
};

/**
 * Envia em ordem. Sem configuração: registra "desligado". Fora da janela de 24h: registra "fora_da_janela"
 * e não envia. TODO(templates): fora da janela, mandar um template aprovado pela Meta (ex.: "post pronto
 * para aprovar") que reabre a conversa quando o usuário responde.
 */
async function send(ctx: ActionCtx, phone: string, normalized: OutMsg[], businessId?: Id<"businesses">): Promise<SendResult> {
  const messages: OutboundMessage[] = normalized.flatMap(whatsappMessages);
  if (!messages.length) return { sent: 0, skipped: 0 };
  const cfg = whatsappConfig();
  const lastInboundAt = await ctx.runQuery(internal.whatsapp.windowFor, { phone });
  const inWindow = lastInboundAt !== null && Date.now() - lastInboundAt < SERVICE_WINDOW_MS;
  const rows: LogRow[] = [];
  let sent = 0;
  for (const message of messages) {
    const base = { phone, kind: message.kind, preview: previewOf(message), ...(businessId ? { businessId } : {}) };
    if (!cfg) {
      rows.push({ ...base, status: "desligado" });
      continue;
    }
    // Template aprovado pela Meta é o único que sai fora da janela de 24h.
    if (!inWindow && message.kind !== "template") {
      rows.push({ ...base, status: "fora_da_janela" });
      continue;
    }
    try {
      const out = await graphJson<{ messages?: Array<{ id?: string }> }>(cfg, `/${cfg.phoneNumberId}/messages`, {
        method: "POST",
        body: JSON.stringify(graphPayload(phone, message)),
      });
      rows.push({ ...base, status: "enviada", wamid: out.messages?.[0]?.id });
      sent++;
    } catch (error) {
      rows.push({ ...base, status: "erro", error: clip((error as Error).message, 200) });
    }
  }
  await ctx.runMutation(internal.whatsapp.logOutbound, { rows });
  const skipped = messages.length - sent;
  return {
    sent,
    skipped,
    ...(!cfg ? { reason: "integração desligada" } : !inWindow && skipped ? { reason: "fora da janela de 24h" } : {}),
  };
}

/** Chamada autenticada à Graph API. Erros nunca carregam o token (só status e a mensagem da Meta). */
async function graphJson<T>(cfg: WhatsappConfig, path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${GRAPH_BASE}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${cfg.token}`, "Content-Type": "application/json" },
    signal: AbortSignal.timeout(20000),
  });
  const body = (await res.json().catch(() => ({}))) as { error?: { message?: string; code?: number } } & T;
  if (!res.ok)
    throw new Error(`Graph ${res.status}${body.error?.code ? ` (${body.error.code})` : ""}: ${clip(body.error?.message ?? "erro", 160)}`);
  return body;
}

/** Baixa a mídia recebida: GET /{media-id} → url (host da Meta) → download com o token. */
async function download(mediaId: string, maxBytes: number, tooBig: string): Promise<{ bytes: ArrayBuffer; mime: string }> {
  const cfg = whatsappConfig();
  if (!cfg) throw new ConvexError("O WhatsApp não está configurado.");
  const meta = await graphJson<{ url?: string; mime_type?: string; file_size?: number }>(cfg, `/${encodeURIComponent(mediaId)}`);
  if (Number(meta.file_size) > maxBytes) throw new ConvexError(tooBig);
  if (!isMetaMediaUrl(meta.url)) throw new Error("URL de mídia inesperada");
  const res = await fetch(meta.url!, { headers: { Authorization: `Bearer ${cfg.token}` }, signal: AbortSignal.timeout(60000) });
  if (!res.ok) throw new Error(`download ${res.status}`);
  if (Number(res.headers.get("content-length") ?? 0) > maxBytes) throw new ConvexError(tooBig);
  const bytes = await res.arrayBuffer();
  if (bytes.byteLength > maxBytes) throw new ConvexError(tooBig);
  if (!bytes.byteLength) throw new Error("mídia vazia");
  return { bytes, mime: meta.mime_type ?? "" };
}

/** "Visto" + digitando… enquanto o copiloto pensa (melhor esforço: falha aqui não atrapalha a resposta). */
async function typing(event: InboundEvent): Promise<void> {
  const cfg = whatsappConfig();
  if (!cfg) return;
  await graphJson(cfg, `/${cfg.phoneNumberId}/messages`, {
    method: "POST",
    body: JSON.stringify({ messaging_product: "whatsapp", status: "read", message_id: event.messageId, typing_indicator: { type: "text" } }),
  }).catch(() => undefined);
}

export const whatsappProvider: MessagingProvider = {
  id: "whatsapp",
  limits: LIMITS.whatsapp,
  configured: () => whatsappConfig() !== null,
  send,
  download,
  typing,
  acknowledge: async () => undefined,
};
