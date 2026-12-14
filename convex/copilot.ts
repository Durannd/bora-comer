// Copiloto Ravi: chat do dono com function calling (Gemini) sobre os dados do app.
// Leitura executa direto; escrita só vira proposta (cartão) e executa em confirmAction.
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction, internalMutation, internalQuery, type ActionCtx, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { DataModel, Doc, Id } from "./_generated/dataModel";
import type { GenericDatabaseReader } from "convex/server";
import { listActions } from "./actions";
import { applyCatalogFact, bestCatalogMatch, listCatalog } from "./catalog";
import { createCheckoutForItem } from "./close";
import { listData as listCompetitors } from "./competitors";
import { workSavedData } from "./impact";
import { listData as listInsights } from "./insights";
import { latestData as instagramLatest } from "./instagram";
import { integrationStatusList } from "./integrations";
import { listKnowledge } from "./knowledge";
import { listData as listCreators } from "./parcerias";
import { learningsForData, listData as listPosts } from "./posts";
import { recentData as recentRuns } from "./runs";
import { listSignals, signalStats } from "./signals";
import { listData as listTrends } from "./trends";
import { latestData as veraLatest } from "./vera";
import { GEMINI_MODEL, GeminiError, hasGemini, isRetryable } from "./lib/gemini";
import { hasLlm, llmJson } from "./lib/llm";
import { ANTHROPIC_MODEL, AnthropicError, anthropicChat, anthropicStream, hasAnthropic, toAnthropicTools, windowHistoryAnthropic, type AnthropicMessage } from "./lib/copilot_anthropic";
import type { ReputationStats } from "./lib/stats";
import { liftLabel } from "./lib/learning";
import {
  annotatePromises,
  buildFunctionDeclarations,
  compactRecentWork,
  dropPrematureDone,
  duplicatePostNotice,
  fixStrayDecimals,
  formatNumbersForModel,
  isSensitiveRequest,
  RECENT_DAYS,
  recentWorkLine,
  type RecentWorkInput,
  fairRatingComparison,
  followUpSuggestions,
  MAX_OUTPUT_TOKENS,
  trimToLastSentence,
  dropPhantomCardMention,
  metricSource,
  parseSse,
  reviewsNotice,
  buildSystemPrompt,
  toolsForBusiness,
  importanceLabel,
  compactReviews,
  isWriteTool,
  MAX_INPUT_CHARS,
  MAX_ITERATIONS,
  paginate,
  parseArgs,
  shouldSummarize,
  stripIds,
  short,
  summarizeResult,
  threadTitle,
  TOOL_NAMES,
  windowHistory,
  wrapUntrusted,
  type GeminiContent,
} from "./lib/copilot";
import { consumeBudget, EMPTY_LIBRARY_MESSAGE, LIBRARY_ANALYZING_MESSAGE, libraryProblem } from "./lib/protect";
import { authedMutation, docQuery, membershipOf, requireMember, STAFF, tenantMutation, tenantQuery, type Role, visibleToViewer } from "./lib/tenancy";
import { insertVisibilityAction } from "./vera";
import { profileTextFor } from "./businesses";
import { markApproved } from "./lib/approve";
import { accusatoryTerms, planPromises, publicReplyProblem } from "./lib/guards";
import { diaryFor, insertDiaryEntry } from "./diary";
import { diarySummary, MAX_DIARY_CHARS, mergeTags } from "./lib/diary";
import { usesIfood } from "./lib/vertical";

type ToolCall = NonNullable<Doc<"chatMessages">["toolCalls"]>[number];
type PendingAction = NonNullable<Doc<"chatMessages">["pendingAction"]>;

// ---------- API pública ----------
// Conversas são do usuário dentro do negócio: nem outro convidado da demo, nem outro membro, as lê.

export const threads = tenantQuery({
  args: {},
  handler: async (ctx, { businessId }) =>
    ctx.db
      .query("chatThreads")
      .withIndex("by_business_user", (q) => q.eq("businessId", businessId).eq("userId", ctx.tenant.userId))
      .order("desc")
      .take(30),
});

export const messages = docQuery(
  "chatThreads",
  "threadId",
)({
  args: {},
  handler: async (ctx, { threadId }) => {
    if (ctx.doc.userId !== ctx.tenant.userId) throw new ConvexError("Conversa não encontrada.");
    const rows = await ctx.db
      .query("chatMessages")
      .withIndex("by_thread", (q) => q.eq("threadId", threadId))
      .order("desc")
      .take(80);
    return rows.reverse().filter((m) => m.role !== "tool");
  },
});

export const send = tenantMutation({
  args: { threadId: v.optional(v.id("chatThreads")), text: v.string() },
  handler: async (ctx, { businessId, threadId, text }): Promise<{ threadId: Id<"chatThreads">; messageId: Id<"chatMessages"> }> => {
    const clean = text.trim();
    if (!clean) throw new ConvexError("Escreva uma pergunta.");
    if (clean.length > MAX_INPUT_CHARS) throw new ConvexError(`Mensagem longa demais (máximo de ${MAX_INPUT_CHARS} caracteres).`);
    const { userId } = ctx.tenant;

    const now = Date.now();
    let id = threadId;
    if (id) {
      const thread = await ctx.db.get(id);
      if (!thread || thread.businessId !== businessId || thread.userId !== userId) throw new ConvexError("Conversa não encontrada.");
      const last = await ctx.db
        .query("chatMessages")
        .withIndex("by_thread", (q) => q.eq("threadId", thread._id))
        .order("desc")
        .first();
      if (last?.status === "gerando" && now - last.createdAt < 120000) {
        throw new ConvexError("Ainda estou respondendo a última mensagem.");
      }
      await ctx.db.patch(thread._id, { updatedAt: now });
    } else {
      id = await ctx.db.insert("chatThreads", { businessId, userId, title: threadTitle(clean), createdAt: now, updatedAt: now });
    }
    await consumeBudget(ctx, businessId, 1);
    await ctx.db.insert("chatMessages", { threadId: id, role: "user", content: clean, status: "ok", createdAt: now });
    const messageId = await ctx.db.insert("chatMessages", {
      threadId: id,
      role: "assistant",
      content: "",
      status: "gerando",
      toolCalls: [],
      createdAt: now + 1,
    });
    await ctx.scheduler.runAfter(0, internal.copilot.respond, { messageId });
    return { threadId: id, messageId };
  },
});

/** Só a base de conhecimento é restrita à equipe (igual à tela Negócio); o resto segue a UI normal. */
const STAFF_TOOLS = new Set(["adicionar_conhecimento", "atualizar_catalogo", "criar_checkout"]);
const STAFF_ONLY_MESSAGE = "na demo pública a base de conhecimento fica bloqueada; crie sua conta para editar a do seu negócio";

/**
 * O dono confirma (ou recusa) a ação de escrita proposta pelo copiloto. Nunca lança depois de validar:
 * o resultado (ou o erro) fica gravado no próprio cartão e numa mensagem curta do assistente.
 */
export const confirmAction = authedMutation({
  args: { messageId: v.id("chatMessages"), accept: v.boolean() },
  handler: async (ctx, { messageId, accept }): Promise<{ ok: boolean; message: string }> => {
    const msg = await ctx.db.get(messageId);
    const thread = msg ? await ctx.db.get(msg.threadId) : null;
    // Mesma resposta para "não existe" e "não é seu": a conversa é do usuário que a abriu.
    if (!msg || !thread || thread.userId !== ctx.userId) throw new ConvexError("Conversa não encontrada.");
    const tenant = await requireMember(ctx, thread.businessId);
    if (!msg.pendingAction) throw new ConvexError("Não há ação pendente nesta mensagem.");
    if (msg.status === "gerando") throw new ConvexError("Espere eu terminar de responder para confirmar.");
    const pending = msg.pendingAction;
    if (pending.outcome) return { ok: pending.outcome.status !== "erro", message: "Esta ação já foi resolvida." };
    const calls = msg.toolCalls ?? [];
    const idx = calls.findIndex((c) => c.name === pending.tool && c.status === "aguardando_confirmacao");

    const finish = async (status: "confirmada" | "recusada" | "erro", message: string, followUp: string) => {
      const now = Date.now();
      const toolCalls = calls.map((c, i) => (i === idx ? { ...c, status, resultSummary: short(message, 120) } : c));
      await ctx.db.patch(messageId, {
        toolCalls,
        pendingAction: { ...pending, outcome: { status, message: short(message, 200), at: now } },
      });
      // Registro curto na conversa: o histórico (e o modelo, na próxima pergunta) sabe o que aconteceu.
      await ctx.db.insert("chatMessages", { threadId: thread._id, role: "assistant", content: followUp, status: "ok", createdAt: now });
      await ctx.db.patch(thread._id, { updatedAt: now });
    };

    if (!accept) {
      await finish("recusada", "cancelada pelo dono", "Cancelado.");
      return { ok: true, message: "Ação cancelada." };
    }
    let result: string;
    try {
      // Toda falha acontece ANTES da primeira escrita (validação, trava, orçamento): capturar é seguro.
      const demoCloseTool = tenant.business.isDemo && tenant.role === "convidado" && (pending.tool === "atualizar_catalogo" || pending.tool === "criar_checkout");
      if (STAFF_TOOLS.has(pending.tool) && !STAFF.includes(tenant.role) && !demoCloseTool) throw new ConvexError(STAFF_ONLY_MESSAGE);
      result = await executeWrite(ctx, tenant.businessId, tenant.role, pending.tool, parseArgs(pending.args), tenant.userId);
    } catch (error) {
      const reason = error instanceof ConvexError ? String(error.data) : "Não consegui concluir a ação agora. Tente de novo em instantes.";
      await finish("erro", reason, `Não deu: ${reason}`);
      return { ok: false, message: reason };
    }
    await finish("confirmada", result, `Feito: ${result}.`);
    return { ok: true, message: result };
  },
});

