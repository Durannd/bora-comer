// OAuth do Instagram (Business Login for Instagram): início autenticado pelo dono,
// callback sem identidade ligado pelo state de uso único e renovação dos tokens longos.
// Nenhum token ou client_secret aparece em URL de retorno, log ou documento oauthAccounts.
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { httpAction, internalAction, internalMutation, internalQuery, type ActionCtx } from "./_generated/server";
import { cipherContext, oauthRedirectBase } from "./integrations";
import { decryptSecret, encryptSecret, last4, MISSING_KEY_MESSAGE } from "./lib/crypto";
import { cronsDisabled } from "./lib/crons";
import { tenantAction } from "./lib/tenancy";

export const INSTAGRAM_STATE_TTL_MS = 10 * 60 * 1000;
const CALLBACK_PATH = "/oauth/instagram/callback";
const DAY_MS = 24 * 60 * 60 * 1000;
// A Meta renova tokens ainda válidos com pelo menos 24h; na prática esperamos entrarem
// na segunda metade da validade (~60 dias) para reduzir chamadas e contencioso de rate limit.
const MIN_TOKEN_AGE_TO_REFRESH_MS = DAY_MS;
const REFRESH_WINDOW_MS = 30 * DAY_MS;

// Escopos implementados neste fluxo: leitura básica/mídia, comentários e publicação.
// Insights NÃO entram aqui; a UI não pode prometê-los por causa desta conexão.
// A Meta pode exigir acesso avançado/App Review para autorizar contas de clientes fora do app.
// Limitação real da plataforma: apps Meta criados agora podem não oferecer "Instagram Login"
// (a Meta recomenda Unified Login para integrações novas); este fluxo atende apps Instagram Login existentes.
export const INSTAGRAM_OAUTH_SCOPES = [
  "instagram_business_basic",
  "instagram_business_manage_comments",
  "instagram_business_content_publish",
] as const;

