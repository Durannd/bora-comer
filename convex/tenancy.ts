// Contas e negócios: quem sou eu, meus negócios, entrar na demo, criar negócio.
// As verificações internas (check/checkDoc) servem os wrappers de action de convex/lib/tenancy.
import { corta } from "./lib/text";
import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalAction, internalMutation, internalQuery, mutation, query } from "./_generated/server";
import { DEMO_SLUG } from "./businesses";
import { isDemoUser, membershipOf, requireDocAccess, requireMember, requireUser, type Role, type TenantTable } from "./lib/tenancy";
import type { Capability } from "./lib/permissions";
import { exigePlano, resumoAcesso } from "./lib/acesso";
import { DUPLICATE_WINDOW_MS, isDemoBrand, recentDuplicate, sanitizeTone } from "./lib/onboardingProfile";
import { roleValidator } from "./schema";
import { seedDemo } from "./seed";
import { insertFunnelEvent } from "./funnel";
import { sanitizeAcquisition } from "./lib/funnel";

const rolesArg = v.optional(v.array(roleValidator));
// Capacidade exigida (validada contra a lista de convex/lib/permissions).
const permArg = v.optional(v.string());

// Pacote de aquisição capturado no cliente (sessionStorage, sem PII — ver lib/acquisition.ts).
// Tudo opcional e só tokens; o servidor sanitiza de novo antes de gravar — o cliente nunca é confiável.
// `ref` é aceito aqui porque o cliente captura, mas o funil não usa (ainda): sanitizeAcquisition descarta.
const acquisitionArg = v.optional(
  v.object({
    utm_source: v.optional(v.string()),
    utm_medium: v.optional(v.string()),
    utm_campaign: v.optional(v.string()),
    ref: v.optional(v.string()),
    referrerDomain: v.optional(v.string()),
  }),
);

/** Usuário logado (ou null). Nunca devolve dados de outra pessoa. */
export const me = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return null;
    const user = await ctx.db.get(userId);
    if (!user) return null;
    return { userId, email: user.email ?? null, isAnonymous: Boolean(user.isAnonymous), isDemo: isDemoUser(user), exigePlano: exigePlano() };
  },
});

/** Negócios a que o usuário tem acesso, com o papel dele em cada um. */
export const myBusinesses = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return [];
    const memberships = await ctx.db
      .query("memberships")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
    const out: Array<{ business: Doc<"businesses">; role: Role; acesso: ReturnType<typeof resumoAcesso> }> = [];
    for (const m of memberships) {
      // membershipOf aplica a regra demo ↔ sessão anônima.
      const tenant = await membershipOf(ctx, userId, m.businessId);
      if (tenant) out.push({ business: tenant.business, role: tenant.role, acesso: resumoAcesso(tenant.business) });
    }
    return out.sort((a, b) => a.business.name.localeCompare(b.business.name, "pt-BR"));
  },
});

/**
 * Visitante entra na demo (cria a demo se ainda não existe). A conta de demonstração vira EQUIPE
 * (publica de verdade no Instagram da demo); sessão anônima legada continua convidada.
 */
export const joinDemo = mutation({
  args: { acquisition: acquisitionArg },
  handler: async (ctx, args): Promise<Id<"businesses">> => {
    const userId = await requireUser(ctx);
    const user = await ctx.db.get(userId);
    if (!user || !isDemoUser(user)) throw new ConvexError("A demo é só para visitantes. Sua conta usa o seu próprio negócio.");
    let demo = await ctx.db
      .query("businesses")
      .withIndex("by_slug", (q) => q.eq("slug", DEMO_SLUG))
      .unique();
    if (!demo) {
      await seedDemo(ctx);
      demo = await ctx.db
        .query("businesses")
        .withIndex("by_slug", (q) => q.eq("slug", DEMO_SLUG))
        .unique();
    } else if (!demo.isDemo) {
      // Deployments antigos: o negócio da demo foi criado antes da flag.
      await ctx.db.patch(demo._id, { isDemo: true });
    }
    if (!demo) throw new ConvexError("Não deu para abrir a demo agora.");
    const existing = await ctx.db
      .query("memberships")
      .withIndex("by_business_user", (q) => q.eq("businessId", demo._id).eq("userId", userId))
      .unique();
    const role = user.isAnonymous ? "convidado" : "equipe";
    if (!existing) {
      await ctx.db.insert("memberships", { userId, businessId: demo._id, role, createdAt: Date.now() });
      // Marco do funil: primeira entrada DESTA pessoa na demo (a membership nova é a deduplicação —
      // sem hash de visitante, sem nada que identifique além da conta). Props de campanha sanitizadas.
      await insertFunnelEvent(ctx, { name: "demo_enter", businessId: demo._id, props: sanitizeAcquisition(args.acquisition) });
    }
    return demo._id;
  },
});

const clip = (t: string | undefined, n: number) => corta((t ?? "").trim(), n);

