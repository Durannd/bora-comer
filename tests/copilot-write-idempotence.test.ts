// @vitest-environment edge-runtime
/// <reference types="vite/client" />
// Toda ferramenta de escrita do copiloto passa duas vezes por describeWrite: na proposta (args do modelo)
// e no clique (args já montados no cartão). Se a proposta transforma os args e a revalidação não aceita o
// próprio resultado, o clique falha ou perde o pedido (casos reais: reagendar_post com `quando` já em
// número; "faz um Reel" virando roteiro genérico porque o formato estava em `extras`).
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import schema from "../convex/schema";
import { WRITE_TOOLS } from "../convex/lib/copilot";

const modules = import.meta.glob("../convex/**/*.ts");

/** "AAAA-MM-DDTHH:MM" em Brasília, daqui a `hours` horas. */
const brtIn = (hours: number) => new Date(Date.now() + hours * 3600000 - 3 * 3600000).toISOString().slice(0, 16);

async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const now = Date.now();
    const owner = await ctx.db.insert("users", { email: "dono@exemplo.com" });
    const businessId = await ctx.db.insert("businesses", {
      slug: "real",
      features: { personagem: true },
      name: "Burger Real",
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
      isDemo: false,
      salesWallet: { address: "BPixnFDoW8A7rbJYvvK3PpPu5gEQNFYdHKPUZdHnu7pX", cluster: "devnet", connectedBy: "manual", token: "USDC", updatedAt: now },
    });
    await ctx.db.insert("memberships", { userId: owner, businessId, role: "dono", createdAt: now });
    const threadId = await ctx.db.insert("chatThreads", { businessId, userId: owner, title: "t", createdAt: now, updatedAt: now });
    const actionId = await ctx.db.insert("actions", {
      businessId,
      kind: "operacional",
      title: "Trocar a embalagem",
      detail: "",
      priority: 3,
      dueLabel: "hoje",
      status: "aberta",
      steps: [{ text: "passo", done: false }],
      createdAt: now,
    });
    const signalId = await ctx.db.insert("signals", {
      businessId,
      source: "google",
      kind: "review",
      author: "x",
      rating: 5,
      text: "Lanche ótimo",
      date: now,
      analyzed: true,
      replyDraft: "Obrigado pela visita!",
    });
    const trendId = await ctx.db.insert("trends", {
      businessId,
      label: "chuva",
      kind: "clima",
      evidence: [],
      scores: { velocity: 1, relevance: 1, mediaFit: 1, shelfLife: 1, safety: 1 },
      score: 1,
      deadline: now + 86400000,
      angle: "",
      rationale: "",
      status: "ativa",
      createdAt: now,
    });
    const mediaId = await ctx.db.insert("media", {
      businessId,
      filename: "a.jpg",
      contentType: "image/jpeg",
      kind: "image",
      status: "pronto",
      createdAt: now,
    });
    for (let i = 0; i < 3; i++)
      await ctx.db.insert("media", { businessId, filename: `b${i}.jpg`, contentType: "image/jpeg", kind: "image", status: "pronto", createdAt: now });
    const post = (status: "aprovacao" | "agendado") =>
      ctx.db.insert("posts", {
        businessId,
        origin: "manual",
        title: `post ${status}`,
        format: "foto",
        hook: "",
        takes: [],
        caption: "",
        hashtags: [],
        cta: { channel: "whatsapp", text: "" },
        audio: { kind: "original", name: "" },
        scheduledFor: now + 86400000,
        rationale: "",
        status,
        render: { status: "preview" },
        createdAt: now,
      });
    const pendingPost = await post("aprovacao");
    const scheduledPost = await post("agendado");
    // M2: Reel com as 3 opções de música da Nina (trocar_musica).
    const track = (n: number, mood: "animada" | "calma" | "emotiva") => ({ audioId: `a${n}`, title: `Faixa ${n}`, artist: `Artista ${n}`, trending: n === 1, mood });
    const reelPost = await ctx.db.insert("posts", {
      businessId,
      origin: "manual",
      title: "reel com música",
      format: "reel",
      hook: "",
      takes: [],
      caption: "",
      hashtags: [],
      cta: { channel: "whatsapp", text: "" },
      audio: { kind: "em_alta", name: "Faixa 1", ig: track(1, "animada"), options: [track(1, "animada"), track(2, "calma"), track(3, "emotiva")] },
      scheduledFor: now + 86400000,
      rationale: "",
      status: "aprovacao",
      render: { status: "preview" },
      createdAt: now,
    });
    const runId = await ctx.db.insert("visibilityRuns", {
      businessId,
      engine: "x",
      status: "pronto",
      samplesPerPrompt: 1,
      prompts: [],
      recommendations: [{ title: "Responder dúvidas no FAQ", detail: "", owner: "nina", impact: 1, effort: 1 }],
      createdAt: now,
    });
    await ctx.db.insert("stories", { businessId, askedBy: owner, etapa: "aprovacao", pedido: "story do smash", titulo: "Smash", versao: 1, createdAt: now, updatedAt: now });
    const win = { from: now, to: now, reviews: 0, mentions: 0, complaints: 0 };
    const workOrderId = await ctx.db.insert("workOrders", {
      businessId,
      number: 1,
      title: "Batata murcha",
      detail: "",
      steps: [],
      owner: "cozinha",
      shift: "todos",
      dueAt: now,
      theme: "comida",
      evidence: [],
      why: "",
      status: "aberta",
      history: [],
      reevaluateDays: 7,
      baseline: win,
      retries: 0,
      createdAt: now,
    });
    const competitorId = await ctx.db.insert("competitors", {
      businessId,
      name: "Smash do Largo",
      neighborhood: "Largo",
      rating: 4.5,
      reviewCount: 100,
      postsPerWeek: 4,
      topFormats: [],
      strengths: [],
      notes: "",
      origin: "seed",
      sources: [],
      updatedAt: now,
    });
    await ctx.db.insert("integrations", { businessId, provider: "google_places", cipherText: "x", status: "ok", updatedAt: now });
    // QA-T6: carrossel com 2 cortes (editar_post, refazer_cena).
    const comboPost = await ctx.db.insert("posts", {
      businessId,
      origin: "manual",
      title: "combo",
      format: "carrossel",
      hook: "Combo da semana",
      takes: [
        { mediaId, start: 0, end: 3, overlay: "Smash" },
        { mediaId, start: 0, end: 3, overlay: "Batata" },
      ],
      caption: "Combo da semana. Peça pelo WhatsApp",
      hashtags: ["#combo"],
      cta: { channel: "whatsapp", text: "Peça pelo WhatsApp" },
      audio: { kind: "original", name: "" },
      scheduledFor: now + 86400000,
      rationale: "",
      status: "aprovacao",
      render: { status: "preview" },
      createdAt: now - 3 * 86400000, // fora da trava de "já tem um roteiro assim hoje"
    });
    const knowledgeId = await ctx.db.insert("knowledge", { businessId, kind: "oferta", text: "Combo da casa", createdAt: now });
    // Ravi Close: item do catálogo vivo (atualizar_catalogo por nome, criar_checkout por id).
    const catalogItemId = await ctx.db.insert("catalogItems", {
      businessId,
      name: "Smash duplo",
      kind: "produto",
      priceCents: 3290,
      currency: "BRL",
      availability: "disponivel",
      active: true,
      source: "manual",
      createdAt: now,
      updatedAt: now,
    });
    // "desfazer": a última ação confirmada na conversa.
    await ctx.db.insert("chatMessages", {
      threadId,
      role: "assistant",
      content: "Feito",
      status: "ok",
      createdAt: now,
      toolCalls: [{ name: "adicionar_conhecimento", args: JSON.stringify({ tipo: "oferta", texto: "Combo da casa" }), status: "confirmada" }],
    });
    return { knowledgeId, threadId, actionId, signalId, trendId, mediaId, pendingPost, scheduledPost, reelPost, comboPost, runId, workOrderId, competitorId, catalogItemId };
  });
  return { t, ids };
}