function randomState(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function configuredApp(): { clientId: string; clientSecret: string } | null {
  const clientId = process.env.INSTAGRAM_APP_ID?.trim();
  const clientSecret = process.env.INSTAGRAM_APP_SECRET?.trim();
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

/** Cria o state efêmero e devolve a URL oficial para onde o navegador do dono deve ir. */
export const startInstagramOAuth = tenantAction({
  // Cofre: só o dono tem integracoes_gerir (ver convex/lib/permissions) — equivalente ao papel de dono.
  perm: "integracoes_gerir",
  args: {},
  handler: async (ctx, { businessId }): Promise<{ authorizationUrl: string; callbackUrl: string; expiresAt: number }> => {
    const app = configuredApp();
    if (!app) {
      throw new ConvexError(
        "A conexão em um clique ainda não está configurada. A equipe precisa cadastrar o app da Meta (INSTAGRAM_APP_ID/INSTAGRAM_APP_SECRET).",
      );
    }
    const base = oauthRedirectBase();
    if (!base) {
      throw new ConvexError("O endereço de callback OAuth não está configurado no Convex (OAUTH_REDIRECT_BASE ou CONVEX_SITE_URL).");
    }
    if (!process.env.INTEGRATIONS_KEY) throw new ConvexError(MISSING_KEY_MESSAGE);

    const now = Date.now();
    const state = randomState();
    const expiresAt = now + INSTAGRAM_STATE_TTL_MS;
    await ctx.runMutation(internal.oauth.createInstagramState, {
      state,
      businessId,
      userId: ctx.tenant.userId,
      expiresAt,
    });

    const callbackUrl = `${base}${CALLBACK_PATH}`;
    const url = new URL("https://www.instagram.com/oauth/authorize");
    url.searchParams.set("client_id", app.clientId);
    url.searchParams.set("redirect_uri", callbackUrl);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", INSTAGRAM_OAUTH_SCOPES.join(","));
    url.searchParams.set("state", state);
    return { authorizationUrl: url.toString(), callbackUrl, expiresAt };
  },
});

export const createInstagramState = internalMutation({
  args: {
    state: v.string(),
    businessId: v.id("businesses"),
    userId: v.id("users"),
    expiresAt: v.number(),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    // Limpeza oportunista e pequena: states abandonados não acumulam indefinidamente.
    const expired = await ctx.db
      .query("oauthStates")
      .withIndex("by_expiresAt", (q) => q.lt("expiresAt", now))
      .take(25);
    for (const row of expired) await ctx.db.delete(row._id);

    const existing = await ctx.db
      .query("oauthStates")
      .withIndex("by_state", (q) => q.eq("state", args.state))
      .unique();
    if (existing) throw new Error("Colisão de state OAuth; tente novamente.");
    await ctx.db.insert("oauthStates", { ...args, provider: "instagram", createdAt: now });
  },
});

/**
 * Consome o state atomicamente. Mesmo expirado ele é apagado: nunca há segunda tentativa
 * com o mesmo valor e o callback não executa nada para state inválido.
 */
export const consumeInstagramState = internalMutation({
  args: { state: v.string() },
  handler: async (ctx, { state }) => {
    const row = await ctx.db
      .query("oauthStates")
      .withIndex("by_state", (q) => q.eq("state", state))
      .unique();
    if (!row) return { ok: false as const, reason: "invalid" as const };
    await ctx.db.delete(row._id);
    if (row.expiresAt <= Date.now()) return { ok: false as const, reason: "expired" as const };
    return { ok: true as const, state: row };
  },
});

/** Retenção dos states efêmeros mesmo quando ninguém inicia um fluxo novo. */
export const purgeExpiredStates = internalMutation({
  args: { now: v.number() },
  handler: async (ctx, { now }) => {
    const expired = await ctx.db
      .query("oauthStates")
      .withIndex("by_expiresAt", (q) => q.lt("expiresAt", now))
      .take(200);
    for (const row of expired) await ctx.db.delete(row._id);
    return { deleted: expired.length };
  },
});

type JsonObject = Record<string, unknown>;
const asObject = (value: unknown): JsonObject | null => (value && typeof value === "object" && !Array.isArray(value) ? (value as JsonObject) : null);

/**
 * A Meta às vezes serializa user_id como número JSON de 17+ dígitos. JSON.parse perderia precisão
 * antes de qualquer validação; protegemos inteiros grandes como string no texto antes de parsear.
 */
function parseJsonPreservingLargeInts(text: string): unknown {
  const protectedText = text.replace(/("(?:\\.|[^"\\])*"\s*:\s*)(-?\d{16,})(?=\s*[,}\]])/g, '$1"$2"');
  return JSON.parse(protectedText);
}

/** Fetch da troca/renovação sem copiar corpo de erro da Meta (pode repetir parâmetros sensíveis). */
async function fetchJsonNoBody<T = unknown>(url: string, init: RequestInit, label: string, timeoutMs = 15000): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let res: Response;
  try {
    res = await fetch(url, { ...init, signal: controller.signal });
  } catch (error) {
    const aborted = (error as Error).name === "AbortError";
    throw new Error(aborted ? `${label}: tempo esgotado` : `${label}: falha de rede`);
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) throw new Error(`${label} falhou (HTTP ${res.status})`);
  try {
    return parseJsonPreservingLargeInts(await res.text()) as T;
  } catch {
    throw new Error(`${label}: resposta inválida`);
  }
}

function permissionsOf(value: unknown): string[] {
  if (typeof value === "string") return value.split(",").map((s) => s.trim()).filter(Boolean);
  if (Array.isArray(value)) return value.filter((s): s is string => typeof s === "string");
  return [];
}

function shortTokenParts(payload: unknown): { token: string; igUserId: string; scopes: string[] } | null {
  const root = asObject(payload);
  if (!root) return null;
  // A Meta já respondeu nos dois formatos: plano e { data: [ ... ] }.
  const entry = Array.isArray(root.data) ? asObject(root.data[0]) : root;
  if (!entry) return null;
  const token = typeof entry.access_token === "string" ? entry.access_token : "";
  const rawUserId = entry.user_id;
  const igUserId = typeof rawUserId === "string" || typeof rawUserId === "number" ? String(rawUserId) : "";
  if (!token || !igUserId) return null;
  return { token, igUserId, scopes: permissionsOf(entry.permissions) };
}

function expiresAtFrom(payload: unknown, now: number): number | undefined {
  const raw = asObject(payload)?.expires_in;
  const seconds = typeof raw === "number" ? raw : typeof raw === "string" ? Number(raw) : NaN;
  return Number.isFinite(seconds) && seconds > 0 ? now + Math.floor(seconds * 1000) : undefined;
}

type ExchangedInstagramToken = {
  token: string;
  igUserId: string;
  scopes: string[];
  tokenExpiresAt?: number;
};

/** Troca o código por token curto e depois pelo longo. Sem token longo não gravamos uma conexão que morre em 1h. */
async function exchangeInstagramCode(code: string, redirectUri: string): Promise<ExchangedInstagramToken> {
  const app = configuredApp();
  if (!app) throw new Error("App Meta não configurado");

  const shortPayload = await fetchJsonNoBody(
    "https://api.instagram.com/oauth/access_token",
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: app.clientId,
        client_secret: app.clientSecret,
        grant_type: "authorization_code",
        redirect_uri: redirectUri,
        code,
      }),
    },
    "Troca do código do Instagram",
  );
  const short = shortTokenParts(shortPayload);
  if (!short) throw new Error("Troca do código do Instagram: resposta sem token ou usuário");

  const longUrl = new URL("https://graph.instagram.com/access_token");
  longUrl.searchParams.set("grant_type", "ig_exchange_token");
  longUrl.searchParams.set("client_secret", app.clientSecret);
  longUrl.searchParams.set("access_token", short.token);
  const now = Date.now();
  const longPayload = await fetchJsonNoBody(longUrl.toString(), {}, "Troca por token longo do Instagram");
  const longObject = asObject(longPayload);
  const longToken = typeof longObject?.access_token === "string" ? longObject.access_token : "";
  if (!longToken) throw new Error("Troca por token longo do Instagram: resposta sem token");

  return {
    token: longToken,
    igUserId: short.igUserId,
    scopes: short.scopes,
    tokenExpiresAt: expiresAtFrom(longPayload, now),
  };
}