const slugify = (s: string) =>
  corta(s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, ""), 40) || "negocio";

const MAX_BUSINESSES_PER_USER = 5;

/** Onboarding: conta real cria o próprio negócio e vira dona. Nada sintético é semeado. */
export const createBusiness = mutation({
  args: {
    name: v.string(),
    city: v.string(),
    neighborhood: v.string(),
    niche: v.string(),
    tone: v.optional(v.string()),
    audience: v.optional(v.string()),
    goal: v.optional(v.string()),
    // Opcional e retrocompatível: clientes antigos não mandam e seguem funcionando igual.
    acquisition: acquisitionArg,
  },
  handler: async (ctx, args): Promise<Id<"businesses">> => {
    const userId = await requireUser(ctx);
    const user = await ctx.db.get(userId);
    if (!user || isDemoUser(user)) throw new ConvexError("Entre com seu e-mail para cadastrar o seu negócio.");
    const name = clip(args.name, 60);
    const city = clip(args.city, 60);
    const neighborhood = clip(args.neighborhood, 60);
    const niche = clip(args.niche, 80);
    if (!name || !city || !niche) throw new ConvexError("Preencha nome, cidade e tipo de negócio.");
    // Ninguém cadastra a marca da demo como se fosse a sua (QA O-13).
    if (isDemoBrand(name)) throw new ConvexError("Esse nome é do negócio de exemplo. Use o nome do seu negócio.");
    const owned = await ctx.db
      .query("memberships")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
    // Toque duplo / rede lenta: o mesmo nome pela mesma pessoa há pouco é o MESMO cadastro (QA O-03). As
    // mutations do Convex são serializáveis, então o segundo clique já enxerga o negócio do primeiro.
    const now = Date.now();
    const recent = owned.filter((m) => m.role === "dono" && now - m.createdAt <= DUPLICATE_WINDOW_MS);
    if (recent.length) {
      const rows = await Promise.all(recent.map((m) => ctx.db.get(m.businessId)));
      const dup = recentDuplicate(
        rows.flatMap((b) => (b && b.createdBy === userId ? [{ id: b._id, name: b.name, createdAt: b.createdAt }] : [])),
        name,
        now,
      );
      if (dup) return dup;
    }
    if (owned.filter((m) => m.role === "dono").length >= MAX_BUSINESSES_PER_USER) {
      throw new ConvexError(`Limite de ${MAX_BUSINESSES_PER_USER} negócios por conta.`);
    }
    // Slug só identifica (nunca autoriza): base legível + sufixo aleatório, nunca o da demo.
    const base = slugify(name);
    let slug = `${base}-${Math.random().toString(36).slice(2, 7)}`;
    while (
      slug === DEMO_SLUG ||
      (await ctx.db
        .query("businesses")
        .withIndex("by_slug", (q) => q.eq("slug", slug))
        .first())
    ) {
      slug = `${base}-${Math.random().toString(36).slice(2, 7)}`;
    }
    const businessId = await ctx.db.insert("businesses", {
      slug,
      name,
      niche,
      city,
      neighborhood,
      // Coordenadas preenchidas em seguida pela geocodificação da cidade (Open-Meteo, sem chave).
      latitude: 0,
      longitude: 0,
      audience: clip(args.audience, 300),
      // Tom é jeito de falar: instrução de prometer desconto não entra no prompt dos agentes (QA O-13).
      tone: sanitizeTone(clip(args.tone, 200)) || "Próximo, simples e simpático",
      menuHighlights: [],
      ctas: {},
      goal: clip(args.goal, 200) || "Ser mais lembrado no bairro e receber mais pedidos diretos",
      reportEmail: user.email,
      isDemo: false,
      createdBy: userId,
      createdAt: now,
    });
    await ctx.db.insert("memberships", { userId, businessId, role: "dono", createdAt: now });
    // Marco do funil: negócio criado. utm/referrer só quando vieram (e sanitizados — nada de valor
    // livre do cliente vai para a tabela). O retorno do duplicado acima não grava: é o MESMO cadastro.
    await insertFunnelEvent(ctx, {
      name: "business_created",
      businessId,
      props: sanitizeAcquisition(args.acquisition),
    });
    await ctx.scheduler.runAfter(0, internal.tenancy.geocode, { businessId });
    return businessId;
  },
});

