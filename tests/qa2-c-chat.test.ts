// @vitest-environment edge-runtime
/// <reference types="vite/client" />
// QA2-C (2ª rodada do chat): lote com tarefa na fila, falha da troca de fundo lembrando o post agendado,
// papel sem permissão, botão real do cartão, link no começo da frase, conferência que falhou e trava da arte.
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { internal } from "../convex/_generated/api";
import schema from "../convex/schema";
import {
  asksEnhanceAndBackground,
  asksIdentityChange,
  batchFollowUp,
  buildSystemPrompt,
  dropPrematureDone,
  identityDeniedReply,
  imageJobFailureText,
  photoFailurePostNote,
  roleLimitsLine,
} from "../convex/lib/copilot";
import { cardButtonsLabel, lastTurnLine, PENDING_CARD_REMINDER } from "../convex/lib/ambiguity";
import { artDescription, artRequestPolicy, FIDELITY_CHECK_FAILED, fidelityVerdict, mentionsProduct } from "../convex/lib/imageAi";
import { colorNamePt, identityPatchFromArgs, identitySummary } from "../convex/lib/brandKit";
import { emptyState, profileSavedValues } from "../convex/lib/onboardingProfile";

const modules = import.meta.glob("../convex/**/*.ts");
const biz = { name: "Bora Comer", niche: "hamburgueria", neighborhood: "Mercês", city: "Curitiba" };

