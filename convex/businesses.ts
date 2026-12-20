import { corta } from "./lib/text";
import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError, v } from "convex/values";
import type { GenericDatabaseReader } from "convex/server";
import { internalMutation, internalQuery, query } from "./_generated/server";
import type { DataModel, Doc, Id } from "./_generated/dataModel";
import { profileTextOf } from "./lib/instagram";
import { activeCompetitors } from "./lib/demoScope";
import { formatBrl } from "./lib/catalog";
import { isFoodNiche } from "./lib/niche";
import { can } from "./lib/permissions";
import {
  aggregateRating,
  buildFaq,
  ifoodStoreUrl,
  instagramUrl,
  publicInstagramHandle,
  PUBLIC_SLUG_RE,
  publicKnowledge,
  publicReviews,
  slugify,
  type PublicPage,
} from "./lib/publicPage";
import { stillValid } from "./lib/validity";
import { membershipOf, tenantMutation, tenantQuery, viewerOf, visibleToViewer } from "./lib/tenancy";

export type BusinessContext = {
  business: Doc<"businesses">;
  competitors: Doc<"competitors">[];
  signals: Doc<"signals">[];
  insights: Doc<"insights">[];
  trends: Doc<"trends">[];
  media: Doc<"media">[];
  knowledge: Doc<"knowledge">[];
  posts: Doc<"posts">[];
};

export const DEMO_SLUG = "bora-comer";

/** Ofertas que o dono cadastrou (mesma fonte da Nina, da publicação e da trava do plano), lidas do banco. */
export async function profileTextFor(db: GenericDatabaseReader<DataModel>, businessId: Id<"businesses">): Promise<string> {
  const business = await db.get(businessId);
  if (!business) return "";
  const knowledge = await db
    .query("knowledge")
    .withIndex("by_business", (q) => q.eq("businessId", businessId))
    .collect();
  // Ravi Close: o catálogo vivo entra no texto de perfil — os agentes afirmam preço/estoque do que
  // consta aqui (fonte única com o agente vendedor), nunca inventam nem repetem valor velho de post.
  const catalogRows = await db
    .query("catalogItems")
    .withIndex("by_business_active", (q) => q.eq("businessId", businessId).eq("active", true))
    .collect();
  const catalogText = catalogRows
    .slice(0, 40)
    .map((item) => {
      const price = item.priceCents === undefined ? "preço não informado" : `preço ${formatBrl(item.priceCents)}`;
      const stock = item.stockQuantity === undefined ? "" : ` estoque ${item.stockQuantity}`;
      return `${item.name}: ${price}, ${item.availability}.${stock} ${item.depositCents ? `sinal ${formatBrl(item.depositCents)}.` : ""}`;
    })
    .join(" ");
  // Resposta a avaliação (chat, Escuta, autonomia) pode usar a regra de atendimento (cortesia): M3.
  const base = profileTextOf(business, knowledge.filter((k) => stillValid(k.text)), { serviceRules: true });
  return catalogText ? `${base} Catálogo vivo de vendas: ${catalogText}` : base;
}

/** Negócio pelo slug (padrão: a demo) — só se quem pergunta for membro dele; senão null. */
export const bySlug = query({
  args: { slug: v.optional(v.string()) },
  handler: async (ctx, { slug }) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return null;
    const business = await ctx.db
      .query("businesses")
      .withIndex("by_slug", (q) => q.eq("slug", slug ?? DEMO_SLUG))
      .unique();
    if (!business) return null;
    return (await membershipOf(ctx, userId, business._id))?.business ?? null;
  },
});

export const get = internalQuery({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, { businessId }) => {
    const business = await ctx.db.get(businessId);
    if (!business) throw new Error("Negócio não encontrado.");
    return business;
  },
});

