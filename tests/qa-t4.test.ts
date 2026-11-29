// T4 · fluxo de postagem pelo Telegram: lógica pura das correções (conversas reais de 29/11 e eval).
import { describe, expect, it } from "vitest";
import { dropUnbackedDone, isCancelText, reviseNote, UNBACKED_DONE_MESSAGE } from "../convex/lib/copilot";
import { confirmMessages, previewMessages } from "../convex/lib/messaging/core";

describe("T4: aviso honesto não vira opção de lista", () => {
  it('"ok" com opções numeradas: o item citando "post agendado" fica, sem o aviso no lugar dele', () => {
    const answer =
      "Como você quer seguir?\n1. Ver o carrossel que espera sua aprovação.\n2. Criar um post novo.\n3. Ver o post agendado da sexta.";
    const out = dropUnbackedDone(answer, "ok");
    expect(out).toBe(answer);
    expect(out).not.toContain(UNBACKED_DONE_MESSAGE);
  });

  it("alegação fora da lista ainda sai; a pergunta que sobra é o próximo passo", () => {
    expect(dropUnbackedDone("Post aprovado. Quer que eu mande a prévia?", "aprova")).toBe("Quer que eu mande a prévia?");
    expect(dropUnbackedDone("Combinado! Post aprovado.", "Aprovado")).toBe(UNBACKED_DONE_MESSAGE);
  });
});

describe('T4: "cancela" por escrito', () => {
  it.each(["deixa, cancela", "cancela", "esquece", "não precisa", "deixa pra lá", "melhor não", "cancela isso"])("%s cancela", (t) =>
    expect(isCancelText(t)).toBe(true),
  );
  it.each(["cancela o post de sexta e faz outro do brunch", "faz um reel", "não gostei da legenda, muda o começo", "sim"])(
    "%s não é cancelar o cartão",
    (t) => expect(isCancelText(t)).toBe(false),
  );

  it("✅ num cartão já cancelado responde em vez de silêncio; 2º ✖️ segue quieto", () => {
    const out = { ok: true, message: "Esta ação já foi resolvida.", already: true, cancelled: true };
    expect(confirmMessages(out, { kind: "confirmar", messageId: "m" })).toEqual([
      { kind: "text", text: expect.stringMatching(/foi cancelado/) },
    ]);
    expect(confirmMessages(out, { kind: "cancelar", messageId: "m" })).toEqual([]);
    expect(confirmMessages({ ...out, cancelled: undefined }, { kind: "confirmar", messageId: "m" })).toEqual([]);
  });
});

describe("T4: próximo passo depois de trocar a legenda", () => {
  it("Feito + Aprovar e publicar na mesma mensagem", () => {
    const [m] = confirmMessages(
      { ok: true, message: "legenda trocada", nextPost: { postId: "p1", title: "Brunch" } },
      { kind: "confirmar", messageId: "m" },
    );
    expect(m).toMatchObject({ kind: "buttons", body: expect.stringContaining("✅ Feito: legenda trocada.") });
    expect(m.kind === "buttons" && m.buttons.map((b) => b.title)).toEqual(["Aprovar e publicar", "Editar no app"]);
  });
});

describe("T4: prévia mais curta", () => {
  const p = { canPublish: true, status: "aprovacao", format: "foto", title: "T", caption: "C", videoUrl: null, videoTooBig: false, imageUrls: ["https://x/a.jpg"] };
  it("o link vai junto dos botões (foto + 1 mensagem)", () => {
    const out = previewMessages(p, "p1", "https://app/previa/t", "telegram");
    expect(out).toHaveLength(2);
    expect(out[1]).toMatchObject({ kind: "buttons", body: expect.stringContaining("https://app/previa/t") });
  });
  it("agendado diz o estado em vez de perguntar o que fazer", () => {
    const out = previewMessages({ ...p, status: "agendado" }, "p1", "l", "telegram");
    expect(out.at(-1)).toMatchObject({ body: expect.stringMatching(/Já está agendado/) });
  });
});

describe("T4: o aviso da Nina diz o que revisar", () => {
  it("tira o motivo e mostra o alerta", () => {
    expect(reviseNote('⚠️ Revise: o texto usa clichê (imperdível). Gancho curto para o almoço.')).toBe(
      "Confira antes de aprovar: o texto usa clichê (imperdível).",
    );
    expect(reviseNote("⚠️ Revise")).toBe("Confira o texto antes de aprovar.");
  });
});