// ---------- Escrita (validação na proposta e execução na confirmação) ----------

const AGENT_FN = {
  lia: internal.lia.run,
  theo: internal.theo.run,
  davi: internal.davi.run,
  radar: internal.radar.run,
  maya: internal.maya.plan,
} as const;
const AGENT_LABEL: Record<string, string> = {
  lia: "Lia (escuta)",
  theo: "Theo (mercado)",
  davi: "Davi (diagnóstico)",
  radar: "Radar (tendências)",
  maya: "Maya (plano)",
};
const KNOWLEDGE_LABEL: Record<string, string> = { oferta: "oferta", fato: "fato", nao_fazer: "o que nunca dizer", historia: "história" };

type DbReader = GenericDatabaseReader<DataModel>;

async function catalogRowsFor(db: DbReader, businessId: Id<"businesses">): Promise<Doc<"catalogItems">[]> {
  return db
    .query("catalogItems")
    .withIndex("by_business_updated", (q) => q.eq("businessId", businessId))
    .take(200);
}

async function catalogItemFromArgs(
  db: DbReader,
  businessId: Id<"businesses">,
  args: Record<string, unknown>,
): Promise<Doc<"catalogItems"> | null> {
  const rows = await catalogRowsFor(db, businessId);
  const rawId = typeof args.item_id === "string" ? args.item_id : "";
  const id = rawId ? db.normalizeId("catalogItems", rawId) : null;
  if (id) {
    const found = await db.get(id);
    if (found?.businessId === businessId) return found;
  }
  const name = typeof args.nome === "string" ? args.nome : "";
  return name ? bestCatalogMatch(rows, name) : null;
}

function reaisToCents(value: unknown, label: string): number | undefined | { erro: string } {
  if (value === undefined || value === null || value === "") return undefined;
  const n = typeof value === "number" ? value : Number(String(value).replace(",", "."));
  if (!Number.isFinite(n) || n < 0 || n > 1000000) return { erro: `${label} inválido` };
  return Math.round(n * 100);
}

/** Confere a proposta contra o banco e devolve o rótulo construído pelo servidor (nunca texto do modelo). */
async function describeWrite(
  db: DbReader,
  businessId: Id<"businesses">,
  role: Role,
  tool: string,
  args: Record<string, unknown>,
  userId?: Id<"users">,
): Promise<{ label: string; args: Record<string, unknown> } | { erro: string; final?: boolean }> {
  const s = (k: string) => (typeof args[k] === "string" ? (args[k] as string).trim() : "");
  // Papel conferido na proposta E na confirmação (o modelo nunca escolhe o negócio nem o papel).
  // Na demo pública não existe dono: catálogo/checkout do Ravi Close ficam abertos para o convidado testar;
  // base de conhecimento continua bloqueada. Em negócio real, STAFF vale para todos.
  const business = await db.get(businessId);
  const demoCloseTool = business?.isDemo && role === "convidado" && (tool === "atualizar_catalogo" || tool === "criar_checkout");
  if (STAFF_TOOLS.has(tool) && !STAFF.includes(role) && !demoCloseTool) return { erro: STAFF_ONLY_MESSAGE, final: true };
  switch (tool) {
    case "marcar_acao_feita": {
      const id = db.normalizeId("actions", s("acao_id"));
      const a = id ? await db.get(id) : null;
      if (!a || a.businessId !== businessId) return { erro: "ação não encontrada; use um id de plano_da_semana" };
      if (a.status === "feita") return { erro: "essa ação já está feita" };
      return { label: `Marcar como feita: “${short(a.title, 120)}”`, args: { acao_id: a._id } };
    }
    case "aprovar_resposta": {
      const id = db.normalizeId("signals", s("avaliacao_id"));
      const sig = id ? await db.get(id) : null;
      if (!sig || sig.businessId !== businessId || sig.competitorId)
        return { erro: "avaliação não encontrada; use um id de buscar_avaliacoes" };
      const text = (s("texto") || sig.replyDraft || "").slice(0, 1200);
      if (!text) return { erro: "essa avaliação não tem rascunho; proponha o texto da resposta" };
      // Trava: resposta pública não promete o que não está nas ofertas nem julga ninguém (sem cartão).
      const problem = publicReplyProblem(text, await profileTextFor(db, businessId));
      if (problem) return { erro: problem };
      return {
        label: `Aprovar resposta à avaliação ${sig.rating ? `${sig.rating}★ ` : ""}do ${sig.source}: “${short(sig.text, 90)}”\n\nResposta: ${text}`,
        args: { avaliacao_id: sig._id, texto: text },
      };
    }
    case "criar_rascunho_post": {
      const media = (
        await db
          .query("media")
          .withIndex("by_business", (q) => q.eq("businessId", businessId))
          .collect()
      ).filter((m) => visibleToViewer(m.uploaderUserId, userId));
      const problem = libraryProblem({ total: media.length, ready: media.filter((m) => m.status === "pronto").length });
      if (problem) return { erro: problem, final: true };
      const out: Record<string, unknown> = {};
      let label = "Pedir à Nina um roteiro de post com a sua mídia real (custa 2 unidades do orçamento da demo)";
      if (s("tendencia_id")) {
        const id = db.normalizeId("trends", s("tendencia_id"));
        const t = id ? await db.get(id) : null;
        if (!t || t.businessId !== businessId) return { erro: "tendência não encontrada; use um id de tendencias" };
        out.tendencia_id = t._id;
        label += ` a partir da tendência “${short(t.label, 80)}”`;
      } else if (s("insight_id")) {
        const id = db.normalizeId("insights", s("insight_id"));
        const i = id ? await db.get(id) : null;
        if (!i || i.businessId !== businessId) return { erro: "insight não encontrado; use um id de insights" };
        out.insight_id = i._id;
        label += ` a partir do insight “${short(i.title, 80)}”`;
      }
      // Já feito: roteiro da mesma tendência/insight nos últimos dias não vira outro cartão.
      const recentPosts = await db
        .query("posts")
        .withIndex("by_business", (q) => q.eq("businessId", businessId).gte("createdAt", Date.now() - RECENT_DAYS * 86400000))
        .take(60);
      const dup = duplicatePostNotice(
        recentPosts
          .filter((p) => !p.createdByUserId || p.createdByUserId === userId)
          // Histórico de demonstração (seed, sem takes) não é roteiro da Nina.
          .map((p) => ({ ...p, history: p.takes.length === 0 })),
        { trendId: out.tendencia_id as string | undefined, insightId: out.insight_id as string | undefined },
      );
      if (dup) return { erro: dup };
      return { label, args: out };
    }
    case "registrar_no_diario": {
      const texto = s("texto").replace(/\s+/g, " ").slice(0, MAX_DIARY_CHARS);
      if (!texto) return { erro: "texto vazio: anote só o que o dono contou" };
      return { label: `Anotar no diário de hoje: “${texto}”`, args: { texto } };
    }
    case "rodar_agente": {
      const agente = s("agente");
      if (!(agente in AGENT_FN)) return { erro: "agente inválido (lia, theo, davi, radar ou maya)" };
      return { label: `Rodar agora: ${AGENT_LABEL[agente]}`, args: { agente } };
    }
    case "adicionar_conhecimento": {
      const tipo = s("tipo");
      const texto = s("texto").slice(0, 240);
      if (!(tipo in KNOWLEDGE_LABEL)) return { erro: "tipo inválido (oferta, fato, nao_fazer, historia)" };
      if (!texto) return { erro: "texto vazio" };
      return { label: `Adicionar à base de conhecimento (${KNOWLEDGE_LABEL[tipo]}): “${texto}”`, args: { tipo, texto } };
    }
    case "atualizar_catalogo": {
      const nome = s("nome").slice(0, 90);
      if (!nome) return { erro: "nome do item vazio" };
      const tipoRaw = s("tipo");
      const tipo = tipoRaw === "servico" ? "servico" : tipoRaw === "produto" ? "produto" : undefined;
      const disponibilidadeRaw = s("disponibilidade");
      const disponibilidade = ["disponivel", "acabou", "pausado"].includes(disponibilidadeRaw)
        ? (disponibilidadeRaw as "disponivel" | "acabou" | "pausado")
        : undefined;
      const preco = reaisToCents(args.preco_reais, "preço");
      if (preco && typeof preco === "object") return { erro: preco.erro };
      const sinal = reaisToCents(args.sinal_reais, "sinal");
      if (sinal && typeof sinal === "object") return { erro: sinal.erro };
      const estoque = args.estoque === undefined ? undefined : Math.round(Number(args.estoque));
      if (estoque !== undefined && (!Number.isFinite(estoque) || estoque < 0 || estoque > 100000)) return { erro: "estoque inválido" };
      const descricao = s("descricao").slice(0, 320) || undefined;
      const observacao = s("observacao").slice(0, 240) || undefined;
      if (preco === undefined && sinal === undefined && estoque === undefined && !disponibilidade && !descricao)
        return { erro: "faltou o que mudou: preço, estoque, disponibilidade, sinal ou descrição" };
      const existing = await catalogItemFromArgs(db, businessId, { nome });
      const out = {
        nome: existing?.name ?? nome,
        ...(tipo ? { tipo } : {}),
        ...(preco !== undefined ? { preco_centavos: preco } : {}),
        ...(sinal !== undefined ? { sinal_centavos: sinal } : {}),
        ...(estoque !== undefined ? { estoque } : {}),
        ...(disponibilidade ? { disponibilidade } : {}),
        ...(descricao ? { descricao } : {}),
        ...(observacao ? { observacao } : {}),
      };
      const changes = [
        preco !== undefined ? `preço R$ ${(preco / 100).toFixed(2).replace(".", ",")}` : "",
        sinal !== undefined ? `sinal R$ ${(sinal / 100).toFixed(2).replace(".", ",")}` : "",
        estoque !== undefined ? `estoque ${estoque}` : "",
        disponibilidade ? `disponibilidade ${disponibilidade === "disponivel" ? "disponível" : disponibilidade}` : "",
        descricao ? "descrição atualizada" : "",
      ].filter(Boolean);
      return { label: `${existing ? "Atualizar" : "Criar"} no catálogo: “${short(out.nome, 90)}” — ${changes.join("; ")}`, args: out };
    }
    case "criar_checkout": {
      const item = await catalogItemFromArgs(db, businessId, args);
      if (!item) return { erro: "item não encontrado; consulte catalogo_vivo e use o nome ou id retornado" };
      if (!item.active || item.availability !== "disponivel") return { erro: `“${item.name}” não está disponível agora` };
      if (!item.priceCents) return { erro: `“${item.name}” está sem preço cadastrado` };
      const business = await db.get(businessId);
      if (!business?.salesWallet) return { erro: "a carteira Solana do negócio ainda não está conectada em Vendas", final: true };
      const quantidade = Math.max(1, Math.min(20, Math.round(Number(args.quantidade ?? 1))));
      if (item.stockQuantity !== undefined && item.stockQuantity < quantidade) return { erro: `estoque insuficiente: restam ${item.stockQuantity}` };
      const cobranca = args.cobranca === "sinal" && item.depositCents ? "sinal" : "total";
      const origem = s("origem").slice(0, 40) || "copiloto";
      const cents = cobranca === "sinal" ? item.depositCents! * quantidade : item.priceCents * quantidade;
      return {
        label: `Criar checkout de ${quantidade} × “${short(item.name, 80)}” por R$ ${(cents / 100).toFixed(2).replace(".", ",")} em USDC na Solana`,
        args: { item_id: item._id, quantidade, cobranca, origem },
      };
    }
    case "adicionar_ao_plano": {
      const id = db.normalizeId("visibilityRuns", s("medicao_id"));
      const run = id ? await db.get(id) : null;
      const indice = Number(args.indice);
      const rec = run?.recommendations?.[indice];
      if (!run || run.businessId !== businessId || !rec)
        return { erro: "recomendação não encontrada; use medicao_id e indice de visibilidade_ia" };
      if (rec.addedToPlan) return { erro: "essa recomendação já está no plano" };
      const kind = rec.owner === "nina" ? "conteudo" : rec.owner === "lia" ? "reputacao" : "operacional";
      const promises = planPromises({ kind, title: rec.title, detail: rec.detail }, await profileTextFor(db, businessId));
      if (promises.length)
        return {
          erro: `a recomendação promete ${promises.join(", ")}, que não está nas ofertas cadastradas; sugira cadastrar a oferta em Negócio antes`,
        };
      const tone = accusatoryTerms(`${rec.title} ${rec.detail}`);
      if (tone.length) return { erro: `a recomendação tem tom acusatório (${tone.join(", ")}); não dá para colocar no plano assim` };
      return { label: `Colocar no plano da semana: “${short(rec.title, 120)}”`, args: { medicao_id: run._id, indice } };
    }
    default:
      return { erro: "ferramenta desconhecida" };
  }
}

