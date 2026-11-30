// QA-T8: achados abertos do QA (promessa na geração, chamada solta, Lia, temas por nicho, contexto do chat).
import { describe, expect, it } from "vitest";
import { finalStrip, strictFindingsIn, type GuardProfile } from "../convex/lib/promiseGuard";
import { fixDanglingWhatsapp, scrubPlaceholderPhones } from "../convex/lib/text";
import { classifyHeuristic, heuristicReply, replyIssues, reviewExcerpt } from "../convex/lib/heuristics";
import { THEMES_BY_FAMILY, themeFamily, themesForNiche } from "../convex/lib/reviewThemes";
import { THEME_LABEL } from "../lib/agents";
import { captionIsRequest } from "../convex/lib/messaging/core";
import { isApproveQuestion, isSoftApproval } from "../convex/lib/chatGuards";
import { threadPostsLine } from "../convex/lib/copilot";

const PROFILE: GuardProfile = { goal: "receber mais pedidos diretos (sem comissão)", ctas: { whatsapp: "+55 41 99999-0000" }, offers: [], facts: [] };

describe("L04: o post novo nunca é gravado com a promessa", () => {
  it("gancho que era só a promessa ganha o substituto, nunca volta ao original", () => {
    const pieces = [
      { id: "legenda", text: "Smash na chapa, do jeito de sempre. Ganhe um refri na compra do combo!" },
      { id: "gancho", text: "Ganhe um refri hoje!" },
      { id: "cta", text: "Peça pelo WhatsApp" },
    ];
    const out = finalStrip(pieces, PROFILE, { gancho: "Smash na chapa", cta: "Chama no WhatsApp" });
    expect(out.find((p) => p.id === "gancho")?.text).toBe("Smash na chapa");
    expect(out.find((p) => p.id === "legenda")?.text).toBe("Smash na chapa, do jeito de sempre.");
    expect(strictFindingsIn(out, PROFILE)).toEqual([]);
  });

  it("substituto com promessa também não entra; peça vazia no original continua vazia", () => {
    const out = finalStrip(
      [
        { id: "gancho", text: "Frete grátis só hoje" },
        { id: "corte1", text: "" },
      ],
      PROFILE,
      { gancho: "Ganhe frete", corte1: "Smash" },
    );
    expect(out).toEqual([
      { id: "gancho", text: "" },
      { id: "corte1", text: "" },
    ]);
  });

  it("a peça esvaziada pela reescrita recebe o substituto quando o original tinha texto", () => {
    const out = finalStrip([{ id: "gancho", text: "" }], PROFILE, { gancho: "Batata rústica" }, [{ id: "gancho", text: "Ganhe batata" }]);
    expect(out[0].text).toBe("Batata rústica");
  });
});

describe("chamada do WhatsApp sem verbo", () => {
  const fix = (caption: string, cta = "Peça pelo WhatsApp") => fixDanglingWhatsapp(scrubPlaceholderPhones(caption), cta);

  it("linha que sobrou só com o pedaço vira chamada inteira", () => {
    expect(fix("Saiu agora.\n\n📲 No WhatsApp: (41) 99999-0000")).toBe("Saiu agora.\n\n📲 Peça pelo nosso WhatsApp do perfil");
    expect(fix("Saiu agora.\n\nWhatsApp: (41) 99999-0000")).toBe("Saiu agora.\n\nPeça pelo nosso WhatsApp do perfil");
    expect(fix("Saiu agora. No WhatsApp (41) 99999-0000", "Chama no WhatsApp")).toBe("Saiu agora. Chama no nosso WhatsApp do perfil");
  });

  it("chamada que já tem verbo fica como está", () => {
    expect(fix("Saiu agora.\n\nPeça pelo WhatsApp: (41) 99999-0000")).toBe("Saiu agora.\n\nPeça pelo nosso WhatsApp do perfil");
    expect(fix("Chama no WhatsApp (41) 99999-0000 e garante o seu!")).toBe("Chama no nosso WhatsApp do perfil e garante o seu!");
    expect(fixDanglingWhatsapp("Peça pelo WhatsApp +55 41 98765-4321")).toBe("Peça pelo WhatsApp +55 41 98765-4321");
  });
});

describe("C15: legenda da foto pelo chat", () => {
  it("só pedido vai para o Assistente; descrição fica na galeria", () => {
    for (const c of ["foto do balcao hj", "Smash de hoje", "vitrine nova 😍", "balcão arrumado"]) expect(captionIsRequest(c)).toBe(false);
    for (const c of ["faz um post com essa", "usa no reel do smash", "posta hoje à noite", "dá pra usar no carrossel?", "quero um reel com ela"])
      expect(captionIsRequest(c)).toBe(true);
  });
});