async function storeExchangedToken(ctx: ActionCtx, state: Doc<"oauthStates">, exchanged: ExchangedInstagramToken): Promise<void> {
  const encrypted = await encryptSecret(exchanged.token, process.env.INTEGRATIONS_KEY, cipherContext(state.businessId, "instagram"));
  await ctx.runMutation(internal.integrations.upsertCredential, {
    businessId: state.businessId,
    provider: "instagram",
    sealed: { ...encrypted, last4: last4(exchanged.token) },
    config: { igUserId: exchanged.igUserId },
    status: "ok",
    oauthAccount: {
      connectedByUserId: state.userId,
      externalUserId: exchanged.igUserId,
      scopes: exchanged.scopes,
      tokenExpiresAt: exchanged.tokenExpiresAt,
    },
  });
}

function validSiteBase(rawValue: string | undefined): string | null {
  const raw = (rawValue ?? "").trim();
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

function appSiteBase(): string | null {
  // SITE_URL é o endereço do front usado pelo login; APP_URL é o fallback já usado em outras partes do app.
  return validSiteBase(process.env.SITE_URL) ?? validSiteBase(process.env.APP_URL);
}

type OAuthRedirectError = "ig_state" | "ig_expired" | "ig_denied" | "ig_code" | "ig_exchange" | "ig_config";

function missingSiteResponse(): Response {
  return new Response("SITE_URL não configurado no servidor; a conexão não pode voltar para o app.", {
    status: 500,
    headers: { "Cache-Control": "no-store", "Content-Type": "text/plain; charset=utf-8" },
  });
}

function redirectToApp(pathWithQuery: string): Response {
  const base = appSiteBase();
  if (!base) return missingSiteResponse();
  return new Response(null, {
    status: 302,
    headers: { Location: `${base}${pathWithQuery}`, "Cache-Control": "no-store" },
  });
}

const oauthFailure = (code: OAuthRedirectError) => redirectToApp(`/configuracoes?erro=${code}`);

/**
 * GET /oauth/instagram/callback — chamado pelo navegador depois da autorização na Meta.
 * Não há identidade confiável aqui: o state persistido, aleatório, expirável e de uso único é o vínculo.
 */
export const instagramCallbackHttp = httpAction(async (ctx, req) => {
  if (!appSiteBase()) return missingSiteResponse();
  const url = new URL(req.url);
  const stateParam = (url.searchParams.get("state") ?? "").slice(0, 200);
  if (!stateParam) return oauthFailure("ig_state");

  const consumed = await ctx.runMutation(internal.oauth.consumeInstagramState, { state: stateParam });
  if (!consumed.ok) return oauthFailure(consumed.reason === "expired" ? "ig_expired" : "ig_state");

  // O erro do provedor nunca é refletido na URL (pode trazer texto arbitrário); só consumimos o state.
  if (url.searchParams.get("error")) return oauthFailure("ig_denied");
  const code = (url.searchParams.get("code") ?? "").slice(0, 2048);
  if (!code) return oauthFailure("ig_code");

  const callbackBase = oauthRedirectBase();
  if (!configuredApp() || !callbackBase || !process.env.INTEGRATIONS_KEY) return oauthFailure("ig_config");

  try {
    const exchanged = await exchangeInstagramCode(code, `${callbackBase}${CALLBACK_PATH}`);
    await storeExchangedToken(ctx, consumed.state, exchanged);
    // Conectar já precisa virar valor: comentários e analytics começam sem depender do próximo cron.
    // São duas trilhas separadas porque uma falha de permissão em insights não deve segurar a outra.
    await ctx.scheduler.runAfter(0, internal.ingest.sync.syncProvider, { businessId: consumed.state.businessId, provider: "instagram" });
    await ctx.scheduler.runAfter(5000, internal.instagram.sync, { businessId: consumed.state.businessId });
    return redirectToApp("/configuracoes?conectado=instagram");
  } catch {
    // Sem detalhe na URL/log: corpos da Meta podem ecoar parâmetros da chamada.
    return oauthFailure("ig_exchange");
  }
});

// ---------- Renovação dos tokens longos ----------

export const accountForBusiness = internalQuery({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, { businessId }) =>
    ctx.db
      .query("oauthAccounts")
      .withIndex("by_business_provider", (q) => q.eq("businessId", businessId).eq("provider", "instagram"))
      .unique(),
});

