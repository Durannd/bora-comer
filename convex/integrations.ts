import { corta } from "./lib/text";
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { internalAction, internalMutation, internalQuery, type MutationCtx } from "./_generated/server";
import { encryptSecret, last4, MISSING_KEY_MESSAGE } from "./lib/crypto";
import { pedirReserva } from "./lib/claude";
import { hasFeature } from "./lib/features";
import { hasGemini } from "./lib/gemini";
import { googleApp } from "./lib/googlePerfil";
import { tenantAction, tenantMutation, tenantQuery } from "./lib/tenancy";

/** O que o negócio tem conectado (linha do cofre com chave), sem a chave. */
export type ConnectedRow = { provider: string; connected: boolean };

/**
 * Quais conectores estão ativos para ESTE negócio (só booleanos, nunca expõe as chaves). O Instagram do
 * servidor é UMA conta real e só vale para a demo (DEMO_ONLY_PROVIDERS): negócio novo sem conexão própria
 * aparece "não conectado" na tela e no Assistente.
 */
export function integrationStatusList(business: { isDemo?: boolean }, rows: ConnectedRow[]) {
  const own = (provider: Provider) => rows.some((r) => r.provider === provider && r.connected);
  const viaServer = (provider: Provider, env: boolean) => env && Boolean(envFallback(provider, business));
  return [
    {
      key: "gemini",
      label: "Gemini (agentes e visão)",
      connected: hasGemini(),
      note: "Cérebro dos agentes; sem ele, modo heurístico",
    },
    {
      key: "firecrawl",
      label: "Firecrawl",
      connected: Boolean(process.env.FIRECRAWL_API_KEY),
      note: "Concorrentes, eventos e buzz em páginas públicas",
    },
    {
      key: "google_search",
      label: "Busca do Google (via Gemini)",
      connected: hasGemini(),
      note: "Pesquisa dos últimos 30 dias para o Radar e o Theo, sempre com link; cobre a busca na web sem o Firecrawl",
    },
    { key: "resend", label: "Resend", connected: Boolean(process.env.RESEND_API_KEY), note: "Relatório semanal por e-mail" },
    { key: "trends", label: "Google Trends (RSS público)", connected: true, note: "Buscas em alta no Brasil, sem chave" },
    { key: "meteo", label: "Open-Meteo", connected: true, note: "Clima da cidade, sem chave" },
    { key: "youtube", label: "YouTube Data API", connected: Boolean(process.env.YOUTUBE_API_KEY), note: "Vídeos em alta no BR" },
    {
      key: "shotstack",
      label: "Shotstack",
      connected: Boolean(process.env.SHOTSTACK_API_KEY),
      note: "Gera o vídeo MP4 em pé (9:16); sem ele, a prévia fica só no navegador",
    },
    {
      key: "instagram",
      label: "Instagram Graph API",
      connected: own("instagram") || viaServer("instagram", Boolean(process.env.IG_USER_ID && process.env.IG_ACCESS_TOKEN)),
      note: "Publicação real; sem ele, simulada",
    },
    {
      key: "google_places",
      label: "Google (Perfil público da empresa)",
      connected: own("google_places") || Boolean(process.env.GOOGLE_PLACES_API_KEY),
      note: "Avaliações públicas e SEO local; responder pelo app oficial do Google",
    },
    { key: "ifood", label: "iFood Merchant API", connected: false, note: "Produção: avaliações da loja autorizada pelo dono" },
  ];
}

export const status = tenantQuery({
  args: {},
  handler: async (ctx, { businessId }) => {
    const rows = await ctx.db
      .query("integrations")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .collect();
    return integrationStatusList(
      ctx.tenant.business,
      rows.map((r) => ({ provider: r.provider, connected: Boolean(r.cipherText) })),
    );
  },
});

// ---------- Chaves dos clientes (cofre por negócio) ----------
// A cifra roda numa action (aleatoriedade real para o IV); a mutation interna só grava.

export const providerValidator = v.union(
  v.literal("google_places"),
  v.literal("apify"),
  v.literal("instagram"),
  v.literal("firecrawl"),
  v.literal("ifood"),
  v.literal("instagram_fb"),
);
/** Tudo o que cabe no cofre. A conta do Google só entra pelo login: ninguém cola a chave dela (fica fora do validador público). */
const cofreValidator = v.union(...providerValidator.members, v.literal("google_business"));
export type Provider = "google_places" | "apify" | "instagram" | "firecrawl" | "ifood" | "instagram_fb" | "google_business";