describe("chat: botão de aprovar e post renomeado", () => {
  it("'ta bom' e parecidos são aprovação em tom de comentário; pedido e 'não' não são", () => {
    for (const q of ["ta bom", "Tá bom!", "ficou top", "gostei", "ficou ótimo assim", "show"]) expect(isSoftApproval(q)).toBe(true);
    for (const q of ["ta bom mas muda o título", "não gostei", "liberou limite", "kkk", "faz outro"]) expect(isSoftApproval(q)).toBe(false);
  });

  it("só a pergunta de aprovar pede o botão Aprovar", () => {
    expect(isApproveQuestion("Boa! Quer que eu aprove o Smash da semana agora?")).toBe(true);
    expect(isApproveQuestion("Posso aprovar o Reel?")).toBe(true);
    expect(isApproveQuestion("Quer que eu peça à Nina um post novo?")).toBe(false);
    expect(isApproveQuestion("Quer aprovar o Smash ou o Combo?")).toBe(false);
  });

  it("post renomeado nesta conversa aparece com o título de agora, o antigo e o id", () => {
    const line = threadPostsLine(
      ["p2", "p1", undefined, "p1"],
      ["Título alterado. ✏️ Mudei:\n• Título: “Bastidores da chapa” → “Chapa pegando fogo”"],
      [
        { id: "p1", title: "Chapa pegando fogo", status: "aprovacao", format: "reel" },
        { id: "p2", title: "Combo da semana", status: "agendado", format: "carrossel" },
      ],
    );
    expect(line).toBe("“Chapa pegando fogo” (antes “Bastidores da chapa”), reel, esperando OK, post_id=p1; “Combo da semana”, carrossel, agendado, post_id=p2");
    expect(threadPostsLine([], [], [])).toBeUndefined();
  });
});

describe("N15: temas das avaliações por nicho", () => {
  it("comida mantém os temas de sempre; salão, loja e oficina ganham os deles; desconhecido cai no genérico", () => {
    expect(themesForNiche("hamburgueria artesanal")).toContain("sabor");
    expect(themesForNiche("salão de beleza")).toEqual(expect.arrayContaining(["resultado", "agendamento", "higiene", "profissional", "geral"]));
    expect(themesForNiche("salão de beleza")).not.toContain("sabor");
    expect(themesForNiche("loja de roupas")).toEqual(expect.arrayContaining(["produto", "variedade", "troca"]));
    expect(themesForNiche("oficina mecânica")).toEqual(expect.arrayContaining(["resultado", "prazo"]));
    expect(themeFamily("estúdio de yoga")).toBe("geral");
    expect(themesForNiche("estúdio de yoga").at(-1)).toBe("geral");
  });

  it("o classificador sem modelo acha o tema do salão (antes caía em Geral)", () => {
    const c = classifyHeuristic("Marquei às 14h e só fui atendida 15h. A escova não durou nem um dia.", 2, "salão de beleza");
    expect(c.themes).toEqual(expect.arrayContaining(["agendamento", "resultado"]));
    expect(c.themes).not.toContain("sabor");
    // Sem nicho: o comportamento antigo (comida).
    expect(classifyHeuristic("O lanche chegou frio", 2).themes).toContain("entrega");
  });

  it("todo tema de todo nicho tem rótulo na tela", () => {
    for (const f of ["comida", "beleza", "tecnico", "varejo", "geral"] as const) for (const t of THEMES_BY_FAMILY[f]) expect(THEME_LABEL[t]).toBeTruthy();
  });
});

describe("L13: a resposta da Lia cita o problema concreto", () => {
  it("o trecho é a frase com o problema, nas palavras da pessoa", () => {
    expect(reviewExcerpt("Gosto muito do lugar. Mas o lanche chegou frio e amassado.", ["entrega"])).toBe("“mas o lanche chegou frio e amassado”");
    expect(reviewExcerpt("Ok.", [])).toBe("");
  });

  it("o determinístico cita o trecho e passa na trava do caso concreto", () => {
    const r = { source: "google", rating: 2, sentiment: "negativo", themes: ["entrega"], text: "Gosto muito do lugar. O lanche chegou frio e amassado." };
    const draft = heuristicReply(r, null);
    expect(draft).toMatch(/“o lanche chegou frio e amassado”/);
    expect(replyIssues(draft, r)).not.toContain("sem_caso_concreto");
  });
});
