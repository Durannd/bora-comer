import { describe, expect, it } from "vitest";
import { choiceButtons, insistsOnFormat, parseFormatChoice, recommendFormat, suggestionText } from "../convex/lib/formatAdvice";
import type { Dossie } from "../convex/lib/dossie";
import { replyMessages, routeEvent } from "../convex/lib/messaging/core";

type View = Pick<Dossie, "instagram" | "avaliacoes" | "concorrentes">;
const ig = (rows: Array<["reel" | "carrossel" | "foto", number, number]>): View["instagram"] => ({
  followers: 1200,
  followersDelta: null,
  formatos: rows.map(([format, count, avgReach]) => ({ format, count, avgReach, avgInteractions: Math.round(avgReach / 10) })),
  melhorFormato: null,
  topPosts: [],
  melhoresHoras: [],
});
const empty: View = { instagram: null, avaliacoes: { elogios: [], reclamacoes: [], total: 0 }, concorrentes: [] };
const strongCarrossel: View = {
  ...empty,
  instagram: ig([
    ["carrossel", 6, 2100],
    ["foto", 5, 1000],
    ["reel", 2, 1200],
  ]),
  avaliacoes: { elogios: [{ tema: "sabor", count: 8 }], reclamacoes: [], total: 20 },
};
const lib = { images: 8, videos: 2 };

describe("recommendFormat (S1)", () => {
  it("carrossel forte e pedido de post → sugere carrossel com números", () => {
    const r = recommendFormat(strongCarrossel, { formato: "post", tema: "smash" }, lib);
    expect(r).toMatchObject({ recomendado: "carrossel", confianca: "alta", alternativaAoPedido: true });
    expect(r.motivos[0]).toBe("nos seus posts analisados, carrosséis tiveram 2,1x o alcance médio dos posts de foto");
    expect(r.motivos.join(" ")).toMatch(/8 avaliações elogiam o sabor/);
  });

  it("Reel com carrossel forte → sugere carrossel (nunca cita Stories nos números)", () => {
    const r = recommendFormat(strongCarrossel, { formato: "reel" }, lib);
    expect(r).toMatchObject({ recomendado: "carrossel", alternativaAoPedido: true });
    expect(r.motivos.join(" ")).not.toMatch(/stor/i);
    const text = suggestionText(r, { formato: "reel", tema: "reel do smash" });
    expect(text).toMatch(/Um carrossel de “smash” costuma/);
    expect(text).toMatch(/^Posso fazer o Reel, sim!/);
    expect(text).toMatch(/Qual prefere\?$/);
    expect(choiceButtons({ pedido: "reel", recomendado: r.recomendado })).toEqual(["Fazer carrossel", "Manter Reel"]);
  });

  it("dados fracos (diferença pequena, poucos posts) → não sugere", () => {
    const weak: View = {
      ...empty,
      instagram: ig([
        ["carrossel", 3, 1100],
        ["foto", 3, 1000],
        ["reel", 1, 5000],
      ]),
    };
    const r = recommendFormat(weak, { formato: "post" }, lib);
    expect(r.alternativaAoPedido).toBeUndefined();
    expect(r.recomendado).toBe("foto");
  });

  it("sem dado nenhum → recomenda o pedido, confiança baixa", () => {
    const r = recommendFormat(empty, { formato: "reel" }, lib);
    expect(r).toMatchObject({ recomendado: "reel", confianca: "baixa" });
    expect(r.alternativaAoPedido).toBeUndefined();
  });

  it("motivo de concorrente só entra sem 2 fatos numéricos, e o exemplo da demo é marcado", () => {
    const v: View = {
      ...strongCarrossel,
      concorrentes: [{ id: "c1", name: "Brasa Burger", forcas: [], formatos: ["Carrossel de lançamento"], pontoFraco: null, notas: "" }],
    };
    expect(recommendFormat(v, { formato: "post" }, lib, new Set(["c1"])).motivos.join(" ")).not.toMatch(/Brasa/);
    const weakIg: View = { ...v, instagram: null };
    expect(recommendFormat(weakIg, { formato: "post" }, lib, new Set(["c1"])).motivos).toContain(
      "Brasa Burger (exemplo) se destaca com carrosséis",
    );
  });

  it("concorrente com Reels sozinho (sem número) não basta", () => {
    const v: View = {
      ...empty,
      concorrentes: [{ id: "c", name: "Burger X", forcas: [], formatos: ["Reels de bastidor"], pontoFraco: null, notas: "" }],
    };
    const r = recommendFormat(v, { formato: "carrossel" }, lib);
    expect(r.alternativaAoPedido).toBeUndefined();
  });

  it("pedido igual ao recomendado → não sugere", () => {
    const r = recommendFormat(strongCarrossel, { formato: "carrossel" }, lib);
    expect(r.recomendado).toBe("carrossel");
    expect(r.alternativaAoPedido).toBeUndefined();
  });

  it("dados a favor do Reel e pedido de Reel → cria direto", () => {
    const v: View = {
      ...empty,
      instagram: ig([
        ["reel", 4, 3000],
        ["carrossel", 4, 1000],
      ]),
    };
    const r = recommendFormat(v, { formato: "reel" }, lib);
    expect(r).toMatchObject({ recomendado: "reel", confianca: "media" });
    expect(r.alternativaAoPedido).toBeUndefined();
  });

  it("biblioteca sem vídeo → não recomenda Reel (nem sugere trocar um Reel pedido)", () => {
    const v: View = {
      ...empty,
      instagram: ig([
        ["reel", 4, 3000],
        ["carrossel", 4, 1000],
        ["foto", 3, 900],
      ]),
    };
    const noVideo = { images: 6, videos: 0 };
    const r = recommendFormat(v, { formato: "post" }, noVideo);
    expect(r.recomendado).not.toBe("reel");
    const asked = recommendFormat(v, { formato: "reel" }, noVideo);
    expect(asked.recomendado).not.toBe("reel");
    expect(asked.alternativaAoPedido).toBeUndefined();
  });

  it("sem formato pedido → nunca é alternativa", () => {
    expect(recommendFormat(strongCarrossel, {}, lib).alternativaAoPedido).toBeUndefined();
  });
});

