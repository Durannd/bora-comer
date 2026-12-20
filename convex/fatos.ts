// A ficha de fatos de um negócio: a única fonte do que um post pode afirmar (lib/ficha).
import { corta } from "./lib/text";
import { v } from "convex/values";
import { internalQuery } from "./_generated/server";
import { brandFacts } from "./brandTalk";
import { formatBrl } from "./lib/catalog";
import { fatosDaCasa, type Fato } from "./lib/ficha";
import { isServiceRule } from "./lib/serviceRule";
import { stillValid } from "./lib/validity";

export const daCasa = internalQuery({
  args: { businessId: v.id("businesses"), mediaIds: v.optional(v.array(v.id("media"))) },
  handler: async (ctx, { businessId, mediaIds }): Promise<Fato[]> => {
    const business = await ctx.db.get(businessId);
    if (!business) return [];
    const knowledge = await ctx.db.query("knowledge").withIndex("by_business", (q) => q.eq("businessId", businessId)).take(200);
    const itens = await ctx.db.query("catalogItems").withIndex("by_business_active", (q) => q.eq("businessId", businessId).eq("active", true)).take(40);
    const contados = business.isDemo ? [] : (await brandFacts(ctx, businessId)).map((l) => l.text);
    const fotos: Fato[] = [];
    for (const id of (mediaIds ?? []).slice(0, 12)) {
      const m = await ctx.db.get(id);
      if (m?.businessId === businessId) fotos.push({ id: `M${fotos.length}`, texto: textoDaFoto(m), fonte: "foto" });
    }
    return [...fatosDaCasa({ business, knowledge: knowledge.filter((k) => !isServiceRule(k) && stillValid(k.text)), contados: [...itens.map((i) => `Vende: ${i.name}${i.priceCents === undefined ? "" : ` por ${formatBrl(i.priceCents)}`}`), ...contados] }), ...fotos];
  },
});

export const textoDaFoto = (m: { description?: string; tags?: string[]; dishes?: string[] }) =>
  corta([m.description, m.dishes?.length ? `Aparece: ${m.dishes.join(", ")}` : "", m.tags?.join(", ")].filter(Boolean).join(". "), 400) || "sem descrição";
