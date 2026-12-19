// Analytics do Instagram (Graph API v23) + chave da publicação automática.
// Só dados reais: sem credencial do Instagram nada é gravado em socialSnapshots (a tela pede para conectar).
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalAction, internalMutation, internalQuery, type QueryCtx } from "./_generated/server";
import { hasInstagram, instagramCreds, type Rows } from "./ingest/credentials";
import { temAcesso } from "./lib/acesso";
import { fetchJson } from "./ingest/http";
import {
  ACCOUNT_METRICS,
  ACCOUNT_VIEWS_METRIC,
  aggregateMedia,
  basicCounts,
  graphBase,
  INSIGHTS_PERMISSION_WARNING,
  isInsightsPermissionError,
  MAX_SYNC_MEDIA,
  MEDIA_METRICS,
  parseAccountInsights,
  parseMediaInsights,
  toMediaStat,
  type MediaInsights,
  type RawMedia,
} from "./lib/instagram";
import { tenantAction, tenantMutation, tenantQuery } from "./lib/tenancy";

const DAY = 86400000;
const LABEL = "Instagram Graph API";

const formatStat = v.object({ count: v.number(), avgReach: v.number(), avgInteractions: v.number() });

/** Últimas fotos da conta (mais antiga → mais nova) + se há Instagram conectado. */
export async function latestData(ctx: QueryCtx, businessId: Id<"businesses">) {
  const rows = await ctx.db
    .query("integrations")
    .withIndex("by_business", (q) => q.eq("businessId", businessId))
    .collect();
  const snapshots = await ctx.db
    .query("socialSnapshots")
    .withIndex("by_business", (q) => q.eq("businessId", businessId))
    .order("desc")
    .take(30);
  const business = await ctx.db.get(businessId);
  return {
    connected: business ? hasInstagram(rows, business) : false,
    autoPublish: Boolean(business?.autoPublish),
    latest: snapshots[0] ?? null,
    history: snapshots.reverse().map((s) => ({ at: s.at, followers: s.followers, reach: s.reach })),
  };
}

export const latest = tenantQuery({
  args: {},
  handler: async (ctx, { businessId }) => latestData(ctx, businessId),
});

export const latestInternal = internalQuery({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, { businessId }) =>
    ctx.db
      .query("socialSnapshots")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .order("desc")
      .first(),
});

export const setAutoPublish = tenantMutation({
  perm: "conteudo_publicar",
  args: { enabled: v.boolean() },
  handler: async (ctx, { businessId, enabled }) => {
    await ctx.db.patch(businessId, { autoPublish: enabled });
  },
});

/** Botão "Atualizar agora" do painel. */
export const syncNow = tenantAction({
  perm: "coleta_rodar",
  args: {},
  handler: async (ctx, { businessId }): Promise<{ scheduled: true }> => {
    const rows: Rows = await ctx.runQuery(internal.integrations.rows, { businessId });
    if (!hasInstagram(rows, ctx.tenant.business))
      throw new ConvexError("Conecte o Instagram (token + ID da conta) em Ajustes → Meu negócio → Conectar fontes.");
    await ctx.scheduler.runAfter(0, internal.instagram.sync, { businessId });
    return { scheduled: true };
  },
});

/** Cron diário: só negócios com Instagram conectado (chave do cliente ou do servidor). */
export const syncAll = internalMutation({
  args: {},
  handler: async (ctx) => {
    let i = 0;
    for (const b of await ctx.db.query("businesses").collect()) {
      if (!temAcesso(b)) continue;
      const rows = await ctx.db
        .query("integrations")
        .withIndex("by_business", (q) => q.eq("businessId", b._id))
        .collect();
      // Espalha as execuções para não estourar o rate limit da Graph API de uma vez.
      if (hasInstagram(rows, b)) await ctx.scheduler.runAfter(i++ * 30000, internal.instagram.sync, { businessId: b._id });
    }
  },
});

const graphGet = <T>(base: string, path: string, params: Record<string, string>, token: string) =>
  fetchJson<T>(`${base}/${path}?${new URLSearchParams({ ...params, access_token: token })}`, {}, 25000, LABEL);