type Ids = Awaited<ReturnType<typeof setup>>["ids"];

/** Args como o modelo manda (texto), um caso por ferramenta de escrita. */
function modelArgs(ids: Ids): Record<string, Array<Record<string, unknown>>> {
  return {
    marcar_acao_feita: [{ acao_id: ids.actionId }],
    aprovar_resposta: [{ avaliacao_id: ids.signalId }, { avaliacao_id: ids.signalId, texto: "Valeu demais, volte sempre!" }],
    criar_rascunho_post: [
      {},
      { tema: "noite de tecnologia", formato: "reel" },
      { tendencia_id: ids.trendId, formato: "carrossel", objetivo: "venda", com_personagem: true },
      { formato: "post", fotos: `${ids.mediaId}` },
      { formato: "post", fotos: "as fotos do balcão" },
    ],
    criar_story: [{ pedido: "story do smash" }, { pedido: "story", foto: `${ids.mediaId}`, texto: "Hoje tem smash" }],
    mudar_story: [{ instrucao: "mais animado" }, { foto: "outra", tirar_complemento: true }],
    aprovar_story: [{}],
    cancelar_story: [{}],
    registrar_no_diario: [{ texto: "Acabou a costela" }],
    rodar_agente: [{ agente: "lia" }],
    adicionar_conhecimento: [{ tipo: "fato", texto: "Abre às 18h" }],
    adicionar_ao_plano: [{ medicao_id: ids.runId, indice: 0 }],
    aprovar_post: [{ post_id: ids.pendingPost }],
    publicar_agora: [{ post_id: ids.scheduledPost }],
    rejeitar_post: [{ post_id: ids.pendingPost }, { post_id: ids.scheduledPost }, { post_id: ids.scheduledPost, voltar_para_fila: true }],
    editar_legenda: [{ post_id: ids.pendingPost, legenda: "Smash duplo saindo agora, chega mais!" }],
    editar_post: [
      { post_id: ids.comboPost, onde: "2", texto: "Batata rústica" },
      { post_id: ids.comboPost, hashtags_por: "#smash", hashtags_tirar: "#combo" },
      { post_id: ids.comboPost, titulo: "Combo especial" },
      { post_id: ids.comboPost, onde: "segundo", mover_para: 1 },
      { post_id: ids.scheduledPost, hashtags_por: "#agendado" },
    ],
    mudar_formato: [{ post_id: ids.comboPost, formato: "reel" }],
    refazer_cena: [{ post_id: ids.comboPost, onde: "2", pedido: "refaz a cena 2" }],
    refazer_video: [{ post_id: ids.reelPost, pedido: "mais elegante" }, { post_id: ids.reelPost }],
    melhorar_foto: [{ media_id: ids.mediaId }, {}, { post_id: ids.comboPost, onde: "2" }],
    gerar_arte: [{ tema: "fundo com chuva fina no bairro" }, { tema: "noite de sexta", post_id: ids.comboPost, onde: "capa" }],
    mudar_estilo: [{ post_id: ids.pendingPost, estilo: "comanda" }, { post_id: ids.pendingPost, estilo: "proximo", pedido: "deixa mais moderno" }],
    trocar_musica: [
      { post_id: ids.reelPost, musica: "proxima" },
      { post_id: ids.reelPost, musica: "sem_musica" },
      { post_id: ids.reelPost, musica: "emotiva" },
    ],
    reagendar_post: [{ post_id: ids.scheduledPost, quando: brtIn(3) }],
    gerar_link_whatsapp: [{ post_id: ids.scheduledPost }],
    mover_ordem_servico: [{ os_id: ids.workOrderId, status: "em_andamento" }],
    coletar_avaliacoes: [{ fonte: "google_places" }],
    medir_visibilidade_ia: [{}],
    gerar_contra_ataque: [{ concorrente_id: ids.competitorId }],
    responder_pergunta_ia: [{ pergunta: "Onde comer hambúrguer no Centro?" }, {}],
    dispensar_tendencia: [{ tendencia_id: ids.trendId }],
    convidar_pessoa: [{ email: "Cozinha@Exemplo.com", papel: "operacao", whatsapp: "(41) 99999-0000" }],
    definir_autonomia: [{ tipo: "post", modo: "automatico" }],
    ajustar_avisos: [{ modo: "resumo_diario", hora: "19" }, { hora: 8 }],
    definir_canal: [{ canal: "automatico" }],
    lembrar_preferencia: [{ texto: "Nunca postar antes das 10h" }],
    ajustar_identidade: [{ cor_principal: "#556B2F" }, { fontes: "elegante", nao_faca: "fundo bagunçado" }],
    mudar_horario: [
      { quando: "amanhã", sempre: false, fecha: "15h", avisar: true },
      { quando: "terça a domingo", sempre: true, abre: "18:00", fecha: "23:30" },
    ],
    salvar_endereco: [{ endereco: "Rua XV de Novembro, 123, Centro" }],
    salvar_telefone: [{ telefone: "(41) 3322-4455" }],
    salvar_politica: [{ tipo: "entrega", texto: "não fazemos entrega" }, { tipo: "troca", texto: "troca só em 7 dias" }],
    criar_oferta: [{ oferta: "Combo smash por R$ 39,90", validade: "amanhã" }, { oferta: "Batata em dobro" }],
    tirar_da_base: [{ item_id: ids.knowledgeId }],
    desfazer: [{}],
    adicionar_concorrente: [{ nome: "Brasa Burger", instagram: "@brasa.burger", site: "brasaburger.com.br" }],
    atualizar_catalogo: [
      // Fato como o modelo manda (reais), item existente por nome e item novo sendo criado.
      { nome: "Smash duplo", disponibilidade: "acabou", observacao: "acabou o smash" },
      { nome: "smash", preco_reais: 34.9, estoque: 12 },
      { nome: "Milk-shake de ovomaltine", tipo: "produto", preco_reais: 18.5, disponibilidade: "disponivel" },
    ],
    criar_checkout: [{ item_id: ids.catalogItemId, quantidade: 2 }, { nome: "smash duplo", origem: "whatsapp" }],
    configurar_loja: [{ modo: "vitrine" }, { template: "editorial", movimento: "minimo" }],
  };
}

