// OAuth do Instagram: Unified Login (apps Meta novos) com Instagram Login legado como fallback.
// Início autenticado pelo dono, callback sem identidade ligado pelo state de uso único
// e renovação dos tokens longos do fluxo legado.
// Nenhum token ou client_secret aparece em URL de retorno, log ou documento oauthAccounts.
import { corta } from "./lib/text";
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { httpAction, internalAction, internalMutation, internalQuery, type ActionCtx } from "./_generated/server";
import { cipherContext, oauthRedirectBase } from "./integrations";
import { decryptSecret, encryptSecret, last4, MISSING_KEY_MESSAGE } from "./lib/crypto";
import { cronsDisabled } from "./lib/crons";
import { authedAction, tenantAction } from "./lib/tenancy";

export const INSTAGRAM_STATE_TTL_MS = 10 * 60 * 1000;
const CALLBACK_PATH = "/oauth/instagram/callback";
const UNIFIED_GRAPH_VERSION = "v27.0";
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

export function randomState(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

type InstagramOAuthFlow = "instagram_login" | "unified_login";
type OAuthAppConfig = { clientId: string; clientSecret: string; configId?: string };

function legacyApp(): OAuthAppConfig | null {
  const clientId = process.env.INSTAGRAM_APP_ID?.trim();
  const clientSecret = process.env.INSTAGRAM_APP_SECRET?.trim();
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

function unifiedApp(): OAuthAppConfig | null {
  const clientId = process.env.META_APP_ID?.trim();
  const clientSecret = process.env.META_APP_SECRET?.trim();
  const configId = process.env.INSTAGRAM_UNIFIED_CONFIG_ID?.trim();
  return clientId && clientSecret && configId ? { clientId, clientSecret, configId } : null;
}

function appForFlow(flow: InstagramOAuthFlow): OAuthAppConfig | null {
  return flow === "unified_login" ? unifiedApp() : legacyApp();
}

/** Preferência pelo fluxo atual da Meta; o legado continua para apps Instagram Login já existentes. */
function preferredOAuth(): { flow: InstagramOAuthFlow; app: OAuthAppConfig } | null {
  const unified = unifiedApp();
  if (unified) return { flow: "unified_login", app: unified };
  const legacy = legacyApp();
  return legacy ? { flow: "instagram_login", app: legacy } : null;
}

/** Cria o state efêmero e devolve a URL oficial para onde o navegador do dono deve ir. */
export const startInstagramOAuth = tenantAction({
  // Cofre: só o dono tem integracoes_gerir (ver convex/lib/permissions) — equivalente ao papel de dono.
  perm: "integracoes_gerir",
  args: {},
  handler: async (ctx, { businessId }): Promise<{ authorizationUrl: string; callbackUrl: string; expiresAt: number }> => {
    const oauth = preferredOAuth();
    if (!oauth) {
      throw new ConvexError(
        "A conexão em um clique ainda não está configurada. A equipe precisa cadastrar o app da Meta (META_APP_ID/META_APP_SECRET/INSTAGRAM_UNIFIED_CONFIG_ID ou o fluxo legado INSTAGRAM_APP_ID/INSTAGRAM_APP_SECRET).",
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
      flow: oauth.flow,
    });

    const callbackUrl = `${base}${CALLBACK_PATH}`;
    const url = new URL(oauth.flow === "unified_login" ? "https://www.facebook.com/dialog/oauth" : "https://www.instagram.com/oauth/authorize");
    url.searchParams.set("client_id", oauth.app.clientId);
    url.searchParams.set("redirect_uri", callbackUrl);
    url.searchParams.set("response_type", "code");
    if (oauth.flow === "unified_login") {
      url.searchParams.set("config_id", oauth.app.configId!);
      // Facebook Login for Business exige este override para respeitar response_type=code;
      // prompt=login mostra as duas opções (Instagram ou Facebook) mesmo com sessão ativa.
      url.searchParams.set("override_default_response_type", "true");
      url.searchParams.set("prompt", "login");
    } else {
      url.searchParams.set("scope", INSTAGRAM_OAUTH_SCOPES.join(","));
    }
    url.searchParams.set("state", state);
    return { authorizationUrl: url.toString(), callbackUrl, expiresAt };
  },
});

/** O state é de um provedor só: o bilhete de um não termina a conexão do outro. Sem provedor, Instagram. */
const providerArg = v.optional(v.union(v.literal("instagram"), v.literal("google_business")));

export const createInstagramState = internalMutation({
  args: {
    provider: providerArg,
    state: v.string(),
    businessId: v.id("businesses"),
    userId: v.id("users"),
    expiresAt: v.number(),
    flow: v.optional(v.union(v.literal("instagram_login"), v.literal("unified_login"))),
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
    await ctx.db.insert("oauthStates", { ...args, provider: args.provider ?? "instagram", createdAt: now });
  },
});

/**
 * Consome o state atomicamente. Mesmo expirado ele é apagado: nunca há segunda tentativa
 * com o mesmo valor e o callback não executa nada para state inválido.
 */
export const consumeInstagramState = internalMutation({
  args: { state: v.string(), provider: providerArg },
  handler: async (ctx, { state, provider = "instagram" }) => {
    const row = await ctx.db
      .query("oauthStates")
      .withIndex("by_state", (q) => q.eq("state", state))
      .unique();
    if (!row || row.provider !== provider) return { ok: false as const, reason: "invalid" as const };
    await ctx.db.delete(row._id);
    if (row.expiresAt <= Date.now()) return { ok: false as const, reason: "expired" as const };
    return { ok: true as const, state: row };
  },
});

/** A Meta devolveu o código: troca o state (conhecido por quem iniciou) por um bilhete novo, que só este navegador recebe. */
export const parkInstagramCode = internalMutation({
  args: { state: v.string(), ticket: v.string(), sealedCode: v.object({ cipherText: v.string(), iv: v.string() }), provider: providerArg },
  handler: async (ctx, { state, ticket, sealedCode, provider = "instagram" }) => {
    const row = await ctx.db
      .query("oauthStates")
      .withIndex("by_state", (q) => q.eq("state", state))
      .unique();
    if (!row || row.provider !== provider) return { ok: false as const, reason: "invalid" as const };
    if (row.expiresAt <= Date.now()) {
      await ctx.db.delete(row._id);
      return { ok: false as const, reason: "expired" as const };
    }
    await ctx.db.patch(row._id, { state: `usado:${ticket}`, ticket, sealedCode });
    return { ok: true as const };
  },
});

/** Bilhete de uso único. Pessoa errada: some sem conectar nada. */
export const takeInstagramTicket = internalMutation({
  args: { ticket: v.string(), userId: v.id("users"), provider: providerArg },
  handler: async (ctx, { ticket, userId, provider = "instagram" }) => {
    const row = ticket
      ? await ctx.db
          .query("oauthStates")
          .withIndex("by_ticket", (q) => q.eq("ticket", ticket))
          .unique()
      : null;
    if (!row?.sealedCode || row.provider !== provider) return { ok: false as const, reason: "ig_state" as const };
    await ctx.db.delete(row._id);
    if (row.userId !== userId) return { ok: false as const, reason: "ig_outra_pessoa" as const };
    if (row.expiresAt <= Date.now()) return { ok: false as const, reason: "ig_expired" as const };
    return { ok: true as const, row };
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
  igUsername?: string;
  scopes: string[];
  tokenExpiresAt?: number;
  clientBusinessId?: string;
};

/** Troca o código por token curto e depois pelo longo. Sem token longo não gravamos uma conexão que morre em 1h. */
async function exchangeInstagramCode(code: string, redirectUri: string): Promise<ExchangedInstagramToken> {
  const app = legacyApp();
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

function idString(value: unknown): string {
  return typeof value === "string" || typeof value === "number" ? String(value) : "";
}

class NoInstagramAccountError extends Error {}
class MultipleInstagramAccountsError extends Error {}

/** Contas Instagram compartilhadas com o system user do Unified Login, com paginação curta e defensiva. */
async function firstAssignedInstagramAccount(token: string): Promise<{ id: string; username?: string }> {
  let after = "";
  const seenCursors = new Set<string>();
  const accounts = new Map<string, string | undefined>();
  for (let page = 0; page < 10; page++) {
    const url = new URL(`https://graph.facebook.com/${UNIFIED_GRAPH_VERSION}/me/assigned_instagram_accounts`);
    url.searchParams.set("fields", "id,username");
    url.searchParams.set("limit", "100");
    if (after) url.searchParams.set("after", after);
    const payload = await fetchJsonNoBody(url.toString(), { headers: { Authorization: `Bearer ${token}` } }, "Leitura das contas do Instagram");
    const data = Array.isArray(asObject(payload)?.data) ? (asObject(payload)?.data as unknown[]) : [];
    for (const entry of data) {
      const id = idString(asObject(entry)?.id);
      if (id && !accounts.has(id)) accounts.set(id, idString(asObject(entry)?.username) || undefined);
      if (accounts.size > 1) throw new MultipleInstagramAccountsError("Mais de uma conta profissional do Instagram foi compartilhada");
    }
    const paging = asObject(asObject(payload)?.paging);
    const cursors = asObject(paging?.cursors);
    const next = idString(cursors?.after);
    if (!data.length || !next || seenCursors.has(next)) break;
    seenCursors.add(next);
    after = next;
  }
  const [id, username] = accounts.entries().next().value ?? [];
  if (id) return username ? { id, username } : { id };
  throw new NoInstagramAccountError("Nenhuma conta profissional do Instagram foi compartilhada");
}

/** client_business_id é necessário para uma futura renovação granular; a conexão atual não depende dele. */
async function unifiedClientBusinessId(token: string): Promise<string | undefined> {
  try {
    const url = new URL(`https://graph.facebook.com/${UNIFIED_GRAPH_VERSION}/me`);
    url.searchParams.set("fields", "client_business_id");
    const payload = await fetchJsonNoBody(url.toString(), { headers: { Authorization: `Bearer ${token}` } }, "Leitura do negócio do cliente");
    return idString(asObject(payload)?.client_business_id) || undefined;
  } catch {
    return undefined;
  }
}

/** Unified Login: troca no graph.facebook.com e descobre o ig-user compartilhado (o `/me` é o system user). */
async function exchangeUnifiedInstagramCode(code: string, redirectUri: string): Promise<ExchangedInstagramToken> {
  const app = unifiedApp();
  if (!app) throw new Error("App Meta Unified Login não configurado");
  const tokenUrl = new URL(`https://graph.facebook.com/${UNIFIED_GRAPH_VERSION}/oauth/access_token`);
  tokenUrl.searchParams.set("client_id", app.clientId);
  tokenUrl.searchParams.set("client_secret", app.clientSecret);
  tokenUrl.searchParams.set("redirect_uri", redirectUri);
  tokenUrl.searchParams.set("code", code);
  const now = Date.now();
  const payload = await fetchJsonNoBody(tokenUrl.toString(), {}, "Troca do código do Instagram");
  const object = asObject(payload);
  const token = typeof object?.access_token === "string" ? object.access_token : "";
  if (!token) throw new Error("Troca do código do Instagram: resposta sem token");
  const account = await firstAssignedInstagramAccount(token);
  return {
    token,
    igUserId: account.id,
    ...(account.username ? { igUsername: account.username } : {}),
    // Os escopos ficam encapsulados no config_id e não voltam nesta resposta; não inventamos metadado.
    scopes: [],
    tokenExpiresAt: expiresAtFrom(payload, now),
    ...(await unifiedClientBusinessId(token).then((id) => (id ? { clientBusinessId: id } : {}))),
  };
}

async function storeExchangedToken(ctx: ActionCtx, state: Doc<"oauthStates">, exchanged: ExchangedInstagramToken): Promise<void> {
  const encrypted = await encryptSecret(exchanged.token, process.env.INTEGRATIONS_KEY, cipherContext(state.businessId, "instagram"));
  await ctx.runMutation(internal.integrations.upsertCredential, {
    businessId: state.businessId,
    provider: "instagram",
    sealed: { ...encrypted, last4: last4(exchanged.token) },
    config: { igUserId: exchanged.igUserId, ...(exchanged.igUsername ? { igUsername: exchanged.igUsername } : {}) },
    status: "ok",
    oauthAccount: {
      connectedByUserId: state.userId,
      externalUserId: exchanged.igUserId,
      flow: state.flow === "unified_login" ? "unified_login" as const : "instagram_login" as const,
      ...(exchanged.clientBusinessId ? { clientBusinessId: exchanged.clientBusinessId } : {}),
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

export function appSiteBase(): string | null {
  // SITE_URL é o endereço do front usado pelo login; APP_URL é o fallback já usado em outras partes do app.
  return validSiteBase(process.env.SITE_URL) ?? validSiteBase(process.env.APP_URL);
}

export type OAuthRedirectError = "ig_state" | "ig_expired" | "ig_denied" | "ig_code" | "ig_exchange" | "ig_config" | "ig_sem_conta" | "ig_varias_contas" | "ig_outra_pessoa";

export function missingSiteResponse(): Response {
  return new Response("SITE_URL não configurado no servidor; a conexão não pode voltar para o app.", {
    status: 500,
    headers: { "Cache-Control": "no-store", "Content-Type": "text/plain; charset=utf-8" },
  });
}

export function redirectToApp(pathWithQuery: string): Response {
  const base = appSiteBase();
  if (!base) return missingSiteResponse();
  return new Response(null, {
    status: 302,
    headers: { Location: `${base}${pathWithQuery}`, "Cache-Control": "no-store" },
  });
}

const oauthFailure = (code: OAuthRedirectError) => redirectToApp(`/configuracoes?erro=${code}#integracoes`);

/**
 * GET /oauth/instagram/callback: chamado pelo navegador depois da autorização na Meta. Aqui não há identidade, então
 * nada é conectado: quem autorizou pode não ser quem iniciou (link de conexão enviado a outra pessoa). O código fica
 * guardado cifrado e o site termina a conexão com a sessão de quem está no navegador (finishInstagramOAuth).
 */
export const instagramCallbackHttp = httpAction(async (ctx, req) => {
  if (!appSiteBase()) return missingSiteResponse();
  const url = new URL(req.url);
  const state = corta(url.searchParams.get("state") ?? "", 200);
  if (!/^[0-9a-f]{64}$/.test(state)) return oauthFailure("ig_state");
  const code = corta(url.searchParams.get("code") ?? "", 2048);
  // O erro do provedor nunca é refletido na URL (pode trazer texto arbitrário); só consumimos o state.
  if (url.searchParams.get("error") || !code) {
    const consumed = await ctx.runMutation(internal.oauth.consumeInstagramState, { state });
    if (!consumed.ok) return oauthFailure(consumed.reason === "expired" ? "ig_expired" : "ig_state");
    return oauthFailure(url.searchParams.get("error") ? "ig_denied" : "ig_code");
  }
  if (!process.env.INTEGRATIONS_KEY) return oauthFailure("ig_config");
  const ticket = randomState();
  const { cipherText, iv } = await encryptSecret(code, process.env.INTEGRATIONS_KEY, `oauth:${ticket}`);
  const parked = await ctx.runMutation(internal.oauth.parkInstagramCode, { state, ticket, sealedCode: { cipherText, iv } });
  if (!parked.ok) return oauthFailure(parked.reason === "expired" ? "ig_expired" : "ig_state");
  // No fragmento: o bilhete não vai para log de servidor nem para o Referer.
  return redirectToApp(`/conectar/instagram#${ticket}`);
});

/** Termina a conexão. Só vale para quem iniciou, com a sessão dele e ainda com permissão no negócio. */
export const finishInstagramOAuth = authedAction({
  args: { ticket: v.string() },
  handler: async (ctx, { ticket }): Promise<{ ok: true } | { ok: false; error: OAuthRedirectError }> => {
    const taken = await ctx.runMutation(internal.oauth.takeInstagramTicket, { ticket: corta(ticket, 200), userId: ctx.userId });
    if (!taken.ok) return { ok: false, error: taken.reason };
    const { row } = taken;
    await ctx.runQuery(internal.tenancy.check, { businessId: row.businessId, perm: "integracoes_gerir" });
    const callbackBase = oauthRedirectBase();
    const flow: InstagramOAuthFlow = row.flow === "unified_login" ? "unified_login" : "instagram_login";
    if (!appForFlow(flow) || !callbackBase || !process.env.INTEGRATIONS_KEY) return { ok: false, error: "ig_config" };
    try {
      const code = await decryptSecret(row.sealedCode!, process.env.INTEGRATIONS_KEY, `oauth:${ticket}`);
      const redirectUri = `${callbackBase}${CALLBACK_PATH}`;
      const exchanged = flow === "unified_login" ? await exchangeUnifiedInstagramCode(code, redirectUri) : await exchangeInstagramCode(code, redirectUri);
      await storeExchangedToken(ctx, row, exchanged);
      // Conectar já precisa virar valor: comentários e analytics começam sem depender do próximo cron.
      // São duas trilhas separadas porque uma falha de permissão em insights não deve segurar a outra.
      await ctx.scheduler.runAfter(0, internal.ingest.sync.syncProvider, { businessId: row.businessId, provider: "instagram" });
      await ctx.scheduler.runAfter(5000, internal.instagram.sync, { businessId: row.businessId });
      await ctx.scheduler.runAfter(10000, internal.brand.autoSuggest, { businessId: row.businessId });
      return { ok: true };
    } catch (error) {
      // Sem detalhe no retorno/log: corpos da Meta podem ecoar parâmetros da chamada.
      return { ok: false, error: error instanceof NoInstagramAccountError ? "ig_sem_conta" : error instanceof MultipleInstagramAccountsError ? "ig_varias_contas" : "ig_exchange" };
    }
  },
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
        row.flow !== "unified_login" &&
        row.tokenExpiresAt !== undefined &&
        row.tokenExpiresAt > now &&
        row.tokenChangedAt <= now - MIN_TOKEN_AGE_TO_REFRESH_MS,
    );
  },
});

/** Sem data de vencimento não é vencido: no índice, campo ausente vem antes de qualquer número. */
export const expiredUnifiedInstagramAccounts = internalQuery({
  args: { now: v.number() },
  handler: async (ctx, { now }) => {
    const rows = await ctx.db
      .query("oauthAccounts")
      .withIndex("by_provider_expires", (q) => q.eq("provider", "instagram").gt("tokenExpiresAt", 0).lte("tokenExpiresAt", now))
      .take(100);
    return rows.filter((row) => row.flow === "unified_login");
  },
});

/** Cron diário: espalha as renovações para não bater na Meta em rajada. */
export const refreshAll = internalAction({
  args: {},
  handler: async (ctx): Promise<{ scheduled: number }> => {
    if (cronsDisabled()) return { scheduled: 0 };
    const now = Date.now();
    await ctx.runMutation(internal.oauth.purgeExpiredStates, { now });
    const expiredUnified: Array<Pick<Doc<"oauthAccounts">, "businessId">> = await ctx.runQuery(internal.oauth.expiredUnifiedInstagramAccounts, { now });
    for (const account of expiredUnified) {
      await ctx.runMutation(internal.oauth.markRefreshError, { businessId: account.businessId, message: "token Unified Login expirado; reconexão necessária" });
    }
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
    if (account) await ctx.db.patch(account._id, { refreshError: corta(message, 180), updatedAt: Date.now() });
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

/** Renova um token longo do Instagram Login legado. Tokens manuais e Unified Login não entram neste endpoint. */
export const refreshInstagramConnection = internalAction({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, { businessId }): Promise<{ ok: boolean; skipped?: boolean }> => {
    const now = Date.now();
    try {
      const account = await ctx.runQuery(internal.oauth.accountForBusiness, { businessId });
      if (!account) return { ok: false };
      if (account.flow === "unified_login") {
        if (account.tokenExpiresAt !== undefined && account.tokenExpiresAt <= now) {
          await ctx.runMutation(internal.oauth.markRefreshError, { businessId, message: "token Unified Login expirado; reconexão necessária" });
        }
        return { ok: true, skipped: true };
      }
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
      const message = corta((error as Error).message.replace(/access_token=[^&\s]+/gi, "access_token=•••"), 180);
      await ctx.runMutation(internal.oauth.markRefreshError, { businessId, message });
      return { ok: false };
    }
  },
});