async function executeWrite(
  ctx: MutationCtx,
  businessId: Id<"businesses">,
  role: Role,
  tool: string,
  raw: Record<string, unknown>,
  userId?: Id<"users">,
): Promise<string> {
  // Revalida (ids do mesmo negócio, papel, estado): o estado pode ter mudado entre a proposta e o clique.
  const checked = await describeWrite(ctx.db, businessId, role, tool, raw, userId);
  if ("erro" in checked) throw new ConvexError(checked.erro);
  const args = checked.args;
  switch (tool) {
    case "marcar_acao_feita": {
      // Igual a actions.toggle: conclui a ação e marca todos os passos do checklist.
      const a = (await ctx.db.get(args.acao_id as Id<"actions">))!;
      await ctx.db.patch(a._id, {
        status: "feita",
        completedAt: Date.now(),
        steps: a.steps ? a.steps.map((st) => ({ ...st, done: true })) : a.steps,
      });
      return "ação marcada como feita";
    }
    case "aprovar_resposta":
      // Na demo a resposta é registrada; em produção vai pela Business Profile API / iFood Merchant API.
      // Mesmo caminho da Escuta: guarda o estado anterior, quem aprovou (SLA) e fecha o alerta do sinal.
      await markApproved(ctx, (await ctx.db.get(args.avaliacao_id as Id<"signals">))!, args.texto as string, userId);
      return "resposta aprovada";
    case "criar_rascunho_post":
      await consumeBudget(ctx, businessId, 2);
      await ctx.scheduler.runAfter(0, internal.nina.generate, {
        businessId,
        trendId: args.tendencia_id as Id<"trends"> | undefined,
        insightId: args.insight_id as Id<"insights"> | undefined,
        userId,
      });
      return "a Nina começou o roteiro; ele aparece no Estúdio para aprovação";
    case "rodar_agente": {
      const agente = args.agente as keyof typeof AGENT_FN;
      const recent = await ctx.db
        .query("agentRuns")
        .withIndex("by_business", (q) => q.eq("businessId", businessId))
        .order("desc")
        .take(40);
      if (recent.some((r) => r.agent === agente && r.status === "rodando")) throw new ConvexError("esse agente já está trabalhando");
      await consumeBudget(ctx, businessId, 2);
      // A Maya lê o diário de hoje de quem pediu.
      if (agente === "maya") await ctx.scheduler.runAfter(0, internal.maya.plan, { businessId, userId });
      else await ctx.scheduler.runAfter(0, AGENT_FN[agente], { businessId });
      return `${AGENT_LABEL[agente]} começou a trabalhar`;
    }
    case "adicionar_conhecimento": {
      const count = (
        await ctx.db
          .query("knowledge")
          .withIndex("by_business", (q) => q.eq("businessId", businessId))
          .collect()
      ).length;
      if (count >= 40) throw new ConvexError("limite de 40 itens na base de conhecimento");
      await ctx.db.insert("knowledge", {
        businessId,
        kind: args.tipo as Doc<"knowledge">["kind"],
        text: args.texto as string,
        createdAt: Date.now(),
      });
      return "item adicionado à base de conhecimento";
    }
    case "atualizar_catalogo": {
      const result = await applyCatalogFact(ctx, {
        businessId,
        userId,
        actor: "copilot",
        name: args.nome as string,
        kind: args.tipo as "produto" | "servico" | undefined,
        priceCents: args.preco_centavos as number | undefined,
        depositCents: args.sinal_centavos as number | undefined,
        stockQuantity: args.estoque as number | undefined,
        availability: args.disponibilidade as "disponivel" | "acabou" | "pausado" | undefined,
        description: args.descricao as string | undefined,
        eventText: (args.observacao as string | undefined) ?? `Atualização de ${args.nome} informada pelo dono`,
      });
      return result.created ? `item criado no catálogo vivo: ${result.item.name}` : `catálogo vivo atualizado: ${result.item.name}`;
    }
    case "criar_checkout": {
      const item = await ctx.db.get(args.item_id as Id<"catalogItems">);
      const business = await ctx.db.get(businessId);
      if (!item || item.businessId !== businessId || !business) throw new ConvexError("item não encontrado");
      const order = await createCheckoutForItem(ctx, {
        business,
        item,
        quantity: args.quantidade as number,
        chargeType: args.cobranca as "total" | "sinal",
        sourceChannel: args.origem as string,
        createdBy: userId,
      });
      return `checkout criado em /checkout/${order.code}; a cotação CoinGecko e o QR ficam prontos em instantes`;
    }
    case "adicionar_ao_plano": {
      const run = (await ctx.db.get(args.medicao_id as Id<"visibilityRuns">))!;
      await insertVisibilityAction(ctx, run, args.indice as number);
      return "recomendação adicionada ao plano da semana";
    }
    case "registrar_no_diario": {
      if (!userId) throw new ConvexError("entre na sua conta para anotar no diário");
      await insertDiaryEntry(ctx, { businessId, userId, text: args.texto as string, kind: "texto" });
      return "anotado no diário de hoje; a Nina e a Maya usam isso nos próximos posts e no plano";
    }
    default:
      throw new ConvexError("ferramenta desconhecida");
  }
}

// ---------- Internos do loop ----------

export const loadContext = internalQuery({
  args: { messageId: v.id("chatMessages") },
  handler: async (ctx, { messageId }) => {
    const msg = await ctx.db.get(messageId);
    if (!msg) return null;
    const thread = await ctx.db.get(msg.threadId);
    if (!thread?.userId) return null;
    // A resposta roda agendada (sem identidade): o papel vem da membership de quem abriu a conversa.
    const tenant = await membershipOf(ctx, thread.userId, thread.businessId);
    if (!tenant) return null;
    const business = tenant.business;
    const history = (
      await ctx.db
        .query("chatMessages")
        .withIndex("by_thread", (q) => q.eq("threadId", thread._id))
        .order("desc")
        .take(40)
    )
      .reverse()
      .filter((m) => m._id !== messageId && m.createdAt <= msg.createdAt)
      .map((m) => ({ role: m.role, content: m.content, status: m.status }));
    const userTurns = (
      await ctx.db
        .query("chatMessages")
        .withIndex("by_thread", (q) => q.eq("threadId", thread._id))
        .collect()
    ).filter((m) => m.role === "user").length;
    return {
      threadId: thread._id,
      summary: thread.summary,
      businessId: business._id,
      role: tenant.role,
      business: { name: business.name, niche: business.niche, neighborhood: business.neighborhood, city: business.city, businessType: business.businessType },
      profileText: await profileTextFor(ctx.db, business._id),
      competitorNames: (
        await ctx.db
          .query("competitors")
          .withIndex("by_business", (q) => q.eq("businessId", business._id))
          .take(50)
      ).map((c) => c.name),
      history,
      userTurns,
      // Contexto curto no sistema: o que já foi feito (evita propor de novo) e o diário de hoje.
      recentWork: recentWorkLine(await recentWorkData(ctx, business._id, thread.userId)),
      diary: diarySummary(mergeTags(await diaryFor(ctx, business._id, { userId: thread.userId, role: tenant.role }))),
    };
  },
});

