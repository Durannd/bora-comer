// Copiloto Ravi no WhatsApp (WhatsApp Cloud API da Meta): ADAPTADOR do núcleo único de canais
// (convex/messaging.ts). Aqui fica só o que é da Meta: a ingestão das mensagens do webhook nas tabelas
// whatsapp*, a janela de 24h, o registro dos envios e os avisos de entrega. A rede (Graph API) está em
// convex/channels/whatsapp.ts; a lógica pura, em lib/whatsapp.ts e lib/messaging/*.
//
// Identidade: o telefone (wa_id) → memberships.by_phone → membershipOf (mesmas regras da web, inclusive
// demo ↔ conta de demo). Só telefones cadastrados explicitamente na membership entram.
// Tudo aqui é interno: nenhuma função pública nova (o único ponto de entrada é o webhook assinado).
import { v } from "convex/values";
import { internalAction, internalMutation, internalQuery } from "./_generated/server";
import { UNKNOWN_MESSAGE } from "./lib/messaging/core";
import type { SendResult } from "./lib/messaging/types";
import {
  confirmFromChannelHandler,
  ingestRows,
  postNoticeHandler,
  sendDigestTo,
  sendTextTo,
  sessionOf,
} from "./messaging";

export const UNKNOWN_PHONE_MESSAGE = UNKNOWN_MESSAGE.whatsapp;

const payloadValidator = v.object({
  text: v.optional(v.string()),
  caption: v.optional(v.string()),
  mediaId: v.optional(v.string()),
  mimeType: v.optional(v.string()),
  filename: v.optional(v.string()),
  voice: v.optional(v.boolean()),
  replyId: v.optional(v.string()),
  replyTitle: v.optional(v.string()),
  replyToId: v.optional(v.string()),
});

/**
 * Chamado pelo webhook com as mensagens já validadas pela assinatura. Na MESMA transação: ignora wamid
 * repetido, aplica o rate limit por telefone, atualiza a janela de 24h e agenda o processamento.
 */
export const ingest = internalMutation({
  args: {
    messages: v.array(
      v.object({ wamid: v.string(), from: v.string(), type: v.string(), timestamp: v.number(), payload: payloadValidator }),
    ),
  },
  handler: (ctx, { messages }) =>
    ingestRows(
      ctx,
      "whatsapp",
      messages.map((m) => ({ key: m.wamid, address: m.from, type: m.type, payload: JSON.stringify(m.payload) })),
    ),
});

/** Botões ✅/✖️ do WhatsApp (o núcleo: messaging.confirmFromChannel). */
export const confirmFromWhatsapp = internalMutation({
  args: { phone: v.string(), messageId: v.string(), accept: v.boolean(), final: v.optional(v.boolean()) },
  handler: (ctx, { phone, ...rest }) => confirmFromChannelHandler(ctx, { provider: "whatsapp", address: phone, ...rest }),
});

/** Aviso na conversa ativa do membro (o núcleo: messaging.postNotice). */
export const postNotice = internalMutation({
  args: {
    businessId: v.id("businesses"),
    userId: v.id("users"),
    text: v.string(),
    channel: v.union(v.literal("web"), v.literal("whatsapp")),
  },
  handler: (ctx, args) => postNoticeHandler(ctx, args),
});

/** Texto livre ao membro pelo canal dele (no WhatsApp, só dentro da janela de 24h). */
export const sendText = internalAction({
  args: { businessId: v.id("businesses"), userId: v.id("users"), text: v.string() },
  handler: (ctx, args): Promise<SendResult> => sendTextTo(ctx, args),
});

export const sendDigest = internalAction({
  args: { businessId: v.id("businesses"), userId: v.id("users") },
  handler: (ctx, args): Promise<void> => sendDigestTo(ctx, args),
});

// ---------- Janela e registro dos envios (Graph API) ----------

export const windowFor = internalQuery({
  args: { phone: v.string() },
  handler: async (ctx, { phone }): Promise<number | null> => (await sessionOf(ctx, "whatsapp", phone))?.lastInboundAt ?? null,
});

export const logOutbound = internalMutation({
  args: {
    rows: v.array(
      v.object({
        phone: v.string(),
        kind: v.string(),
        status: v.union(v.literal("enviada"), v.literal("fora_da_janela"), v.literal("erro"), v.literal("desligado")),
        preview: v.string(),
        wamid: v.optional(v.string()),
        error: v.optional(v.string()),
        businessId: v.optional(v.id("businesses")),
      }),
    ),
  },
  handler: async (ctx, { rows }): Promise<void> => {
    const at = Date.now();
    for (const row of rows) await ctx.db.insert("whatsappOutbound", { ...row, at });
  },
});

/** Avisos de entrega da Meta: guarda o último estado (e o motivo da falha) no registro do envio. */
export const recordStatuses = internalMutation({
  args: { statuses: v.array(v.object({ wamid: v.string(), status: v.string(), error: v.optional(v.string()) })) },
  handler: async (ctx, { statuses }) => {
    for (const st of statuses) {
      const row = await ctx.db
        .query("whatsappOutbound")
        .withIndex("by_wamid", (q) => q.eq("wamid", st.wamid))
        .first();
      if (!row) continue;
      await ctx.db.patch(row._id, {
        delivery: st.status,
        ...(st.status === "failed" ? { status: "erro" as const, error: st.error ?? "falha na entrega (sem detalhe da Meta)" } : {}),
      });
      if (st.status === "failed") console.warn("whatsapp.delivery_failed", st.error ?? "sem detalhe");
    }
  },
});