const configValidator = v.object({
  placeId: v.optional(v.string()),
  igUserId: v.optional(v.string()),
  igUsername: v.optional(v.string()),
  reclameAquiSlug: v.optional(v.string()),
  ifoodUrl: v.optional(v.string()),
});

/** Chaves de servidor usadas quando o cliente não colou a dele. */
export const ENV_FALLBACK: Record<Provider, string | undefined> = {
  google_places: "GOOGLE_PLACES_API_KEY",
  apify: "APIFY_TOKEN",
  instagram: "IG_ACCESS_TOKEN",
  firecrawl: "FIRECRAWL_API_KEY",
  ifood: undefined,
  instagram_fb: "IG_FB_ACCESS_TOKEN",
  google_business: undefined,
};

/** Chaves do servidor que são UMA conta real (não dados públicos): só a demo usa. */
export const DEMO_ONLY_PROVIDERS: readonly Provider[] = ["instagram", "instagram_fb"];

/**
 * Chave reserva do servidor para este negócio. A do Instagram é UMA conta real: só a demo usa.
 * Places/Apify/Firecrawl do servidor só leem dados públicos (custo, não mistura dados entre clientes).
 */
export function envFallback(provider: Provider, business: { isDemo?: boolean }): string | undefined {
  if (DEMO_ONLY_PROVIDERS.includes(provider) && !business.isDemo) return undefined;
  return ENV_FALLBACK[provider];
}

/** Base do callback OAuth no Convex site. HTTPS em produção; HTTP só em localhost (dev). */
export function oauthRedirectBase(): string | null {
  const raw = (process.env.OAUTH_REDIRECT_BASE ?? process.env.CONVEX_SITE_URL ?? "").trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) return null;
    if (url.username || url.password || url.search || url.hash || url.pathname !== "/") return null;
    return url.origin;
  } catch {
    return null;
  }
}

/** O botão "Conectar com Instagram" só aparece quando um fluxo OAuth, callback e cofre estão configurados. */
export function instagramOAuthConfigured(): boolean {
  const legacy = Boolean(process.env.INSTAGRAM_APP_ID?.trim() && process.env.INSTAGRAM_APP_SECRET?.trim());
  const unified = Boolean(
    process.env.META_APP_ID?.trim() && process.env.META_APP_SECRET?.trim() && process.env.INSTAGRAM_UNIFIED_CONFIG_ID?.trim(),
  );
  return Boolean((legacy || unified) && process.env.INTEGRATIONS_KEY && oauthRedirectBase());
}

/** "Entrar com o Google": só com a flag da tela nova E as chaves do servidor. Na demo, nunca. */
export function googleContaLiberada(business: Parameters<typeof hasFeature>[0]): boolean {
  return Boolean(business && !business.isDemo && hasFeature(business, "avaliacoes") && googleApp() && process.env.INTEGRATIONS_KEY && oauthRedirectBase());
}

/**
 * Dado autenticado da cifra: id do negócio + provedor. Um ciphertext copiado para outro negócio não
 * decifra (o reset da demo reescreve o negócio no lugar, então o id é estável).
 */
export const cipherContext = (businessId: Id<"businesses">, provider: Provider) => `${businessId}:${provider}`;
/** Formato anterior (slug), só para decifrar linhas antigas. */
export const legacyCipherContext = (slug: string, provider: Provider) => `${slug}:${provider}`;

const cleanConfig = (config: Record<string, string | undefined> | undefined) => {
  if (!config) return undefined;
  const out: Record<string, string> = {};
  for (const [k, val] of Object.entries(config)) {
    const t = corta((val ?? "").trim(), 300);
    if (t) out[k] = t;
  }
  return out;
};

export const saveCredential = tenantAction({
  perm: "integracoes_gerir",
  args: {
    provider: providerValidator,
    secret: v.optional(v.string()),
    config: v.optional(configValidator),
  },
  handler: async (ctx, { businessId, provider, secret, config }): Promise<{ ok: true }> => {
    const trimmed = (secret ?? "").trim();
    if (trimmed.length > 4000) throw new ConvexError("Chave grande demais. Confira se colou só a chave.");
    let sealed: { cipherText: string; iv: string; last4: string } | undefined;
    if (trimmed) {
      if (!process.env.INTEGRATIONS_KEY) throw new ConvexError(MISSING_KEY_MESSAGE);
      try {
        const enc = await encryptSecret(trimmed, process.env.INTEGRATIONS_KEY, cipherContext(businessId, provider));
        sealed = { ...enc, last4: last4(trimmed) };
      } catch (error) {
        throw new ConvexError((error as Error).message);
      }
    }
    await ctx.runMutation(internal.integrations.upsertCredential, {
      businessId,
      provider,
      sealed,
      config: cleanConfig(config),
    });
    return { ok: true };
  },
});

