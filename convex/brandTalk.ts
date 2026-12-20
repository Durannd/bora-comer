import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, internalQuery, type MutationCtx, type QueryCtx } from "./_generated/server";
import { temAcesso } from "./lib/acesso";
import { addLearned } from "./lib/autonomy";
import {
  asksToStopQuestions,
  asksWhatIsKnown,
  fixKey,
  isOneOffFix,
  knownText,
  learnedPromptBlock,
  learnTalkPrompt,
  mergeLearned,
  nextQuestion,
  noteFix,
  openQuestion,
  STOP_QUESTIONS_TEXT,
  type BrandAsk,
  type Learned,
} from "./lib/brandLearning";
import { can } from "./lib/permissions";
import { siteLinkIn } from "./lib/siteBrand";

// O Ravi aprende a marca conversando (regras puras em lib/brandLearning). A memória é a de sempre
// (ownerPrefs.learned); aqui ficam a pergunta da vez, as respostas fixas e o bloco que a Nina lê. Só negócio real.

const prefsOf = (ctx: Pick<QueryCtx, "db">, businessId: Id<"businesses">, userId: Id<"users">) =>
  ctx.db
    .query("ownerPrefs")
    .withIndex("by_business_user", (q) => q.eq("businessId", businessId).eq("userId", userId))
    .unique();

/** Não mexe em updatedAt, que decide qual autonomia vale. */
async function patchPrefs(ctx: MutationCtx, businessId: Id<"businesses">, userId: Id<"users">, patch: { brandAsk?: BrandAsk; learned?: Learned[] }) {
  const row = await prefsOf(ctx, businessId, userId);
  if (row) await ctx.db.patch(row._id, patch);
  else await ctx.db.insert("ownerPrefs", { businessId, userId, ...patch, updatedAt: 0 });
}

/** O que o negócio já contou, somando quem pode publicar. */
export async function brandFacts(ctx: Pick<QueryCtx, "db">, businessId: Id<"businesses">): Promise<Learned[]> {
  const rows = await ctx.db
    .query("ownerPrefs")
    .withIndex("by_business", (q) => q.eq("businessId", businessId))
    .take(50);
  const lists: Learned[][] = [];
  for (const r of rows) {
    if (!r.learned?.length) continue;
    const m = await ctx.db
      .query("memberships")
      .withIndex("by_business_user", (q) => q.eq("businessId", businessId).eq("userId", r.userId))
      .first();
    if (m && can(m.role, "conteudo_publicar")) lists.push(r.learned);
  }
  return mergeLearned(lists);
}

/** Bloco da criação de posts (vazio na demo). */
export const forPost = internalQuery({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, { businessId }): Promise<string> => {
    const business = await ctx.db.get(businessId);
    if (!business || business.isDemo) return "";
    const posts = await ctx.db
      .query("posts")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .order("desc")
      .take(40);
    return learnedPromptBlock(await brandFacts(ctx, businessId), posts);
  },
});

/** Instrução da conversa (a resposta é entendida na mesma chamada de IA, sem outra). */
export async function talkPrompt(ctx: QueryCtx, businessId: Id<"businesses">, userId: Id<"users"> | undefined): Promise<string> {
  const ask = userId ? (await prefsOf(ctx, businessId, userId))?.brandAsk : undefined;
  return learnTalkPrompt(openQuestion(ask, Date.now()), ask?.off === true);
}

/** Assunto da pergunta ainda sem resposta, se houver. */
export async function openTopic(ctx: Pick<QueryCtx, "db">, businessId: Id<"businesses">, userId: Id<"users">): Promise<string | undefined> {
  return openQuestion((await prefsOf(ctx, businessId, userId))?.brandAsk, Date.now())?.topic;
}

/** Uma resposta foi guardada: de onde veio, e a pergunta aberta se fecha. */
export async function learnedSource(ctx: MutationCtx, businessId: Id<"businesses">, userId: Id<"users">, topic: string | undefined): Promise<"pergunta" | "pedido"> {
  const ask = (await prefsOf(ctx, businessId, userId))?.brandAsk;
  const open = openQuestion(ask, Date.now());
  if (!ask || !open || topic !== open.topic) return "pedido";
  await patchPrefs(ctx, businessId, userId, { brandAsk: { ...ask, answeredAt: Date.now() } });
  return "pergunta";
}

/** A conversa está livre? Nada esperando o OK, nenhuma tarefa no meio. */
async function idle(ctx: MutationCtx, businessId: Id<"businesses">, userId: Id<"users">): Promise<boolean> {
  const now = Date.now();
  const waiting = await ctx.db
    .query("posts")
    .withIndex("by_business", (q) => q.eq("businessId", businessId))
    .order("desc")
    .take(60);
  if (waiting.some((p) => p.status === "aprovacao")) return false;
  const jobs = await ctx.db
    .query("copilotJobs")
    .withIndex("by_business", (q) => q.eq("businessId", businessId).gte("createdAt", now - 3600000))
    .take(20);
  if (jobs.some((j) => j.status === "rodando")) return false;
  const threads = (
    await ctx.db
      .query("chatThreads")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .order("desc")
      .take(30)
  ).filter((t) => t.userId === userId);
  for (const t of threads) {
    if ((t.editFlow?.expiresAt ?? 0) > now || t.scheduleFlow) return false;
    const last = await ctx.db
      .query("chatMessages")
      .withIndex("by_thread", (q) => q.eq("threadId", t._id))
      .order("desc")
      .first();
    if (last?.status === "gerando" || (last?.pendingAction && now - last.createdAt < 6 * 3600000)) return false;
  }
  return true;
}