describe("N1 · lote com tarefa na fila", () => {
  it("a tarefa da Nina sai como ⏳ Pedi e o cabeçalho separa feito de pedido", () => {
    const text = batchFollowUp([
      { tool: "melhorar_foto", status: "confirmada", message: "a Nina está trocando o fundo com IA" },
      { tool: "aprovar_post", status: "confirmada", message: "aprovado e agendado para sex., 04/12, 18:00" },
    ]);
    expect(text).toBe("Fiz 1 e pedi 1 de 2:\n1) ⏳ Pedi: a Nina está trocando o fundo com IA\n2) ✅ aprovado e agendado para sex., 04/12, 18:00");
    expect(text).not.toMatch(/Feito/);
  });

  it("sem fila continua \"Feito N de M\"", () => {
    expect(batchFollowUp([{ tool: "aprovar_post", status: "confirmada", message: "ok" }, { tool: "x", status: "erro", message: "hora inválida" }])).toBe(
      "Feito 1 de 2:\n1) ✅ ok\n2) ❌ não deu: hora inválida",
    );
  });

  it("\"melhora a foto, troca o fundo\" são duas ações; \"melhora o fundo\" é uma", () => {
    expect(asksEnhanceAndBackground("melhora a foto do burger, troca o fundo pra madeira e agenda pra sexta")).toBe(true);
    expect(asksEnhanceAndBackground("melhora essa foto e põe um fundo de tijolo")).toBe(true);
    expect(asksEnhanceAndBackground("melhora o fundo da foto")).toBe(false);
    expect(asksEnhanceAndBackground("troca o fundo pra madeira")).toBe(false);
    expect(asksEnhanceAndBackground("melhora a foto do burger")).toBe(false);
  });

  it("a falha da troca de fundo lembra o post agendado e oferece trocar ou manter", () => {
    const note = photoFailurePostNote([{ title: "Smash duplo na chapa", status: "agendado", when: "sex., 04/12, 18:00" }]);
    expect(note).toBe("O post “Smash duplo na chapa” continua agendado para sex., 04/12, 18:00 com a foto original. Quer manter assim ou prefere que eu tente trocar o fundo de novo?");
    expect(photoFailurePostNote([])).toBe("");
  });

  it("finishJob: troca de fundo falhou → aviso honesto + o post aprovado no mesmo cartão", async () => {
    const t = convexTest(schema, modules);
    const { jobId, threadId } = await t.run(async (ctx) => {
      const now = Date.now();
      const owner = await ctx.db.insert("users", { email: "dono@exemplo.com" });
      const businessId = await ctx.db.insert("businesses", {
        slug: "real",
        name: "Burger Real",
        isDemo: false,
        niche: "hamburgueria",
        city: "Curitiba, PR",
        neighborhood: "Centro",
        latitude: -25.4,
        longitude: -49.2,
        audience: "",
        tone: "",
        menuHighlights: [],
        ctas: {},
        goal: "",
      });
      await ctx.db.insert("memberships", { userId: owner, businessId, role: "dono", createdAt: now });
      const mediaId = await ctx.db.insert("media", {
        businessId,
        filename: "smash.jpg",
        contentType: "image/jpeg",
        kind: "image",
        status: "pronto",
        description: "Smash burger",
        createdAt: now,
      });
      const postId = await ctx.db.insert("posts", {
        businessId,
        origin: "manual",
        title: "Smash duplo na chapa",
        format: "foto",
        hook: "",
        takes: [],
        caption: "",
        hashtags: [],
        cta: { channel: "whatsapp", text: "" },
        audio: { kind: "original", name: "" },
        scheduledFor: Date.UTC(2026, 11, 4, 21),
        rationale: "",
        status: "agendado",
        render: { status: "preview" },
        createdAt: now,
      });
      const threadId = await ctx.db.insert("chatThreads", { businessId, userId: owner, title: "x", createdAt: now, updatedAt: now });
      const photoArgs = JSON.stringify({ media_id: mediaId, fundo: "mesa de madeira" });
      await ctx.db.insert("chatMessages", {
        threadId,
        role: "assistant",
        content: "Posso?",
        status: "ok",
        pendingActions: [
          { tool: "melhorar_foto", args: photoArgs, label: "Trocar o fundo", outcome: { status: "confirmada", message: "pedi", at: now } },
          { tool: "aprovar_post", args: JSON.stringify({ post_id: postId, quando: Date.UTC(2026, 11, 4, 21) }), label: "Aprovar", outcome: { status: "confirmada", message: "ok", at: now } },
        ],
        createdAt: now,
      });
      const jobId = await ctx.db.insert("copilotJobs", {
        businessId,
        userId: owner,
        threadId,
        tool: "melhorar_foto",
        args: photoArgs,
        label: "a Nina trocando o fundo da foto",
        status: "rodando",
        createdAt: now,
      });
      return { jobId, threadId };
    });
    await t.mutation(internal.copilot.finishJob, { jobId, ok: false, error: FIDELITY_CHECK_FAILED });
    const last = (await t.run((ctx) => ctx.db.query("chatMessages").collect())).filter((m) => m.threadId === threadId).at(-1)!;
    expect(last.content).toMatch(/^A Nina não conseguiu trocar o fundo da foto\. Não deu para conferir/);
    expect(last.content).toMatch(/nada foi cobrado/);
    expect(last.content).not.toMatch(/mexeu no produto/);
    expect(last.content).toMatch(/“Smash duplo na chapa” continua agendado para .* com a foto original\. Quer manter assim/);
  });
});

describe("N5/N9 · falhas de imagem", () => {
  it("conferência que não rodou não culpa a IA e devolve o orçamento", () => {
    expect(FIDELITY_CHECK_FAILED).toMatch(/Não deu para conferir/);
    expect(FIDELITY_CHECK_FAILED).toMatch(/não cobrei nada/);
    expect(FIDELITY_CHECK_FAILED).not.toMatch(/mexeu/);
    expect(fidelityVerdict({ motivo: "x" })).toBeNull();
    expect(fidelityVerdict("texto solto")).toBeNull();
  });

  it("uma voz só, sem repetir a frase", () => {
    const retry = "Deu um erro do meu lado.";
    expect(imageJobFailureText("gerar a arte", "Não consegui gerar a arte agora (não cobrei nada). Tente de novo em instantes.", retry)).toBe(
      "A Nina não conseguiu gerar a arte agora (nada foi cobrado). Tente de novo em instantes.",
    );
    expect(imageJobFailureText("gerar a arte", null, retry)).toBe("A Nina não conseguiu gerar a arte. Deu um erro do meu lado.");
    expect(imageJobFailureText("trocar o fundo da foto", "A IA mexeu no produto, então descartei", retry)).toBe(
      "A Nina não conseguiu trocar o fundo da foto. A IA mexeu no produto, então descartei.",
    );
  });
});