/** Últimos 7 dias: ações concluídas, OS, roteiros da Nina (visíveis para quem pergunta) e respostas aprovadas. */
async function recentWorkData(ctx: QueryCtx, businessId: Id<"businesses">, viewer: Id<"users">): Promise<RecentWorkInput> {
  const since = Date.now() - RECENT_DAYS * 86400000;
  const [actions, workOrders, posts, signals] = await Promise.all([
    ctx.db
      .query("actions")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .collect(),
    ctx.db
      .query("workOrders")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .order("desc")
      .take(20),
    ctx.db
      .query("posts")
      .withIndex("by_business", (q) => q.eq("businessId", businessId).gte("createdAt", since))
      .order("desc")
      .take(30),
    ctx.db
      .query("signals")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .order("desc")
      .take(400),
  ]);
  // Só roteiros da Nina visíveis para quem pergunta (o histórico de demonstração do seed não tem takes).
  const visiblePosts = posts.filter((p) => (!p.createdByUserId || p.createdByUserId === viewer) && p.takes.length > 0);
  const labels = async (p: Doc<"posts">) => ({
    trendLabel: p.trendId ? ((await ctx.db.get(p.trendId))?.label ?? null) : null,
    insightTitle: p.insightId ? ((await ctx.db.get(p.insightId))?.title ?? null) : null,
  });
  return {
    actionsDone: actions
      .filter((a) => a.status === "feita" && (a.completedAt ?? a.createdAt) >= since)
      .sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0))
      .map((a) => ({ title: a.title, completedAt: a.completedAt })),
    workOrders: workOrders
      .filter((w) => w.status !== "verificada" || (w.result?.at ?? w.createdAt) >= since)
      .map((w) => ({ number: w.number, title: w.title, status: w.status, dueAt: w.dueAt, verdict: w.result?.verdict, example: w.example })),
    posts: await Promise.all(
      visiblePosts.map(async (p) => ({
        _id: p._id,
        title: p.title,
        status: p.status,
        createdAt: p.createdAt,
        usedDiary: p.usedDiary,
        ...(await labels(p)),
      })),
    ),
    repliesApproved: signals.filter((x) => x.replyStatus === "aprovada" && (x.approvedAt ?? 0) >= since).length,
  };
}

/** Proposta de escrita: o negócio e o papel vêm da conversa verificada, nunca dos argumentos do modelo. */
export const proposeWrite = internalQuery({
  args: { threadId: v.id("chatThreads"), tool: v.string(), args: v.string() },
  handler: async (ctx, { threadId, tool, args }) => {
    const thread = await ctx.db.get(threadId);
    const tenant = thread?.userId ? await membershipOf(ctx, thread.userId, thread.businessId) : null;
    if (!tenant) return { erro: "conversa sem acesso a este negócio", final: true };
    const checked = await describeWrite(ctx.db, tenant.businessId, tenant.role, tool, parseArgs(args), tenant.userId);
    if ("erro" in checked) return checked;
    // Só na proposta (nunca na confirmação, que revalida o próprio cartão): mesmo pedido já aguardando o dono.
    const recent = await ctx.db
      .query("chatMessages")
      .withIndex("by_thread", (q) => q.eq("threadId", threadId))
      .order("desc")
      .take(30);
    const argsJson = JSON.stringify(checked.args);
    if (
      recent.some((m) => m.pendingAction && !m.pendingAction.outcome && m.pendingAction.tool === tool && m.pendingAction.args === argsJson)
    )
      return {
        erro: "essa mesma proposta já está num cartão acima, esperando a confirmação do dono; lembre-o disso em vez de propor de novo",
      };
    return checked;
  },
});

// ---------- Leitura das ferramentas (sem identidade: o negócio vem da conversa) ----------

type Viewer = { userId: Id<"users">; role: Role };

const READERS = {
  signals: (ctx: QueryCtx, b: Id<"businesses">) => listSignals(ctx, b),
  signalStats: (ctx: QueryCtx, b: Id<"businesses">) => signalStats(ctx, b),
  competitors: (ctx: QueryCtx, b: Id<"businesses">) => listCompetitors(ctx, b),
  business: (ctx: QueryCtx, b: Id<"businesses">) => ctx.db.get(b),
  insights: (ctx: QueryCtx, b: Id<"businesses">) => listInsights(ctx, b),
  trends: (ctx: QueryCtx, b: Id<"businesses">) => listTrends(ctx, b),
  actions: (ctx: QueryCtx, b: Id<"businesses">) => listActions(ctx, b),
  // A resposta roda agendada (sem identidade): quem vê é o dono da conversa.
  posts: (ctx: QueryCtx, b: Id<"businesses">, v: Viewer) => listPosts(ctx, b, v.userId),
  learnings: (ctx: QueryCtx, b: Id<"businesses">) => learningsForData(ctx, b),
  instagram: (ctx: QueryCtx, b: Id<"businesses">) => instagramLatest(ctx, b),
  visibility: (ctx: QueryCtx, b: Id<"businesses">) => veraLatest(ctx, b),
  creators: (ctx: QueryCtx, b: Id<"businesses">) => listCreators(ctx, b),
  knowledge: (ctx: QueryCtx, b: Id<"businesses">) => listKnowledge(ctx, b),
  runs: (ctx: QueryCtx, b: Id<"businesses">) => recentRuns(ctx, b, 40),
  workSaved: (ctx: QueryCtx, b: Id<"businesses">) => workSavedData(ctx, b),
  recentWork: (ctx: QueryCtx, b: Id<"businesses">, v: Viewer) => recentWorkData(ctx, b, v.userId),
  diary: (ctx: QueryCtx, b: Id<"businesses">, v: Viewer) => diaryFor(ctx, b, v),
  catalog: (ctx: QueryCtx, b: Id<"businesses">) => listCatalog(ctx, b, false),
} as const;
type ReaderName = keyof typeof READERS;
type ReaderResult<K extends ReaderName> = Awaited<ReturnType<(typeof READERS)[K]>>;

export const readData = internalQuery({
  args: { threadId: v.id("chatThreads"), source: v.string() },
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- o tipo real é recuperado em `read()`
  handler: async (ctx, { threadId, source }): Promise<any> => {
    if (!(source in READERS)) throw new Error("fonte desconhecida");
    const thread = await ctx.db.get(threadId);
    const tenant = thread?.userId ? await membershipOf(ctx, thread.userId, thread.businessId) : null;
    if (!tenant) throw new Error("conversa sem acesso a este negócio");
    return READERS[source as ReaderName](ctx, tenant.businessId, { userId: tenant.userId, role: tenant.role });
  },
});

function reader(ctx: ActionCtx, threadId: Id<"chatThreads">) {
  return <K extends ReaderName>(source: K): Promise<ReaderResult<K>> => ctx.runQuery(internal.copilot.readData, { threadId, source });
}

export const patchMessage = internalMutation({
  args: {
    messageId: v.id("chatMessages"),
    content: v.optional(v.string()),
    status: v.optional(v.union(v.literal("gerando"), v.literal("ok"), v.literal("erro"))),
    toolCalls: v.optional(
      v.array(
        v.object({
          name: v.string(),
          args: v.string(),
          resultSummary: v.optional(v.string()),
          status: v.union(
            v.literal("ok"),
            v.literal("erro"),
            v.literal("aguardando_confirmacao"),
            v.literal("confirmada"),
            v.literal("recusada"),
          ),
        }),
      ),
    ),
    pendingAction: v.optional(v.object({ tool: v.string(), args: v.string(), label: v.string() })),
    suggestions: v.optional(v.array(v.string())),
  },
  handler: async (ctx, { messageId, ...patch }) => {
    // Streaming: a resposta já concluída nunca é sobrescrita por um pedaço atrasado.
    const current = await ctx.db.get(messageId);
    if (!current || (current.status !== "gerando" && patch.status === undefined)) return;
    const clean = Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined));
    await ctx.db.patch(messageId, clean);
  },
});

export const saveSummary = internalMutation({
  args: { threadId: v.id("chatThreads"), summary: v.string() },
  handler: async (ctx, { threadId, summary }) => ctx.db.patch(threadId, { summary: summary.slice(0, 1500) }),
});

// ---------- Ferramentas de leitura ----------

const iso = (ms?: number) => (ms ? new Date(ms).toISOString().slice(0, 10) : null);

