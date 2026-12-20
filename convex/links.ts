// Link de WhatsApp rastreado por post/ação/bio (/r/<code>) + QR. O clique é REAL, nunca estimado:
// o route handler do Next calcula o visitante (hash diário, sem IP cru) e chama a HTTP action protegida
// por segredo (convex/linksHttp.ts), que chama `recordClick` (internal). Nenhuma mutation pública fora dos wrappers.
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, internalQuery, type MutationCtx, type QueryCtx } from "./_generated/server";
import { inventedPromises } from "./lib/guards";
import { brDay, CODE_RE, dailySeries, isBot, isPrefetch, linkMessage, newCode, shouldCount, waUrl } from "./lib/clicks";
import { requireOwned, tenantMutation, tenantQuery, type Tenant } from "./lib/tenancy";
import { isPlaceholderPhone, corta } from "./lib/text";

const DEMO_LINK_CAP = 10;
const RETENTION_MS = 90 * 86400000;
const NO_WHATSAPP = "Cadastre o WhatsApp da casa em Ajustes para gerar o link.";

async function profileText(ctx: QueryCtx, business: Doc<"businesses">): Promise<string> {
  const knowledge = await ctx.db
    .query("knowledge")
    .withIndex("by_business", (q) => q.eq("businessId", business._id))
    .collect();
  return `${business.goal} ${JSON.stringify(business.ctas)} ${knowledge.map((k) => k.text).join(" ")}`;
}

async function uniqueCode(ctx: QueryCtx): Promise<string> {
  for (let i = 0; i < 5; i++) {
    const code = newCode();
    const taken = await ctx.db
      .query("trackedLinks")
      .withIndex("by_code", (q) => q.eq("code", code))
      .first();
    if (!taken) return code;
  }
  throw new ConvexError("Não deu para gerar o link agora. Tente de novo.");
}

type NewLink = { origin: Doc<"trackedLinks">["origin"]; label: string; title?: string; postId?: Id<"posts">; actionId?: Id<"actions">; target?: Doc<"trackedLinks">["target"] };

/** Cria um link (com as travas: WhatsApp cadastrado, teto da demo, mensagem sem promessa inventada). */
async function createLink(ctx: MutationCtx, tenant: Pick<Tenant, "business" | "userId">, input: NewLink): Promise<Doc<"trackedLinks">> {
  const business = tenant.business;
  const isDemo = Boolean(business.isDemo);
  const target = input.target ?? (isDemo ? "exemplo" : "whatsapp");
  // Link da vitrine não exige WhatsApp nem passa na trava de promessa: o destino é a loja, não o wa.me.
  if (target === "whatsapp" && !isDemo && isPlaceholderPhone(business.ctas.whatsapp)) throw new ConvexError(NO_WHATSAPP);
  if (isDemo) {
    // Os links sobrevivem ao reset da demo (o QR da bio fica impresso), mas posts e ações ganham ids novos:
    // só conta o da bio e os que ainda apontam para um post/ação existente (órfão não ocupa vaga).
    const existing = await ctx.db
      .query("trackedLinks")
      .withIndex("by_business", (q) => q.eq("businessId", business._id))
      .collect();
    let live = 0;
    for (const l of existing) {
      if (l.origin === "bio" || (l.postId && (await ctx.db.get(l.postId))) || (l.actionId && (await ctx.db.get(l.actionId)))) live += 1;
    }
    if (live >= DEMO_LINK_CAP) throw new ConvexError("A demo já tem links demais. Use os que já existem.");
  }
  const code = await uniqueCode(ctx);
  let message = target === "loja" ? `Quero comprar direto na vitrine (ref ${code}).` : linkMessage({ origin: input.origin, title: input.title, code, niche: business.niche });
  // A mensagem não pode prometer o que a casa não oferece (ex.: título com "promoção" sem oferta cadastrada).
  if (target !== "loja" && inventedPromises(message, await profileText(ctx, business)).length) message = linkMessage({ origin: "bio", code, niche: business.niche });
  const id = await ctx.db.insert("trackedLinks", {
    businessId: business._id,
    code,
    origin: input.origin,
    postId: input.postId,
    actionId: input.actionId,
    label: corta(input.label, 120),
    message,
    target,
    active: true,
    clicks: 0,
    createdBy: tenant.userId,
    createdAt: Date.now(),
  });
  return (await ctx.db.get(id))!;
}

