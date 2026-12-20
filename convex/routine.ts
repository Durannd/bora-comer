import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalAction, internalMutation, type MutationCtx, type QueryCtx } from "./_generated/server";
import { AUTO_MIN_UNITS } from "./ingest/sync";
import { planoEmVigor, temAcesso } from "./lib/acesso";
import { brDay } from "./lib/clicks";
import { cronsDisabled } from "./lib/crons";
import { usableMedia } from "./lib/gallery";
import { preferredHours } from "./lib/instagram";
import { semPostNoMes } from "./lib/limites";
import { can } from "./lib/permissions";
import { recursoDoPlano } from "./lib/planos";
import { hasOwnHourData } from "./lib/postingTimes";
import { ASK_PHOTO_TEXT, routineDay, routineStep, routineWeek, weekStart } from "./lib/postRoutine";
import { dailyLimit, refundBudget, tryConsumeBudget } from "./lib/protect";
import { trendExpired } from "./lib/trendJudge";

// ---------- Rotina: posts da semana, preparados sozinhos (lib/postRoutine) ----------

const ROUTINE_UNITS = 2;

/** Quem recebe e aprova os posts da rotina: membros com Telegram ligado que podem publicar. Sem plano ativo, ninguém. */
export async function routineMembers(ctx: QueryCtx | MutationCtx, b: Doc<"businesses">): Promise<Doc<"memberships">[]> {
  if (b.isDemo || !temAcesso(b)) return [];
  const members = await ctx.db
    .query("memberships")
    .withIndex("by_business_user", (q) => q.eq("businessId", b._id))
    .take(50);
  return members.filter((m) => m.telegramUserId && can(m.role, "conteudo_publicar"));
}

/**
 * Um passo da rotina para um negócio: reserva a vez (atômico: dois disparos juntos criam um post só) e
 * agenda a criação, ou pede uma foto. O post pronto chega ao dono pelo aviso de sempre (noticesTick).
 */
export async function routineFor(ctx: MutationCtx, b: Doc<"businesses">, photoId?: Id<"media">): Promise<"criar" | "pedir_foto" | "esperar"> {
  const now = Date.now();
  const members = await routineMembers(ctx, b);
  if (!members.length || (await semPostNoMes(ctx, b, { criar: true }))) return "esperar";
  const posts = await ctx.db
    .query("posts")
    .withIndex("by_business", (q) => q.eq("businessId", b._id))
    .order("desc")
    .take(60);
  const waiting = posts.filter((p) => p.status === "aprovacao");
  // Foto de qualquer post já criado conta como usada (o post pode estar na fila ou guardado, sem publicação).
  const usedAt = new Map<string, number>();
  for (const p of posts) if (p.status !== "rejeitado") for (const t of p.takes) usedAt.set(t.mediaId, Math.max(usedAt.get(t.mediaId) ?? 0, p.createdAt));
  const media = (
    await ctx.db
      .query("media")
      .withIndex("by_business", (q) => q.eq("businessId", b._id))
      .collect()
  ).filter((m) => usableMedia(m) && !m.derivation);
  const social = await ctx.db
    .query("socialSnapshots")
    .withIndex("by_business", (q) => q.eq("businessId", b._id))
    .order("desc")
    .first();
  const hours = preferredHours(social?.byHour);
  const perWeek = recursoDoPlano(planoEmVigor(b), "posts_semana").limite;
  const step = routineStep({
    now,
    ...(perWeek !== null ? { perWeek } : {}),
    state: b.postRoutine,
    createdThisWeek: posts.filter((p) => p.createdAt >= weekStart(now)).length,
    waiting: waiting.length,
    media: media.map((m) => {
      const at = Math.max(m.lastUsedAt ?? 0, usedAt.get(m._id) ?? 0);
      return { used: at > 0 || (m.usageCount ?? 0) > 0, lastUsedAt: at };
    }),
    ...(hasOwnHourData(hours, social?.mediaAnalyzed) ? { bestHour: hours[0] } : {}),
    ...(photoId ? { photoArrived: true } : {}),
  });
  if (step === "esperar") return step;
  const week = routineWeek(now);
  const made = b.postRoutine?.week === week ? b.postRoutine.made : 0;
  const keep = b.postRoutine?.photoAskedAt ? { photoAskedAt: b.postRoutine.photoAskedAt } : {};
  if (step === "pedir_foto") {
    await ctx.db.patch(b._id, { postRoutine: { ...keep, week, made, photoAskedAt: now } });
    for (const m of members) await ctx.scheduler.runAfter(0, internal.messaging.notifyMember, { businessId: b._id, userId: m.userId, text: ASK_PHOTO_TEXT });
    return step;
  }
  const usage = await ctx.db
    .query("usage")
    .withIndex("by_business_day", (q) => q.eq("businessId", b._id).eq("day", brDay(now)))
    .unique();
  if (dailyLimit(false) - (usage?.units ?? 0) < Math.max(AUTO_MIN_UNITS, ROUTINE_UNITS)) return "esperar";
  if (!(await tryConsumeBudget(ctx, b._id, ROUTINE_UNITS))) return "esperar";
  const day = routineDay(now);
  const tries = { day, n: b.postRoutine?.tries?.day === day ? b.postRoutine.tries.n + 1 : 1 };
  await ctx.db.patch(b._id, { postRoutine: { ...keep, week, made: made + 1, lastDay: day, tryAt: now, tries } });
  // Um post de assunto em alta e um que responde o que perguntam às IAs sem citar a casa (aparecer na busca).
  const run = await ctx.db
    .query("visibilityRuns")
    .withIndex("by_business", (q) => q.eq("businessId", b._id))
    .order("desc")
    .first();
  const question = run?.prompts.find((p) => p.intent !== "marca" && p.samples.length > 0 && p.samples.every((x) => !x.mentioned))?.prompt;
  // Com a página medida, o post de resposta alterna com um livre: a Nina escolhe o assunto pelo que rendeu (ou testa um).
  const livre = made > 0 && Boolean(social?.conteudo) && posts.find((p) => p.status !== "rejeitado" && !p.trendId)?.sourceRef?.kind === "vera";
  const trend = (
    await ctx.db
      .query("trends")
      .withIndex("by_business", (q) => q.eq("businessId", b._id))
      .collect()
  )
    .filter((t) => t.status === "ativa" && !trendExpired(t, now))
    .sort((x, y) => y.score - x.score)[0];
  await ctx.scheduler.runAfter(0, internal.routine.run, {
    businessId: b._id,
    week,
    ...(photoId ? { mediaId: photoId } : made === 0 && trend ? { trendId: trend._id } : livre ? {} : question ? { question } : trend ? { trendId: trend._id } : {}),
  });
  return step;
}