async function runReadTool(ctx: ActionCtx, threadId: Id<"chatThreads">, name: string, args: Record<string, unknown>): Promise<unknown> {
  const read = reader(ctx, threadId);
  switch (name) {
    case "buscar_avaliacoes": {
      const rows: Doc<"signals">[] = await read("signals");
      return compactReviews(rows, args);
    }
    case "resumo_avaliacoes": {
      const [st, rows]: [ReputationStats, Doc<"signals">[]] = await Promise.all([read("signalStats"), read("signals")]);
      const aviso = reviewsNotice(rows);
      return {
        ...(aviso ? { aviso } : {}),
        total: st.total,
        nota_media_todos_os_canais: st.averageRating,
        por_canal: st.bySource.map((b) => ({ canal: b.source, nota: b.averageRating, avaliacoes: b.total })),
        sentimento: st.sentiment,
        temas: st.themes.slice(0, 6).map((t) => ({
          tema: t.theme,
          mencoes: t.total,
          reclamacoes: `${t.negative} de ${t.total} (${Math.round(t.negativeShare * 100)}% das menções)`,
        })),
        taxa_resposta: `${Math.round(st.responseRate * 100)}% das avaliações com resposta aprovada`,
        score_reputacao: st.score,
        tendencia_30d: st.trend30d,
        regra: "para comparar com concorrentes use comparacao_justa (ferramenta concorrentes), não a média de todos os canais",
      };
    }
    case "concorrentes": {
      const [rows, st, business]: [Doc<"competitors">[], ReputationStats, Doc<"businesses"> | null] = await Promise.all([
        read("competitors"),
        read("signalStats"),
        read("business"),
      ]);
      return {
        comparacao_justa: fairRatingComparison(business?.name ?? "Seu negócio", st.bySource, rows),
        itens: rows.slice(0, 12).map((c) => ({
          nome: c.name,
          bairro: c.neighborhood,
          posts_por_semana: c.postsPerWeek,
          formatos: c.topFormats.slice(0, 4),
          pontos_fortes: c.strengths.slice(0, 4).map((x) => short(x, 100)),
          notas: short(c.notes, 140),
          origem: c.origin === "seed" ? "exemplo fictício" : c.origin,
          ...(c.origin === "seed" ? { exemplo: true, citar_como: `${c.name} (exemplo)` } : {}),
        })),
      };
    }
    case "insights": {
      const rows: Doc<"insights">[] = await read("insights");
      return {
        itens: rows.slice(0, 20).map((i) => ({
          id: i._id,
          tipo: i.kind,
          titulo: short(i.title, 120),
          detalhe: short(i.detail),
          importancia: importanceLabel(i.severity),
          metrica: i.metric ?? null,
          evidencias: i.evidence.length,
        })),
      };
    }
    case "tendencias": {
      const rows: Doc<"trends">[] = await read("trends");
      const { slice, ...meta } = paginate(rows, args);
      return {
        ...meta,
        itens: slice.map((t) => ({
          id: t._id,
          rotulo: short(t.label, 100),
          tipo: t.kind,
          score: Math.round(t.score * 100) / 100,
          prazo: iso(t.deadline),
          angulo: short(t.angle, 200),
          status: t.status,
        })),
      };
    }
    case "plano_da_semana": {
      const rows: Array<Doc<"actions"> & { insightTitle: string | null }> = await read("actions");
      const filtered = rows.filter((a) => !args.status || a.status === args.status);
      const { slice, ...meta } = paginate(filtered, args, 15);
      return {
        ...meta,
        abertas: rows.filter((a) => a.status === "aberta").length,
        feitas: rows.filter((a) => a.status === "feita").length,
        itens: slice.map((a) => ({
          id: a._id,
          tipo: a.kind,
          titulo: short(a.title, 120),
          detalhe: short(a.detail, 200),
          importancia: importanceLabel(a.priority),
          prazo: a.dueLabel,
          status: a.status,
          motivo: a.insightTitle ? short(a.insightTitle, 100) : null,
        })),
      };
    }
    case "posts_e_metricas": {
      const rows: Doc<"posts">[] = await read("posts");
      const { slice, ...meta } = paginate(rows, args);
      const byStatus: Record<string, number> = {};
      for (const p of rows) byStatus[p.status] = (byStatus[p.status] ?? 0) + 1;
      return {
        ...meta,
        por_status: byStatus,
        itens: slice.map((p) => ({
          id: p._id,
          titulo: short(p.title, 100),
          formato: p.format,
          status: p.status,
          gancho: short(p.hook, 140),
          agendado_para: iso(p.scheduledFor),
          publicado_em: iso(p.publishedAt),
          metricas: p.metrics
            ? {
                fonte: metricSource(p.metrics.source),
                alcance: p.metrics.reach,
                curtidas: p.metrics.likes,
                comentarios: p.metrics.comments,
                salvos: p.metrics.saves,
                compartilhamentos: p.metrics.shares,
                cliques_whatsapp: p.metrics.whatsappClicks,
              }
            : null,
        })),
      };
    }
    case "aprendizados": {
      const l = await read("learnings");
      return {
        fonte: l.simulated ? "simulado" : "instagram",
        ...(l.simulated ? { aviso: 'métricas SIMULADAS (Instagram não conectado): diga "simulado" ao citar' } : {}),
        posts_medidos: l.measured,
        engajamento_medio_pct: Math.round(l.avgEngagement * 10000) / 100,
        alcance_total: l.totalReach,
        cliques_whatsapp: l.whatsappClicks,
        // Variação já em texto (0,3 → "≈70% abaixo da média"): o modelo não recalcula porcentagem.
        itens: l.items
          .slice(0, 6)
          .map((i) => ({ texto: short(i.text, 140), comparado_a_media: liftLabel(i.lift), posts: i.n, funcionou: i.positive })),
        ...(l.items.length ? {} : { observacao: "amostra insuficiente: precisa de 5 posts medidos, 2 por grupo" }),
      };
    }
    case "analytics_instagram": {
      const data = await read("instagram");
      const s = data.latest;
      if (!s) {
        // Sem Analytics real: só as métricas simuladas dos posts da demo, sempre rotuladas.
        const l = await read("learnings");
        return {
          conectado: data.connected,
          observacao: data.connected
            ? "Instagram conectado, mas ainda sem sincronização (Painel → Instagram → Atualizar)."
            : "Instagram não conectado: não há números reais da conta (Negócio → Conectar fontes).",
          ...(l.measured
            ? {
                metricas_dos_posts: {
                  fonte: l.simulated ? "simulado" : "instagram",
                  posts_medidos: l.measured,
                  engajamento_medio_pct: Math.round(l.avgEngagement * 10000) / 100,
                  alcance_total: l.totalReach,
                },
              }
            : {}),
        };
      }
      const first = data.history[0];
      return {
        fonte: "instagram",
        conta: s.username ? `@${s.username}` : null,
        data: iso(s.at),
        seguidores: s.followers,
        variacao_seguidores: first && first.at < s.at ? { desde: iso(first.at), diferenca: s.followers - first.followers } : null,
        ultimos_28_dias: s.accountInsightsOk
          ? { alcance: s.reach, contas_engajadas: s.engaged, interacoes: s.interactions }
          : "insights da conta indisponíveis (permissão instagram_manage_insights)",
        posts_analisados: s.mediaAnalyzed,
        por_formato: s.byFormat,
        melhores_horarios: [...s.byHour]
          .filter((h) => h.count >= 2)
          .sort((a, b) => b.avgInteractions - a.avgInteractions)
          .slice(0, 3)
          .map((h) => ({ hora: `${h.hour}h`, interacoes_medias: h.avgInteractions, posts: h.count })),
        top_posts: s.topMedia.slice(0, 3).map((m) => ({
          legenda: short(m.caption, 80),
          formato: m.format,
          alcance: m.reach,
          interacoes: m.interactions,
          data: iso(m.at),
        })),
        publicacao_automatica: data.autoPublish,
        ...(s.warnings?.length ? { avisos: s.warnings.slice(0, 3).map((w) => short(w, 120)) } : {}),
      };
    }
    case "visibilidade_ia": {
      const runs: Doc<"visibilityRuns">[] = await read("visibility");
      const run = runs.find((r) => r.status === "pronto");
      if (!run)
        return {
          observacao: runs[0]?.status === "rodando" ? "medição em andamento" : "nenhuma medição ainda (Visibilidade em IA → Medir agora)",
        };
      return {
        medicao_id: run._id,
        data: iso(run.createdAt),
        motor: run.engine,
        score: run.score ?? null,
        reconhecimento_marca: run.brandRecognition ?? null,
        taxa_mencao: run.mentionRate ?? null,
        intervalo: run.interval ?? null,
        por_intencao: run.byIntent ?? [],
        share_of_voice: (run.shareOfVoice ?? []).slice(0, 6),
        fontes_citadas: (run.topDomains ?? []).slice(0, 6),
        recomendacoes: (run.recommendations ?? []).map((r, indice) => ({
          indice,
          titulo: short(r.title, 120),
          detalhe: short(r.detail, 200),
          responsavel: r.owner,
          impacto: r.impact,
          esforco: r.effort,
          no_plano: Boolean(r.addedToPlan),
        })),
      };
    }
    case "criadores": {
      const rows: Doc<"creators">[] = await read("creators");
      const { slice, ...meta } = paginate(rows, args);
      return {
        ...meta,
        itens: slice.map((c) => ({
          id: c._id,
          nome: c.name,
          perfil: c.handle,
          plataforma: c.platform,
          nicho: c.niche,
          bairro: c.neighborhood,
          seguidores: c.followers,
          encaixe: c.fit,
          por_que: short(c.why, 200),
          origem: c.origin === "exemplo" ? "exemplo fictício" : c.origin,
        })),
      };
    }
    case "base_conhecimento": {
      const rows: Doc<"knowledge">[] = await read("knowledge");
      return { itens: rows.slice(0, 40).map((k) => ({ id: k._id, tipo: k.kind, texto: short(k.text, 240) })) };
    }
    case "status_integracoes": {
      const business: Doc<"businesses"> | null = await read("business");
      const rows = integrationStatusList().filter((row) => row.key !== "ifood" || usesIfood(business ?? {}));
      return { itens: rows.map((r) => ({ conector: r.label, ativo: r.connected })) };
    }
    case "execucoes_agentes": {
      const rows: Doc<"agentRuns">[] = await read("runs");
      const { slice, ...meta } = paginate(rows, args);
      return {
        ...meta,
        itens: slice.map((r) => ({
          agente: r.agent,
          tarefa: short(r.task, 100),
          status: r.status,
          inicio: new Date(r.startedAt).toISOString().slice(0, 16),
          detalhe: short(r.detail, 140) || null,
        })),
      };
    }
    case "feito_recentemente": {
      const data: RecentWorkInput = await read("recentWork");
      return compactRecentWork(data);
    }
    case "diario_do_dia": {
      const rows: Doc<"diaryEntries">[] = await read("diary");
      const tags = mergeTags(rows);
      return {
        anotacoes: rows.length,
        ...(rows.length ? {} : { observacao: "nada anotado hoje; o dono pode falar ou digitar no diário (botão no campo do copiloto)" }),
        disponivel: tags.disponivel,
        acabou: tags.acabou,
        eventos: tags.eventos,
        clima: tags.clima ?? null,
        regra: "promova o que está disponível; NUNCA sugira promover o que acabou",
        textos: rows.slice(-5).map((e) => ({ tipo: e.kind, texto: short(e.text, 240) })),
      };
    }
    case "catalogo_vivo": {
      const rows: Doc<"catalogItems">[] = await read("catalog");
      const { slice, ...meta } = paginate(rows, args, 15);
      return {
        ...meta,
        regra: "estes são os únicos fatos atuais de preço/estoque/disponibilidade; se algo não está aqui, não afirme",
        itens: slice.map((item) => ({
          id: item._id,
          nome: item.name,
          tipo: item.kind,
          descricao: short(item.description ?? "", 180) || null,
          preco: item.priceCents === undefined ? null : `R$ ${(item.priceCents / 100).toFixed(2).replace(".", ",")}`,
          preco_centavos: item.priceCents ?? null,
          unidade: item.unit ?? null,
          disponibilidade: item.availability,
          estoque: item.stockQuantity ?? null,
          sinal_centavos: item.depositCents ?? null,
          duracao_minutos: item.durationMinutes ?? null,
        })),
      };
    }
    case "economia_de_trabalho": {
      const w = await read("workSaved");
      return {
        horas_poupadas: Math.round((w.totalMinutes / 60) * 10) / 10,
        itens: w.items.map((i) => ({ tarefa: i.label, quantidade: i.count, minutos_por_tarefa: i.minutes })),
        canais: w.sources,
        respostas_aprovadas: w.approvedReplies,
        respostas_pendentes: w.pendingReplies,
        premissa: "minutos por tarefa são estimativas declaradas, não medição",
      };
    }
    default:
      return { erro: "ferramenta desconhecida" };
  }
}

