// Adaptador WhatsApp (parte pura): a mensagem gravada pelo webhook (convex/whatsappHttp → whatsappInbound)
// vira o evento normalizado, e a saída normalizada vira as mensagens da Graph API (lib/whatsapp.graphPayload).
import { splitMessage, type InboundPayload, type OutboundMessage } from "../whatsapp";
import { LIMITS, type InboundEvent, type OutMsg } from "./types";

/** QA-C: legenda acima de 1024 (a da Meta) não é cortada: a mídia vai sem ela e o texto inteiro logo depois. */
function captioned(media: OutboundMessage[], caption: string | undefined): OutboundMessage[] {
  const c = caption?.trim();
  if (!c || c.length <= LIMITS.whatsapp.maxCaption) return media;
  const bare = media.map((m) => ("caption" in m ? { ...m, caption: undefined } : m)) as OutboundMessage[];
  return [...bare, ...splitMessage(c, LIMITS.whatsapp.maxText).map((text) => ({ kind: "text" as const, text }))];
}

/** whatsappInbound (tipo cru + payload mínimo) → evento normalizado. */
export function whatsappEvent(row: { wamid: string; phone: string; type: string; at: number }, payload: InboundPayload): InboundEvent {
  const base = { provider: "whatsapp" as const, externalUserId: row.phone, chatId: row.phone, messageId: row.wamid, timestamp: row.at };
  const resposta = payload.replyToId ? { replyToId: payload.replyToId } : {};
  const media = {
    mediaRef: payload.mediaId,
    mimeType: payload.mimeType,
    caption: payload.caption,
    filename: payload.filename,
    ...resposta,
  };
  switch (row.type) {
    case "text":
      return { ...base, kind: "text", payload: { text: payload.text, ...resposta } };
    case "button": // botão de template (fora da janela): vale o texto, mas não como comando
      return { ...base, kind: "text", payload: { text: payload.text, noCommand: true, ...resposta } };
    case "interactive":
      return { ...base, kind: "button", payload: { replyId: payload.replyId, replyTitle: payload.replyTitle, ...resposta } };
    case "image":
    case "video":
      return { ...base, kind: row.type, payload: media };
    case "document": {
      const mime = (payload.mimeType ?? "").toLowerCase();
      const kind = mime.startsWith("image/") ? "image" : mime.startsWith("video/") ? "video" : "other";
      return { ...base, kind, payload: { ...media, rawType: "document" } };
    }
    case "audio":
      return { ...base, kind: "audio", payload: { ...media, voice: payload.voice } };
    default:
      return { ...base, kind: "other", payload: { rawType: row.type } };
  }
}

/** Saída normalizada → mensagens da Graph API (carrossel = uma imagem por mensagem, legenda na primeira). */
export function whatsappMessages(message: OutMsg): OutboundMessage[] {
  switch (message.kind) {
    case "images":
      return captioned(
        message.links.map((link, i) => ({
          kind: "image" as const,
          link,
          ...(i === 0 && message.caption ? { caption: message.caption } : {}),
        })),
        message.caption,
      );
    case "image":
    case "video": {
      // T9: botões na mídia são do Telegram; aqui (defensivo) viram um cartão logo depois (só os de resposta).
      const { buttons, ...media } = message;
      const reply = (buttons ?? []).filter((b) => b.id && !b.url);
      return [
        ...captioned([media], media.caption),
        ...(reply.length ? [{ kind: "buttons" as const, body: "O que faço com este post?", buttons: reply }] : []),
      ];
    }
    case "audio":
      return [{ kind: "text", text: message.link }];
    case "contact_request":
      return [{ kind: "text", text: message.body }];
    case "text":
      return [{ kind: "text", text: message.text }];
    case "buttons":
      // Botão de link não existe no cartão de resposta do WhatsApp (o link vai no texto de quem montou).
      return [{ ...message, buttons: message.buttons.filter((b) => b.id && !b.url) }];
    default:
      return [message];
  }
}