/** Latitude/longitude da cidade para o clima do Radar (falha silenciosa: o Radar só pula o clima). */
export const geocode = internalAction({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, { businessId }) => {
    const business = await ctx.runQuery(internal.businesses.get, { businessId });
    const name = business.city.split(",")[0].trim();
    if (!name) return;
    try {
      const url = `https://geocoding-api.open-meteo.com/v1/search?${new URLSearchParams({ name, count: "1", language: "pt", countryCode: "BR" })}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
      if (!res.ok) return;
      const data = (await res.json()) as { results?: Array<{ latitude: number; longitude: number }> };
      const hit = data.results?.[0];
      if (hit) await ctx.runMutation(internal.tenancy.setCoordinates, { businessId, latitude: hit.latitude, longitude: hit.longitude });
    } catch {
      // Sem coordenadas o Radar segue com as outras fontes.
    }
  },
});

export const setCoordinates = internalMutation({
  args: { businessId: v.id("businesses"), latitude: v.number(), longitude: v.number() },
  handler: async (ctx, { businessId, latitude, longitude }) => ctx.db.patch(businessId, { latitude, longitude }),
});

// ---------- Verificações para actions (rodam com a identidade de quem chamou a action) ----------

export const check = internalQuery({
  args: { businessId: v.id("businesses"), roles: rolesArg, perm: permArg },
  handler: async (ctx, { businessId, roles, perm }) => requireMember(ctx, businessId, roles, perm as Capability | undefined),
});

const DOC_TABLES = new Set<string>([
  "actions",
  "competitors",
  "creators",
  "insights",
  "knowledge",
  "media",
  "posts",
  "signals",
  "trends",
  "visibilityRuns",
  "chatThreads",
  "catalogItems",
  "salesOrders",
  "salesConversations",
]);

export const checkDoc = internalQuery({
  args: { table: v.string(), id: v.string(), roles: rolesArg, perm: permArg },
  handler: async (ctx, { table, id, roles, perm }) => {
    if (!DOC_TABLES.has(table)) throw new ConvexError("Tabela não permitida.");
    const t = table as TenantTable;
    const normalized = ctx.db.normalizeId(t, id);
    if (!normalized) throw new ConvexError("Item não encontrado.");
    return requireDocAccess(ctx, t, normalized, roles, perm as Capability | undefined);
  },
});

/** Ids opcionais vindos do cliente numa action (ex.: trendId de createPost) precisam ser do mesmo negócio. */
export const assertOwned = internalQuery({
  args: { businessId: v.id("businesses"), table: v.string(), id: v.string() },
  handler: async (ctx, { businessId, table, id }) => {
    if (!DOC_TABLES.has(table)) throw new ConvexError("Tabela não permitida.");
    const normalized = ctx.db.normalizeId(table as TenantTable, id);
    const doc = normalized ? await ctx.db.get(normalized) : null;
    if (!doc || (doc as { businessId?: Id<"businesses"> }).businessId !== businessId) throw new ConvexError("Item não encontrado.");
    return true;
  },
});

// ---------- Migração (uma vez por deployment; idempotente) ----------

/**
 * `npx convex run tenancy:migrate`: marca a demo com isDemo e apaga as conversas antigas do copiloto
 * (eram de um único "dono" anônimo; agora cada conversa é de um usuário).
 */
export const migrate = internalMutation({
  args: {},
  handler: async (ctx) => {
    let demoMarked = false;
    const demo = await ctx.db
      .query("businesses")
      .withIndex("by_slug", (q) => q.eq("slug", DEMO_SLUG))
      .unique();
    if (demo && !demo.isDemo) {
      await ctx.db.patch(demo._id, { isDemo: true });
      demoMarked = true;
    }
    let threads = 0;
    let messages = 0;
    for (const t of await ctx.db.query("chatThreads").collect()) {
      if (t.userId) continue;
      for (const m of await ctx.db
        .query("chatMessages")
        .withIndex("by_thread", (q) => q.eq("threadId", t._id))
        .collect()) {
        await ctx.db.delete(m._id);
        messages++;
      }
      await ctx.db.delete(t._id);
      threads++;
    }
    return { demoMarked, threads, messages };
  },
});

/**
 * Antes de voltar para um commit anterior ao multi-tenant (ex.: 8777ea0): `npx convex run tenancy:prepareRollback`.
 * O schema antigo não conhece os campos novos, então eles saem dos documentos; o orçamento por negócio
 * e as conversas por usuário são apagados. As tabelas novas (auth, memberships) ficam — confira se o push
 * do schema antigo as aceita antes de contar com o rollback.
 */
export const prepareRollback = internalMutation({
  args: {},
  handler: async (ctx) => {
    let businesses = 0;
    for (const b of await ctx.db.query("businesses").collect()) {
      if (b.isDemo === undefined && b.createdBy === undefined && b.createdAt === undefined) continue;
      await ctx.db.patch(b._id, { isDemo: undefined, createdBy: undefined, createdAt: undefined });
      businesses++;
    }
    let usage = 0;
    for (const u of await ctx.db.query("usage").collect()) {
      if (u.businessId === undefined) continue;
      await ctx.db.delete(u._id);
      usage++;
    }
    let threads = 0;
    for (const t of await ctx.db.query("chatThreads").collect()) {
      if (t.userId === undefined) continue;
      for (const m of await ctx.db
        .query("chatMessages")
        .withIndex("by_thread", (q) => q.eq("threadId", t._id))
        .collect())
        await ctx.db.delete(m._id);
      await ctx.db.delete(t._id);
      threads++;
    }
    return { businesses, usage, threads };
  },
});
