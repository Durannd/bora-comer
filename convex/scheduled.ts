import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, type MutationCtx, type QueryCtx } from "./_generated/server";
import { attemptStart, finishJobDoc, JOB_STALE_MS, retryOrFail } from "./copilot";
import { brDayKey, digestDue, MAX_JOB_ATTEMPTS } from "./lib/autonomy";
import { temAcesso } from "./lib/acesso";
import { can } from "./lib/permissions";
import { AUTO_MIN_UNITS, autoKeyOf } from "./ingest/sync";
import { consecutiveErrorsByKey, providersDue } from "./lib/alerts";
import { brDay } from "./lib/clicks";
import { cronsDisabled } from "./lib/crons";
import { dailyLimit, tryConsumeBudget } from "./lib/protect";
import { hasAnyChannel } from "./lib/telegramLinks";
import { routineMembers } from "./routine";

const IDLE_MS = 14 * 86400000;

/** Alguém do negócio usou o Ravi nos últimos 14 dias: cadastro novo, conversa, foto enviada ou post decidido. */
async function inUse(ctx: QueryCtx | MutationCtx, b: Doc<"businesses">, now: number): Promise<boolean> {
  const since = now - IDLE_MS;
  if ((b.createdAt ?? b._creationTime) >= since) return true;
  const media = await ctx.db
    .query("media")
    .withIndex("by_business", (q) => q.eq("businessId", b._id).gte("createdAt", since))
    .first();
  if (media) return true;
  // updatedAt também anda com aviso automático: só a pergunta da pessoa (lastUserAt) conta.
  const threads = await ctx.db
    .query("chatThreads")
    .withIndex("by_business", (q) => q.eq("businessId", b._id).gte("updatedAt", since))
    .take(100);
  if (threads.some((t) => (t.lastUserAt ?? 0) >= since)) return true;
  const posts = await ctx.db
    .query("posts")
    .withIndex("by_business", (q) => q.eq("businessId", b._id))
    .order("desc")
    .take(30);
  return posts.some((p) => Math.max(p.ownerChoice?.at ?? 0, p.publishRequest?.at ?? 0, p.editedAt ?? 0) >= since);
}

/** Negócios reais em uso e com plano ativo: os únicos em que os crons gastam IA. */
async function activeBusinesses(ctx: MutationCtx, now: number): Promise<Doc<"businesses">[]> {
  const out: Doc<"businesses">[] = [];
  for (const b of await ctx.db.query("businesses").collect()) if (!b.isDemo && temAcesso(b, now) && (await inUse(ctx, b, now))) out.push(b);
  return out;
}

/** O mesmo que os botões do escritório cobram (maya.startCycle e maya.runAgent). */
const CYCLE_UNITS = 10;
const RADAR_UNITS = 2;

export const radarAll = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    // Segunda-feira (Brasília) o ciclo semanal já roda o Radar.
    if (cronsDisabled() || new Date(now - 3 * 3600000).getUTCDay() === 1) return;
    for (const b of await activeBusinesses(ctx, now)) {
      if (!(await tryConsumeBudget(ctx, b._id, RADAR_UNITS))) continue;
      await ctx.scheduler.runAfter(0, internal.radar.run, { businessId: b._id });
    }
  },
});

export const weeklyAll = internalMutation({
  args: {},
  handler: async (ctx) => {
    if (cronsDisabled()) return;
    for (const b of await activeBusinesses(ctx, Date.now())) {
      // Negócio real com canal de conversa: os posts saem pela rotina (2 por semana), não por aqui também.
      const withPost = !(await routineMembers(ctx, b)).length;
      if (await tryConsumeBudget(ctx, b._id, CYCLE_UNITS)) await ctx.scheduler.runAfter(0, internal.maya.cycle, { businessId: b._id, withPost });
      await ctx.scheduler.runAfter(10 * 60 * 1000, internal.reports.sendWeekly, { businessId: b._id });
    }
  },
});

/**
 * Vigia (cron a cada 10 min): execuções presas (action morta por timeout/memória) viram erro para o escritório
 * não girar para sempre. Lê só o que está em andamento, pelos índices `by_status`: numa rodada sem nada preso,
 * quase não gasta leitura do banco.
 */
