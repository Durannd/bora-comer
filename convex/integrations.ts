import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { internalMutation, internalQuery } from "./_generated/server";
import { encryptSecret, last4, MISSING_KEY_MESSAGE } from "./lib/crypto";
import { authedQuery, OWNER, tenantAction, tenantMutation, tenantQuery } from "./lib/tenancy";
import { hasLlm, llmLabel } from "./lib/llm";

/** Quais conectores estão ativos (só booleanos — nunca expõe as chaves). */
export function integrationStatusList() {
  return [
    {
      key: "llm",
      label: "IA dos agentes",
      connected: hasLlm(),
      note: hasLlm() ? `${llmLabel()} cuidando de textos, análises e imagens` : "Cérebro dos agentes; sem Anthropic ou Gemini, modo heurístico",
    },
    {
      key: "gemini_media",
      label: "Gemini (áudio e vídeo)",
      connected: Boolean(process.env.GEMINI_API_KEY),
      note: "Opcional com Anthropic: transcreve áudio do diário e analisa vídeo inline",
    },
    {
      key: "firecrawl",
      label: "Firecrawl",
      connected: Boolean(process.env.FIRECRAWL_API_KEY),
      note: "Concorrentes, eventos e buzz em páginas públicas",
    },
    { key: "resend", label: "Resend", connected: Boolean(process.env.RESEND_API_KEY), note: "Relatório semanal por e-mail" },
    { key: "trends", label: "Google Trends (RSS público)", connected: true, note: "Buscas em alta no Brasil, sem chave" },
    { key: "meteo", label: "Open-Meteo", connected: true, note: "Clima da cidade, sem chave" },
    { key: "youtube", label: "YouTube Data API", connected: Boolean(process.env.YOUTUBE_API_KEY), note: "Vídeos em alta no BR" },
    {
      key: "shotstack",
      label: "Shotstack",
      connected: Boolean(process.env.SHOTSTACK_API_KEY),
      note: "Render MP4 9:16; sem ele, preview no navegador",
    },
    {
      key: "instagram",
      label: "Instagram Graph API",
      connected: Boolean(process.env.IG_USER_ID && process.env.IG_ACCESS_TOKEN),
      note: "Publicação real; sem ele, simulada",
    },
    { key: "gbp", label: "Google Business Profile", connected: false, note: "Produção: OAuth do dono (todas as avaliações + resposta)" },
    { key: "ifood", label: "iFood Merchant API", connected: false, note: "Produção: avaliações da loja autorizada pelo dono" },
  ];
}

export const status = authedQuery({
  args: {},
  handler: async () => integrationStatusList(),
});

// ---------- Chaves dos clientes (cofre por negócio) ----------
// A cifra roda numa action (aleatoriedade real para o IV); a mutation interna só grava.

export const providerValidator = v.union(
  v.literal("google_places"),
  v.literal("apify"),
  v.literal("instagram"),
  v.literal("firecrawl"),
  v.literal("ifood"),
);
export type Provider = "google_places" | "apify" | "instagram" | "firecrawl" | "ifood";

const configValidator = v.object({
  placeId: v.optional(v.string()),
  igUserId: v.optional(v.string()),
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
};

/**
 * Chave reserva do servidor para este negócio. A do Instagram é UMA conta real: só a demo usa.
 * Places/Apify/Firecrawl do servidor só leem dados públicos (custo, não mistura dados entre clientes).
 */
export function envFallback(provider: Provider, business: { isDemo?: boolean }): string | undefined {
  if (provider === "instagram" && !business.isDemo) return undefined;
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

/** O botão "Conectar com Instagram" só aparece quando app Meta, callback e cofre estão configurados. */
export function instagramOAuthConfigured(): boolean {
  return Boolean(
    process.env.INSTAGRAM_APP_ID?.trim() && process.env.INSTAGRAM_APP_SECRET?.trim() && process.env.INTEGRATIONS_KEY && oauthRedirectBase(),
  );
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
    const t = (val ?? "").trim().slice(0, 300);
    if (t) out[k] = t;
  }
  return out;
};

export const saveCredential = tenantAction({
  roles: OWNER,
  args: {
    provider: providerValidator,
    secret: v.optional(v.string()),
    config: v.optional(configValidator),
  },
  handler: async (ctx, { businessId, provider, secret, config }): Promise<{ ok: true }> => {
    const trimmed = (secret ?? "").trim();
    if (trimmed.length > 4000) throw new ConvexError("Chave grande demais — confira se colou só a chave.");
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
    const patch = {
      ...(sealed ?? {}),
      ...(config ? { config: { ...(row?.config ?? {}), ...config } } : {}),
      status: status ?? ("pendente" as const),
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
          externalUserId: oauthAccount.externalUserId.slice(0, 120),
          scopes: oauthAccount.scopes.slice(0, 20).map((scope) => scope.slice(0, 120)),
          tokenExpiresAt: oauthAccount.tokenExpiresAt,
          tokenChangedAt: now,
          refreshError: undefined,
          updatedAt: now,
        };
        if (accountRow) await ctx.db.patch(accountRow._id, metadata);
        else await ctx.db.insert("oauthAccounts", { ...metadata, createdAt: now });
      } else if (accountRow) {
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
    const providers: Provider[] = ["google_places", "apify", "instagram", "firecrawl", "ifood"];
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
          reclameAquiSlug: row?.config?.reclameAquiSlug ?? null,
          ifoodUrl: row?.config?.ifoodUrl ?? null,
        },
      };
    });
  },
});

export const disconnect = tenantMutation({
  roles: OWNER,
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
  args: { businessId: v.id("businesses"), provider: providerValidator, error: v.optional(v.string()) },
  handler: async (ctx, { businessId, provider, error }) => {
    const row = await ctx.db
      .query("integrations")
      .withIndex("by_business_provider", (q) => q.eq("businessId", businessId).eq("provider", provider))
      .unique();
    if (!row) return;
    await ctx.db.patch(
      row._id,
      error ? { status: "erro", lastError: error } : { status: "ok", lastError: undefined, lastSyncAt: Date.now() },
    );
  },
});