export const expiringInstagramAccounts = internalQuery({
  args: { now: v.number(), before: v.number() },
  handler: async (ctx, { now, before }) => {
    const rows = await ctx.db
      .query("oauthAccounts")
      .withIndex("by_provider_expires", (q) => q.eq("provider", "instagram").gt("tokenExpiresAt", now).lt("tokenExpiresAt", before))
      .take(100);
    return rows.filter(
      (row) =>
        row.tokenExpiresAt !== undefined &&
        row.tokenExpiresAt > now &&
        row.tokenChangedAt <= now - MIN_TOKEN_AGE_TO_REFRESH_MS,
    );
  },
});

/** Cron diário: espalha as renovações para não bater na Meta em rajada. */
export const refreshAll = internalAction({
  args: {},
  handler: async (ctx): Promise<{ scheduled: number }> => {
    if (cronsDisabled()) return { scheduled: 0 };
    const now = Date.now();
    await ctx.runMutation(internal.oauth.purgeExpiredStates, { now });
    const accounts: Array<Pick<Doc<"oauthAccounts">, "businessId">> = await ctx.runQuery(internal.oauth.expiringInstagramAccounts, {
      now,
      before: now + REFRESH_WINDOW_MS,
    });
    for (const [index, account] of accounts.entries()) {
      await ctx.scheduler.runAfter(index * 30000, internal.oauth.refreshInstagramConnection, { businessId: account.businessId });
    }
    return { scheduled: accounts.length };
  },
});