describe("ferramentas de escrita: a revalidação do clique aceita os args do cartão", () => {
  it("cobre toda ferramenta de escrita", async () => {
    const { ids } = await setup();
    expect(Object.keys(modelArgs(ids)).sort()).toEqual([...WRITE_TOOLS].sort());
  });

  it("proposta → ok → mesma proposta com os args do cartão → mesmo rótulo e mesmos args", async () => {
    const { t, ids } = await setup();
    for (const [tool, cases] of Object.entries(modelArgs(ids))) {
      for (const args of cases) {
        const first = await t.query(internal.copilot.proposeWrite, { threadId: ids.threadId, tool, args: JSON.stringify(args) });
        expect(first, `${tool} ${JSON.stringify(args)}`).not.toHaveProperty("erro");
        if ("erro" in first || "sugestao" in first) continue;
        const again = await t.query(internal.copilot.proposeWrite, { threadId: ids.threadId, tool, args: JSON.stringify(first.args) });
        expect(again, `${tool} (clique) ${JSON.stringify(first.args)}`).not.toHaveProperty("erro");
        if ("erro" in again || "sugestao" in again) continue;
        expect(again.label, tool).toBe(first.label);
        expect(again.args, tool).toEqual(first.args);
      }
    }
  });

  it('I2: "gera uma foto do burger" não vira cartão: volta com as alternativas (produto sempre real)', async () => {
    const { t, ids } = await setup();
    const out = await t.query(internal.copilot.proposeWrite, {
      threadId: ids.threadId,
      tool: "gerar_arte",
      args: JSON.stringify({ tema: "gera uma foto do burger" }),
    });
    expect(out).toHaveProperty("erro");
    expect((out as { erro: string }).erro).toMatch(/Não crio burger do zero.*1\. .*2\. .*3\. faço uma arte de fundo/);
  });

  it("pedido de Reel com fotos escolhidas mantém formato e fotos no clique", async () => {
    const { t, ids } = await setup();
    const first = await t.query(internal.copilot.proposeWrite, {
      threadId: ids.threadId,
      tool: "criar_rascunho_post",
      args: JSON.stringify({ formato: "reel", fotos: ids.mediaId as Id<"media"> }),
    });
    expect(first).toMatchObject({ args: { extras: { format: "reel", formatoPedido: "reel", mediaIds: [ids.mediaId] } } });
  });

  it("F13: Reel com o personagem citado: vai Reel sem formato dito, com o personagem citado (não o ativo)", async () => {
    const { t, ids } = await setup();
    const { otherId } = await t.run(async (ctx) => {
      const thread = await ctx.db.get(ids.threadId);
      const businessId = thread!.businessId;
      await ctx.db.insert("characters", { businessId, config: { name: "Seu Bora" }, active: true, updatedAt: 1 });
      const otherId = await ctx.db.insert("characters", { businessId, config: { name: "Personagem 4" }, active: false, updatedAt: 2 });
      return { otherId };
    });
    const first = await t.query(internal.copilot.proposeWrite, {
      threadId: ids.threadId,
      tool: "criar_rascunho_post",
      args: JSON.stringify({ com_personagem: true, personagem: "personagem 4" }),
    });
    expect(first).toMatchObject({ args: { extras: { comPersonagem: true, format: "reel", formatoPedido: "reel", characterId: otherId } } });
    expect((first as { label: string }).label).toMatch(/com o personagem “Personagem 4”/);
    const carrossel = await t.query(internal.copilot.proposeWrite, {
      threadId: ids.threadId,
      tool: "criar_rascunho_post",
      args: JSON.stringify({ com_personagem: true, formato: "carrossel" }),
    });
    expect((carrossel as { label: string }).label).toMatch(/só aparece no Reel/);
    expect(carrossel).toMatchObject({ args: { extras: { format: "carrossel" } } });
  });
});