/**
 * Outra conta do Instagram: o OK dos posts marcados era para a conta antiga, então eles voltam a esperar. Sem conta
 * anterior guardada (desconectou antes), post marcado só existe porque já houve uma: também volta.
 */
async function reopenForNewAccount(
  ctx: MutationCtx,
  businessId: Id<"businesses">,
  provider: Provider,
  before: { igUserId?: string; igUsername?: string } | undefined,
  next: { igUserId?: string; igUsername?: string },
): Promise<void> {
  if (provider !== "instagram" || before?.igUserId === next.igUserId) return;
  // Os dois fluxos da Meta podem dar ids diferentes para a mesma conta: o @ igual resolve.
  const name = (c?: { igUsername?: string }) => c?.igUsername?.replace(/^@/, "").toLowerCase();
  if (name(before) && name(before) === name(next)) return;
  if ((await ctx.db.get(businessId))?.isDemo) return;
  const posts = (
    await ctx.db
      .query("posts")
      .withIndex("by_status", (q) => q.eq("status", "agendado"))
      .collect()
  ).filter((p) => p.businessId === businessId);
  for (const p of posts) await ctx.db.patch(p._id, { status: "aprovacao", ownerChoice: undefined, publishBlock: undefined, publishAttempt: undefined });
  if (posts.length)
    await ctx.scheduler.runAfter(0, internal.messaging.notifyEvent, {
      businessId,
      kind: "ok",
      text: `Você conectou outra conta do Instagram. ${posts.length === 1 ? "O post que estava marcado voltou" : `Os ${posts.length} posts que estavam marcados voltaram`} a esperar o seu OK.`,
    });
}

export const upsertCredential = internalMutation({
  args: {
    businessId: v.id("businesses"),
    provider: providerValidator,
    sealed: v.optional(v.object({ cipherText: v.string(), iv: v.string(), last4: v.string() })),
    config: v.optional(configValidator),
    status: v.optional(v.union(v.literal("ok"), v.literal("erro"), v.literal("pendente"))),
    // Metadados não secretos de uma conexão OAuth. Sem este campo, um save manual do Instagram
    // desliga os metadados de renovação (o token colado pode não ser renovável pelo fluxo IG Login).
    oauthAccount: v.optional(
      v.object({
        connectedByUserId: v.id("users"),
        externalUserId: v.string(),
        flow: v.optional(v.union(v.literal("instagram_login"), v.literal("unified_login"))),
        clientBusinessId: v.optional(v.string()),
        scopes: v.array(v.string()),
        tokenExpiresAt: v.optional(v.number()),
      }),
    ),
  },
  handler: async (ctx, { businessId, provider, sealed, config, status, oauthAccount }) => {
    const row = await ctx.db
      .query("integrations")
      .withIndex("by_business_provider", (q) => q.eq("businessId", businessId).eq("provider", provider))
      .unique();
    const now = Date.now();
    if (config?.igUserId) await reopenForNewAccount(ctx, businessId, provider, row?.config, config);
    const patch = {
      ...(sealed ?? {}),
      ...(config ? { config: { ...(row?.config ?? {}), ...config } } : {}),
      status: status ?? (sealed ? "pendente" as const : (row?.status ?? "pendente" as const)),
      lastError: undefined,
      updatedAt: now,
    };
    if (row) await ctx.db.patch(row._id, patch);
    else await ctx.db.insert("integrations", { businessId, provider, ...patch });
    if (provider === "google_places" && config?.placeId) await ctx.db.patch(businessId, { placeId: config.placeId });

    if (provider === "instagram") {
      const accountRow = await ctx.db
        .query("oauthAccounts")
        .withIndex("by_business_provider", (q) => q.eq("businessId", businessId).eq("provider", "instagram"))
        .unique();
      if (oauthAccount) {
        const metadata = {
          businessId,
          provider: "instagram" as const,
          connectedByUserId: oauthAccount.connectedByUserId,
          externalUserId: corta(oauthAccount.externalUserId, 120),
          ...(oauthAccount.flow ? { flow: oauthAccount.flow } : {}),
          ...(oauthAccount.clientBusinessId ? { clientBusinessId: corta(oauthAccount.clientBusinessId, 120) } : {}),
          scopes: oauthAccount.scopes.slice(0, 20).map((scope) => corta(scope, 120)),
          tokenExpiresAt: oauthAccount.tokenExpiresAt,
          tokenChangedAt: now,
          refreshError: undefined,
          updatedAt: now,
        };
        if (accountRow) await ctx.db.patch(accountRow._id, metadata);
        else await ctx.db.insert("oauthAccounts", { ...metadata, createdAt: now });
      } else if (accountRow && sealed) {
        // Trocar o segredo por um token colado manualmente desliga a renovação OAuth.
        // Só editar configuração (ex.: confirmar o ID da conta) não pode derrubar os metadados.
        await ctx.db.delete(accountRow._id);
      }
    }
  },
});