export const markRefreshError = internalMutation({
  args: { businessId: v.id("businesses"), message: v.string() },
  handler: async (ctx, { businessId, message }) => {
    const account = await ctx.db
      .query("oauthAccounts")
      .withIndex("by_business_provider", (q) => q.eq("businessId", businessId).eq("provider", "instagram"))
      .unique();
    if (account) await ctx.db.patch(account._id, { refreshError: message.slice(0, 180), updatedAt: Date.now() });
    // A tela já sabe mostrar integrations.lastError; o detalhe técnico fica só no metadado interno.
    const integration = await ctx.db
      .query("integrations")
      .withIndex("by_business_provider", (q) => q.eq("businessId", businessId).eq("provider", "instagram"))
      .unique();
    if (integration) {
      await ctx.db.patch(integration._id, {
        status: "erro",
        lastError: "A renovação automática do Instagram falhou. Reconecte a conta pelo botão “Conectar com Instagram”.",
        updatedAt: Date.now(),
      });
    }
  },
});

/** Renova um token longo do Instagram Login. Tokens manuais não entram: não têm linha em oauthAccounts. */
export const refreshInstagramConnection = internalAction({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, { businessId }): Promise<{ ok: boolean; skipped?: boolean }> => {
    const now = Date.now();
    try {
      const account = await ctx.runQuery(internal.oauth.accountForBusiness, { businessId });
      if (!account) return { ok: false };
      if (!account.tokenExpiresAt || account.tokenExpiresAt <= now) throw new Error("token expirado, reconexão necessária");
      if (account.tokenExpiresAt - now > REFRESH_WINDOW_MS || now - account.tokenChangedAt < MIN_TOKEN_AGE_TO_REFRESH_MS) {
        return { ok: true, skipped: true };
      }

      const rows: Array<{ provider: string; cipherText?: string; iv?: string }> = await ctx.runQuery(internal.integrations.rows, { businessId });
      const row = rows.find((r) => r.provider === "instagram");
      if (!row?.cipherText || !row.iv) throw new Error("credencial cifrada não encontrada");
      const business = await ctx.runQuery(internal.businesses.get, { businessId });
      const currentToken = await decryptSecret(
        { cipherText: row.cipherText, iv: row.iv },
        process.env.INTEGRATIONS_KEY,
        cipherContext(business._id, "instagram"),
      );

      const refreshUrl = new URL("https://graph.instagram.com/refresh_access_token");
      refreshUrl.searchParams.set("grant_type", "ig_refresh_token");
      refreshUrl.searchParams.set("access_token", currentToken);
      const refreshedPayload = await fetchJsonNoBody(refreshUrl.toString(), {}, "Renovação do token do Instagram");
      const refreshedObject = asObject(refreshedPayload);
      const refreshedToken = typeof refreshedObject?.access_token === "string" ? refreshedObject.access_token : "";
      if (!refreshedToken) throw new Error("renovação sem token");

      const encrypted = await encryptSecret(refreshedToken, process.env.INTEGRATIONS_KEY, cipherContext(businessId, "instagram"));
      await ctx.runMutation(internal.integrations.upsertCredential, {
        businessId,
        provider: "instagram",
        sealed: { ...encrypted, last4: last4(refreshedToken) },
        status: "ok",
        oauthAccount: {
          connectedByUserId: account.connectedByUserId,
          externalUserId: account.externalUserId,
          scopes: account.scopes,
          tokenExpiresAt: expiresAtFrom(refreshedPayload, now),
        },
      });
      return { ok: true };
    } catch (error) {
      const message = (error as Error).message.replace(/access_token=[^&\s]+/gi, "access_token=•••").slice(0, 180);
      await ctx.runMutation(internal.oauth.markRefreshError, { businessId, message });
      return { ok: false };
    }
  },
});
