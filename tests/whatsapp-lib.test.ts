// Lógica pura do canal WhatsApp: assinatura, handshake, payload, telefones, ids de botão e formatação.
import { describe, expect, it } from "vitest";
import {
  command,
  graphPayload,
  isMetaMediaUrl,
  parseReplyId,
  parseWebhook,
  phoneVariants,
  replyId,
  signBody,
  splitMessage,
  toWhatsappText,
  verifyHandshake,
  verifySignature,
} from "../convex/lib/whatsapp";

const enc = (s: string) => new TextEncoder().encode(s).buffer as ArrayBuffer;

describe("whatsapp: webhook", () => {
  it("handshake só com subscribe + verify token certo", () => {
    const ok = new URLSearchParams({ "hub.mode": "subscribe", "hub.verify_token": "abc", "hub.challenge": "42" });
    expect(verifyHandshake(ok, "abc")).toBe("42");
    expect(verifyHandshake(ok, "outro")).toBeNull();
    expect(verifyHandshake(ok, undefined)).toBeNull();
    expect(verifyHandshake(new URLSearchParams({ "hub.mode": "unsubscribe", "hub.verify_token": "abc" }), "abc")).toBeNull();
  });

  it("assinatura HMAC SHA-256 do corpo cru", async () => {
    const body = enc('{"a":1}');
    const sig = await signBody(body, "segredo");
    expect(sig).toMatch(/^[0-9a-f]{64}$/);
    expect(await verifySignature(body, `sha256=${sig}`, "segredo")).toBe(true);
    expect(await verifySignature(enc('{"a":2}'), `sha256=${sig}`, "segredo")).toBe(false);
    expect(await verifySignature(body, `sha256=${sig}`, "outro")).toBe(false);
    expect(await verifySignature(body, null, "segredo")).toBe(false);
    expect(await verifySignature(body, `sha256=${sig}`, undefined)).toBe(false);
    expect(await verifySignature(body, "md5=xyz", "segredo")).toBe(false);
  });

  it("lê só messages do nosso número e ignora statuses", () => {
    const body = {
      object: "whatsapp_business_account",
      entry: [
        {
          changes: [
            {
              field: "messages",
              value: {
                metadata: { phone_number_id: "PN" },
                statuses: [{ id: "wamid.status", status: "read" }],
                messages: [
                  { id: "wamid.1", from: "5541999990000", type: "text", timestamp: "1700000000", text: { body: "oi" } },
                  {
                    id: "wamid.2",
                    from: "5541999990000",
                    type: "interactive",
                    interactive: { type: "button_reply", button_reply: { id: "ok:abc", title: "Confirmar" } },
                  },
                  {
                    id: "wamid.3",
                    from: "5541999990000",
                    type: "audio",
                    audio: { id: "M1", mime_type: "audio/ogg; codecs=opus", voice: true },
                  },
                ],
              },
            },
            { field: "messages", value: { metadata: { phone_number_id: "OUTRO" }, messages: [{ id: "x", from: "1", type: "text" }] } },
          ],
        },
      ],
    };
    const out = parseWebhook(body, "PN");
    expect(out.map((m) => m.wamid)).toEqual(["wamid.1", "wamid.2", "wamid.3"]);
    expect(out[0].payload).toEqual({ text: "oi" });
    expect(out[0].timestamp).toBe(1700000000000);
    expect(out[1].payload).toEqual({ replyId: "ok:abc", replyTitle: "Confirmar" });
    expect(out[2].payload).toEqual({ mediaId: "M1", mimeType: "audio/ogg; codecs=opus", voice: true });
    expect(parseWebhook({ object: "page" }, "PN")).toEqual([]);
  });
});

