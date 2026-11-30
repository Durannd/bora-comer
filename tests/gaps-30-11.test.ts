import { describe, expect, it } from "vitest";
import type { Doc } from "../convex/_generated/dataModel";
import { deterministicInsights } from "../convex/davi";
import { autoReplyNotice } from "../convex/lib/autonomy";
import { linkMessage } from "../convex/lib/clicks";
import { giftPromiseIn } from "../convex/lib/giftPromise";
import { feedImagesMissing } from "../convex/lib/instagram";
import { nurtureSeries } from "../convex/lib/nurture";
import { delegateCap } from "../convex/lib/plan";
import { ctaDefaultText } from "../convex/lib/postEdit";
import { themeAskText } from "../convex/lib/theme";
import { deterministicCheck } from "../convex/lib/promiseGuard";
import { computeStats } from "../convex/lib/stats";
import { selectBatch } from "../convex/lib/triage";
import { collabProblems } from "../convex/parcerias";

const profile = { goal: "", ctas: {}, offers: [], facts: [] };

describe("A2 · brinde 'por nossa conta' numa lista só", () => {
  it("o brinde só passa se estiver no cadastro", () => {
    expect(giftPromiseIn("A próxima é por nossa conta!", "")).toBe("por nossa conta");
    expect(giftPromiseIn("Sobremesa por conta da casa", "")).toBe("por conta da casa");
    expect(giftPromiseIn("A próxima é por nossa conta!", "Na compra de 2, a batata sai por nossa conta")).toBeNull();
    // "na faixa de preço" é descrição, não brinde.
    expect(giftPromiseIn("Pratos na faixa de R$ 30", "")).toBeNull();
  });

  it("a trava de publicação bloqueia o brinde fora do cadastro", () => {
    const blocked = deterministicCheck("Sobremesa por conta da casa nesta sexta.", profile).filter((f) => f.verdict === "inventada");
    expect(blocked.map((f) => f.label)).toContain("por conta da casa");
    const ok = deterministicCheck("Sobremesa por conta da casa nesta sexta.", { ...profile, offers: ["Sobremesa por conta da casa às sextas"] });
    expect(ok.every((f) => f.verdict !== "inventada")).toBe(true);
  });

  it("o lote de elogios da Escuta pula o brinde", () => {
    const signal = { _id: "s1", businessId: "b", source: "google", kind: "review", rating: 5, sentiment: "positivo", text: "Amei!", replyDraft: "Valeu! A próxima é por nossa conta." };
    const { approve, skipped } = selectBatch([{ id: "s1", signal }], { businessId: "b", profileText: "" });
    expect(approve).toEqual([]);
    expect(skipped[0].reason).toMatch(/brinde/);
  });

  it("o convite de parceria usa a mesma lista", () => {
    expect(collabProblems("O consumo é na faixa, pode vir!", [])).toContain("consumo por conta da casa");
  });
});

describe("A4 · aviso da autonomia de respostas", () => {
  it("diz aprovada e onde publicar, nunca 'respondi'", () => {
    const text = autoReplyNotice("resposta_positiva", { rating: 5, source: "google", replyDraft: "Obrigado!" });
    expect(text).toMatch(/Deixei aprovada a resposta a um elogio \(5★ no Google\)/);
    expect(text).toMatch(/Falta publicar/);
    expect(text).not.toMatch(/respondi/i);
  });
});

describe("A7 · mensagem pronta do WhatsApp segue o nicho", () => {
  it("comida pede; salão quer saber mais", () => {
    expect(linkMessage({ origin: "bio", code: "abc", niche: "hamburgueria" })).toMatch(/quero fazer um pedido/);
    expect(linkMessage({ origin: "bio", code: "abc", niche: "salão de beleza" })).not.toMatch(/pedi/);
    expect(linkMessage({ origin: "post", title: "Corte novo", code: "abc", niche: "salão de beleza" })).toMatch(/quero saber mais/);
  });
});

describe("A8 · série da semana fora de comida", () => {
  const d = {
    tendencias: [{ label: "Look de verão", angle: "Mostre o look", score: 0.72 }],
    visibilidade: null,
    avaliacoes: { elogios: [] },
    instagram: null,
    benchmarks: {},
    links: { top: [] },
  } as unknown as Parameters<typeof nurtureSeries>[0];

  it("loja de roupas não lê prato/pedir nem score", () => {
    const all = JSON.stringify(nurtureSeries(d, { name: "Loja X", menuHighlights: ["Vestido midi"], niche: "loja de roupas" }));
    expect(all).not.toMatch(/prato|peça o|pedido|\/100/i);
    expect(all).toMatch(/fale sobre o Vestido midi pelo WhatsApp/);
  });

  it("comida mantém o chamado para pedir", () => {
    const s = nurtureSeries(d, { name: "Bora", menuHighlights: ["smash"], niche: "hamburgueria" });
    expect(s[3].title).toMatch(/peça o smash pelo WhatsApp/);
  });
});

describe("A9 · Davi compara a nota que as telas mostram, com vírgula", () => {
  it("usa a nota oficial e escreve 0,2 ponto (vírgula)", () => {
    const stats = computeStats([], 0);
    const competitors = [{ name: "Rival", rating: 4.5, strengths: ["rápido"] }] as unknown as Doc<"competitors">[];
    const out = deterministicInsights(stats, [], competitors, 4.3);
    const threat = out.find((i) => i.kind === "ameaca")!;
    expect(threat.title).toBe("Rival está 0,2 ponto acima na nota");
    expect(threat.metric).toBe("4,5 contra 4,3 no Google");
    expect(deterministicInsights(stats, [], competitors, 4.5).some((i) => i.kind === "ameaca")).toBe(false);
  });
});

describe("A10 · foto/carrossel precisa das imagens com texto antes de publicar", () => {
  it("post da Nina sem slides com gancho precisa; sem texto não; reel nunca", () => {
    expect(feedImagesMissing({ format: "foto", hook: "Smash novo", takes: [] })).toBe(true);
    expect(feedImagesMissing({ format: "foto", hook: "", takes: [{ overlay: "" }] })).toBe(false);
    expect(feedImagesMissing({ format: "carrossel", slides: [1, 2], slideImages: [1, 2] })).toBe(false);
    expect(feedImagesMissing({ format: "carrossel", slides: [1, 2], slideImages: [1] })).toBe(true);
    expect(feedImagesMissing({ format: "reel", hook: "x" })).toBe(false);
  });
});

describe("M5 · 'Peça' só para comida", () => {
  it("trocar o canal mantém o tom da chamada atual", () => {
    expect(ctaDefaultText("whatsapp", "Peça no iFood")).toBe("Peça pelo WhatsApp");
    expect(ctaDefaultText("whatsapp", "Chama no direct")).toBe("Chama no WhatsApp");
    expect(ctaDefaultText("site", "Agende pelo direct")).toBe("Saiba mais no site");
  });

  it("pergunta de tema sem mídia não fala de cardápio fora de comida", () => {
    expect(themeAskText("corte degradê", "barbearia")).toMatch(/nem item cadastrado de corte degradê/);
    expect(themeAskText("pão de queijo")).toMatch(/item do cardápio/);
  });
});

describe("M6 · Fazer por mim respeita o papel", () => {
  it("cada agente pede a permissão do pedido direto", () => {
    expect(delegateCap("nina")).toBe("conteudo_criar");
    expect(delegateCap("lia")).toBe("avaliacoes_responder");
    expect(delegateCap("davi")).toBe("agentes_rodar");
  });
});
