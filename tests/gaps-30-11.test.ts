import { describe, expect, it } from "vitest";
import type { Doc } from "../convex/_generated/dataModel";
import { deterministicInsights } from "../convex/davi";
import { autoReplyNotice } from "../convex/lib/autonomy";
import { linkMessage } from "../convex/lib/clicks";
import { fairRatingComparison } from "../convex/lib/copilot";
import { emailNoticeLink, emailNoticeText } from "../convex/lib/emailNotice";
import { giftPromiseIn } from "../convex/lib/giftPromise";
import { feedImagesMissing, instagramErrorText, profileTextOf } from "../convex/lib/instagram";
import { knowledgeBlock } from "../convex/lib/learning";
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

describe("A9 · comparação do chat usa a nota das telas", () => {
  it("prefere a nota oficial do Google e o número oficial de avaliações", () => {
    const out = fairRatingComparison(
      "Bora",
      [{ source: "google", total: 6, averageRating: 3.67, rating: 4.3, official: { count: 210 } }],
      [{ name: "Rival", rating: 4.5, reviewCount: 300 }],
    );
    expect(out.ranking.find((r) => r.voce)).toMatchObject({ nota: 4.3, avaliacoes: 210 });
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

describe("M2 · erro do Instagram em texto de dono", () => {
  it("traduz os mais comuns e esconde o JSON", () => {
    const expired = 'Instagram HTTP 400: {"error":{"message":"Error validating access token","type":"OAuthException","code":190}}';
    expect(instagramErrorText(expired)).toMatch(/expirou\. Reconecte/);
    expect(instagramErrorText('Instagram HTTP 403: {"error":{"message":"(#10) Application does not have permission","code":10}}')).toMatch(/falta permissão/);
    expect(instagramErrorText('Instagram HTTP 400: {"error":{"message":"The aspect ratio is not supported.","code":36003}}')).toMatch(/recusou a mídia/);
    expect(instagramErrorText("Instagram: tempo esgotado (20s)")).toMatch(/não respondeu/);
    const generic = instagramErrorText('Instagram HTTP 400: {"error":{"message":"Invalid parameter","type":"OAuthException","code":100}}');
    expect(generic).toMatch(/recusou a publicação/);
    expect(generic).not.toMatch(/[{}]|HTTP/);
    expect(instagramErrorText("nenhuma imagem pública para publicar.")).toBe("nenhuma imagem pública para publicar");
  });
});

describe("M3 · regra de cortesia não vira oferta pública", () => {
  const knowledge = [
    { kind: "oferta", text: "Cortesia: batata frita para clientes que tiveram problema com o pedido" },
    { kind: "oferta", text: "Terça do smash por R$ 39" },
  ];
  it("prompts e trava de post só veem a oferta pública; a Lia vê a regra com o rótulo certo", () => {
    expect(knowledgeBlock(knowledge)).not.toMatch(/Cortesia/);
    expect(knowledgeBlock(knowledge)).toMatch(/Terça do smash/);
    expect(knowledgeBlock(knowledge, { serviceRules: true })).toMatch(/REGRAS DE ATENDIMENTO[^\n]*\n- Cortesia/);
    expect(profileTextOf({ goal: "", ctas: {} }, knowledge)).not.toMatch(/Cortesia/);
    expect(profileTextOf({ goal: "", ctas: {} }, knowledge, { serviceRules: true })).toMatch(/Cortesia/);
  });
});

describe("M13 · aviso por e-mail sem texto de chat", () => {
  it("tira as frases de botão/resposta e aponta o app", () => {
    const text = "O post “Smash” está pronto.\nToque em Aprovar e publicar na prévia ou me diga 'publica agora'.\nQuer mudar algo? É só me dizer.";
    expect(emailNoticeText(text)).toBe("O post “Smash” está pronto.");
    expect(emailNoticeLink("https://app.x/", "p1")).toEqual({ href: "https://app.x/estudio", label: "Abrir em Posts" });
    expect(emailNoticeLink("https://app.x").href).toBe("https://app.x/");
    expect(emailNoticeText("Toque em Aprovar.")).toBe("Tem uma novidade esperando por você no app.");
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