describe("whatsapp: identidade e botões", () => {
  it("telefone brasileiro com e sem o nono dígito", () => {
    expect(phoneVariants("554199990000")).toEqual(["554199990000", "5541999990000"]);
    expect(phoneVariants("5541999990000")).toEqual(["5541999990000", "554199990000"]);
    // Fixo (começa com 2–5) não ganha o 9; outro país fica como está.
    expect(phoneVariants("554133330000")).toEqual(["554133330000"]);
    expect(phoneVariants("14155550100")).toEqual(["14155550100"]);
  });

  it("ids de botão vão e voltam; lixo é recusado", () => {
    const id = replyId({ kind: "confirmar", messageId: "jd7abc123" });
    expect(id).toBe("ok:jd7abc123");
    expect(parseReplyId(id)).toEqual({ kind: "confirmar", messageId: "jd7abc123" });
    expect(parseReplyId("pub:k1")).toEqual({ kind: "aprovar_post", postId: "k1" });
    expect(parseReplyId("biz:b1")).toEqual({ kind: "negocio", businessId: "b1" });
    expect(parseReplyId("xx:1")).toBeNull();
    expect(parseReplyId("ok:../../etc")).toBeNull();
    expect(parseReplyId(undefined)).toBeNull();
  });

  it("comandos de texto", () => {
    expect(command("Trocar negócio")).toBe("trocar_negocio");
    expect(command("  mudar de negocio! ")).toBe("trocar_negocio");
    expect(command("ajuda")).toBe("ajuda");
    expect(command("quero trocar o negócio de lugar")).toBeNull();
  });
});

describe("whatsapp: formatação e envio", () => {
  it("markdown vira formatação do WhatsApp", () => {
    expect(toWhatsappText("## Resumo\n**3 avaliações** novas:\n- entrega\n* sabor\n\n\n\nConfirme no cartão abaixo.")).toBe(
      "*Resumo*\n*3 avaliações* novas:\n• entrega\n• sabor\n\nConfirme nos botões abaixo.",
    );
    expect(toWhatsappText("veja [o post](https://x.com/p)")).toBe("veja o post (https://x.com/p)");
  });

  it("quebra mensagens acima de 4000 caracteres sem perder texto", () => {
    const long = Array.from({ length: 300 }, (_, i) => `Linha ${i} com algum texto para encher.`).join("\n");
    const parts = splitMessage(long);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.every((p) => p.length <= 4000)).toBe(true);
    expect(parts.join("\n").replace(/\s+/g, "")).toBe(long.replace(/\s+/g, ""));
    expect(splitMessage("curta")).toEqual(["curta"]);
  });

  it("payloads respeitam os limites da Meta", () => {
    const buttons = graphPayload("55", {
      kind: "buttons",
      body: "x".repeat(2000),
      buttons: [1, 2, 3, 4].map((i) => ({ id: `ok:${i}`, title: "Um título longo demais para o botão" })),
    }) as { interactive: { body: { text: string }; action: { buttons: Array<{ reply: { title: string } }> } } };
    expect(buttons.interactive.body.text.length).toBeLessThanOrEqual(1024);
    expect(buttons.interactive.action.buttons).toHaveLength(3);
    expect(buttons.interactive.action.buttons.every((b) => b.reply.title.length <= 20)).toBe(true);
    const list = graphPayload("55", {
      kind: "list",
      body: "Qual?",
      button: "Escolher negócio",
      rows: Array.from({ length: 12 }, (_, i) => ({ id: `biz:${i}`, title: `Hamburgueria do Bairro Número ${i}` })),
    }) as { interactive: { action: { sections: Array<{ rows: Array<{ title: string }> }> } } };
    const rows = list.interactive.action.sections[0].rows;
    expect(rows).toHaveLength(10);
    expect(rows.every((r) => r.title.length <= 24)).toBe(true);
  });

  it("download de mídia só de host da Meta", () => {
    expect(isMetaMediaUrl("https://lookaside.fbsbx.com/whatsapp_business/attachments/?mid=1")).toBe(true);
    expect(isMetaMediaUrl("http://lookaside.fbsbx.com/x")).toBe(false);
    expect(isMetaMediaUrl("https://evil.com/fbsbx.com")).toBe(false);
    expect(isMetaMediaUrl("https://fbsbx.com.evil.com/x")).toBe(false);
    expect(isMetaMediaUrl(undefined)).toBe(false);
  });
});