describe("resposta à sugestão e insistência (S1)", () => {
  const c = { pedido: "reel" as const, recomendado: "carrossel" as const };
  it.each([
    ["Fazer carrossel", "recomendado"],
    ["pode ser carrossel", "recomendado"],
    ["1", "recomendado"],
    ["faz o carrossel em vez do Reel", "recomendado"],
    ["Manter Reel", "pedido"],
    ["mantém", "pedido"],
    ["2", "pedido"],
    ["não, quero Reel", "pedido"],
    ["não quero carrossel", "pedido"],
    ["sim", null],
    ["faz um carrossel do brunch", null],
    ["quero um Reel do brunch", null],
    ["pode ser carrossel com as fotos de ontem", null],
    ["e as avaliações de ontem?", null],
  ])("%s → %s", (text, want) => {
    expect(parseFormatChoice(text, c)).toBe(want);
  });

  it.each([
    ["faz um Reel do smash", false],
    ["quero Reel mesmo", true],
    ["só Reel", true],
    ["faz só um Reel do smash", true],
    ["tem que ser carrossel", true],
  ])("insiste? %s → %s", (text, want) => {
    const formato = /carrossel/i.test(text) ? "carrossel" : "reel";
    expect(insistsOnFormat(text, formato)).toBe(want);
  });
});

describe("botões da sugestão no canal (S1)", () => {
  it("a pergunta leva os botões Fazer/Manter, e o clique vira o texto da escolha", () => {
    const out = replyMessages(
      {
        content: "Posso fazer o Reel, sim! Qual prefere?",
        status: "ok",
        pending: null,
        formatChoice: { pedido: "reel", recomendado: "carrossel" },
      },
      "m1",
      "telegram",
    );
    expect(out).toHaveLength(1);
    const msg = out[0];
    if (msg.kind !== "buttons") throw new Error("sem botões");
    expect(msg.body).toMatch(/Qual prefere/);
    expect(msg.buttons.map((b) => b.title)).toEqual(["Fazer carrossel", "Manter Reel"]);
    const route = routeEvent({ kind: "button", payload: { replyId: msg.buttons[1].id } }, { candidates: 1, hasCurrent: true });
    expect(route).toEqual({ type: "text", text: "Manter Reel" });
    expect(parseFormatChoice("Manter Reel", { pedido: "reel", recomendado: "carrossel" })).toBe("pedido");
    expect(routeEvent({ kind: "button", payload: { replyId: "fz:hack" } }, { candidates: 1, hasCurrent: true })).toEqual({
      type: "stale_button",
    });
  });
});