function publicLink(l: Doc<"trackedLinks">) {
  return {
    _id: l._id,
    code: l.code,
    origin: l.origin,
    label: l.label,
    message: l.message,
    target: l.target,
    active: l.active,
    clicks: l.clicks,
    postId: l.postId,
    actionId: l.actionId,
    createdAt: l.createdAt,
  };
}
export type PublicLink = ReturnType<typeof publicLink>;

/** Link do post (idempotente). Também usado por quem aprova o post, se quiser chamar o helper. */
export async function ensureLinkForPost(ctx: MutationCtx, tenant: Pick<Tenant, "business" | "userId">, post: Doc<"posts">) {
  const found = await ctx.db
    .query("trackedLinks")
    .withIndex("by_business_post", (q) => q.eq("businessId", post.businessId).eq("postId", post._id))
    .first();
  if (found) return found;
  return createLink(ctx, tenant, { origin: "post", postId: post._id, title: post.title, label: `Post: ${post.title}` });
}

// Qualquer membro: o convidado só existe na demo (membershipOf), onde há teto de links.
export const ensureForPost = tenantMutation({
  perm: "conteudo_criar",
  args: { postId: v.id("posts") },
  handler: async (ctx, { postId }) => {
    const post = await requireOwned(ctx, "posts", postId, ctx.tenant);
    return publicLink(await ensureLinkForPost(ctx, ctx.tenant, post));
  },
});

export const createForAction = tenantMutation({
  perm: "acoes_gerir",
  args: { actionId: v.id("actions") },
  handler: async (ctx, { actionId }) => {
    const action = await requireOwned(ctx, "actions", actionId, ctx.tenant);
    const found = await ctx.db
      .query("trackedLinks")
      .withIndex("by_business_action", (q) => q.eq("businessId", ctx.tenant.businessId).eq("actionId", actionId))
      .first();
    if (found) return publicLink(found);
    return publicLink(await createLink(ctx, ctx.tenant, { origin: "acao", actionId, title: action.title, label: `Ação: ${action.title}` }));
  },
});

/** Link fixo da bio (QR do balcão e da embalagem). Dono; na demo (sem dono), o convidado também. */
export const ensureBio = tenantMutation({
  perm: "conteudo_criar",
  args: {},
  handler: async (ctx, { businessId }) => {
    if (!ctx.tenant.business.isDemo && ctx.tenant.role !== "dono") throw new ConvexError("Só o dono do negócio pode fazer isso.");
    const found = await ctx.db
      .query("trackedLinks")
      .withIndex("by_business_origin", (q) => q.eq("businessId", businessId).eq("origin", "bio"))
      .first();
    if (found) return publicLink(found);
    return publicLink(await createLink(ctx, ctx.tenant, { origin: "bio", label: "Link da bio" }));
  },
});

/** Link rastreado da vitrine pública do Ravi Close (/loja/<storeSlug>). Não exige WhatsApp: o destino é a loja/checkout. */
export const ensureStore = tenantMutation({
  perm: "conteudo_criar",
  args: {},
  handler: async (ctx, { businessId }) => {
    if (!ctx.tenant.business.isDemo && ctx.tenant.role !== "dono") throw new ConvexError("Só o dono do negócio pode fazer isso.");
    const found = await ctx.db
      .query("trackedLinks")
      .withIndex("by_business_origin", (q) => q.eq("businessId", businessId).eq("origin", "bio"))
      .collect();
    const existing = found.find((link) => link.target === "loja");
    if (existing) return publicLink(existing);
    return publicLink(await createLink(ctx, ctx.tenant, { origin: "bio", label: "Link da vitrine", target: "loja" }));
  },
});

