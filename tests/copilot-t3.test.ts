// Casos reais do Telegram (29/11, @boracomer_bot): "Aprovado" respondido com "Post aprovado." sem nenhuma
// ferramenta; "Pode antecipar" saindo com "Não consegui montar uma resposta" depois de 3 erros de data.
import { describe, expect, it } from "vitest";
import {
  brtIso,
  buildSystemPrompt,
  dropUnbackedDone,
  emptyAnswerFallback,
  nowLine,
  UNBACKED_DONE_MESSAGE,
  writeErrorHint,
} from "../convex/lib/copilot";

// 29/11/2026 17:05 em Brasília = 20:05 UTC.
const NOW = Date.UTC(2026, 10, 29, 20, 5);

describe("relógio no prompt", () => {
  it("diz a data e a hora de Brasília, com o formato do reagendar_post", () => {
    expect(brtIso(NOW)).toBe("2026-11-29T17:05");
    expect(nowLine(NOW)).toMatch(/domingo, 29\/11\/2026.*17:05/);
    expect(buildSystemPrompt({ name: "X", niche: "y", neighborhood: "z", city: "w" }, { now: NOW })).toContain("2026-11-29T17:05");
  });
});

describe("erro de ferramenta de escrita", () => {
  it("reagendar_post leva formato, agora e um exemplo de hoje às 19h", () => {
    expect(writeErrorHint("reagendar_post", NOW)).toMatchObject({ agora: "2026-11-29T17:05", exemplo: "2026-11-29T19:00 (às 19h)" });
    // Depois das 19h, o exemplo é amanhã.
    expect(writeErrorHint("reagendar_post", Date.UTC(2026, 10, 29, 23, 0)).exemplo).toMatch(/^2026-11-30T19:00/);
    expect(writeErrorHint("aprovar_post", NOW)).not.toHaveProperty("formato");
  });

  it("voltas acabaram sem texto: explica o erro da ferramenta", () => {
    expect(emptyAnswerFallback(false, { tool: "reagendar_post", erro: "use o formato AAAA-MM-DDTHH:MM (horário de Brasília)" })).toBe(
      // QA 30/11 (A5): o formato AAAA-MM-DD é para o modelo; o dono lê como dizer o horário.
      "Não consegui reagendar o post: não entendi o dia e a hora (diga, por exemplo, “sexta às 20h”).",
    );
    expect(emptyAnswerFallback(true)).toMatch(/cartão/);
    expect(emptyAnswerFallback(false)).toMatch(/reformular/);
  });
});

describe("ação alegada sem ferramenta", () => {
  it('"Aprovado" sem cartão nem execução não vira "Post aprovado."', () => {
    expect(dropUnbackedDone("Combinado! Post aprovado. Vou deixar tudo pronto para a publicação.", "Aprovado")).toBe(UNBACKED_DONE_MESSAGE);
    expect(dropUnbackedDone("Prontinho, reagendei para as 19h.", "pode antecipar pra hoje")).toBe(UNBACKED_DONE_MESSAGE);
  });

  it("pergunta de leitura passa intacta", () => {
    const answer = "Sim, o post foi publicado ontem às 19h e teve 120 curtidas (simulado).";
    expect(dropUnbackedDone(answer, "O post de ontem foi publicado?")).toBe(answer);
    expect(dropUnbackedDone("Aqui está: https://instagram.com/p/x", "Me manda o link da publicação")).toBe(
      "Aqui está: https://instagram.com/p/x",
    );
  });

  it("mantém o resto da resposta quando só uma frase alega", () => {
    expect(dropUnbackedDone("Post aprovado. O Reel da costela tem 3 cenas e legenda curta.", "aprova o reel")).toBe(
      `O Reel da costela tem 3 cenas e legenda curta. ${UNBACKED_DONE_MESSAGE}`,
    );
  });
});