export const sync = internalAction({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, { businessId }): Promise<{ ok: boolean }> => {
    const runId = await ctx.runMutation(internal.runs.start, { businessId, agent: "lia", task: "Lendo os números do Instagram" });
    const log = (line: string) => ctx.runMutation(internal.runs.log, { runId, line });
    let ingestRunId: Id<"ingestRuns"> | null = null;
    try {
      ingestRunId = await ctx.runMutation(internal.ingest.store.startRun, { businessId, provider: "instagram_analytics", units: 1 });
      const business: Doc<"businesses"> = await ctx.runQuery(internal.businesses.get, { businessId });
      const rows: Rows = await ctx.runQuery(internal.integrations.rows, { businessId });
      const creds = await instagramCreds(rows, business);
      if (!creds) throw new Error("Instagram não conectado: falta o token ou o ID da conta.");
      const base = graphBase(creds.token);
      const warnings: string[] = [];

      const account = await graphGet<{ username?: string; followers_count?: number; media_count?: number }>(
        base,
        encodeURIComponent(creds.igUserId),
        { fields: "username,followers_count,media_count" },
        creds.token,
      );
      await log(`@${account.username ?? "conta"}: ${account.followers_count ?? 0} seguidores, ${account.media_count ?? 0} posts`);

      // Janela de 28 dias (o endpoint aceita até 30 entre since/until).
      const until = Math.floor(Date.now() / 1000);
      const since = until - 28 * 86400;
      let insights = { reach: 0, engaged: 0, interactions: 0, views: 0 };
      let accountInsightsOk = true;
      try {
        insights = parseAccountInsights(
          await graphGet(
            base,
            `${encodeURIComponent(creds.igUserId)}/insights`,
            { metric: ACCOUNT_METRICS.join(","), period: "day", metric_type: "total_value", since: String(since), until: String(until) },
            creds.token,
          ),
        );
      } catch (error) {
        accountInsightsOk = false;
        const message = (error as Error).message;
        warnings.push(
          isInsightsPermissionError(message) ? INSIGHTS_PERMISSION_WARNING : `Insights da conta indisponíveis (${message.slice(0, 120)})`,
        );
      }
      let views: number | undefined;
      if (accountInsightsOk) {
        try {
          views = parseAccountInsights(
            await graphGet(
              base,
              `${encodeURIComponent(creds.igUserId)}/insights`,
              { metric: ACCOUNT_VIEWS_METRIC, period: "day", metric_type: "total_value", since: String(since), until: String(until) },
              creds.token,
            ),
          ).views;
        } catch {
          views = undefined; // sem views a tela mostra "—"; o resto dos insights segue valendo
        }
      }

      const mediaRes = await graphGet<{ data?: RawMedia[] }>(
        base,
        `${encodeURIComponent(creds.igUserId)}/media`,
        { fields: "id,caption,media_type,media_product_type,permalink,timestamp,like_count,comments_count", limit: String(MAX_SYNC_MEDIA) },
        creds.token,
      );
      const media = (mediaRes.data ?? []).filter((m) => m?.id).slice(0, MAX_SYNC_MEDIA);
      const perMedia: Array<{ id: string; insights: MediaInsights | null }> = [];
      let failed = 0;
      let denied = false;
      for (const m of media) {
        // Token sem permissão de insights: não adianta tentar mídia por mídia (todas dão #10).
        if (denied) {
          failed++;
          perMedia.push({ id: m.id, insights: null });
          continue;
        }
        try {
          // Uma métrica inválida derruba a chamada inteira; MEDIA_METRICS vale para FEED e REELS.
          perMedia.push({
            id: m.id,
            insights: parseMediaInsights(await graphGet(base, `${m.id}/insights`, { metric: MEDIA_METRICS.join(",") }, creds.token)),
          });
        } catch (error) {
          failed++;
          perMedia.push({ id: m.id, insights: null });
          if (isInsightsPermissionError((error as Error).message)) denied = true;
        }
      }
      if (denied && !warnings.includes(INSIGHTS_PERMISSION_WARNING)) warnings.push(INSIGHTS_PERMISSION_WARNING);
      if (failed && !denied) warnings.push(`${failed} de ${media.length} posts sem insights (antigos ou de álbum)`);
      const stats = media.map((m, i) => toMediaStat(m, perMedia[i].insights));
      const { byFormat, byHour, topMedia } = aggregateMedia(stats);

      const updated: number = await ctx.runMutation(internal.instagram.saveSnapshot, {
        businessId,
        snapshot: {
          ...(account.username ? { username: account.username } : {}),
          followers: account.followers_count ?? 0,
          reach: insights.reach,
          engaged: insights.engaged,
          interactions: insights.interactions,
          ...(views !== undefined ? { views } : {}),
          accountInsightsOk,
          mediaAnalyzed: media.length,
          byFormat,
          byHour,
          topMedia: topMedia.map((m) => ({
            id: m.id,
            ...(m.permalink ? { permalink: m.permalink } : {}),
            caption: m.caption,
            format: m.format,
            reach: m.reach,
            interactions: m.interactions,
            at: m.at,
          })),
          ...(warnings.length ? { warnings } : {}),
        },
        mediaMetrics: perMedia.flatMap((p) =>
          p.insights
            ? [
                {
                  id: p.id,
                  reach: p.insights.reach,
                  likes: p.insights.likes,
                  comments: p.insights.comments,
                  saves: p.insights.saves,
                  shares: p.insights.shares,
                  views: p.insights.views,
                },
              ]
            : [],
        ),
        // Curtidas e comentários públicos (sem insights): reais, mesmo sem a permissão de insights.
        mediaBasic: media.map((m) => ({ id: m.id, ...basicCounts(m) })),
      });
      await ctx.runMutation(internal.ingest.store.finishRun, {
        runId: ingestRunId,
        status: "ok",
        fetched: media.length,
        inserted: updated,
      });
      await ctx.runMutation(internal.integrations.markSync, { businessId, provider: "instagram" });
      const detail = `${account.followers_count ?? 0} seguidores · ${media.length} posts lidos${updated ? ` · ${updated} posts nossos com métricas reais` : ""}`;
      await ctx.runMutation(internal.runs.finish, { runId, status: "ok", detail });
      return { ok: true };
    } catch (error) {
      const message = (error as Error).message.slice(0, 300);
      if (ingestRunId) {
        await ctx.runMutation(internal.ingest.store.finishRun, {
          runId: ingestRunId,
          status: "erro",
          fetched: 0,
          inserted: 0,
          error: message,
        });
      }
      await ctx.runMutation(internal.integrations.markSync, { businessId, provider: "instagram", error: message });
      await ctx.runMutation(internal.runs.finish, { runId, status: "erro", detail: message });
      return { ok: false };
    }
  },
});

