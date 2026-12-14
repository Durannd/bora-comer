// Funções puras das correções do E2E: plural, caminho de volta do link mágico, passo do "Fazer por mim"
// e o convite de collab na voz do dono.
import { describe, expect, it } from "vitest";
import { collabBrief, collabProblems } from "../convex/parcerias";
import { markDelegatedStep } from "../convex/lib/plan";
import { summaryText } from "../convex/lib/workOrders";
import { errorMessage, GENERIC_ERROR, UserError } from "../lib/errors";
import { countOrNone, plural, pluralWord } from "../lib/plural";
import { safeRedirectPath } from "../lib/redirect";

describe("plural", () => {
  it("1 no singular; 0 e 2+ no plural", () => {
    expect(plural(1, "post", "posts")).toBe("1 post");
    expect(plural(2, "corte", "cortes")).toBe("2 cortes");
    expect(plural(0, "avaliação", "avaliações")).toBe("0 avaliações");
    expect(plural(1.5, "post", "posts")).toBe("1,5 posts");
    expect(pluralWord(1, "foto", "fotos")).toBe("foto");
    expect(countOrNone(0, "avaliação", "avaliações", "nenhuma avaliação")).toBe("nenhuma avaliação");
  });
  it("resumo da OS não diz “Só 0 avaliações” nem “1 avaliações”", () => {
    const w = (reviews: number, mentions: number) => ({ from: 0, to: 1, reviews, mentions, complaints: 0 });
    expect(summaryText("embalagem", w(10, 3), w(0, 0), "poucos_dados")).toMatch(/^Nenhuma avaliação desde a mudança/);
    expect(summaryText("embalagem", w(10, 3), w(1, 0), "poucos_dados")).toMatch(/^Só 1 avaliação desde a mudança \(nenhuma sobre/);
  });
});

describe("safeRedirectPath (link mágico volta ao link original)", () => {
  it("aceita caminhos relativos do site", () => {
    expect(safeRedirectPath("/plano")).toBe("/plano");
    expect(safeRedirectPath("/escuta?filtro=pendentes#x")).toBe("/escuta?filtro=pendentes#x");
    expect(safeRedirectPath("/ordens/abc/imprimir")).toBe("/ordens/abc/imprimir");
  });
  it("tira o ?code= do link mágico e resolve /entrar?next=", () => {
    expect(safeRedirectPath("/plano?code=123&x=1")).toBe("/plano?x=1");
    expect(safeRedirectPath("/entrar?next=/plano")).toBe("/plano");
    expect(safeRedirectPath("/entrar?next=https://mal.com")).toBe("/");
  });
  it("bloqueia open redirect", () => {
    for (const bad of [
      "https://mal.com",
      "//mal.com",
      "/\\mal.com",
      "/\\/mal.com",
      "javascript:alert(1)",
      " //mal.com",
      "/a\nb",
      "mal.com/plano",
      "",
      undefined,
      42,
      `/${"a".repeat(600)}`,
    ])
      expect(safeRedirectPath(bad)).toBe("/");
  });
});

describe("markDelegatedStep", () => {
  const s = (...texts: string[]) => texts.map((text) => ({ text, done: false }));
  it("marca o passo que cita o agente", () => {
    expect(markDelegatedStep(s("Grave os cortes", "Peça à Nina o roteiro", "Publique"), "nina").map((x) => x.done)).toEqual([
      false,
      true,
      false,
    ]);
  });
  it("sem citação, marca o primeiro pedido; sem pedido, o primeiro aberto", () => {
    expect(markDelegatedStep(s("Leia", "Gere o rascunho"), "lia").map((x) => x.done)).toEqual([false, true]);
    expect(markDelegatedStep(s("Leia", "Ajuste"), "lia").map((x) => x.done)).toEqual([true, false]);
    expect(markDelegatedStep([{ text: "x", done: true }], "lia")).toEqual([{ text: "x", done: true }]);
  });
});

describe("convite de collab na voz do dono", () => {
  const p = { businessName: "Bora Comer", niche: "hamburgueria", neighborhood: "Mercês", creatorName: "Ana", whatsapp: "(41) 99999-0000" };
  it("sem oferta: só convida para conversar, sem prometer nada", () => {
    const text = collabBrief({ ...p, offers: [] });
    expect(text).toMatch(/Aqui é do Bora Comer/);
    expect(text).toMatch(/conversar sobre uma parceria/);
    expect(collabProblems(text, [])).toEqual([]);
    expect(text).not.toMatch(/cach[eê]|permuta|por nossa conta|R\$/i);
  });
  it("com oferta: cita a oferta cadastrada e passa na trava", () => {
    const text = collabBrief({ ...p, offers: ["Rodízio de burger por conta da casa para criadores convidados"] });
    expect(text).toMatch(/Rodízio de burger por conta da casa/);
    expect(collabProblems(text, ["Rodízio de burger por conta da casa para criadores convidados"])).toEqual([]);
  });
  it("adapta o convite para loja e serviço", () => {
    expect(collabBrief({ ...p, businessType: "produtos_fisicos", offers: [] })).toMatch(/combina com a loja/);
    expect(collabBrief({ ...p, businessType: "produtos_fisicos", offers: [] })).toMatch(/conhecer a loja/);
    const service = collabBrief({ ...p, businessType: "servicos", offers: [] });
    expect(service).toMatch(/combina com o negócio/);
    expect(service).toMatch(/conhecer o nosso trabalho/);
    expect(service).not.toMatch(/conhecer a casa/);
  });
  it("trava promessas fora das ofertas e voz de assistente", () => {
    expect(collabProblems("Pagamos cachê de R$ 300 e o consumo é por nossa conta.", [])).toEqual(
      expect.arrayContaining(["cachê", "valor em R$", "consumo por conta da casa"]),
    );
    expect(collabProblems("Topa uma permuta?", [])).toContain("permuta");
    expect(collabProblems("Oi! Sou a Nina, assistente do Bora Comer.", [])).toContain("voz de assistente");
    expect(collabProblems("Ganhe 20% de desconto", [])).toEqual(expect.arrayContaining(["desconto"]));
  });
});

describe("errorMessage", () => {
  it("mostra o texto de UserError (erro do navegador já amigável) e esconde Error comum", () => {
    expect(errorMessage(new UserError("Não consegui gerar as imagens."))).toBe("Não consegui gerar as imagens.");
    expect(errorMessage(new Error("[CONVEX M(businesses:update)] Server Error"))).toBe(GENERIC_ERROR);
  });
});