export const watchdog = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const cutoff = now - 12 * 60 * 1000;
    const runs = await ctx.db
      .query("agentRuns")
      .withIndex("by_status", (q) => q.eq("status", "rodando").lt("startedAt", cutoff))
      .take(200);
    for (const r of runs) await ctx.db.patch(r._id, { status: "erro", detail: "Tempo esgotado. Tente de novo", finishedAt: now });

    // Coletas de avaliações (Apify/Places/Instagram) presas também liberam a trava de execução duplicada.
    const ingest = await ctx.db
      .query("ingestRuns")
      .withIndex("by_status", (q) => q.eq("status", "rodando").lt("startedAt", cutoff))
      .take(200);
    for (const r of ingest) await ctx.db.patch(r._id, { status: "erro", error: "Tempo esgotado. Tente coletar de novo", finishedAt: now });

    // Publicação interrompida (action morta no meio): volta para "agendado" com aviso; quem clicar em
    // "Publicar agora" passa pela conferência de idempotência (nunca publica sozinho daqui).
    const posts = await ctx.db
      .query("posts")
      .withIndex("by_status", (q) => q.eq("status", "publicando"))
      .take(200);
    for (const p of posts)
      if ((p.publishAttempt?.at ?? p.scheduledFor) < cutoff)
        await ctx.db.patch(p._id, {
          status: "agendado",
          publishBlock: { reason: "A publicação foi interrompida. Clique em Publicar agora para conferir.", at: now },
        });

    for (const status of ["analisando", "pendente"] as const) {
      const media = await ctx.db
        .query("media")
        .withIndex("by_status", (q) => q.eq("status", status).lt("createdAt", cutoff))
        .take(200);
      for (const m of media) await ctx.db.patch(m._id, { status: "erro", error: "A análise não terminou. Clique em reanalisar" });
    }

    // Pedido do copiloto cuja tentativa morreu (action morta): tenta de novo com espera crescente; sem
    // tentativas sobrando, a conversa que pediu recebe o aviso (nunca fica em silêncio).
    const jobs = await ctx.db
      .query("copilotJobs")
      .withIndex("by_status", (q) => q.eq("status", "rodando").gte("createdAt", now - 24 * 3600000))
      .take(200);
    for (const j of jobs) {
      if (attemptStart(j) >= now - JOB_STALE_MS) continue;
      const attempt = j.attempts ?? 1;
      if (attempt >= MAX_JOB_ATTEMPTS)
        await finishJobDoc(ctx, { jobId: j._id, ok: false, error: "Demorou demais e parou no meio. Pode pedir de novo." });
      else await retryOrFail(ctx, j._id, attempt, "a tentativa anterior parou no meio");
    }
  },
});

/**
 * Coleta automática (cron a cada 6 h): só negócios reais com fonte conectada e coleta automática ligada.
 * Confere o orçamento do dia ANTES de agendar (a coleta e a Lia que ela acorda custam) e escalona 30 s entre negócios.
 * A demo nunca entra (os dados dela são de exemplo).
 */
export const ingestAll = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    let i = 0;
    for (const b of await ctx.db.query("businesses").collect()) {
      if (b.isDemo || !temAcesso(b, now)) continue;
      const integrations = await ctx.db
        .query("integrations")
        .withIndex("by_business", (q) => q.eq("businessId", b._id))
        .collect();
      if (!integrations.some((r) => r.cipherText)) continue;
      const settings = await ctx.db
        .query("alertSettings")
        .withIndex("by_business", (q) => q.eq("businessId", b._id))
        .order("desc")
        .first();
      const runs = await ctx.db
        .query("ingestRuns")
        .withIndex("by_business", (q) => q.eq("businessId", b._id))
        .order("desc")
        .take(40);
      const keys = providersDue(
        settings?.autoSync,
        integrations.filter((r) => r.cipherText).map((r) => ({ provider: r.provider, status: r.status, lastSyncAt: r.lastSyncAt })),
        now,
        consecutiveErrorsByKey(runs, autoKeyOf),
      );
      if (!keys.length) continue;
      const usage = await ctx.db
        .query("usage")
        .withIndex("by_business_day", (q) => q.eq("businessId", b._id).eq("day", brDay(now)))
        .unique();
      if (dailyLimit(false) - (usage?.units ?? 0) < AUTO_MIN_UNITS) {
        await ctx.db.insert("ingestRuns", {
          businessId: b._id,
          provider: "coleta automática",
          status: "erro",
          fetched: 0,
          inserted: 0,
          error: "Coleta automática pulada: orçamento do dia esgotado",
          startedAt: now,
          finishedAt: now,
        });
        continue;
      }
      await ctx.scheduler.runAfter(i * 30000, internal.ingest.sync.autoRun, { businessId: b._id, keys });
      i += 1;
    }
  },
});