describe("N6 · trava da arte", () => {
  const terms = ["smash burger", "batata"];
  const blocked = (c: string, t = terms) => !artRequestPolicy(c, t, () => false).ok;
  it("itens comuns, em português ou inglês, não viram arte", () => {
    for (const c of ["porção de onion rings", "uns nuggets crocantes", "hot dog no capricho", "fries with cheese", "cachorro-quente prensado"])
      expect(blocked(c), c).toBe(true);
  });
  it("item do cardápio do negócio trava mesmo sem palavra genérica", () => {
    expect(blocked("um poke colorido", ["poke de salmão", "poke"])).toBe(true);
  });
  it("contexto puro continua passando", () => {
    expect(blocked("fundo de madeira rústica com clima de sexta")).toBe(false);
    expect(blocked("cartão com espaço para texto, tons quentes")).toBe(false);
    expect(blocked("fundo pro post da porção de onion rings")).toBe(false);
  });
});

describe("N7/N8 · papel sem permissão", () => {
  it("o prompt diz o que o papel não pode e quem pode, vindo das permissões", () => {
    const mk = roleLimitsLine("marketing")!;
    expect(mk).toMatch(/Identidade da Casa.*quem pode: Dono ou Gerente/);
    expect(mk).not.toMatch(/aprovar, agendar ou publicar/);
    const at = roleLimitsLine("atendimento")!;
    expect(at).toMatch(/aprovar, agendar ou publicar posts \(quem pode: Dono, Gerente ou Social media\)/);
    expect(at).toMatch(/ofereça só o que este papel pode fazer/);
    expect(roleLimitsLine("dono")).toBeNull();
    expect(roleLimitsLine("convidado")).toBeNull();
  });

  it("pedido de mudar a identidade ganha a linha específica e o bloco da marca não manda usar a ferramenta", () => {
    expect(asksIdentityChange("muda a cor da nossa marca pra rosa choque, a chefe deixou")).toBe(true);
    expect(asksIdentityChange("troca a fonte pra elegante")).toBe(true);
    expect(asksIdentityChange("qual a minha fonte?")).toBe(false);
    // Edição de post (o Social media pode): não é identidade.
    expect(asksIdentityChange("muda a cor do título do slide 2")).toBe(false);
    expect(asksIdentityChange("deixa o carrossel com fonte mais elegante")).toBe(false);
    expect(asksIdentityChange("coloca a logo no post")).toBe(false);
    expect(asksIdentityChange("troca a cor do post pra cor da marca")).toBe(true);
    const p = buildSystemPrompt(biz, { role: "marketing", request: "muda a cor da nossa marca pra rosa choque", brand: "Identidade: laranja." });
    expect(p).toMatch(/ESTA mensagem pede para mudar a Identidade da Casa e o papel "Social media" não permite/);
    expect(p).not.toMatch(/Para mudar cor, fontes, tom ou regras, use ajustar_identidade/);
    const dono = buildSystemPrompt(biz, { role: "dono", request: "muda a cor da nossa marca pra rosa choque", brand: "Identidade: laranja." });
    expect(dono).not.toMatch(/ESTA mensagem/);
    expect(dono).toMatch(/use ajustar_identidade/);
  });

  it("a recusa fixa diz o papel e quem pode, sem link", () => {
    const r = identityDeniedReply("marketing");
    expect(r).toMatch(/^Seu papel \(Social media\) não muda a Identidade da Casa/);
    expect(r).toMatch(/Quem pode é Dono ou Gerente/);
    expect(r).not.toMatch(/https?:|configuracoes|eu cuido/);
  });
});

describe("N3 · link no começo da frase", () => {
  it("não vira \"Https://\" quando há cartão pendente", () => {
    const out = dropPrematureDone("Abra o perfil aqui. https://boca.eval.test/configuracoes?aba=perfil é o link.", true);
    expect(out).toContain("https://boca.eval.test/configuracoes?aba=perfil");
    expect(out).not.toContain("Https://");
    expect(dropPrematureDone("certo, vou pedir à Nina.", true)).toBe("Vou pedir à Nina.");
  });
});