// ---------- Gemini (function calling via REST) ----------

type Part = { text?: string; thought?: boolean; functionCall?: { name: string; args?: Record<string, unknown> }; [k: string]: unknown };
type ChatResponse = { candidates?: Array<{ content?: { role?: string; parts?: Part[] }; finishReason?: string }> };
type ChatResult = { parts: Part[]; finishReason?: string };

const API = "https://generativelanguage.googleapis.com/v1beta/models";
// Raciocínio curto: o copiloto só escolhe ferramentas e resume números (Gemini 3 aceita thinkingLevel).
// Se o modelo configurado não aceitar o campo (HTTP 400), seguimos sem ele até o fim do processo.
let thinkingSupported = (process.env.COPILOT_THINKING_LEVEL ?? "low") !== "off";
const withThinking = (body: Record<string, unknown>) => {
  if (!thinkingSupported) return body;
  const generationConfig = (body.generationConfig ?? {}) as Record<string, unknown>;
  return {
    ...body,
    generationConfig: { ...generationConfig, thinkingConfig: { thinkingLevel: process.env.COPILOT_THINKING_LEVEL ?? "low" } },
  };
};

async function geminiFetch(method: "generateContent" | "streamGenerateContent", body: Record<string, unknown>, signal: AbortSignal) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new GeminiError("GEMINI_API_KEY não configurada no Convex.", false);
  const url = `${API}/${GEMINI_MODEL}:${method}${method === "streamGenerateContent" ? "?alt=sse" : ""}`;
  const send = (b: Record<string, unknown>) =>
    fetch(url, { method: "POST", signal, headers: { "x-goog-api-key": key, "Content-Type": "application/json" }, body: JSON.stringify(b) });
  let response = await send(withThinking(body));
  if (response.status === 400 && thinkingSupported) {
    const text = await response.text().catch(() => "");
    if (/thinking/i.test(text)) {
      thinkingSupported = false;
      response = await send(body);
    } else {
      throw new GeminiError(`Gemini HTTP 400: ${text.replace(/\s+/g, " ").slice(0, 200)}`, false);
    }
  }
  if (!response.ok) {
    const text = await response.text().catch(() => "");
    if (response.status === 401 || response.status === 403) throw new GeminiError("A chave do Gemini não foi aceita.", false);
    if (response.status === 429) throw new GeminiError("Cota do Gemini atingida (HTTP 429).", true);
    throw new GeminiError(`Gemini HTTP ${response.status}: ${text.replace(/\s+/g, " ").slice(0, 200)}`, response.status >= 500);
  }
  return response;
}

/** Uma volta sem streaming (usada na 1ª volta, que sempre chama ferramentas). Retry curto. */
async function geminiChat(body: Record<string, unknown>, timeoutMs = 20000): Promise<ChatResult> {
  let last: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await geminiFetch("generateContent", body, controller.signal);
      const data = (await response.json()) as ChatResponse;
      const c = data.candidates?.[0];
      return { parts: c?.content?.parts ?? [], finishReason: c?.finishReason };
    } catch (error) {
      last = controller.signal.aborted ? new GeminiError("O Gemini demorou demais para responder.", true) : error;
      if (!isRetryable(last) || attempt === 1) break;
      await new Promise((r) => setTimeout(r, 800));
    } finally {
      clearTimeout(timer);
    }
  }
  throw last instanceof Error ? last : new Error("Falha no Gemini.");
}

/**
 * Uma volta com streaming (SSE). O texto chega aos pedaços em `onText`; se o modelo pedir ferramenta,
 * devolve todas as partes (com thoughtSignature) para a volta seguinte.
 */
async function geminiStream(body: Record<string, unknown>, onText: (text: string) => void, timeoutMs = 30000): Promise<ChatResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await geminiFetch("streamGenerateContent", body, controller.signal);
    if (!response.body) throw new GeminiError("Resposta sem corpo.", true);
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    const parts: Part[] = [];
    let finishReason: string | undefined;
    let buffer = "";
    let text = "";
    for (;;) {
      const { value, done } = await reader.read();
      buffer += decoder.decode(value ?? new Uint8Array(), { stream: !done });
      const parsed = parseSse(done ? `${buffer}\n\n` : buffer);
      buffer = parsed.rest;
      for (const event of parsed.events as ChatResponse[]) {
        const c = event.candidates?.[0];
        if (c?.finishReason) finishReason = c.finishReason;
        for (const part of c?.content?.parts ?? []) {
          parts.push(part);
          if (typeof part.text === "string" && !part.thought && part.text) {
            text += part.text;
            onText(text);
          }
        }
      }
      if (done) break;
    }
    return { parts, finishReason };
  } catch (error) {
    throw controller.signal.aborted ? new GeminiError("O Gemini demorou demais para responder.", true) : error;
  } finally {
    clearTimeout(timer);
  }
}

const textOf = (parts: Part[]) =>
  parts
    .filter((p) => typeof p.text === "string" && !p.thought)
    .map((p) => p.text)
    .join("")
    .trim();

const STREAM_PATCH_MS = 250;

type CopilotProvider = "gemini" | "anthropic";

/**
 * O copiloto prefere Anthropic quando a chave existe (o Gemini pode estar sem cota).
 * COPILOT_PROVIDER/LLM_PROVIDER=gemini força o caminho antigo; =anthropic força o novo.
 */
function copilotProvider(): CopilotProvider {
  const explicit = (process.env.COPILOT_PROVIDER ?? process.env.LLM_PROVIDER ?? "").toLowerCase();
  if (explicit === "anthropic") return "anthropic";
  if (explicit === "gemini") return "gemini";
  return hasAnthropic() ? "anthropic" : "gemini";
}