/**
 * Avisos do copiloto no WhatsApp (cron a cada 15 min): o resumo diário de quem está na hora escolhida
 * (padrão 19h de Brasília, uma vez por dia) e o "pedido de OK" dos posts que a Nina deixou na fila fora do
 * copiloto (ciclo semanal, botão Criar post) — os pedidos do copiloto já mandam a prévia sozinhos.
 */
export const noticesTick = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    let i = 0;
    for (const b of await ctx.db.query("businesses").collect()) {
      if (!temAcesso(b, now)) continue;
      const members = [];
      // Com canal: telefone ou Telegram (na demo, os vínculos de telegramLinks).
      for (const m of await ctx.db
        .query("memberships")
        .withIndex("by_business_user", (q) => q.eq("businessId", b._id))
        .take(50))
        if (await hasAnyChannel(ctx, m)) members.push(m);
      if (!members.length) continue;
      let pendingPosts: Array<{ _id: Id<"posts">; createdAt: number; createdByUserId?: Id<"users"> }> | null = null;
      for (const m of members) {
        const prefs = await ctx.db
          .query("ownerPrefs")
          .withIndex("by_business_user", (q) => q.eq("businessId", b._id).eq("userId", m.userId))
          .unique();
        // Resumo: o dono sempre (padrão 19h); os outros só se ajustaram os avisos.
        if ((m.role === "dono" || prefs?.notices) && digestDue(prefs, now)) {
          await upsertNoticeMark(ctx, b._id, m.userId, prefs?._id, { lastDigestDay: brDayKey(now) });
          await ctx.scheduler.runAfter(i++ * 5000, internal.messaging.sendDigest, { businessId: b._id, userId: m.userId });
        }
        if (!can(m.role, "conteudo_publicar")) continue;
        if (pendingPosts === null) {
          const recent = await ctx.db
            .query("posts")
            .withIndex("by_business", (q) => q.eq("businessId", b._id).gte("createdAt", now - 6 * 3600000))
            .collect();
          const jobs = await ctx.db
            .query("copilotJobs")
            .withIndex("by_business", (q) => q.eq("businessId", b._id).gte("createdAt", now - 24 * 3600000))
            .collect();
          const fromCopilot = new Set(jobs.map((j) => j.postId).filter(Boolean));
          // 5 min de folga: o pedido do copiloto grava o postId logo depois de a Nina terminar.
          pendingPosts = recent.filter((p) => p.status === "aprovacao" && p.createdAt < now - 5 * 60000 && !fromCopilot.has(p._id));
        }
        const cut = Math.max(prefs?.okNoticeAt ?? 0, now - 6 * 3600000);
        const fresh = pendingPosts.filter((p) => p.createdAt > cut && (!p.createdByUserId || p.createdByUserId === m.userId));
        if (!fresh.length) continue;
        await upsertNoticeMark(ctx, b._id, m.userId, prefs?._id, { okNoticeAt: now });
        await ctx.scheduler.runAfter(i++ * 5000, internal.messaging.okRequests, {
          businessId: b._id,
          userId: m.userId,
          postIds: fresh.map((p) => p._id),
        });
      }
    }
  },
});

/** Controle de envio dos avisos (não mexe em updatedAt, que decide qual autonomia vale). */
async function upsertNoticeMark(
  ctx: MutationCtx,
  businessId: Id<"businesses">,
  userId: Id<"users">,
  prefsId: Id<"ownerPrefs"> | undefined,
  patch: { lastDigestDay?: string; okNoticeAt?: number },
) {
  // QA-C: relê a linha (o resumo e o pedido de OK marcam no MESMO tick; com o id antigo vazio, eram
  // duas linhas de ownerPrefs e todo `.unique()` seguinte quebrava os avisos desse membro).
  const id =
    prefsId ??
    (
      await ctx.db
        .query("ownerPrefs")
        .withIndex("by_business_user", (q) => q.eq("businessId", businessId).eq("userId", userId))
        .unique()
    )?._id;
  if (id) await ctx.db.patch(id, patch);
  else await ctx.db.insert("ownerPrefs", { businessId, userId, ...patch, updatedAt: 0 });
}

/** Retenção (LGPD): cliques individuais e alertas fechados com mais de 90 dias. */
export const purgeOld = internalMutation({
  args: {},
  handler: async (ctx) => {
    await ctx.scheduler.runAfter(0, internal.links.purgeOld, {});
    await ctx.scheduler.runAfter(0, internal.alerts.purgeOld, {});
    // Funil de aquisição/ativação (Ravi Close): mesma retenção de 90 dias dos cliques.
    await ctx.scheduler.runAfter(0, internal.funnel.purgeOld, {});
  },
});
