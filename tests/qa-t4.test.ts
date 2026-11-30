// T4 · fluxo de postagem pelo Telegram: lógica pura das correções (conversas reais de 29/11 e eval).
import { describe, expect, it } from "vitest";
import { asksTrackedLink, dropUnbackedDone, isCancelText, okToPostHint, reviseNote, UNBACKED_DONE_MESSAGE } from "../convex/lib/copilot";
import { confirmMessages, noDash, previewMessages, replyMessages, staleCardText } from "../convex/lib/messaging/core";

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

  it("clique num cartão sem ação pendente responde o estado do post e o próximo passo", () => {
    const out = { ok: true, message: "Esta ação já foi resolvida.", already: true, cancelled: true };
    expect(confirmMessages(out, { kind: "confirmar", messageId: "m" })).toEqual([
      { kind: "text", text: expect.stringMatching(/foi cancelado/) },
    ]);
    const post = { title: "Noite do hambúrguer", status: "agendado", when: "sex., 04/12, 19:00" };
    expect(confirmMessages({ ...out, cancelled: false, post }, { kind: "cancelar", messageId: "m" })[0]).toMatchObject({
      text: "Esse cartão já foi resolvido: o post *“Noite do hambúrguer”* está agendado para sex., 04/12, 19:00. Para mudar, é só me dizer o novo horário.",
    });
    expect(staleCardText({ title: "X", status: "aprovacao" }, true)).toMatch(/^Esse cartão foi cancelado: o post \*“X”\* segue esperando o seu OK/);
    expect(staleCardText({ title: "X", status: "publicado" }, false)).toMatch(/já foi publicado/);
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
  it("o link vai junto dos botões (WhatsApp: foto + 1 mensagem; T9 Telegram: tudo na foto)", () => {
    const out = previewMessages(p, "p1", "https://app/previa/t", "whatsapp");
    expect(out).toHaveLength(2);
    expect(out[1]).toMatchObject({ kind: "buttons", body: expect.stringContaining("https://app/previa/t") });
    const tg = previewMessages(p, "p1", "https://app/previa/t", "telegram");
    expect(tg).toHaveLength(1);
    expect(tg[0]).toMatchObject({ kind: "image", caption: expect.stringContaining("https://app/previa/t") });
  });
  it("agendado diz o estado em vez de perguntar o que fazer", () => {
    const out = previewMessages({ ...p, status: "agendado" }, "p1", "l", "whatsapp");
    expect(out.at(-1)).toMatchObject({ body: expect.stringMatching(/Já está agendado/) });
    expect(previewMessages({ ...p, status: "agendado" }, "p1", "l", "telegram")[0]).toMatchObject({ caption: expect.stringMatching(/Já está agendado/) });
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

describe('T4: "ok" ao aviso de post esperando OK', () => {
  const notice = "📝 A Nina deixou um post esperando o seu OK: *“Smash duplo”*. Veja a prévia e decida pelos botões.";
  const shown = [{ id: "p1", title: "Smash duplo" }];
  it("vira orientação de aprovar_post daquele post", () => {
    expect(okToPostHint("ok", notice, shown)).toMatch(/aprovar_post com post_id=p1/);
    expect(okToPostHint("👍", notice, shown)).toBeTruthy();
  });
  it("fora desse caso, nada", () => {
    expect(okToPostHint("como foi a semana?", notice, shown)).toBeNull();
    expect(okToPostHint("ok", "Seu resumo do dia: 3 avaliações novas.", shown)).toBeNull();
    expect(okToPostHint("ok", notice, [...shown, { id: "p2", title: "Brunch" }])).toBeNull();
  });
});

describe("T4: sem travessão no canal", () => {
  it("vira vírgula; intervalo sem espaço fica", () => {
    expect(noDash("não tenho o link agora — ele chega aqui")).toBe("não tenho o link agora, ele chega aqui");
    expect(noDash("das 11h–15h")).toBe("das 11h–15h");
    const [m] = replyMessages({ content: "Agendado — sexta 19h.", status: "ok", pending: null }, "m", "telegram");
    expect(m).toEqual({ kind: "text", text: "Agendado, sexta 19h." });
  });
});

describe("T4: link do post não vira link rastreado", () => {
  it("só com WhatsApp/rastreado no pedido", () => {
    expect(asksTrackedLink("me manda o link da noite do hambúrguer")).toBe(false);
    expect(asksTrackedLink("Me manda o link da publicação")).toBe(false);
    expect(asksTrackedLink("gera o link de whatsapp do smash")).toBe(true);
    expect(asksTrackedLink("quero o link rastreado")).toBe(true);
  });
});
