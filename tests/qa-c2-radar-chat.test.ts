// QA-C2 (frente F2): evento que passou não fica "subindo", pauta sem fonte é "ideia", "Pedi" x "Feito" no
// cartão e a troca da foto ancorada na cena certa (QA-S S-01/S-02).
import { describe, expect, it } from "vitest";
import { annotatePromises, isQueuedTool } from "../convex/lib/copilot";
import { mentionsTheme } from "../convex/lib/theme";
import { originForNina, sceneOfMedia } from "../convex/lib/imageAi";
import { doneText } from "../convex/lib/messaging/core";
import { findingDeadline, momentumOf, pautaClass, type JudgeCandidate } from "../convex/lib/trendJudge";

const NOW = Date.parse("2026-11-30T15:00:00-03:00");
const DAY = 86400000;

describe("A3: evento que já passou", () => {
  it("achado de evento com data passada não vira pauta; futuro e 'até dia X' têm prazo", () => {
    expect(findingDeadline({ text: "Festival Burger na Praça", date: "2026-11-26" }, true, NOW)).toBeNull();
    expect(findingDeadline({ text: "Festival Burger na Praça", date: "2026-12-05" }, true, NOW)).toBe(Date.parse("2026-12-05T23:00:00-03:00"));
    expect(findingDeadline({ text: "Feira segue até 13 de dezembro", date: "2026-11-20" }, true, NOW)).toBe(Date.parse("2026-12-13T23:00:00-03:00"));
    // Notícia (não evento) com data passada continua valendo por uns dias.
    expect(findingDeadline({ text: "Smash com crosta é o pedido do mês", date: "2026-11-26" }, false, NOW)).toBeGreaterThan(NOW + 4 * DAY);
  });

  it("evento com prazo vencido esfria (nunca 'subindo')", () => {
    const c: JudgeCandidate = {
      key: "e",
      label: "Festival",
      kind: "evento",
      velocity: 0.4,
      deadline: NOW - DAY,
      web: true,
      evidence: [{ source: "a", term: "", detail: "", date: "2026-11-29" }],
    };
    expect(momentumOf(c, NOW)).toBe("esfriando");
    expect(momentumOf({ ...c, deadline: NOW + DAY }, NOW)).toBe("subindo");
  });
});

describe("M5: em alta só com fonte", () => {
  const base = { deadline: NOW + DAY, momentum: "subindo" as const };
  it("prior do nicho sem link é ideia; com link é em alta; vencida ou esfriando sai", () => {
    expect(pautaClass({ ...base, kind: "nicho", evidence: [{}] }, NOW)).toBe("ideia");
    expect(pautaClass({ ...base, kind: "nicho", evidence: [{ url: "https://g1.globo.com/x" }] }, NOW)).toBe("em_alta");
    expect(pautaClass({ ...base, kind: "busca", evidence: [{}] }, NOW)).toBe("em_alta");
    expect(pautaClass({ ...base, kind: "evento", deadline: NOW - 1, evidence: [{ url: "https://a" }] }, NOW)).toBe("passou");
    expect(pautaClass({ ...base, kind: "evento", momentum: "esfriando", evidence: [{ url: "https://a" }] }, NOW)).toBe("passou");
    expect(pautaClass({ ...base, kind: "evento", evidence: [{ url: "https://a", detail: "Festival reuniu 20 hamburguerias no dia 26/11" }] }, NOW)).toBe("passou");
    expect(pautaClass({ ...base, kind: "evento", evidence: [{ url: "https://a", detail: "Festival acontece no dia 05/12" }] }, NOW)).toBe("em_alta");
  });
});

describe("M2: o cartão diz 'Pedi' quando só entrou na fila", () => {
  it("job na fila x ação feita na hora", () => {
    expect(isQueuedTool("gerar_arte")).toBe(true);
    expect(isQueuedTool("melhorar_foto")).toBe(true);
    expect(isQueuedTool("aprovar_post")).toBe(false);
    expect(doneText("a Nina está criando a arte", true)).toBe("⏳ Pedi: a Nina está criando a arte.");
    expect(doneText("legenda trocada")).toBe("✅ Feito: legenda trocada.");
  });
});

describe("S-01/S-02: a foto nova entra na cena onde a original está agora", () => {
  const post = { format: "carrossel", takes: [{ mediaId: "a" }, { mediaId: "b" }, { mediaId: "c" }, { mediaId: "d" }] };
  it("posição pedida se ainda é ela; reordenado: acha pela foto; sumiu: não troca", () => {
    expect(sceneOfMedia(post, 1, "b")).toBe(1);
    expect(sceneOfMedia({ ...post, takes: [{ mediaId: "b" }, { mediaId: "a" }, { mediaId: "c" }, { mediaId: "d" }] }, 1, "b")).toBe(0);
    expect(sceneOfMedia(post, 1, "z")).toBeNull();
    // Carrossel com slides gravados: vale a ordem dos slides.
    expect(sceneOfMedia({ ...post, slides: [{ mediaId: "d" }, { mediaId: "a" }, { mediaId: "b" }] }, 3, "d")).toBe(0);
  });

  it("S-04: versão de foto de banco de imagens continua marcada para a Nina", () => {
    expect(originForNina({ derivation: "melhorada_ia", enhancement: "luz_cor", tags: ["banco de imagens"] })).toMatch(/banco de imagens/);
    expect(originForNina({ derivation: "melhorada_ia", enhancement: "luz_cor" })).toMatch(/luz e cor ajustadas/);
  });
});

describe("M6 e S-12", () => {
  it("oferta que o dono está cadastrando agora não gera o Obs. de promessa", () => {
    const answer = "Sobre os 10% de desconto no Pix que você mencionou, o cartão para salvar essa oferta continua aí em cima.";
    expect(annotatePromises(answer, "hambúrguer artesanal")).toBe(answer);
    // Prometer ao cliente sem cadastro continua com o aviso.
    expect(annotatePromises("Hoje tem 10% de desconto no Pix pra todo mundo!", "hambúrguer artesanal")).toMatch(/Obs\./);
  });

  it('"smash duplo pra sexta a noite": o dia não é o assunto', () => {
    expect(mentionsTheme("Smash duplo no papel kraft", "smash duplo pra sexta a noite")).toBe(true);
  });
});