/**
 * Talvez pergunte uma coisa: chamado um pouco depois do Pode ou de uma foto. Frequência, assuntos já sabidos e
 * "não quero perguntas" em nextQuestion. A pergunta entra na conversa: a resposta chega ao assistente com contexto.
 */
export const maybeAsk = internalMutation({
  args: { businessId: v.id("businesses"), userId: v.id("users"), afterPhoto: v.optional(v.boolean()) },
  handler: async (ctx, { businessId, userId, afterPhoto }): Promise<string | null> => {
    const business = await ctx.db.get(businessId);
    if (!business || business.isDemo || !temAcesso(business)) return null;
    const member = await ctx.db
      .query("memberships")
      .withIndex("by_business_user", (q) => q.eq("businessId", businessId).eq("userId", userId))
      .first();
    if (!member?.telegramUserId || !can(member.role, "conteudo_publicar") || !can(member.role, "copiloto_usar")) return null;
    const ask = (await prefsOf(ctx, businessId, userId))?.brandAsk;
    const now = Date.now();
    const question = nextQuestion({ now, ask, learned: await brandFacts(ctx, businessId), kit: business.brandKit, niche: business.niche, afterPhoto });
    if (!question || !(await idle(ctx, businessId, userId))) return null;
    await patchPrefs(ctx, businessId, userId, { brandAsk: { ...ask, asks: [...(ask?.asks ?? []), { ...question, at: now }].slice(-12) } });
    await ctx.scheduler.runAfter(0, internal.messaging.notifyMember, { businessId, userId, text: question.text });
    return question.text;
  },
});

/** "Não quero perguntas" e "o que você sabe da minha loja?": resposta certa, sem gastar IA. null = segue a conversa. */
export async function fixedAnswer(ctx: MutationCtx, business: Doc<"businesses">, userId: Id<"users">, text: string): Promise<string | null> {
  if (business.isDemo) return null;
  if (asksToStopQuestions(text)) {
    const ask = (await prefsOf(ctx, business._id, userId))?.brandAsk;
    await patchPrefs(ctx, business._id, userId, { brandAsk: { ...ask, asks: ask?.asks ?? [], off: true } });
    return STOP_QUESTIONS_TEXT;
  }
  if (asksWhatIsKnown(text)) return knownText(business, await brandFacts(ctx, business._id));
  // Resposta à pergunta das cores com um link: o Ravi olha o site e volta com as cores (brand.fromChat).
  const url = siteLinkIn(text);
  if (url && (await takeColorsAnswer(ctx, business._id, userId, 2 * 86400000))) {
    await ctx.scheduler.runAfter(0, internal.brand.fromChat, { businessId: business._id, userId, url });
    return "Vou olhar o seu site e já te mostro as cores.";
  }
  return null;
}

/**
 * A pergunta das cores está aberta (feita há menos de `withinMs`) e a pessoa pode mexer na marca? Então esta
 * mensagem é a resposta: a pergunta se fecha e devolve true.
 */
async function takeColorsAnswer(ctx: MutationCtx, businessId: Id<"businesses">, userId: Id<"users">, withinMs: number): Promise<boolean> {
  const ask = (await prefsOf(ctx, businessId, userId))?.brandAsk;
  const open = openQuestion(ask, Date.now());
  if (!ask || open?.topic !== "cores" || Date.now() - open.at > withinMs) return false;
  const member = await ctx.db
    .query("memberships")
    .withIndex("by_business_user", (q) => q.eq("businessId", businessId).eq("userId", userId))
    .first();
  if (!member || !can(member.role, "negocio_editar")) return false;
  await patchPrefs(ctx, businessId, userId, { brandAsk: { ...ask, answeredAt: Date.now() } });
  return true;
}

/** Foto ou PDF logo depois da pergunta das cores (até 30 min): é material da marca, não foto de post. */
export const takeMaterial = internalMutation({
  args: { businessId: v.id("businesses"), userId: v.id("users") },
  handler: async (ctx, { businessId, userId }): Promise<boolean> => {
    const business = await ctx.db.get(businessId);
    if (!business || business.isDemo) return false;
    return takeColorsAnswer(ctx, businessId, userId, 30 * 60000);
  },
});

/** O dono consertou um post: vale só para ele; o mesmo conserto em outro post vira preferência. */
export async function learnFromFix(ctx: MutationCtx, business: Doc<"businesses">, userId: Id<"users">, postId: Id<"posts">, text: string): Promise<void> {
  if (business.isDemo || !isOneOffFix(text)) return;
  const key = fixKey(text);
  if (!key) return;
  const row = await prefsOf(ctx, business._id, userId);
  const now = Date.now();
  const { fixes, preference } = noteFix(row?.brandAsk?.fixes ?? [], key, postId, now);
  await patchPrefs(ctx, business._id, userId, {
    brandAsk: { ...row?.brandAsk, asks: row?.brandAsk?.asks ?? [], fixes },
    ...(preference ? { learned: addLearned(row?.learned ?? [], preference, now, { origin: "repetido" }) } : {}),
  });
}