/** Cron (terça, quinta, sexta e sábado, de hora em hora no expediente). Desligado em dev com DISABLE_CRONS. */
export const tick = internalMutation({
  args: {},
  handler: async (ctx) => {
    if (cronsDisabled()) return;
    for (const b of await ctx.db.query("businesses").collect()) if (!b.isDemo) await routineFor(ctx, b);
  },
});

/** Cria o post reservado. Falhou (cota do Gemini, IA fora): devolve a vez e tenta na próxima hora (até 2 por dia), sem avisar o dono. */
export const run = internalAction({
  args: {
    businessId: v.id("businesses"),
    week: v.string(),
    mediaId: v.optional(v.id("media")),
    trendId: v.optional(v.id("trends")),
    question: v.optional(v.string()),
  },
  handler: async (ctx, { businessId, week, mediaId, trendId, question }): Promise<void> => {
    try {
      const postId: Id<"posts"> = await ctx.runAction(internal.nina.generate, {
        businessId,
        needsAi: true,
        ...(mediaId ? { mediaIds: [mediaId], format: "foto" as const } : {}),
        ...(trendId ? { trendId } : {}),
        ...(question ? { source: { kind: "vera" as const, question } } : {}),
      });
      await ctx.runMutation(internal.routine.deliver, { businessId, postId });
    } catch (error) {
      console.warn("routine.run", (error as Error).message);
      await ctx.runMutation(internal.routine.release, { businessId, week });
    }
  },
});

/** Manda o post a quem aprova, agora, e marca como avisado (o noticesTick não manda de novo). */
export const deliver = internalMutation({
  args: { businessId: v.id("businesses"), postId: v.id("posts") },
  handler: async (ctx, { businessId, postId }) => {
    const b = await ctx.db.get(businessId);
    if (!b) return;
    for (const m of await routineMembers(ctx, b)) {
      const prefs = await ctx.db
        .query("ownerPrefs")
        .withIndex("by_business_user", (q) => q.eq("businessId", businessId).eq("userId", m.userId))
        .unique();
      const now = Date.now();
      if (prefs) await ctx.db.patch(prefs._id, { okNoticeAt: now });
      else await ctx.db.insert("ownerPrefs", { businessId, userId: m.userId, okNoticeAt: now, updatedAt: 0 });
      await ctx.scheduler.runAfter(0, internal.messaging.okRequests, { businessId, userId: m.userId, postIds: [postId] });
    }
  },
});

/** A IA nem chegou a responder (sem biblioteca, chave, cota ou serviço fora): nada foi gasto. */
const AI_NOT_USED = /Gemini HTTP|Cota do Gemini|chave do Gemini|GEMINI_API_KEY|IA não está disponível/;

/** Devolve a vez da semana. As unidades só voltam quando a IA não foi usada. */
export const release = internalMutation({
  args: { businessId: v.id("businesses"), week: v.string() },
  handler: async (ctx, { businessId, week }) => {
    const state = (await ctx.db.get(businessId))?.postRoutine;
    if (!state || state.week !== week || !state.made) return;
    await ctx.db.patch(businessId, { postRoutine: { ...state, made: state.made - 1, lastDay: undefined } });
    const last = await ctx.db
      .query("agentRuns")
      .withIndex("by_business", (q) => q.eq("businessId", businessId).gte("startedAt", state.tryAt ?? 0))
      .filter((q) => q.eq(q.field("agent"), "nina"))
      .order("desc")
      .first();
    if (!last || AI_NOT_USED.test(last.detail ?? "")) await refundBudget(ctx, businessId, ROUTINE_UNITS);
  },
});
