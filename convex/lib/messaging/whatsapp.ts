// Adaptador WhatsApp (parte pura): a mensagem gravada pelo webhook (convex/whatsappHttp → whatsappInbound)
// vira o evento normalizado, e a saída normalizada vira as mensagens da Graph API (lib/whatsapp.graphPayload).
import type { InboundPayload, OutboundMessage } from "../whatsapp";
import type { InboundEvent, OutMsg } from "./types";

/** whatsappInbound (tipo cru + payload mínimo) → evento normalizado. */
export function whatsappEvent(row: { wamid: string; phone: string; type: string; at: number }, payload: InboundPayload): InboundEvent {
  const base = { provider: "whatsapp" as const, externalUserId: row.phone, chatId: row.phone, messageId: row.wamid, timestamp: row.at };
  const media = {
    mediaRef: payload.mediaId,
    mimeType: payload.mimeType,
    caption: payload.caption,
    filename: payload.filename,
  };
  switch (row.type) {
    case "text":
      return { ...base, kind: "text", payload: { text: payload.text } };
    case "button": // botão de template (fora da janela): vale o texto, mas não como comando
      return { ...base, kind: "text", payload: { text: payload.text, noCommand: true } };
    case "interactive":
      return { ...base, kind: "button", payload: { replyId: payload.replyId, replyTitle: payload.replyTitle } };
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
      return message.links.map((link, i) => ({
        kind: "image" as const,
        link,
        ...(i === 0 && message.caption ? { caption: message.caption } : {}),
      }));
    case "audio":
      return [{ kind: "text", text: message.link }];
    case "contact_request":
      return [{ kind: "text", text: message.body }];
    case "text":
      return [{ kind: "text", text: message.text }];
    default:
      return [message];
  }
}