export const setActive = tenantMutation({
  perm: "integracoes_gerir",
  args: { linkId: v.id("trackedLinks"), active: v.boolean() },
  handler: async (ctx, { linkId, active }) => {
    await requireOwned(ctx, "trackedLinks", linkId, ctx.tenant);
    await ctx.db.patch(linkId, { active });
  },
});

/** Links do negócio (nunca devolve visitantes nem cliques individuais). */
export const list = tenantQuery({
  args: {},
  handler: async (ctx, { businessId }) => {
    const rows = await ctx.db
      .query("trackedLinks")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .order("desc")
      .take(200);
    return rows.map(publicLink);
  },
});

/** Janela padrão do número "cliques reais no WhatsApp" em todas as telas (Hoje, Posts, Assistente). */
export const CLICKS_WINDOW_DAYS = 7;

/** Cliques do link rastreado nos últimos N dias (todos os links). Fonte única do número nas telas. */
export async function clicksSince(ctx: QueryCtx, businessId: Id<"businesses">, days = CLICKS_WINDOW_DAYS, now = Date.now()) {
  const n = Math.min(30, Math.max(1, Math.round(days)));
  const clicks = await ctx.db
    .query("linkClicks")
    .withIndex("by_business_at", (q) => q.eq("businessId", businessId).gte("at", now - n * 86400000))
    .take(5000);
  return { days: n, clicks, counted: clicks.filter((c) => c.counted) };
}

/** Cliques reais (contados) nos últimos N dias: total, série por dia e top 3 links. */
export const stats = tenantQuery({
  args: { days: v.optional(v.number()) },
  handler: async (ctx, { businessId, days }) => {
    const now = Date.now();
    const { days: n, clicks, counted } = await clicksSince(ctx, businessId, days ?? CLICKS_WINDOW_DAYS, now);
    const byLink = new Map<string, number>();
    for (const c of counted) byLink.set(c.linkId, (byLink.get(c.linkId) ?? 0) + 1);
    const top: Array<{ code: string; label: string; clicks: number; origin: string }> = [];
    for (const [linkId, total] of [...byLink.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3)) {
      const link = await ctx.db.get(linkId as Id<"trackedLinks">);
      if (link && link.businessId === businessId) top.push({ code: link.code, label: link.label, clicks: total, origin: link.origin });
    }
    const links = await ctx.db
      .query("trackedLinks")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .take(200);
    return {
      days: n,
      total: counted.length,
      ignored: clicks.length - counted.length,
      series: dailySeries(clicks, now, n),
      top,
      lastClickAt: counted.length ? Math.max(...counted.map((c) => c.at)) : null,
      links: links.length,
      allTime: links.reduce((s, l) => s + l.clicks, 0),
    };
  },
});

/** Link rastreado de cada post + soma de cliques reais (o simulado do Instagram nunca entra aqui). */
export async function linksByPost(ctx: QueryCtx, businessId: Id<"businesses">): Promise<Map<string, { clicks: number; link: PublicLink }>> {
  const links = await ctx.db
    .query("trackedLinks")
    .withIndex("by_business", (q) => q.eq("businessId", businessId))
    .take(500);
  const out = new Map<string, { clicks: number; link: PublicLink }>();
  for (const l of links) {
    if (!l.postId) continue;
    const prev = out.get(l.postId);
    out.set(l.postId, { clicks: (prev?.clicks ?? 0) + l.clicks, link: prev?.link ?? publicLink(l) });
  }
  return out;
}

type ClickResult = { kind: "redirect"; url: string } | { kind: "exemplo" } | { kind: "notfound" };

/**
 * Registra um clique (sem usuário: chamado só pela HTTP action com segredo). Devolve apenas o destino:
 * nunca businessId, linkId nem contagem. Bots e prefetch recebem o redirect (o preview funciona) mas não contam.
 */