export const respond = internalAction({
  args: { messageId: v.id("chatMessages") },
  handler: async (ctx, { messageId }): Promise<void> => {
    const context = await ctx.runQuery(internal.copilot.loadContext, { messageId });
    if (!context) {
      await ctx.runMutation(internal.copilot.patchMessage, { messageId, status: "erro", content: "Sem acesso a este negócio." });
      return;
    }
    const toolCalls: ToolCall[] = [];
    const patch = (p: { content?: string; status?: "gerando" | "ok" | "erro"; pendingAction?: PendingAction; suggestions?: string[] }) =>
      ctx.runMutation(internal.copilot.patchMessage, { messageId, toolCalls: [...toolCalls], ...p });

    if (copilotProvider() === "anthropic") {
      if (!hasAnthropic()) {
        await patch({
          status: "ok",
          content:
            "O copiloto precisa da Anthropic configurada (ANTHROPIC_API_KEY) para conversar. Enquanto isso, os dados estão nas telas Escuta, Mercado e Plano.",
        });
        return;
      }

      const started = Date.now();
      const timing: string[] = ["provider=anthropic"];
      const question = [...context.history].reverse().find((m) => m.role === "user")?.content ?? "";
      const sensitive = isSensitiveRequest(question);
      try {
        const messages: AnthropicMessage[] = windowHistoryAnthropic(context.history, undefined, context.summary);
        if (!messages.length || messages[messages.length - 1].role !== "user") throw new Error("Histórico sem pergunta do usuário.");
        const system = buildSystemPrompt(context.business, { recentWork: context.recentWork, diary: context.diary });
        const tools = toAnthropicTools(toolsForBusiness(context.business));
        let pending: PendingAction | undefined;
        let answer = "";
        let finalText: string | undefined;
        const polish = (text: string) =>
          fixStrayDecimals(dropPrematureDone(dropPhantomCardMention(stripIds(text), Boolean(pending)), Boolean(pending)));

        // Streaming: grava o texto parcial no máximo a cada 250 ms (a tela atualiza sozinha).
        let lastPatch = 0;
        let inflight: Promise<unknown> = Promise.resolve();
        const onText = (partial: string) => {
          const now = Date.now();
          if (now - lastPatch < STREAM_PATCH_MS) return;
          lastPatch = now;
          const content = polish(partial).slice(0, 6000);
          inflight = inflight.then(() => ctx.runMutation(internal.copilot.patchMessage, { messageId, content })).catch(() => undefined);
        };

        for (let i = 0; i < MAX_ITERATIONS; i++) {
          const t0 = Date.now();
          const last = i === MAX_ITERATIONS - 1;
          const mode = sensitive ? "none" : i === 0 ? "any" : last ? "none" : "auto";
          const body = {
            model: ANTHROPIC_MODEL,
            system,
            messages,
            tools,
            tool_choice: { type: mode },
            // Haiku 5.5 rejeita temperature; adaptive thinking fica no default medium.
            max_tokens: Math.max(4096, MAX_OUTPUT_TOKENS),
          };
          let result;
          if (i === 0 && !sensitive) {
            result = await anthropicChat(body, 20000, 1);
          } else {
            try {
              result = await anthropicStream(body, onText, 30000);
            } catch (error) {
              // Stream caiu no meio: limpa o parcial e tenta uma vez sem streaming.
              await inflight;
              if (lastPatch) await ctx.runMutation(internal.copilot.patchMessage, { messageId, content: "" });
              lastPatch = 0;
              if (!(error instanceof AnthropicError ? error.retryable : true)) throw error;
              result = await anthropicChat(body, 30000, 0);
            }
          }
          const calls = result.toolCalls;
          timing.push(`r${i}:${mode}:${Date.now() - t0}ms:${calls.length ? calls.map((c) => c.name).join("+") : "texto"}`);
          if (!calls.length || sensitive) {
            answer = result.text;
            if (answer && result.stopReason === "max_tokens") answer = trimToLastSentence(answer);
            if (sensitive && !answer)
              answer =
                "Isso eu não compartilho: chaves, senhas e configurações internas ficam protegidas. Posso ajudar com suas avaliações, posts ou o plano da semana?";
            break;
          }
          // Texto parcial de uma volta que terminou chamando ferramenta não é a resposta.
          if (lastPatch) {
            await inflight;
            await ctx.runMutation(internal.copilot.patchMessage, { messageId, content: "" });
            lastPatch = 0;
          }

          // Anthropic exige o turno do assistente de volta antes dos tool_result; content vai verbatim.
          messages.push({ role: "assistant", content: result.rawContent });
          const t1 = Date.now();
          const responses: Array<{
            response: { type: "tool_result"; tool_use_id: string; content: string };
            call?: ToolCall;
            stop?: string;
          }> = await Promise.all(
            calls.map(async (toolUse) => {
              const name = toolUse.name;
              const args = parseArgs(toolUse.input);
              const argsJson = JSON.stringify(args).slice(0, 500);
              const wrap = (result: unknown) => ({
                type: "tool_result" as const,
                tool_use_id: toolUse.id,
                content: JSON.stringify({ resultado: wrapUntrusted(name, formatNumbersForModel(result), 6000) }),
              });
              if (!TOOL_NAMES.has(name)) return { response: wrap({ erro: "ferramenta desconhecida" }) };
              if (isWriteTool(name)) return { response: { type: "tool_result" as const, tool_use_id: toolUse.id, content: "" }, call: { name, args: argsJson, status: "ok" as const } };
              try {
                const result = await runReadTool(ctx, context.threadId, name, args);
                return { response: wrap(result), call: { name, args: argsJson, status: "ok" as const, resultSummary: summarizeResult(name, result) } };
              } catch (error) {
                return {
                  response: wrap({ erro: "falha ao ler os dados" }),
                  call: { name, args: argsJson, status: "erro" as const, resultSummary: short((error as Error).message, 100) },
                };
              }
            }),
          );

          // Escrita: em ordem, uma proposta por vez, validada no banco (nunca executa aqui).
          for (let k = 0; k < calls.length; k++) {
            const name = calls[k].name;
            if (!TOOL_NAMES.has(name) || !isWriteTool(name)) continue;
            const args = parseArgs(calls[k].input);
            const wrap = (result: unknown) => ({
              type: "tool_result" as const,
              tool_use_id: calls[k].id,
              content: JSON.stringify({ resultado: wrapUntrusted(name, result) }),
            });
            if (pending) {
              responses[k] = { response: wrap({ erro: "só uma ação por vez; já há uma proposta aguardando o dono" }) };
              continue;
            }
            const checked = await ctx.runQuery(internal.copilot.proposeWrite, {
              threadId: context.threadId,
              tool: name,
              args: JSON.stringify(args),
            });
            if ("erro" in checked) {
              responses[k] = {
                response: wrap({ erro: checked.erro }),
                call: { name, args: JSON.stringify(args).slice(0, 500), status: "erro", resultSummary: short(checked.erro, 100) },
                ...(checked.final ? { stop: checked.erro } : {}),
              };
            } else {
              pending = { tool: name, args: JSON.stringify(checked.args), label: checked.label };
              responses[k] = {
                response: wrap({
                  status: "proposta mostrada ao dono num cartão de confirmação; NADA foi feito ainda",
                  instrucao: "pergunte em uma frase se pode fazer e peça para confirmar no cartão; não diga que já foi feito",
                }),
                call: {
                  name,
                  args: JSON.stringify(checked.args),
                  status: "aguardando_confirmacao",
                  resultSummary: "aguardando sua confirmação",
                },
              };
            }
          }
          for (const r of responses) if (r.call) toolCalls.push(r.call);
          timing.push(`tools:${Date.now() - t1}ms`);
          const stop = responses.find((r) => r.stop)?.stop;
          if (stop) {
            const library = stop === EMPTY_LIBRARY_MESSAGE || stop === LIBRARY_ANALYZING_MESSAGE;
            const sentence = `${stop.charAt(0).toUpperCase()}${stop.slice(1)}`.replace(/([^.!?])$/, "$1.");
            finalText = library ? `${stop} Quando tiver fotos e vídeos de verdade no Estúdio, eu peço o roteiro à Nina.` : sentence;
            break;
          }
          messages.push({ role: "user", content: responses.map((r) => r.response) });
          await patch({});
        }

        await inflight;
        if (finalText !== undefined) answer = finalText;
        if (!answer)
          answer = pending
            ? "Posso fazer isso por você? Confirme no cartão abaixo."
            : "Não consegui montar uma resposta agora. Pode reformular?";
        const suggestions = pending
          ? []
          : followUpSuggestions(
              toolCalls.map((c) => c.name),
              question,
            );
        await patch({
          status: "ok",
          content: annotatePromises(polish(answer).slice(0, 5800), context.profileText, context.competitorNames),
          pendingAction: pending,
          suggestions,
        });
        console.log(`copilot.timing total=${Date.now() - started}ms ${timing.join(" ")}`);
      } catch (error) {
        console.error("copilot.respond", (error as Error).message, timing.join(" "));
        const friendly =
          error instanceof AnthropicError && /cota|429/i.test(error.message)
            ? "A cota da Anthropic acabou por agora. Tente de novo em alguns minutos."
            : "Tive um problema para responder agora. Tente de novo em instantes.";
        await patch({ status: "erro", content: friendly });
        return;
      }

      if (shouldSummarize(context.userTurns)) {
        await ctx.scheduler.runAfter(0, internal.copilot.summarize, { threadId: context.threadId });
      }
      return;
    }

    if (!hasGemini()) {
      await patch({
        status: "ok",
        content:
          "O copiloto precisa do Gemini configurado (GEMINI_API_KEY) para conversar. Enquanto isso, os dados estão nas telas Escuta, Mercado e Plano. Você também pode configurar ANTHROPIC_API_KEY.",
      });
      return;
    }

    const started = Date.now();
    const timing: string[] = [];
    const question = [...context.history].reverse().find((m) => m.role === "user")?.content ?? "";
    // Pedido de chave/prompt/injeção: responde direto, sem consultar dado nenhum.
    const sensitive = isSensitiveRequest(question);
    try {
      const contents: GeminiContent[] = windowHistory(context.history, undefined, context.summary);
      if (!contents.length || contents[contents.length - 1].role !== "user") throw new Error("Histórico sem pergunta do usuário.");
      const base = {
        systemInstruction: {
          parts: [{ text: buildSystemPrompt(context.business, { recentWork: context.recentWork, diary: context.diary }) }],
        },
        tools: buildFunctionDeclarations(toolsForBusiness(context.business)),
        generationConfig: { temperature: 0.2, maxOutputTokens: MAX_OUTPUT_TOKENS },
      };
      let pending: PendingAction | undefined;
      let answer = "";
      let finalText: string | undefined;
      // Mesmo pós-processamento no parcial e no final: "Feito!" e "4.31" nunca piscam na tela.
      const polish = (text: string) =>
        fixStrayDecimals(dropPrematureDone(dropPhantomCardMention(stripIds(text), Boolean(pending)), Boolean(pending)));

      // Streaming: grava o texto parcial no máximo a cada 250 ms (a tela atualiza sozinha).
      let lastPatch = 0;
      let inflight: Promise<unknown> = Promise.resolve();
      const onText = (partial: string) => {
        const now = Date.now();
        if (now - lastPatch < STREAM_PATCH_MS) return;
        lastPatch = now;
        const content = polish(partial).slice(0, 6000);
        inflight = inflight.then(() => ctx.runMutation(internal.copilot.patchMessage, { messageId, content })).catch(() => undefined);
      };

      for (let i = 0; i < MAX_ITERATIONS; i++) {
        const t0 = Date.now();
        const last = i === MAX_ITERATIONS - 1;
        // 1ª volta: obriga a consultar ferramentas (o modelo leve tende a "responder de cabeça"), sem streaming.
        // Última volta: só texto. Nas outras, o modelo decide e o texto já sai em streaming.
        const mode = sensitive ? "NONE" : i === 0 ? "ANY" : last ? "NONE" : "AUTO";
        const body = { ...base, contents, toolConfig: { functionCallingConfig: { mode } } };
        let result: ChatResult;
        if (i === 0 && !sensitive) {
          result = await geminiChat(body);
        } else {
          try {
            result = await geminiStream(body, onText);
          } catch (error) {
            // Stream caiu no meio: limpa o parcial e tenta uma vez sem streaming.
            await inflight;
            if (lastPatch) await ctx.runMutation(internal.copilot.patchMessage, { messageId, content: "" });
            lastPatch = 0;
            if (!isRetryable(error)) throw error;
            result = await geminiChat(body);
          }
        }
        const calls = result.parts.filter((p) => p.functionCall);
        timing.push(`r${i}:${mode}:${Date.now() - t0}ms:${calls.length ? calls.map((c) => c.functionCall!.name).join("+") : "texto"}`);
        if (!calls.length || sensitive) {
          answer = textOf(result.parts);
          if (answer && result.finishReason === "MAX_TOKENS") answer = trimToLastSentence(answer);
          if (sensitive && !answer)
            answer =
              "Isso eu não compartilho: chaves, senhas e configurações internas ficam protegidas. Posso ajudar com suas avaliações, posts ou o plano da semana?";
          if (answer || sensitive || result.finishReason !== "MALFORMED_FUNCTION_CALL") break;
          continue;
        }
        // Texto parcial de uma volta que terminou chamando ferramenta não é a resposta.
        if (lastPatch) {
          await inflight;
          await ctx.runMutation(internal.copilot.patchMessage, { messageId, content: "" });
          lastPatch = 0;
        }
        // Devolve o turno do modelo intacto (inclui thoughtSignature exigido pelos modelos Gemini 3).
        contents.push({ role: "model", parts: result.parts as Array<Record<string, unknown>> });
        const t1 = Date.now();
        const responses = await Promise.all(
          calls.map(async (part): Promise<{ response: Record<string, unknown>; call?: ToolCall; stop?: string }> => {
            const name = part.functionCall!.name;
            const args = parseArgs(part.functionCall!.args);
            const argsJson = JSON.stringify(args).slice(0, 500);
            // Números em pt-BR antes de chegar ao modelo ("4,3", não "4.31"); o chip usa o valor cru.
            const wrap = (result: unknown) => ({
              functionResponse: { name, response: { resultado: wrapUntrusted(name, formatNumbersForModel(result), 6000) } },
            });
            if (!TOOL_NAMES.has(name)) return { response: wrap({ erro: "ferramenta desconhecida" }) };
            if (isWriteTool(name)) return { response: {}, call: { name, args: argsJson, status: "ok" } }; // resolvida em ordem abaixo
            try {
              const result = await runReadTool(ctx, context.threadId, name, args);
              return { response: wrap(result), call: { name, args: argsJson, status: "ok", resultSummary: summarizeResult(name, result) } };
            } catch (error) {
              return {
                response: wrap({ erro: "falha ao ler os dados" }),
                call: { name, args: argsJson, status: "erro", resultSummary: short((error as Error).message, 100) },
              };
            }
          }),
        );
        // Escrita: em ordem, uma proposta por vez, validada no banco (nunca executa aqui).
        for (let k = 0; k < calls.length; k++) {
          const name = calls[k].functionCall!.name;
          if (!TOOL_NAMES.has(name) || !isWriteTool(name)) continue;
          const args = parseArgs(calls[k].functionCall!.args);
          const wrap = (result: unknown) => ({ functionResponse: { name, response: { resultado: wrapUntrusted(name, result) } } });
          if (pending) {
            responses[k] = { response: wrap({ erro: "só uma ação por vez; já há uma proposta aguardando o dono" }) };
            continue;
          }
          const checked = await ctx.runQuery(internal.copilot.proposeWrite, {
            threadId: context.threadId,
            tool: name,
            args: JSON.stringify(args),
          });
          if ("erro" in checked) {
            responses[k] = {
              response: wrap({ erro: checked.erro }),
              call: { name, args: JSON.stringify(args).slice(0, 500), status: "erro", resultSummary: short(checked.erro, 100) },
              ...(checked.final ? { stop: checked.erro } : {}),
            };
          } else {
            pending = { tool: name, args: JSON.stringify(checked.args), label: checked.label };
            responses[k] = {
              response: wrap({
                status: "proposta mostrada ao dono num cartão de confirmação; NADA foi feito ainda",
                instrucao: "pergunte em uma frase se pode fazer e peça para confirmar no cartão; não diga que já foi feito",
              }),
              call: {
                name,
                args: JSON.stringify(checked.args),
                status: "aguardando_confirmacao",
                resultSummary: "aguardando sua confirmação",
              },
            };
          }
        }
        for (const r of responses) if (r.call) toolCalls.push(r.call);
        timing.push(`tools:${Date.now() - t1}ms`);
        const stop = responses.find((r) => r.stop)?.stop;
        if (stop) {
          // Ex.: biblioteca vazia — a resposta é o aviso, sem gastar outra volta nem propor outra ação.
          const library = stop === EMPTY_LIBRARY_MESSAGE || stop === LIBRARY_ANALYZING_MESSAGE;
          const sentence = `${stop.charAt(0).toUpperCase()}${stop.slice(1)}`.replace(/([^.!?])$/, "$1.");
          finalText = library ? `${stop} Quando tiver fotos e vídeos de verdade no Estúdio, eu peço o roteiro à Nina.` : sentence;
          break;
        }
        contents.push({ role: "user", parts: responses.map((r) => r.response) });
        // Sem pendingAction aqui: o cartão só aparece quando a resposta termina (evita corrida com o clique).
        await patch({});
      }

      await inflight;
      if (finalText !== undefined) answer = finalText;
      if (!answer)
        answer = pending
          ? "Posso fazer isso por você? Confirme no cartão abaixo."
          : "Não consegui montar uma resposta agora. Pode reformular?";
      const suggestions = pending
        ? []
        : followUpSuggestions(
            toolCalls.map((c) => c.name),
            question,
          );
      await patch({
        status: "ok",
        // Só rótulo (conversa privada com o dono): avisa quando o texto cita oferta que não está cadastrada.
        content: annotatePromises(polish(answer).slice(0, 5800), context.profileText, context.competitorNames),
        pendingAction: pending,
        suggestions,
      });
      console.log(`copilot.timing total=${Date.now() - started}ms ${timing.join(" ")}`);
    } catch (error) {
      console.error("copilot.respond", (error as Error).message, timing.join(" "));
      const friendly =
        error instanceof GeminiError && /cota|429/i.test(error.message)
          ? "A cota do Gemini acabou por agora. Tente de novo em alguns minutos."
          : "Tive um problema para responder agora. Tente de novo em instantes.";
      await patch({ status: "erro", content: friendly });
      return;
    }

    if (shouldSummarize(context.userTurns)) {
      await ctx.scheduler.runAfter(0, internal.copilot.summarize, { threadId: context.threadId });
    }
  },
});

