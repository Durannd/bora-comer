// Dossiê do negócio (leitura): junta Instagram, Vera, Theo, avaliações, tendências, posts e cliques /r/
// num objeto compacto + texto curto para prompt. Usado por Nina, Maya, Davi e (depois) o copiloto.
// API estável: `internal.dossie.get({ businessId })` → Dossie & { texto }.
import { v } from "convex/values";
import { internalQuery, type QueryCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { activeCompetitors } from "./lib/demoScope";
import { buildDossie, dossieToPrompt, type Dossie, type DossieInput } from "./lib/dossie";

const DAY = 86400000;

export type DossieResult = Dossie & { texto: string };

export async function dossieInput(ctx: QueryCtx, businessId: Id<"businesses">, now = Date.now()): Promise<DossieInput> {
  const business = await ctx.db.get(businessId);
  if (!business) throw new Error("Negócio não encontrado.");
  const snapshots = await ctx.db
    .query("socialSnapshots")
    .withIndex("by_business", (q) => q.eq("businessId", businessId))
    .order("desc")
    .take(12);
  const visibility = (
    await ctx.db
      .query("visibilityRuns")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .order("desc")
      .take(6)
  ).find((r) => r.status === "pronto");
  const competitors = activeCompetitors(
    await ctx.db
      .query("competitors")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .collect(),
  );
  const activeIds = new Set<string>(competitors.map((c) => c._id));
  const signals = await ctx.db
    .query("signals")
    .withIndex("by_business", (q) => q.eq("businessId", businessId).gte("date", now - 180 * DAY))
    .collect();
  const trends = await ctx.db
    .query("trends")
    .withIndex("by_business", (q) => q.eq("businessId", businessId))
    .collect();
  const posts = await ctx.db
    .query("posts")
    .withIndex("by_business", (q) => q.eq("businessId", businessId).gte("createdAt", now - 60 * DAY))
    .collect();
  const clicks = await ctx.db
    .query("linkClicks")
    .withIndex("by_business_at", (q) => q.eq("businessId", businessId).gte("at", now - 30 * DAY))
    .take(5000);
  const byLink = new Map<string, number>();
  for (const c of clicks) if (c.counted) byLink.set(c.linkId, (byLink.get(c.linkId) ?? 0) + 1);
  const links: DossieInput["links"] = [];
  for (const [linkId, n] of byLink) {
    const link = await ctx.db.get(linkId as Id<"trackedLinks">);
    if (link && link.businessId === businessId) links.push({ label: link.label, origin: link.origin, clicks30d: n });
  }
  const latest = snapshots[0];
  return {
    now,
    business: { name: business.name },
    social: latest
      ? {
          at: latest.at,
          followers: latest.followers,
          reach: latest.reach,
          engaged: latest.engaged,
          accountInsightsOk: latest.accountInsightsOk,
          byFormat: latest.byFormat,
          byHour: latest.byHour,
          topMedia: latest.topMedia,
          conteudo: latest.conteudo,
        }
      : null,
    followersHistory: snapshots.slice(1).map((s) => ({ at: s.at, followers: s.followers })),
    visibility: visibility
      ? {
          createdAt: visibility.createdAt,
          score: visibility.score,
          mentionRate: visibility.mentionRate,
          shareOfVoice: visibility.shareOfVoice,
          prompts: visibility.prompts,
        }
      : null,
    competitors: competitors.map((c) => ({
      id: c._id,
      name: c.name,
      rating: c.rating,
      reviewCount: c.reviewCount,
      postsPerWeek: c.postsPerWeek,
      topFormats: c.topFormats,
      strengths: c.strengths,
      notes: c.notes,
      recent: c.recent,
    })),
    // Avaliações de concorrente arquivado/oculto (exemplo) não entram no dossiê.
    signals: signals
      .filter((s) => s.analyzed && (!s.competitorId || activeIds.has(s.competitorId)))
      .map((s) => ({ competitorId: s.competitorId, source: s.source, rating: s.rating, sentiment: s.sentiment, themes: s.themes, date: s.date })),
    trends: trends.map((t) => ({
      label: t.label,
      angle: t.angle,
      score: t.score,
      status: t.status,
      deadline: t.deadline,
      momentum: t.momentum,
      why: t.why,
      pauta: t.pauta,
      kind: t.kind,
      evidence: t.evidence.map((e) => ({ source: e.source, url: e.url, detail: e.detail, date: e.date })),
    })),
    // Posts de convidados da demo também contam para a frequência (só números, nada do conteúdo).
    posts: posts.map((p) => ({ status: p.status, publishedAt: p.publishedAt, scheduledFor: p.scheduledFor })),
    links,
  };
}

export async function dossieFor(ctx: QueryCtx, businessId: Id<"businesses">): Promise<DossieResult> {
  const d = buildDossie(await dossieInput(ctx, businessId));
  return { ...d, texto: dossieToPrompt(d) };
}

export const get = internalQuery({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, { businessId }): Promise<DossieResult> => dossieFor(ctx, businessId),
});