export const update = tenantMutation({
  perm: "negocio_editar",
  args: {
    patch: v.object({
      name: v.optional(v.string()),
      niche: v.optional(v.string()),
      neighborhood: v.optional(v.string()),
      audience: v.optional(v.string()),
      tone: v.optional(v.string()),
      goal: v.optional(v.string()),
      reportEmail: v.optional(v.string()),
      menuHighlights: v.optional(v.array(v.string())),
      ctas: v.optional(v.object({ whatsapp: v.optional(v.string()), ifood: v.optional(v.string()), instagram: v.optional(v.string()) })),
    }),
  },
  handler: async (ctx, { businessId, patch }) => {
    // Esses campos entram no prompt dos agentes: limitamos tamanho para conter abuso.
    const clip = (t: string | undefined, n: number) => (t === undefined ? undefined : corta(t, n));
    await ctx.db.patch(
      businessId,
      Object.fromEntries(
        Object.entries({
          ...patch,
          name: clip(patch.name, 60),
          niche: clip(patch.niche, 80),
          neighborhood: clip(patch.neighborhood, 60),
          audience: clip(patch.audience, 300),
          tone: clip(patch.tone, 200),
          goal: clip(patch.goal, 200),
          reportEmail: clip(patch.reportEmail, 120),
          ctas: patch.ctas && { whatsapp: clip(patch.ctas.whatsapp, 40), ifood: clip(patch.ctas.ifood, 300), instagram: clip(patch.ctas.instagram, 200) },
          menuHighlights: patch.menuHighlights?.slice(0, 12).map((m) => corta(m, 60)),
        }).filter(([, val]) => val !== undefined),
      ),
    );
  },
});

/** Contexto completo usado pelos agentes. */
export const context = internalQuery({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, { businessId }): Promise<BusinessContext> => {
    const business = await ctx.db.get(businessId);
    if (!business) throw new Error("Negócio não encontrado.");
    // Havendo 3+ concorrentes reais, os de exemplo (seed) não chegam aos agentes (lib/demoScope).
    const competitors = activeCompetitors(
      await ctx.db
        .query("competitors")
        .withIndex("by_business", (q) => q.eq("businessId", businessId))
        .collect(),
    );
    const signals = await ctx.db
      .query("signals")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .collect();
    const insights = await ctx.db
      .query("insights")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .collect();
    const trends = await ctx.db
      .query("trends")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .collect();
    // Biblioteca por visitante: o agente só usa a mídia compartilhada + a de quem pediu (sem identidade, só a compartilhada).
    const viewer = await viewerOf(ctx);
    const media = (
      await ctx.db
        .query("media")
        .withIndex("by_business", (q) => q.eq("businessId", businessId))
        .collect()
    ).filter((m) => visibleToViewer(m.uploaderUserId, viewer));
    const knowledge = (
      await ctx.db
        .query("knowledge")
        .withIndex("by_business", (q) => q.eq("businessId", businessId))
        .collect()
    ).filter((k) => stillValid(k.text));
    const posts = await ctx.db
      .query("posts")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .order("desc")
      .take(40)
      .then((rows) => rows.filter((p) => visibleToViewer(p.createdByUserId, viewer)));
    return { business, competitors, signals, insights, trends, media, knowledge, posts };
  },
});

// ---------- Página pública /n/<slug> (GEO/AEO) ----------

/**
 * Dados da página pública, SEM login. Só responde para página ativada pelo negócio e devolve uma lista
 * fechada de campos públicos (lib/publicPage): nada de telefone cru (só o código do link rastreado da bio),
 * "não fazer", fatos internos, autores de avaliação ou avaliações de concorrentes.
 */