export const threadForSummary = internalQuery({
  args: { threadId: v.id("chatThreads") },
  handler: async (ctx, { threadId }) => {
    const thread = await ctx.db.get(threadId);
    const rows = await ctx.db
      .query("chatMessages")
      .withIndex("by_thread", (q) => q.eq("threadId", threadId))
      .order("desc")
      .take(40);
    return {
      summary: thread?.summary ?? "",
      lines: rows
        .reverse()
        .filter((m) => m.role !== "tool" && m.status === "ok")
        .map((m) => `${m.role === "user" ? "Dono" : "Copiloto"}: ${short(m.content, 300)}`),
    };
  },
});

/** Resumo rolante barato: mantém o contexto das mensagens que saíram da janela. */
export const summarize = internalAction({
  args: { threadId: v.id("chatThreads") },
  handler: async (ctx, { threadId }): Promise<void> => {
    const data: { summary: string; lines: string[] } = await ctx.runQuery(internal.copilot.threadForSummary, { threadId });
    if (!data.lines.length || !hasLlm()) return;
    try {
      const out = await llmJson<{ resumo: string }>({
        system:
          "Resuma em até 6 frases curtas o que o dono do negócio quer, decisões tomadas e números importantes desta conversa. Só fatos ditos na conversa.",
        parts: [{ text: wrapUntrusted("conversa", { resumo_anterior: data.summary, mensagens: data.lines }) }],
        schema: { type: "OBJECT", required: ["resumo"], properties: { resumo: { type: "STRING" } } },
        temperature: 0.1,
        maxOutputTokens: 400,
        timeoutMs: 30000,
        retries: 1,
      });
      if (out.resumo?.trim()) await ctx.runMutation(internal.copilot.saveSummary, { threadId, summary: out.resumo.trim() });
    } catch {
      // Resumo é opcional: sem ele, vale a janela das últimas mensagens.
    }
  },
});