describe("N4 · botão que existe no cartão", () => {
  it("cartão \"quando publicar?\" aponta os 3 botões, não \"Confirmar\"", () => {
    const buttons = cardButtonsLabel({ choice: true, count: 1 });
    const line = lastTurnLine([], { label: "Aprovar “Brunch”: quando publicar?", state: "esperando", buttons })!;
    expect(line).toMatch(/Publicar agora, Agendar ou No horário sugerido/);
    expect(line).not.toMatch(/✅ Confirmar/);
    const reminder = PENDING_CARD_REMINDER("Aprovar “Brunch”: quando publicar?\n\nHorário sugerido pela Nina: ter.", buttons);
    expect(reminder).toBe("Falta só o seu toque: escolha no cartão acima (\"Aprovar “Brunch”: quando publicar?\") um dos botões: Publicar agora, Agendar ou No horário sugerido.");
    expect(cardButtonsLabel({ choice: false, count: 2 })).toBe("✅ Confirmar tudo");
    expect(PENDING_CARD_REMINDER("Trocar o fundo")).toMatch(/confirme em ✅ Confirmar no cartão acima/);
  });
});

// ---------- QA2-L (itens de chat) ----------

describe("QA2-L N-03 · cor trocada no chat", () => {
  it("#FF6347 tem nome próprio (antes virava \"laranja\" e o Assistente negou a troca)", () => {
    expect(colorNamePt("#FF6347")).toBe("vermelho-tomate");
    expect(colorNamePt("#C2410C")).toBe("laranja queimado");
  });
  it("o registro da troca diz o que ficou salvo, pelo nome", () => {
    const r = identityPatchFromArgs({ cor_principal: "#FF6347" }, null);
    expect("label" in r && r.label).toMatch(/vermelho-tomate \(#FF6347\)/);
  });
  it("ver_identidade avisa que são os valores salvos agora", () => {
    const s = identitySummary({ colors: { primary: "#FF6347" }, confirmed: true } as never);
    expect(s).toMatchObject({ atencao: expect.stringMatching(/salvos agora/) });
    expect(JSON.stringify(s)).toMatch(/vermelho-tomate/);
  });
});

describe("QA2-L N-05 · horário salvo", () => {
  it("perfil_do_negocio devolve o horário de funcionamento salvo", () => {
    const st = emptyState();
    st.profile.hours = [{ day: 2, open: 18 * 60, close: 23 * 60 }];
    st.status.hours = "entendido";
    expect(profileSavedValues(st).horario_de_funcionamento).toMatch(/18/);
    expect(profileSavedValues(emptyState()).horario_de_funcionamento).toBe("não informado");
  });
});

describe("QA2-L M4/N-08 · trava da arte ampliada", () => {
  const blocked = (c: string, t: string[] = []) => !artRequestPolicy(c, t, () => false).ok;
  it("doces, pet e beleza também travam", () => {
    for (const c of ["trufa de maracujá", "um pudim de leite", "bombom recheado", "calzone recheado aberto mostrando o queijo", "ração premium no pote", "petisco pro cachorro", "esmalte vermelho"])
      expect(blocked(c), c).toBe(true);
  });
  it("produto descrito como imagem não escapa por ser \"do post\"", () => {
    expect(blocked("arte da promoção da pizza calabresa com queijo derretendo")).toBe(true);
    expect(blocked("post do brigadeiro gourmet brilhando")).toBe(true);
    expect(blocked("fundo pro post do burger")).toBe(false);
  });
  it("a descrição da arte nunca grava o produto", () => {
    expect(artDescription("calzone recheado aberto mostrando o queijo", "Centro")).not.toMatch(/calzone|queijo|tema/);
    expect(artDescription("fundo pro post do burger", "Centro")).not.toMatch(/burger/);
    expect(artDescription("clima de sexta à noite", "Centro")).toMatch(/tema: clima de sexta/);
    expect(mentionsProduct("noite de poke", ["poke"])).toBe(true);
  });
});