export const recordClick = internalMutation({
  args: {
    code: v.string(),
    visitor: v.string(),
    device: v.union(v.literal("mobile"), v.literal("desktop"), v.literal("outro")),
    ua: v.string(),
    method: v.string(),
    purpose: v.optional(v.string()),
  },
  handler: async (ctx, { code, visitor, device, ua, method, purpose }): Promise<ClickResult> => {
    if (!CODE_RE.test(code)) return { kind: "notfound" };
    const link = await ctx.db
      .query("trackedLinks")
      .withIndex("by_code", (q) => q.eq("code", code))
      .first();
    if (!link || !link.active) return { kind: "notfound" };
    const business = await ctx.db.get(link.businessId);
    if (!business) return { kind: "notfound" };
    let result: ClickResult;
    if (link.target === "loja") {
      // Vitrine do Ravi Close: leva para a loja pública com a atribuição do link na query
      // (o checkout lê ref/utm e grava no pedido). Vale para demo e real — a loja da demo existe.
      const slug = business.storeSlug ?? business.slug;
      const base = (process.env.APP_URL || process.env.SITE_URL || "").replace(/\/$/, "");
      const query = new URLSearchParams({ ref: link.code, utm_source: "ravi", utm_medium: "tracked_link", utm_campaign: link.code });
      result = { kind: "redirect", url: `${base}/loja/${encodeURIComponent(slug)}?${query.toString()}` };
    } else if (business.isDemo) result = { kind: "exemplo" };
    else {
      const dest = waUrl(business.ctas.whatsapp, link.message);
      if (dest.kind !== "whatsapp") return { kind: "notfound" };
      result = { kind: "redirect", url: dest.url };
    }

    const now = Date.now();
    const lastMinute = await ctx.db
      .query("linkClicks")
      .withIndex("by_business_link", (q) =>
        q
          .eq("businessId", link.businessId)
          .eq("linkId", link._id)
          .gt("at", now - 60000),
      )
      .take(120);
    // Teto de escrita: uma rajada de robô não enche a tabela de auditoria.
    if (lastMinute.length >= 120) return result;
    const bot = isBot(ua);
    let decision: { counted: boolean; reason?: string };
    if (bot) decision = { counted: false, reason: corta(`bot:${bot}`, 40) };
    else if (isPrefetch({ method, purpose })) decision = { counted: false, reason: "prefetch" };
    else {
      const recent = await ctx.db
        .query("linkClicks")
        .withIndex("by_business_visitor", (q) =>
          q
            .eq("businessId", link.businessId)
            .eq("visitor", visitor)
            .gt("at", now - 31 * 60000),
        )
        .collect();
      const last = recent.filter((r) => r.linkId === link._id && r.counted).sort((a, b) => b.at - a.at)[0];
      decision = shouldCount({ lastSameVisitorAt: last?.at, countedLastMinute: lastMinute.filter((r) => r.counted).length, now });
    }
    await ctx.db.insert("linkClicks", {
      businessId: link.businessId,
      linkId: link._id,
      at: now,
      day: brDay(now),
      visitor: corta(visitor, 32),
      device,
      counted: decision.counted,
      reason: decision.reason,
    });
    if (decision.counted) await ctx.db.patch(link._id, { clicks: link.clicks + 1 });
    return result;
  },
});

/** Página /r/<code>/exemplo: só para link ATIVO de tenant demo. Devolve só o nome público e a mensagem. */
export const preview = internalQuery({
  args: { code: v.string() },
  handler: async (ctx, { code }) => {
    if (!CODE_RE.test(code)) return null;
    const link = await ctx.db
      .query("trackedLinks")
      .withIndex("by_code", (q) => q.eq("code", code))
      .first();
    if (!link || !link.active) return null;
    const business = await ctx.db.get(link.businessId);
    if (!business?.isDemo) return null;
    return { businessName: business.name, message: link.message };
  },
});

/** Retenção (LGPD): cliques individuais com mais de 90 dias saem; os contadores ficam. */
export const purgeOld = internalMutation({
  args: {},
  handler: async (ctx) => {
    const cutoff = Date.now() - RETENTION_MS;
    for (const b of await ctx.db.query("businesses").collect()) {
      const old = await ctx.db
        .query("linkClicks")
        .withIndex("by_business_at", (q) => q.eq("businessId", b._id).lt("at", cutoff))
        .take(500);
      for (const row of old) await ctx.db.delete(row._id);
    }
  },
});