export const publicPage = query({
  args: { slug: v.string() },
  handler: async (ctx, { slug }): Promise<PublicPage | null> => {
    if (!PUBLIC_SLUG_RE.test(slug)) return null;
    const business = await ctx.db
      .query("businesses")
      .withIndex("by_public_slug", (q) => q.eq("publicSlug", slug))
      .first();
    if (!business || business.publicPageActive !== true) return null;
    const businessId = business._id;
    const [knowledge, signals, faqRows, bio, social] = await Promise.all([
      ctx.db.query("knowledge").withIndex("by_business", (q) => q.eq("businessId", businessId)).take(100),
      ctx.db.query("signals").withIndex("by_business", (q) => q.eq("businessId", businessId)).order("desc").take(400),
      ctx.db.query("faqEntries").withIndex("by_business", (q) => q.eq("businessId", businessId)).order("desc").take(50),
      ctx.db
        .query("trackedLinks")
        .withIndex("by_business_origin", (q) => q.eq("businessId", businessId).eq("origin", "bio"))
        .first(),
      ctx.db
        .query("socialSnapshots")
        .withIndex("by_business", (q) => q.eq("businessId", businessId))
        .order("desc")
        .first(),
    ]);
    const { offers, hours, about } = publicKnowledge(knowledge);
    const handle = publicInstagramHandle(social?.username, business.ctas.instagram);
    const whatsappOk = Boolean(bio?.active && (bio.target === "exemplo" || business.ctas.whatsapp));
    const instagram = instagramUrl(handle);
    const ifoodUrl = ifoodStoreUrl(business.ctas.ifood);
    const highlights = business.menuHighlights.slice(0, 12);
    const published = faqRows.filter((f) => f.status === "publicada").map((f) => ({ question: f.question, answer: f.answer }));
    const lastFaq = faqRows.find((f) => f.status === "publicada")?.updatedAt ?? 0;
    return {
      slug,
      name: business.name,
      niche: business.niche,
      neighborhood: business.neighborhood,
      city: business.city,
      // Coordenada só de quem já é ficha pública no Google (placeId): muito MEI trabalha em casa.
      latitude: business.placeId && Number.isFinite(business.latitude) && business.latitude !== 0 ? business.latitude : null,
      longitude: business.placeId && Number.isFinite(business.longitude) && business.longitude !== 0 ? business.longitude : null,
      isDemo: Boolean(business.isDemo),
      food: isFoodNiche(business.niche),
      about,
      hours,
      highlights,
      offers,
      faq: buildFaq({
        published,
        name: business.name,
        niche: business.niche,
        neighborhood: business.neighborhood,
        city: business.city,
        highlights,
        offers,
        hours,
        hasWhatsapp: whatsappOk,
        instagram: handle,
        hasIfood: Boolean(ifoodUrl),
      }),
      reviews: publicReviews(signals),
      rating: business.isDemo ? null : aggregateRating(signals),
      whatsappPath: whatsappOk && bio ? `/r/${bio.code}` : null,
      instagramUrl: instagram,
      ifoodUrl,
      updatedAt: Math.max(business._creationTime, lastFaq),
    };
  },
});

/** Páginas públicas ativas para o sitemap (só slug; a demo fica de fora: dados fictícios não vão para o Google). */
export const publicPages = query({
  args: {},
  // W04/W05: a demo também vem (marcada): o llms.txt da raiz lista todas as páginas no ar; o sitemap só as
  // indexáveis (a da demo é noindex, dados fictícios).
  handler: async (ctx): Promise<Array<{ slug: string; name: string; demo: boolean }>> => {
    const rows = await ctx.db.query("businesses").withIndex("by_public_slug", (q) => q.gt("publicSlug", "")).take(500);
    return rows
      .filter((b) => b.publicPageActive === true && b.publicSlug)
      .map((b) => ({ slug: b.publicSlug!, name: b.name, demo: Boolean(b.isDemo) }));
  },
});