export const saveSnapshot = internalMutation({
  args: {
    businessId: v.id("businesses"),
    snapshot: v.object({
      username: v.optional(v.string()),
      followers: v.number(),
      reach: v.number(),
      engaged: v.number(),
      interactions: v.number(),
      views: v.optional(v.number()),
      accountInsightsOk: v.boolean(),
      mediaAnalyzed: v.number(),
      byFormat: v.object({ reel: formatStat, carrossel: formatStat, foto: formatStat }),
      byHour: v.array(v.object({ hour: v.number(), avgInteractions: v.number(), count: v.number() })),
      topMedia: v.array(
        v.object({
          id: v.string(),
          permalink: v.optional(v.string()),
          caption: v.string(),
          format: v.union(v.literal("reel"), v.literal("carrossel"), v.literal("foto")),
          reach: v.number(),
          interactions: v.number(),
          at: v.number(),
        }),
      ),
      warnings: v.optional(v.array(v.string())),
    }),
    mediaMetrics: v.array(
      v.object({
        id: v.string(),
        reach: v.number(),
        likes: v.number(),
        comments: v.number(),
        saves: v.number(),
        shares: v.number(),
        views: v.optional(v.number()),
      }),
    ),
    mediaBasic: v.optional(v.array(v.object({ id: v.string(), likes: v.number(), comments: v.number() }))),
  },
  handler: async (ctx, { businessId, snapshot, mediaMetrics, mediaBasic }) => {
    const now = Date.now();
    await ctx.db.insert("socialSnapshots", { businessId, at: now, ...snapshot });
    // Mantém ~90 dias de histórico.
    const old = await ctx.db
      .query("socialSnapshots")
      .withIndex("by_business", (q) => q.eq("businessId", businessId).lt("at", now - 90 * DAY))
      .take(50);
    for (const s of old) await ctx.db.delete(s._id);
    // Posts publicados por nós: métricas reais substituem qualquer coisa anterior.
    const byId = new Map(mediaMetrics.map((m) => [m.id, m]));
    const basicById = new Map((mediaBasic ?? []).map((m) => [m.id, m]));
    if (!byId.size && !basicById.size) return 0;
    const posts = await ctx.db
      .query("posts")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .collect();
    let updated = 0;
    for (const p of posts) {
      const basic = p.igMediaId ? basicById.get(p.igMediaId) : undefined;
      if (basic) await ctx.db.patch(p._id, { igBasic: { likes: basic.likes, comments: basic.comments, collectedAt: now } });
      const m = p.igMediaId ? byId.get(p.igMediaId) : undefined;
      if (!m) {
        if (basic) updated++;
        continue;
      }
      const { id: _id, ...values } = m;
      void _id;
      await ctx.db.patch(p._id, {
        metrics: {
          source: "instagram",
          ...values,
          whatsappClicks: p.metrics?.source === "instagram" ? p.metrics.whatsappClicks : 0,
          collectedAt: now,
        },
      });
      updated++;
    }
    return updated;
  },
});
