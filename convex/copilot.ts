// Copiloto Boca: chat do dono com function calling (Gemini) sobre os dados do app.
// Leitura executa direto; escrita só vira proposta (cartão) e executa em confirmAction.
import { ConvexError, v } from "convex/values";
import { api, internal } from "./_generated/api";
import { internalAction, internalMutation, internalQuery, mutation, query, type ActionCtx, type MutationCtx } from "./_generated/server";
import type { DataModel, Doc, Id } from "./_generated/dataModel";
import type { GenericDatabaseReader } from "convex/server";
import { DEMO_SLUG } from "./businesses";
import { GEMINI_MODEL, GeminiError, geminiJson, hasGemini, isRetryable } from "./lib/gemini";
import {
  buildFunctionDeclarations,
  buildSystemPrompt,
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
import { consumeBudget, requireAdmin } from "./lib/protect";

type ToolCall = NonNullable<Doc<"chatMessages">["toolCalls"]>[number];
type PendingAction = NonNullable<Doc<"chatMessages">["pendingAction"]>;

async function demoBusiness(ctx: { db: DbReader }) {
  return ctx.db
    .query("businesses")
    .withIndex("by_slug", (q) => q.eq("slug", DEMO_SLUG))
    .unique();
}

// ---------- API pública ----------

export const threads = query({
  args: {},
  handler: async (ctx) => {
    const business = await demoBusiness(ctx);
    if (!business) return [];
    return ctx.db
      .query("chatThreads")
      .withIndex("by_business", (q) => q.eq("businessId", business._id))
      .order("desc")
      .take(30);
  },
});

export const messages = query({
  args: { threadId: v.id("chatThreads") },
  handler: async (ctx, { threadId }) => {
    const rows = await ctx.db
      .query("chatMessages")
      .withIndex("by_thread", (q) => q.eq("threadId", threadId))
      .order("desc")
      .take(80);
    return rows.reverse().filter((m) => m.role !== "tool");
  },
});

export const send = mutation({
  args: { threadId: v.optional(v.id("chatThreads")), text: v.string(), adminToken: v.optional(v.string()) },
  handler: async (ctx, { threadId, text }): Promise<{ threadId: Id<"chatThreads">; messageId: Id<"chatMessages"> }> => {
    const clean = text.trim();
    if (!clean) throw new ConvexError("Escreva uma pergunta.");
    if (clean.length > MAX_INPUT_CHARS) throw new ConvexError(`Mensagem longa demais (máximo de ${MAX_INPUT_CHARS} caracteres).`);
    const business = await demoBusiness(ctx);
    if (!business) throw new ConvexError("Crie a demo antes de conversar com o copiloto.");

    const now = Date.now();
    let id = threadId;
    if (id) {
      const thread = await ctx.db.get(id);
      if (!thread || thread.businessId !== business._id) throw new ConvexError("Conversa não encontrada.");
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
      id = await ctx.db.insert("chatThreads", { businessId: business._id, title: threadTitle(clean), createdAt: now, updatedAt: now });
    }
    await consumeBudget(ctx, 1);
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

/** O dono confirma (ou recusa) a ação de escrita proposta pelo copiloto. */
export const confirmAction = mutation({
  args: { messageId: v.id("chatMessages"), accept: v.boolean(), adminToken: v.optional(v.string()) },
  handler: async (ctx, { messageId, accept, adminToken }): Promise<{ ok: boolean; message: string }> => {
    const msg = await ctx.db.get(messageId);
    if (!msg || !msg.pendingAction) throw new ConvexError("Não há ação pendente nesta mensagem.");
    const thread = await ctx.db.get(msg.threadId);
    if (!thread) throw new ConvexError("Conversa não encontrada.");
    const pending = msg.pendingAction;
    const calls = msg.toolCalls ?? [];
    const idx = calls.findIndex((c) => c.name === pending.tool && c.status === "aguardando_confirmacao");
    if (idx < 0) throw new ConvexError("Esta ação já foi resolvida.");

    const finish = async (status: ToolCall["status"], resultSummary: string) => {
      const toolCalls = calls.map((c, i) => (i === idx ? { ...c, status, resultSummary } : c));
      await ctx.db.patch(messageId, { toolCalls, pendingAction: undefined });
      await ctx.db.patch(thread._id, { updatedAt: Date.now() });
    };

    if (!accept) {
      await finish("recusada", "cancelada pelo dono");
      return { ok: true, message: "Ação cancelada." };
    }
    requireAdmin(adminToken);
    let result: string;
    try {
      result = await executeWrite(ctx, thread.businessId, pending.tool, parseArgs(pending.args));
    } catch (error) {
      const reason = error instanceof ConvexError ? String(error.data) : (error as Error).message;
      // Orçamento esgotado e afins: mantém o cartão para tentar de novo.
      if (error instanceof ConvexError) throw error;
      await finish("erro", short(reason, 120));
      return { ok: false, message: short(reason, 160) };
    }
    await finish("confirmada", result);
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
const AGENT_LABEL: Record<string, string> = { lia: "Lia (escuta)", theo: "Theo (mercado)", davi: "Davi (diagnóstico)", radar: "Radar (tendências)", maya: "Maya (plano)" };
const KNOWLEDGE_LABEL: Record<string, string> = { oferta: "oferta", fato: "fato", nao_fazer: "o que nunca dizer", historia: "história" };

type DbReader = GenericDatabaseReader<DataModel>;

/** Confere a proposta contra o banco e devolve o rótulo construído pelo servidor (nunca texto do modelo). */
async function describeWrite(
  db: DbReader,
  businessId: Id<"businesses">,
  tool: string,
  args: Record<string, unknown>,
): Promise<{ label: string; args: Record<string, unknown> } | { erro: string }> {
  const s = (k: string) => (typeof args[k] === "string" ? (args[k] as string).trim() : "");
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
      if (!sig || sig.businessId !== businessId || sig.competitorId) return { erro: "avaliação não encontrada; use um id de buscar_avaliacoes" };
      const text = (s("texto") || sig.replyDraft || "").slice(0, 1200);
      if (!text) return { erro: "essa avaliação não tem rascunho; proponha o texto da resposta" };
      return {
        label: `Aprovar resposta à avaliação ${sig.rating ? `${sig.rating}★ ` : ""}do ${sig.source}: “${short(sig.text, 90)}”\n\nResposta: ${text}`,
        args: { avaliacao_id: sig._id, texto: text },
      };
    }
    case "criar_rascunho_post": {
      const out: Record<string, unknown> = {};
      let label = "Pedir à Nina um roteiro de post com a sua mídia real";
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
      return { label, args: out };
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
    case "adicionar_ao_plano": {
      const id = db.normalizeId("visibilityRuns", s("medicao_id"));
      const run = id ? await db.get(id) : null;
      const indice = Number(args.indice);
      const rec = run?.recommendations?.[indice];
      if (!run || run.businessId !== businessId || !rec) return { erro: "recomendação não encontrada; use medicao_id e indice de visibilidade_ia" };
      if (rec.addedToPlan) return { erro: "essa recomendação já está no plano" };
      return { label: `Colocar no plano da semana: “${short(rec.title, 120)}”`, args: { medicao_id: run._id, indice } };
    }
    default:
      return { erro: "ferramenta desconhecida" };
  }
}

async function executeWrite(ctx: MutationCtx, businessId: Id<"businesses">, tool: string, raw: Record<string, unknown>): Promise<string> {
  // Revalida: o estado pode ter mudado entre a proposta e o clique.
  const checked = await describeWrite(ctx.db, businessId, tool, raw);
  if ("erro" in checked) throw new Error(checked.erro);
  const args = checked.args;
  switch (tool) {
    case "marcar_acao_feita":
      await ctx.db.patch(args.acao_id as Id<"actions">, { status: "feita" });
      return "ação marcada como feita";
    case "aprovar_resposta":
      // Na demo a resposta é registrada; em produção vai pela Business Profile API / iFood Merchant API.
      await ctx.db.patch(args.avaliacao_id as Id<"signals">, { replyDraft: args.texto as string, replyStatus: "aprovada" });
      return "resposta aprovada";
    case "criar_rascunho_post":
      await consumeBudget(ctx, 2);
      await ctx.scheduler.runAfter(0, internal.nina.generate, {
        businessId,
        trendId: args.tendencia_id as Id<"trends"> | undefined,
        insightId: args.insight_id as Id<"insights"> | undefined,
      });
      return "a Nina começou o roteiro; ele aparece no Estúdio para aprovação";
    case "rodar_agente": {
      const agente = args.agente as keyof typeof AGENT_FN;
      const recent = await ctx.db
        .query("agentRuns")
        .withIndex("by_business", (q) => q.eq("businessId", businessId))
        .order("desc")
        .take(40);
      if (recent.some((r) => r.agent === agente && r.status === "rodando")) throw new Error("esse agente já está trabalhando");
      await consumeBudget(ctx, 2);
      await ctx.scheduler.runAfter(0, AGENT_FN[agente], { businessId });
      return `${AGENT_LABEL[agente]} começou a trabalhar`;
    }
    case "adicionar_conhecimento": {
      const count = (
        await ctx.db
          .query("knowledge")
          .withIndex("by_business", (q) => q.eq("businessId", businessId))
          .collect()
      ).length;
      if (count >= 40) throw new Error("limite de 40 itens na base de conhecimento");
      await ctx.db.insert("knowledge", {
        businessId,
        kind: args.tipo as Doc<"knowledge">["kind"],
        text: args.texto as string,
        createdAt: Date.now(),
      });
      return "item adicionado à base de conhecimento";
    }
    case "adicionar_ao_plano": {
      const runId = args.medicao_id as Id<"visibilityRuns">;
      const run = (await ctx.db.get(runId))!;
      const index = args.indice as number;
      const rec = run.recommendations![index];
      await ctx.db.insert("actions", {
        businessId,
        kind: rec.owner === "nina" ? "conteudo" : rec.owner === "lia" ? "reputacao" : "operacional",
        title: rec.title,
        detail: `${rec.detail} (Visibilidade em IA)`,
        priority: Math.min(5, 2 + rec.impact),
        dueLabel: "esta semana",
        status: "aberta",
        createdAt: Date.now(),
      });
      await ctx.db.patch(runId, { recommendations: run.recommendations!.map((r, i) => (i === index ? { ...r, addedToPlan: true } : r)) });
      return "recomendação adicionada ao plano da semana";
    }
    default:
      throw new Error("ferramenta desconhecida");
  }
}

// ---------- Internos do loop ----------

export const loadContext = internalQuery({
  args: { messageId: v.id("chatMessages") },
  handler: async (ctx, { messageId }) => {
    const msg = await ctx.db.get(messageId);
    if (!msg) return null;
    const thread = await ctx.db.get(msg.threadId);
    if (!thread) return null;
    const business = await ctx.db.get(thread.businessId);
    if (!business) return null;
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
      business: { name: business.name, niche: business.niche, neighborhood: business.neighborhood, city: business.city },
      history,
      userTurns,
    };
  },
});

export const proposeWrite = internalQuery({
  args: { businessId: v.id("businesses"), tool: v.string(), args: v.string() },
  handler: async (ctx, { businessId, tool, args }) => describeWrite(ctx.db, businessId, tool, parseArgs(args)),
});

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
  },
  handler: async (ctx, { messageId, ...patch }) => {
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

async function runReadTool(ctx: ActionCtx, businessId: Id<"businesses">, name: string, args: Record<string, unknown>): Promise<unknown> {
  switch (name) {
    case "buscar_avaliacoes": {
      const rows: Doc<"signals">[] = await ctx.runQuery(api.signals.list, { businessId });
      return compactReviews(rows, args);
    }
    case "resumo_avaliacoes": {
      const st = await ctx.runQuery(api.signals.stats, { businessId });
      return {
        aviso: "Avaliações sintéticas de exemplo (demo).",
        total: st.total,
        nota_media: st.averageRating,
        por_canal: st.bySource,
        sentimento: st.sentiment,
        temas: st.themes.slice(0, 8),
        taxa_resposta: st.responseRate,
        score_reputacao: st.score,
        tendencia_30d: st.trend30d,
      };
    }
    case "concorrentes": {
      const rows: Doc<"competitors">[] = await ctx.runQuery(api.competitors.list, { businessId });
      return {
        itens: rows.slice(0, 20).map((c) => ({
          id: c._id,
          nome: c.name,
          bairro: c.neighborhood,
          nota: c.rating || null,
          avaliacoes: c.reviewCount,
          posts_por_semana: c.postsPerWeek,
          formatos: c.topFormats.slice(0, 5),
          pontos_fortes: c.strengths.slice(0, 6).map((x) => short(x, 120)),
          notas: short(c.notes, 200),
          origem: c.origin === "seed" ? "exemplo fictício" : c.origin,
        })),
      };
    }
    case "insights": {
      const rows: Doc<"insights">[] = await ctx.runQuery(api.insights.list, { businessId });
      return {
        itens: rows.slice(0, 20).map((i) => ({
          id: i._id,
          tipo: i.kind,
          titulo: short(i.title, 120),
          detalhe: short(i.detail),
          severidade: i.severity,
          metrica: i.metric ?? null,
          evidencias: i.evidence.length,
        })),
      };
    }
    case "tendencias": {
      const rows: Doc<"trends">[] = await ctx.runQuery(api.trends.list, { businessId });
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
      const rows: Array<Doc<"actions"> & { insightTitle: string | null }> = await ctx.runQuery(api.actions.list, { businessId });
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
          prioridade: a.priority,
          prazo: a.dueLabel,
          status: a.status,
          motivo: a.insightTitle ? short(a.insightTitle, 100) : null,
        })),
      };
    }
    case "posts_e_metricas": {
      const rows: Doc<"posts">[] = await ctx.runQuery(api.posts.list, { businessId });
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
                fonte: p.metrics.source === "simulado" ? "SIMULADO" : "instagram",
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
      const l = await ctx.runQuery(api.posts.learningsFor, { businessId });
      return {
        posts_medidos: l.measured,
        metricas_simuladas: l.simulated,
        engajamento_medio: Math.round(l.avgEngagement * 10000) / 100,
        alcance_total: l.totalReach,
        cliques_whatsapp: l.whatsappClicks,
        itens: l.items.slice(0, 10).map((i) => ({ texto: short(i.text, 160), lift: Math.round(i.lift * 100) / 100, n: i.n, positivo: i.positive })),
        ...(l.items.length ? {} : { observacao: "amostra insuficiente: precisa de 5 posts medidos, 2 por grupo" }),
      };
    }
    case "analytics_instagram": {
      const data = await ctx.runQuery(api.instagram.latest, { businessId });
      const s = data.latest;
      if (!data.connected && !s) return { conectado: false, observacao: "Instagram não conectado: não há números reais (Negócio → Conectar fontes)." };
      if (!s) return { conectado: true, observacao: "Instagram conectado, mas ainda sem sincronização (Painel → Instagram → Atualizar)." };
      const first = data.history[0];
      return {
        fonte: "Instagram Graph API (dados reais)",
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
        top_posts: s.topMedia.slice(0, 5).map((m) => ({
          legenda: short(m.caption, 100),
          formato: m.format,
          alcance: m.reach,
          interacoes: m.interactions,
          data: iso(m.at),
        })),
        publicacao_automatica: data.autoPublish,
        ...(s.warnings?.length ? { avisos: s.warnings.map((w) => short(w, 140)) } : {}),
      };
    }
    case "visibilidade_ia": {
      const runs: Doc<"visibilityRuns">[] = await ctx.runQuery(api.vera.latest, { businessId });
      const run = runs.find((r) => r.status === "pronto");
      if (!run) return { observacao: runs[0]?.status === "rodando" ? "medição em andamento" : "nenhuma medição ainda (Visibilidade em IA → Medir agora)" };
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
      const rows: Doc<"creators">[] = await ctx.runQuery(api.parcerias.list, { businessId });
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
      const rows: Doc<"knowledge">[] = await ctx.runQuery(api.knowledge.list, { businessId });
      return { itens: rows.slice(0, 40).map((k) => ({ id: k._id, tipo: k.kind, texto: short(k.text, 240) })) };
    }
    case "status_integracoes": {
      const rows: Array<{ label: string; connected: boolean }> = await ctx.runQuery(api.integrations.status, {});
      return { itens: rows.map((r) => ({ conector: r.label, ativo: r.connected })) };
    }
    case "execucoes_agentes": {
      const rows: Doc<"agentRuns">[] = await ctx.runQuery(api.runs.recent, { businessId, limit: 40 });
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
    case "economia_de_trabalho": {
      const w = await ctx.runQuery(api.impact.workSaved, { businessId });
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

async function geminiChat(body: Record<string, unknown>, timeoutMs = 30000): Promise<{ parts: Part[]; finishReason?: string }> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new GeminiError("GEMINI_API_KEY não configurada no Convex.", false);
  let last: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`, {
        method: "POST",
        signal: controller.signal,
        headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        const text = await response.text().catch(() => "");
        if (response.status === 401 || response.status === 403) throw new GeminiError("A chave do Gemini não foi aceita.", false);
        if (response.status === 429) throw new GeminiError("Cota do Gemini atingida (HTTP 429).", true);
        throw new GeminiError(`Gemini HTTP ${response.status}: ${text.replace(/\s+/g, " ").slice(0, 200)}`, response.status >= 500);
      }
      const data = (await response.json()) as ChatResponse;
      const c = data.candidates?.[0];
      return { parts: c?.content?.parts ?? [], finishReason: c?.finishReason };
    } catch (error) {
      last = controller.signal.aborted ? new GeminiError("O Gemini demorou demais para responder.", true) : error;
      if (!isRetryable(last) || attempt === 2) break;
      await new Promise((r) => setTimeout(r, 1200 * 2 ** attempt));
    } finally {
      clearTimeout(timer);
    }
  }
  throw last instanceof Error ? last : new Error("Falha no Gemini.");
}

const textOf = (parts: Part[]) =>
  parts
    .filter((p) => typeof p.text === "string" && !p.thought)
    .map((p) => p.text)
    .join("")
    .trim();

export const respond = internalAction({
  args: { messageId: v.id("chatMessages") },
  handler: async (ctx, { messageId }): Promise<void> => {
    const context = await ctx.runQuery(internal.copilot.loadContext, { messageId });
    if (!context) return;
    const toolCalls: ToolCall[] = [];
    const patch = (p: { content?: string; status?: "gerando" | "ok" | "erro"; pendingAction?: PendingAction }) =>
      ctx.runMutation(internal.copilot.patchMessage, { messageId, toolCalls: [...toolCalls], ...p });

    if (!hasGemini()) {
      await patch({
        status: "ok",
        content: "O copiloto precisa do Gemini configurado (GEMINI_API_KEY) para conversar. Enquanto isso, os dados estão nas telas Escuta, Mercado e Plano.",
      });
      return;
    }

    try {
      const contents: GeminiContent[] = windowHistory(context.history, undefined, context.summary);
      if (!contents.length || contents[contents.length - 1].role !== "user") throw new Error("Histórico sem pergunta do usuário.");
      const base = {
        systemInstruction: { parts: [{ text: buildSystemPrompt(context.business) }] },
        tools: buildFunctionDeclarations(),
        generationConfig: { temperature: 0.2, maxOutputTokens: 1200 },
      };
      let pending: PendingAction | undefined;
      let answer = "";

      for (let i = 0; i < MAX_ITERATIONS; i++) {
        // 1ª volta: obriga a consultar uma ferramenta (o modelo leve tende a "responder de cabeça").
        const toolConfig = i === 0 ? { toolConfig: { functionCallingConfig: { mode: "ANY" } } } : {};
        const { parts, finishReason } = await geminiChat({ ...base, ...toolConfig, contents });
        const calls = parts.filter((p) => p.functionCall);
        if (!calls.length) {
          answer = textOf(parts);
          if (answer || finishReason !== "MALFORMED_FUNCTION_CALL") break;
          continue;
        }
        // Devolve o turno do modelo intacto (inclui thoughtSignature exigido pelos modelos Gemini 3).
        contents.push({ role: "model", parts: parts as Array<Record<string, unknown>> });
        const responses: Array<Record<string, unknown>> = [];
        for (const part of calls) {
          const name = part.functionCall!.name;
          const args = parseArgs(part.functionCall!.args);
          const argsJson = JSON.stringify(args).slice(0, 500);
          let result: unknown;
          if (!TOOL_NAMES.has(name)) {
            result = { erro: "ferramenta desconhecida" };
          } else if (isWriteTool(name)) {
            if (pending) {
              result = { erro: "só uma ação por vez; já há uma proposta aguardando o dono" };
            } else {
              const checked = await ctx.runQuery(internal.copilot.proposeWrite, {
                businessId: context.businessId,
                tool: name,
                args: JSON.stringify(args),
              });
              if ("erro" in checked) {
                result = { erro: checked.erro };
                toolCalls.push({ name, args: argsJson, status: "erro", resultSummary: short(checked.erro, 100) });
              } else {
                pending = { tool: name, args: JSON.stringify(checked.args), label: checked.label };
                toolCalls.push({ name, args: JSON.stringify(checked.args), status: "aguardando_confirmacao", resultSummary: "aguardando sua confirmação" });
                result = {
                  status: "proposta mostrada ao dono num cartão de confirmação",
                  instrucao: "não diga que já foi feito; explique em uma frase e peça para confirmar no cartão",
                };
              }
            }
          } else {
            try {
              result = await runReadTool(ctx, context.businessId, name, args);
              toolCalls.push({ name, args: argsJson, status: "ok", resultSummary: summarizeResult(name, result) });
            } catch (error) {
              result = { erro: "falha ao ler os dados" };
              toolCalls.push({ name, args: argsJson, status: "erro", resultSummary: short((error as Error).message, 100) });
            }
          }
          responses.push({ functionResponse: { name, response: { resultado: wrapUntrusted(name, result) } } });
        }
        contents.push({ role: "user", parts: responses });
        await patch({ pendingAction: pending });
      }

      if (!answer) {
        // Força uma resposta em texto (sem novas chamadas de ferramenta).
        const { parts } = await geminiChat({ ...base, contents, toolConfig: { functionCallingConfig: { mode: "NONE" } } });
        answer = textOf(parts);
      }
      if (!answer) answer = pending ? "Preparei a ação abaixo. Confirme no cartão para eu executar." : "Não consegui montar uma resposta agora. Pode reformular?";
      await patch({ status: "ok", content: stripIds(answer).slice(0, 6000), pendingAction: pending });
    } catch (error) {
      console.error("copilot.respond", (error as Error).message);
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
    if (!data.lines.length || !hasGemini()) return;
    try {
      const out = await geminiJson<{ resumo: string }>({
        system:
          "Resuma em até 6 frases curtas o que o dono do restaurante quer, decisões tomadas e números importantes desta conversa. Só fatos ditos na conversa.",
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