/** O que a tela pode ver: nunca cipherText/iv — o objeto é montado campo a campo. */
export const connections = tenantQuery({
  args: {},
  handler: async (ctx, { businessId }) => {
    // O convidado da demo vê o que está conectado, mas não os 4 últimos caracteres das chaves.
    const showLast4 = ctx.tenant.role !== "convidado";
    const rows = await ctx.db
      .query("integrations")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .collect();
    const providers: Provider[] = ["google_places", "apify", "instagram", "firecrawl", "ifood", "instagram_fb"];
    const instagramOAuth = instagramOAuthConfigured();
    return providers.map((provider) => {
      const row = rows.find((r) => r.provider === provider);
      const envName = envFallback(provider, ctx.tenant.business);
      return {
        provider,
        connected: Boolean(row?.cipherText),
        serverKey: Boolean(envName && process.env[envName]),
        oauthConfigured: provider === "instagram" ? instagramOAuth : false,
        last4: showLast4 ? (row?.last4 ?? null) : null,
        status: row?.status ?? null,
        lastSyncAt: row?.lastSyncAt ?? null,
        lastError: row?.lastError ?? null,
        config: {
          placeId: row?.config?.placeId ?? null,
          igUserId: row?.config?.igUserId ?? null,
          igUsername: row?.config?.igUsername ?? null,
          reclameAquiSlug: row?.config?.reclameAquiSlug ?? null,
          ifoodUrl: row?.config?.ifoodUrl ?? null,
        },
      };
    });
  },
});

export const disconnect = tenantMutation({
  perm: "integracoes_gerir",
  semPlano: true, // tirar a conta daqui é direito da pessoa, com ou sem plano
  args: { provider: providerValidator },
  handler: async (ctx, { businessId, provider }) => {
    const row = await ctx.db
      .query("integrations")
      .withIndex("by_business_provider", (q) => q.eq("businessId", businessId).eq("provider", provider))
      .unique();
    if (row) await ctx.db.delete(row._id);
    if (provider === "instagram") {
      const account = await ctx.db
        .query("oauthAccounts")
        .withIndex("by_business_provider", (q) => q.eq("businessId", businessId).eq("provider", "instagram"))
        .unique();
      if (account) await ctx.db.delete(account._id);
    }
  },
});

/** Só para as actions de coleta (internas): devolve a linha cifrada. */
export const rows = internalQuery({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, { businessId }) =>
    ctx.db
      .query("integrations")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .collect(),
});

export const markSync = internalMutation({
  args: { businessId: v.id("businesses"), provider: cofreValidator, error: v.optional(v.string()) },
  handler: async (ctx, { businessId, provider, error }) => {
    const row = await ctx.db
      .query("integrations")
      .withIndex("by_business_provider", (q) => q.eq("businessId", businessId).eq("provider", provider))
      .unique();
    if (!row) return;
    const instagramAuthFailure = provider === "instagram" && /HTTP\s*(401|403)|"code"\s*:\s*190|OAuthException/i.test(error ?? "");
    const visibleError = instagramAuthFailure ? "A conexão do Instagram perdeu a autorização. Reconecte a conta." : error;
    await ctx.db.patch(
      row._id,
      visibleError ? { status: "erro", lastError: visibleError } : { status: "ok", lastError: undefined, lastSyncAt: Date.now() },
    );
  },
});

/** Confere se a reserva da IA (lib/claude) responde de dentro do Convex: `npx convex run integrations:testarReserva`. */
export const testarReserva = internalAction({
  args: {},
  handler: async () => {
    const inicio = Date.now();
    const r = await pedirReserva({ contents: [{ role: "user", parts: [{ text: "Responda só: ok" }] }] }, "teste", "verificação", 30000);
    return { ok: Boolean(r), ms: Date.now() - inicio };
  },
});
