// SEO do site pelo PageSpeed Insights (Lighthouse, celular), sem depender do perfil no Google.
// Na demo (negócio fictício, sem Place ID), mede a página pública real /n/<slug>: número de verdade,
// rotulado "site" no cartão de SEO local. Negócio com Places continua no fluxo ingest/sync (Google + SEO).
import { corta } from "./lib/text";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { internalAction } from "./_generated/server";
import { fetchPageSpeed } from "./ingest/pageSpeed";
import { publicPageUrl, siteSeoChecklist } from "./lib/siteSeo";

export const checkSite = internalAction({
  args: { businessId: v.id("businesses"), url: v.optional(v.string()) },
  handler: async (ctx, { businessId, url }): Promise<{ ok: boolean; score?: number; error?: string }> => {
    const business: Doc<"businesses"> = await ctx.runQuery(internal.businesses.get, { businessId });
    const target = url ?? publicPageUrl(process.env.APP_URL || process.env.SITE_URL, business.publicSlug);
    const key = process.env.PAGESPEED_API_KEY;
    if (!target) return { ok: false, error: "sem URL (APP_URL/SITE_URL https + página pública ativa)" };
    if (!key) return { ok: false, error: "PAGESPEED_API_KEY não configurada" };
    const runId = await ctx.runMutation(internal.runs.start, { businessId, agent: "vera", task: "Medindo o site no PageSpeed" });
    try {
      const pageSpeed = await fetchPageSpeed(target, key);
      // A página pública da demo sai com noindex de propósito (negócio fictício fora do Google).
      const seo = siteSeoChecklist({ url: target, pageSpeed, noindex: Boolean(business.isDemo) && !url });
      await ctx.runMutation(internal.ingest.store.saveSeo, {
        businessId,
        score: seo.score,
        items: seo.items,
        website: target,
        pageSpeed: { performance: pageSpeed.performance, seo: pageSpeed.seo },
        scope: "site",
      });
      await ctx.runMutation(internal.runs.finish, {
        runId,
        status: "ok",
        detail: `PageSpeed: desempenho ${pageSpeed.performance ?? "?"}, SEO ${pageSpeed.seo ?? "?"}`,
      });
      return { ok: true, score: seo.score };
    } catch (error) {
      const message = corta((error as Error).message, 200);
      await ctx.runMutation(internal.runs.finish, { runId, status: "erro", detail: message });
      return { ok: false, error: message };
    }
  },
});