/** Estado da página pública no painel: link, se está no ar e quantas perguntas da FAQ esperam publicação. */
export const publicPageStatus = tenantQuery({
  args: {},
  handler: async (ctx, { businessId }) => {
    const faq = await ctx.db.query("faqEntries").withIndex("by_business", (q) => q.eq("businessId", businessId)).take(100);
    const bio = await ctx.db
      .query("trackedLinks")
      .withIndex("by_business_origin", (q) => q.eq("businessId", businessId).eq("origin", "bio"))
      .first();
    const business = ctx.tenant.business;
    return {
      whatsappLink: Boolean(bio?.active),
      hasWhatsapp: Boolean(business.ctas.whatsapp),
      slug: business.publicSlug ?? null,
      active: business.publicPageActive === true,
      faqDraft: faq.filter((f) => f.status === "rascunho").length,
      faqPublished: faq.filter((f) => f.status === "publicada").length,
    };
  },
});

/**
 * Gera o slug (do nome, único) e liga/desliga a página. Fora da demo exige "negocio_editar" (o convidado da
 * demo pode ligar a página do negócio de exemplo).
 */
export const setPublicPage = tenantMutation({
  perm: "conteudo_criar",
  args: { active: v.boolean() },
  handler: async (ctx, { businessId, active }) => {
    const business = ctx.tenant.business;
    if (!business.isDemo && !can(ctx.tenant.role, "negocio_editar")) throw new ConvexError("Só quem edita o negócio pode publicar a página.");
    // A demo é compartilhada entre visitantes: um não desliga a página dos outros.
    if (business.isDemo && !active) throw new ConvexError("Na demo a página fica sempre no ar.");
    let slug = business.publicSlug;
    if (!slug) {
      const base = slugify(business.name);
      // Primeiro livre entre base, base-2, base-3… (confere direto no índice).
      for (let i = 1; !slug && i <= 50; i++) {
        const candidate = i === 1 ? base : `${base}-${i}`;
        const owner = await ctx.db
          .query("businesses")
          .withIndex("by_public_slug", (q) => q.eq("publicSlug", candidate))
          .first();
        if (!owner || owner._id === businessId) slug = candidate;
      }
      slug ??= `${base}-${Date.now().toString(36)}`;
    }
    await ctx.db.patch(businessId, { publicSlug: slug, publicPageActive: active });
    return { slug, active };
  },
});

/** "Publicar FAQ": as respostas em rascunho (da Vera) passam a aparecer na página pública. */
export const publishFaq = tenantMutation({
  perm: "conteudo_criar",
  args: {},
  handler: async (ctx, { businessId }) => {
    if (!ctx.tenant.business.isDemo && !can(ctx.tenant.role, "conteudo_publicar")) throw new ConvexError("Só quem publica conteúdo pode publicar a FAQ.");
    const drafts = (await ctx.db.query("faqEntries").withIndex("by_business", (q) => q.eq("businessId", businessId)).take(100)).filter(
      (f) => f.status === "rascunho",
    );
    const now = Date.now();
    for (const f of drafts) await ctx.db.patch(f._id, { status: "publicada", updatedAt: now });
    return { published: drafts.length };
  },
});

/** Manutenção: tira do ar a página pública de um negócio que não é real (teste da equipe). Nada é apagado; o dono religa no app. */
export const takeDownPublicPage = internalMutation({
  args: { slug: v.string() },
  handler: async (ctx, { slug }) => {
    const business = await ctx.db
      .query("businesses")
      .withIndex("by_public_slug", (q) => q.eq("publicSlug", slug))
      .first();
    if (!business) return false;
    await ctx.db.patch(business._id, { publicPageActive: false });
    return true;
  },
});

/** Migração: a demo já semeada ganha a página pública (o seed novo já nasce assim). Idempotente. */
export const ensureDemoPublicPage = internalMutation({
  args: {},
  handler: async (ctx) => {
    const demo = await ctx.db
      .query("businesses")
      .withIndex("by_slug", (q) => q.eq("slug", DEMO_SLUG))
      .first();
    if (!demo) return "sem demo";
    if (demo.publicSlug === DEMO_SLUG && demo.publicPageActive) return "já ativa";
    await ctx.db.patch(demo._id, { publicSlug: DEMO_SLUG, publicPageActive: true });
    return "ativada";
  },
});
