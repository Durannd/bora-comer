// @vitest-environment edge-runtime
// OAuth do Instagram: state opaco/expirável/de uso único, papéis, callback sem identidade
// e renovação do token longo — sempre sem vazar token/client_secret em redirect.
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import { arrayBufferToBase64 } from "../convex/lib/base64";
import { decryptSecret } from "../convex/lib/crypto";
import { fetchInstagramComments } from "../convex/ingest/instagramComments";
import schema from "../convex/schema";

const modules = import.meta.glob("../convex/**/*.ts");
const KEY = arrayBufferToBase64(new Uint8Array(32).map((_, i) => (i * 11 + 3) % 256).buffer);
const DAY = 24 * 60 * 60 * 1000;

type Setup = Awaited<ReturnType<typeof setup>>;

async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const owner = await ctx.db.insert("users", { email: "dono@exemplo.com" });
    const staff = await ctx.db.insert("users", { email: "equipe@exemplo.com" });
    const guest = await ctx.db.insert("users", { isAnonymous: true });
    const base = {
      niche: "hamburgueria",
      city: "Curitiba, PR",
      neighborhood: "Centro",
      latitude: -25.4,
      longitude: -49.2,
      audience: "",
      tone: "",
      menuHighlights: [],
      ctas: {},
      goal: "",
    };
    const businessId = await ctx.db.insert("businesses", { ...base, slug: "negocio", name: "Negócio", isDemo: false });
    const demoId = await ctx.db.insert("businesses", { ...base, slug: "demo", name: "Demo", isDemo: true });
    const now = Date.now();
    await ctx.db.insert("memberships", { userId: owner, businessId, role: "dono", createdAt: now });
    await ctx.db.insert("memberships", { userId: staff, businessId, role: "equipe", createdAt: now });
    await ctx.db.insert("memberships", { userId: guest, businessId: demoId, role: "convidado", createdAt: now });
    return { owner, staff, guest, businessId, demoId };
  });
  const as = (userId: Id<"users">) => t.withIdentity({ subject: `${userId}|sessao-${userId}` });
  return { t, ids, as };
}

const ENV = { ...process.env };
beforeEach(() => {
  process.env.INSTAGRAM_APP_ID = "ig-app-id";
  process.env.INSTAGRAM_APP_SECRET = "ig-app-secret";
  process.env.OAUTH_REDIRECT_BASE = "https://teste.convex.site";
  delete process.env.CONVEX_SITE_URL;
  process.env.SITE_URL = "https://app.test";
  delete process.env.APP_URL;
  process.env.INTEGRATIONS_KEY = KEY;
});

afterEach(() => {
  process.env = { ...ENV };
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

async function startState({ ids, as }: Setup) {
  const out = await as(ids.owner).action(api.oauth.startInstagramOAuth, { businessId: ids.businessId });
  const state = new URL(out.authorizationUrl).searchParams.get("state");
  expect(state).toMatch(/^[0-9a-f]{64}$/);
  return { out, state: state! };
}

/** Só as chamadas da troca do código (a conexão também agenda leituras do perfil). */
const trocas = (f: ReturnType<typeof vi.fn>) => f.mock.calls.filter(([u]) => /access_token\?|oauth\/access_token|assigned_instagram_accounts|\/me\?fields=client_business_id/.test(String(u))).length;

/** O caminho inteiro da volta: a Meta chama o callback e o site termina com a sessão de `quem`. Devolve a tela final. */
async function voltar(env: Setup, state: string, quem = env.ids.owner) {
  const response = await env.t.fetch(`/oauth/instagram/callback?code=codigo-meta&state=${state}`);
  const ticket = response.headers.get("location")?.match(/^https:\/\/app\.test\/conectar\/instagram#([0-9a-f]{64})$/)?.[1];
  if (!ticket) return response;
  expect(ticket).not.toBe(state);
  const out = await env.as(quem).action(api.oauth.finishInstagramOAuth, { ticket });
  // As leituras agendadas ao conectar terminam aqui, para não cair no teste seguinte.
  await env.t.finishInProgressScheduledFunctions();
  return new Response(null, { status: 302, headers: { location: `https://app.test/configuracoes?${out.ok ? "conectado=instagram" : `erro=${out.error}`}#integracoes` } });
}

function mockInstagramExchange(fetchMock: ReturnType<typeof vi.fn>, { wrapped = false }: { wrapped?: boolean } = {}) {
  fetchMock.mockImplementation(async (input: unknown, init?: RequestInit) => {
    const href = typeof input === "string" ? input : input instanceof URL ? input.toString() : (input as Request).url;
    if (href === "https://api.instagram.com/oauth/access_token") {
      const body = String(init?.body ?? "");
      expect(body).toContain("client_id=ig-app-id");
      expect(body).toContain("client_secret=ig-app-secret");
      expect(body).toContain("grant_type=authorization_code");
      expect(body).toContain(encodeURIComponent("https://teste.convex.site/oauth/instagram/callback"));
      if (wrapped) {
        return jsonResponse({
          data: [
            {
              access_token: "SHORT_LIVED_TEST_TOKEN",
              user_id: "17841400000000093",
              permissions: "instagram_business_basic,instagram_business_manage_comments,instagram_business_content_publish",
            },
          ],
        });
      }
      // user_id vem como número JSON de 17 dígitos, caso real da Meta: o servidor precisa preservar
      // a precisão antes do JSON.parse (17841400000000093 não é representável como number exato).
      return new Response(
        '{"access_token":"SHORT_LIVED_TEST_TOKEN","user_id":17841400000000093,"permissions":"instagram_business_basic,instagram_business_manage_comments,instagram_business_content_publish"}',
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    if (href.startsWith("https://graph.instagram.com/access_token?")) {
      const url = new URL(href);
      expect(url.searchParams.get("grant_type")).toBe("ig_exchange_token");
      expect(url.searchParams.get("client_secret")).toBe("ig-app-secret");
      expect(url.searchParams.get("access_token")).toBe("SHORT_LIVED_TEST_TOKEN");
      return jsonResponse({ access_token: "IGAA_LONG_TOKEN_1234", token_type: "bearer", expires_in: 60 * 24 * 3600 });
    }
    throw new Error(`fetch inesperado: ${href}`);
  });
}

function mockUnifiedExchange(fetchMock: ReturnType<typeof vi.fn>) {
  fetchMock.mockImplementation(async (input: unknown, init?: RequestInit) => {
    const href = typeof input === "string" ? input : input instanceof URL ? input.toString() : (input as Request).url;
    if (href.startsWith("https://graph.facebook.com/v27.0/oauth/access_token?")) {
      const url = new URL(href);
      expect(url.searchParams.get("client_id")).toBe("meta-app-id");
      expect(url.searchParams.get("client_secret")).toBe("meta-app-secret");
      expect(url.searchParams.get("redirect_uri")).toBe("https://teste.convex.site/oauth/instagram/callback");
      expect(url.searchParams.get("code")).toBe("codigo-meta");
      return jsonResponse({ access_token: "EAA_UNIFIED_TOKEN_1234", token_type: "bearer" });
    }
    if (href.startsWith("https://graph.facebook.com/v27.0/me/assigned_instagram_accounts?")) {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      expect(headers.Authorization).toBe("Bearer EAA_UNIFIED_TOKEN_1234");
      const url = new URL(href);
      expect(url.searchParams.get("fields")).toBe("id,username");
      expect(url.searchParams.get("access_token")).toBeNull();
      return new Response('{"data":[{"id":17841400000000093,"username":"negocio"}]}', {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (href.startsWith("https://graph.facebook.com/v27.0/me?")) {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      expect(headers.Authorization).toBe("Bearer EAA_UNIFIED_TOKEN_1234");
      return jsonResponse({ client_business_id: "cliente-business-123", id: "system-user" });
    }
    throw new Error(`fetch inesperado: ${href}`);
  });
}

describe("startInstagramOAuth", () => {
  it("só o dono inicia; equipe e convidado são bloqueados", async () => {
    const env = await setup();
    await expect(env.as(env.ids.staff).action(api.oauth.startInstagramOAuth, { businessId: env.ids.businessId })).rejects.toThrow(
      /Só o dono/,
    );
    await expect(env.as(env.ids.guest).action(api.oauth.startInstagramOAuth, { businessId: env.ids.demoId })).rejects.toThrow(
      /Na demo pública isso fica bloqueado/,
    );
    await expect(env.as(env.ids.owner).action(api.oauth.startInstagramOAuth, { businessId: env.ids.businessId })).resolves.toMatchObject({
      callbackUrl: "https://teste.convex.site/oauth/instagram/callback",
    });
  });

  it("gera URL oficial com state opaco, sem client_secret nem segredos extras", async () => {
    const env = await setup();
    const { out, state } = await startState(env);
    const url = new URL(out.authorizationUrl);
    expect(url.origin).toBe("https://www.instagram.com");
    expect(url.pathname).toBe("/oauth/authorize");
    expect(url.searchParams.get("client_id")).toBe("ig-app-id");
    expect(url.searchParams.get("redirect_uri")).toBe("https://teste.convex.site/oauth/instagram/callback");
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.get("scope")).toBe("instagram_business_basic,instagram_business_manage_comments,instagram_business_content_publish");
    expect(url.searchParams.get("state")).toBe(state);
    expect(out.authorizationUrl).not.toContain("ig-app-secret");
    expect(url.searchParams.get("client_secret")).toBeNull();

    const stored = await env.t.run((ctx) =>
      ctx.db
        .query("oauthStates")
        .withIndex("by_state", (q) => q.eq("state", state))
        .unique(),
    );
    expect(stored).toMatchObject({ businessId: env.ids.businessId, userId: env.ids.owner, provider: "instagram" });
    expect(stored!.expiresAt - stored!.createdAt).toBeGreaterThanOrEqual(10 * 60 * 1000 - 1000);
    expect(stored!.expiresAt - stored!.createdAt).toBeLessThanOrEqual(10 * 60 * 1000 + 1000);
  });

  it("erros de configuração são amigáveis e não criam state", async () => {
    const env = await setup();
    delete process.env.INSTAGRAM_APP_ID;
    await expect(env.as(env.ids.owner).action(api.oauth.startInstagramOAuth, { businessId: env.ids.businessId })).rejects.toThrow(
      /app da Meta/,
    );

    process.env.INSTAGRAM_APP_ID = "ig-app-id";
    delete process.env.OAUTH_REDIRECT_BASE;
    delete process.env.CONVEX_SITE_URL;
    await expect(env.as(env.ids.owner).action(api.oauth.startInstagramOAuth, { businessId: env.ids.businessId })).rejects.toThrow(
      /callback OAuth/,
    );

    process.env.OAUTH_REDIRECT_BASE = "https://teste.convex.site";
    delete process.env.INTEGRATIONS_KEY;
    await expect(env.as(env.ids.owner).action(api.oauth.startInstagramOAuth, { businessId: env.ids.businessId })).rejects.toThrow(
      /INTEGRATIONS_KEY/,
    );
    expect(await env.t.run((ctx) => ctx.db.query("oauthStates").collect())).toEqual([]);
  });
});

describe("state OAuth", () => {
  it("é consumido uma única vez", async () => {
    const { t, ids } = await setup();
    await t.mutation(internal.oauth.createInstagramState, {
      state: "a".repeat(64),
      businessId: ids.businessId,
      userId: ids.owner,
      expiresAt: Date.now() + 60_000,
    });
    await expect(t.mutation(internal.oauth.consumeInstagramState, { state: "a".repeat(64) })).resolves.toMatchObject({ ok: true });
    await expect(t.mutation(internal.oauth.consumeInstagramState, { state: "a".repeat(64) })).resolves.toMatchObject({
      ok: false,
      reason: "invalid",
    });
  });

  it("expirado é rejeitado e apagado", async () => {
    const { t, ids } = await setup();
    await t.mutation(internal.oauth.createInstagramState, {
      state: "b".repeat(64),
      businessId: ids.businessId,
      userId: ids.owner,
      expiresAt: Date.now() - 1,
    });
    await expect(t.mutation(internal.oauth.consumeInstagramState, { state: "b".repeat(64) })).resolves.toMatchObject({
      ok: false,
      reason: "expired",
    });
    expect(await t.run((ctx) => ctx.db.query("oauthStates").collect())).toEqual([]);
  });
});

describe("callback /oauth/instagram/callback", () => {
  it("só termina para quem iniciou: link de conexão aberto por outra pessoa não conecta nada", async () => {
    const env = await setup();
    const { state } = await startState(env);
    const fetchMock = vi.fn();
    mockInstagramExchange(fetchMock);
    vi.stubGlobal("fetch", fetchMock);

    const response = await env.t.fetch(`/oauth/instagram/callback?code=codigo-meta&state=${state}`);
    const ticket = response.headers.get("location")!.split("#")[1];
    const guardado = await env.t.run((ctx) => ctx.db.query("oauthStates").collect());
    expect(JSON.stringify(guardado)).not.toContain("codigo-meta");
    // Quem iniciou conhece o state, mas ele não serve de bilhete nem de segunda volta.
    await expect(env.as(env.ids.owner).action(api.oauth.finishInstagramOAuth, { ticket: state })).resolves.toEqual({ ok: false, error: "ig_state" });
    await expect(env.t.action(api.oauth.finishInstagramOAuth, { ticket })).rejects.toThrow();
    await expect(env.as(env.ids.staff).action(api.oauth.finishInstagramOAuth, { ticket })).resolves.toEqual({ ok: false, error: "ig_outra_pessoa" });
    // O bilhete recusado some: nem o dono reaproveita.
    await expect(env.as(env.ids.owner).action(api.oauth.finishInstagramOAuth, { ticket })).resolves.toEqual({ ok: false, error: "ig_state" });
    expect(trocas(fetchMock)).toBe(0);
    expect(await env.t.run((ctx) => ctx.db.query("integrations").collect())).toEqual([]);
  });

  it("troca o código, grava credencial AES-GCM + metadados e redireciona sem token na URL", async () => {
    const env = await setup();
    const { state } = await startState(env);
    const fetchMock = vi.fn();
    mockInstagramExchange(fetchMock);
    vi.stubGlobal("fetch", fetchMock);

    const response = await voltar(env, state);
    expect(response.status).toBe(302);
    const location = response.headers.get("location");
    expect(location).toBe("https://app.test/configuracoes?conectado=instagram#integracoes");
    expect(location).not.toMatch(/IGAA|SHORT_LIVED|ig-app-secret/);
    expect(trocas(fetchMock)).toBe(2);

    const stored = await env.t.run(async (ctx) => {
      const integration = await ctx.db
        .query("integrations")
        .withIndex("by_business_provider", (q) => q.eq("businessId", env.ids.businessId).eq("provider", "instagram"))
        .unique();
      const account = await ctx.db
        .query("oauthAccounts")
        .withIndex("by_business_provider", (q) => q.eq("businessId", env.ids.businessId).eq("provider", "instagram"))
        .unique();
      return { integration, account, states: await ctx.db.query("oauthStates").collect() };
    });
    expect(stored.states).toEqual([]);
    expect(stored.integration).toMatchObject({ status: "ok", last4: "1234" });
    expect(stored.integration?.config?.igUserId).toBe("17841400000000093");
    expect(stored.integration?.cipherText).toBeTruthy();
    expect(stored.integration?.cipherText).not.toContain("IGAA_LONG_TOKEN");
    expect(stored.account).toMatchObject({
      connectedByUserId: env.ids.owner,
      externalUserId: "17841400000000093",
      scopes: ["instagram_business_basic", "instagram_business_manage_comments", "instagram_business_content_publish"],
    });
    expect(stored.account?.tokenExpiresAt).toBeGreaterThan(Date.now() + 50 * DAY);

    const plain = await decryptSecret(
      { cipherText: stored.integration!.cipherText!, iv: stored.integration!.iv! },
      KEY,
      `${env.ids.businessId}:instagram`,
    );
    expect(plain).toBe("IGAA_LONG_TOKEN_1234");

    // Replay com o mesmo state não chama a Meta nem troca/sobrescreve nada.
    const replay = await voltar(env, state);
    expect(replay.headers.get("location")).toBe("https://app.test/configuracoes?erro=ig_state#integracoes");
    expect(trocas(fetchMock)).toBe(2);
  });

  it("aceita o formato envelopado data[0] da Meta", async () => {
    const env = await setup();
    const { state } = await startState(env);
    const fetchMock = vi.fn();
    mockInstagramExchange(fetchMock, { wrapped: true });
    vi.stubGlobal("fetch", fetchMock);

    const response = await voltar(env, state);
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("https://app.test/configuracoes?conectado=instagram#integracoes");
    const igUserId = await env.t.run(async (ctx) => {
      const row = await ctx.db
        .query("integrations")
        .withIndex("by_business_provider", (q) => q.eq("businessId", env.ids.businessId).eq("provider", "instagram"))
        .unique();
      return row?.config?.igUserId;
    });
    expect(igUserId).toBe("17841400000000093");
  });

  it("state inválido não executa troca nem grava nada", async () => {
    const env = await setup();
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const response = await env.t.fetch(`/oauth/instagram/callback?code=x&state=${"f".repeat(64)}`);
    expect(response.headers.get("location")).toBe("https://app.test/configuracoes?erro=ig_state#integracoes");
    expect(trocas(fetchMock)).toBe(0);
    expect(await env.t.run((ctx) => ctx.db.query("integrations").collect())).toEqual([]);
  });

  it("erro do provedor consome o state e volta com código curto e seguro", async () => {
    const env = await setup();
    const { state } = await startState(env);
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const response = await env.t.fetch(`/oauth/instagram/callback?error=access_denied&error_description=segredo&state=${state}`);
    expect(response.headers.get("location")).toBe("https://app.test/configuracoes?erro=ig_denied#integracoes");
    expect(response.headers.get("location")).not.toContain("segredo");
    expect(trocas(fetchMock)).toBe(0);
    expect(await env.t.run((ctx) => ctx.db.query("oauthStates").collect())).toEqual([]);
    expect(await env.t.run((ctx) => ctx.db.query("integrations").collect())).toEqual([]);
  });

  it("state expirado no callback é rejeitado sem chamar a Meta", async () => {
    const env = await setup();
    await env.t.mutation(internal.oauth.createInstagramState, {
      state: "e".repeat(64),
      businessId: env.ids.businessId,
      userId: env.ids.owner,
      expiresAt: Date.now() - 1,
    });
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const response = await env.t.fetch(`/oauth/instagram/callback?code=x&state=${"e".repeat(64)}`);
    expect(response.headers.get("location")).toBe("https://app.test/configuracoes?erro=ig_expired#integracoes");
    expect(trocas(fetchMock)).toBe(0);
    expect(await env.t.run((ctx) => ctx.db.query("oauthStates").collect())).toEqual([]);
  });


  it("editar só a configuração não desliga a renovação OAuth; trocar o token manual, sim", async () => {
    const env = await setup();
    const { state } = await startState(env);
    const fetchMock = vi.fn();
    mockInstagramExchange(fetchMock);
    vi.stubGlobal("fetch", fetchMock);
    await voltar(env, state);

    await env.t.mutation(internal.integrations.upsertCredential, {
      businessId: env.ids.businessId,
      provider: "instagram",
      config: { igUserId: "17841400000000093" },
    });
    expect(await env.t.run((ctx) => ctx.db.query("oauthAccounts").collect())).toHaveLength(1);
    const configOnly = await env.t.run(async (ctx) =>
      ctx.db
        .query("integrations")
        .withIndex("by_business_provider", (q) => q.eq("businessId", env.ids.businessId).eq("provider", "instagram"))
        .unique(),
    );
    expect(configOnly?.status).toBe("ok");

    await env.t.mutation(internal.integrations.upsertCredential, {
      businessId: env.ids.businessId,
      provider: "instagram",
      sealed: { cipherText: "manual-cifrado", iv: "iv", last4: "9999" },
    });
    expect(await env.t.run((ctx) => ctx.db.query("oauthAccounts").collect())).toEqual([]);
  });
});

describe("renovação do token longo", () => {
  it("seleciona só tokens válidos, velhos o bastante e dentro da janela", async () => {
    const env = await setup();
    const { state } = await startState(env);
    const firstFetch = vi.fn();
    mockInstagramExchange(firstFetch);
    vi.stubGlobal("fetch", firstFetch);
    await voltar(env, state);

    const now = Date.now();
    const selected = async () =>
      env.t.query(internal.oauth.expiringInstagramAccounts, { now: Date.now(), before: Date.now() + 30 * DAY });
    expect(await selected()).toEqual([]); // recém-conectado e com ~60 dias pela frente

    await env.t.run(async (ctx) => {
      const account = await ctx.db.query("oauthAccounts").first();
      await ctx.db.patch(account!._id, { tokenExpiresAt: now + 20 * DAY });
    });
    expect(await selected()).toEqual([]); // dentro da janela, mas a Meta exige token com 24h+

    await env.t.run(async (ctx) => {
      const account = await ctx.db.query("oauthAccounts").first();
      await ctx.db.patch(account!._id, { tokenChangedAt: now - 2 * DAY });
    });
    expect(await selected()).toHaveLength(1);

    await env.t.run(async (ctx) => {
      const account = await ctx.db.query("oauthAccounts").first();
      await ctx.db.patch(account!._id, { tokenExpiresAt: now - 1 });
    });
    expect(await selected()).toEqual([]); // expirado não entra na janela nem trava o take(100)
  });

  it("renova token OAuth elegível e atualiza expiração/cofre sem expor segredo", async () => {
    const env = await setup();
    const { state } = await startState(env);
    const firstFetch = vi.fn();
    mockInstagramExchange(firstFetch);
    vi.stubGlobal("fetch", firstFetch);
    await voltar(env, state);

    const accountId = await env.t.run(async (ctx) => {
      const account = await ctx.db.query("oauthAccounts").collect();
      await ctx.db.patch(account[0]._id, { tokenChangedAt: Date.now() - 2 * DAY, tokenExpiresAt: Date.now() + 20 * DAY });
      return account[0]._id;
    });
    expect(accountId).toBeTruthy();

    const refreshFetch = vi.fn(async (input: unknown) => {
      const href = typeof input === "string" ? input : input instanceof URL ? input.toString() : (input as Request).url;
      expect(href.startsWith("https://graph.instagram.com/refresh_access_token?")).toBe(true);
      const url = new URL(href);
      expect(url.searchParams.get("grant_type")).toBe("ig_refresh_token");
      expect(url.searchParams.get("access_token")).toBe("IGAA_LONG_TOKEN_1234");
      return jsonResponse({ access_token: "IGAA_REFRESHED_5678", token_type: "bearer", expires_in: 60 * 24 * 3600 });
    });
    vi.stubGlobal("fetch", refreshFetch);

    await expect(env.t.action(internal.oauth.refreshInstagramConnection, { businessId: env.ids.businessId })).resolves.toEqual({ ok: true });
    const stored = await env.t.run(async (ctx) => ({
      integration: await ctx.db
        .query("integrations")
        .withIndex("by_business_provider", (q) => q.eq("businessId", env.ids.businessId).eq("provider", "instagram"))
        .unique(),
      account: await ctx.db.get(accountId),
    }));
    expect(stored.integration?.last4).toBe("5678");
    expect(stored.account?.refreshError).toBeUndefined();
    expect(stored.account?.tokenChangedAt).toBeGreaterThan(Date.now() - 10_000);
    expect(stored.account?.tokenExpiresAt).toBeGreaterThan(Date.now() + 50 * DAY);
    const plain = await decryptSecret(
      { cipherText: stored.integration!.cipherText!, iv: stored.integration!.iv! },
      KEY,
      `${env.ids.businessId}:instagram`,
    );
    expect(plain).toBe("IGAA_REFRESHED_5678");
  });

  it("falha da Meta não vaza corpo/token no erro nem sobrescreve o cofre", async () => {
    const env = await setup();
    const { state } = await startState(env);
    const firstFetch = vi.fn();
    mockInstagramExchange(firstFetch);
    vi.stubGlobal("fetch", firstFetch);
    await voltar(env, state);
    await env.t.run(async (ctx) => {
      const account = await ctx.db.query("oauthAccounts").first();
      await ctx.db.patch(account!._id, { tokenChangedAt: Date.now() - 2 * DAY, tokenExpiresAt: Date.now() + 20 * DAY });
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ error: { message: "token IGAA_LONG_TOKEN_1234 secret ig-app-secret inválido" } }, 400)),
    );
    await expect(env.t.action(internal.oauth.refreshInstagramConnection, { businessId: env.ids.businessId })).resolves.toEqual({ ok: false });
    const stored = await env.t.run(async (ctx) => ({
      integration: await ctx.db
        .query("integrations")
        .withIndex("by_business_provider", (q) => q.eq("businessId", env.ids.businessId).eq("provider", "instagram"))
        .unique(),
      account: await ctx.db.query("oauthAccounts").first(),
    }));
    expect(stored.account?.refreshError).toBeTruthy();
    expect(stored.account?.refreshError).not.toMatch(/IGAA_LONG_TOKEN|ig-app-secret/);
    expect(stored.integration?.status).toBe("erro");
    expect(stored.integration?.lastError).toContain("renovação automática");
    const plain = await decryptSecret(
      { cipherText: stored.integration!.cipherText!, iv: stored.integration!.iv! },
      KEY,
      `${env.ids.businessId}:instagram`,
    );
    expect(plain).toBe("IGAA_LONG_TOKEN_1234");
  });
});

describe("uso do token Instagram Login na coleta", () => {
  it("comentários de token IG vão para graph.instagram.com (não graph.facebook.com)", async () => {
    const fetchMock = vi.fn(async (input: unknown) => {
      expect(typeof input).toBe("string");
      return jsonResponse({ username: "negocio", media: { data: [] } });
    });
    vi.stubGlobal("fetch", fetchMock);
    await fetchInstagramComments("IGAA_LONG_TOKEN_1234", "17841400000000000");
    const href = String(fetchMock.mock.calls[0][0]);
    expect(href.startsWith("https://graph.instagram.com/v23.0/17841400000000000?")).toBe(true);
    expect(href).not.toContain("graph.facebook.com");
  });
});

describe("Instagram Unified Login", () => {
  async function enableUnified() {
    process.env.META_APP_ID = "meta-app-id";
    process.env.META_APP_SECRET = "meta-app-secret";
    process.env.INSTAGRAM_UNIFIED_CONFIG_ID = "config-id-123";
  }

  it("é preferido quando configurado e gera URL Facebook Login for Business com config_id", async () => {
    const env = await setup();
    await enableUnified();
    const { out, state } = await startState(env);
    const url = new URL(out.authorizationUrl);
    expect(url.origin).toBe("https://www.facebook.com");
    expect(url.pathname).toBe("/dialog/oauth");
    expect(url.searchParams.get("client_id")).toBe("meta-app-id");
    expect(url.searchParams.get("config_id")).toBe("config-id-123");
    expect(url.searchParams.get("redirect_uri")).toBe("https://teste.convex.site/oauth/instagram/callback");
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.get("override_default_response_type")).toBe("true");
    expect(url.searchParams.get("prompt")).toBe("login");
    expect(url.searchParams.get("scope")).toBeNull();
    expect(out.authorizationUrl).not.toContain("meta-app-secret");
    const stored = await env.t.run((ctx) =>
      ctx.db
        .query("oauthStates")
        .withIndex("by_state", (q) => q.eq("state", state))
        .unique(),
    );
    expect(stored?.flow).toBe("unified_login");
  });

  it("troca o código no graph.facebook.com, descobre a conta atribuída e guarda metadados sem inventar escopos", async () => {
    const env = await setup();
    await enableUnified();
    const { state } = await startState(env);
    const fetchMock = vi.fn();
    mockUnifiedExchange(fetchMock);
    vi.stubGlobal("fetch", fetchMock);

    const response = await voltar(env, state);
    expect(response.status).toBe(302);
    const location = response.headers.get("location");
    expect(location).toBe("https://app.test/configuracoes?conectado=instagram#integracoes");
    expect(location).not.toMatch(/EAA_UNIFIED|meta-app-secret/);
    expect(trocas(fetchMock)).toBe(3);

    const stored = await env.t.run(async (ctx) => {
      const integration = await ctx.db
        .query("integrations")
        .withIndex("by_business_provider", (q) => q.eq("businessId", env.ids.businessId).eq("provider", "instagram"))
        .unique();
      const account = await ctx.db
        .query("oauthAccounts")
        .withIndex("by_business_provider", (q) => q.eq("businessId", env.ids.businessId).eq("provider", "instagram"))
        .unique();
      return { integration, account };
    });
    expect(stored.integration).toMatchObject({ status: "ok", last4: "1234" });
    expect(stored.integration?.config?.igUserId).toBe("17841400000000093");
    expect(stored.integration?.config?.igUsername).toBe("negocio");
    expect(stored.account).toMatchObject({
      flow: "unified_login",
      clientBusinessId: "cliente-business-123",
      externalUserId: "17841400000000093",
      scopes: [],
    });
    expect(stored.account?.tokenExpiresAt).toBeUndefined();
    const plain = await decryptSecret(
      { cipherText: stored.integration!.cipherText!, iv: stored.integration!.iv! },
      KEY,
      `${env.ids.businessId}:instagram`,
    );
    expect(plain).toBe("EAA_UNIFIED_TOKEN_1234");
  });

  it("falha com segurança quando o cliente não compartilha uma conta profissional", async () => {
    const env = await setup();
    await enableUnified();
    const { state } = await startState(env);
    const fetchMock = vi.fn(async (input: unknown) => {
      const href = typeof input === "string" ? input : input instanceof URL ? input.toString() : (input as Request).url;
      if (href.startsWith("https://graph.facebook.com/v27.0/oauth/access_token?")) {
        return jsonResponse({ access_token: "EAA_UNIFIED_TOKEN_1234", token_type: "bearer" });
      }
      if (href.startsWith("https://graph.facebook.com/v27.0/me/assigned_instagram_accounts?")) return jsonResponse({ data: [] });
      throw new Error(`fetch inesperado: ${href}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const response = await voltar(env, state);
    expect(response.headers.get("location")).toBe("https://app.test/configuracoes?erro=ig_sem_conta#integracoes");
    expect(await env.t.run((ctx) => ctx.db.query("integrations").collect())).toEqual([]);
    expect(await env.t.run((ctx) => ctx.db.query("oauthAccounts").collect())).toEqual([]);
  });

  it("não escolhe a primeira conta quando o cliente compartilha mais de uma", async () => {
    const env = await setup();
    await enableUnified();
    const { state } = await startState(env);
    const fetchMock = vi.fn(async (input: unknown) => {
      const href = typeof input === "string" ? input : input instanceof URL ? input.toString() : (input as Request).url;
      if (href.startsWith("https://graph.facebook.com/v27.0/oauth/access_token?")) {
        return jsonResponse({ access_token: "EAA_UNIFIED_TOKEN_1234", token_type: "bearer" });
      }
      if (href.startsWith("https://graph.facebook.com/v27.0/me/assigned_instagram_accounts?")) {
        return jsonResponse({ data: [{ id: "17841400000000093", username: "conta_a" }, { id: "17841400000000094", username: "conta_b" }] });
      }
      throw new Error(`fetch inesperado: ${href}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const response = await voltar(env, state);
    expect(response.headers.get("location")).toBe("https://app.test/configuracoes?erro=ig_varias_contas#integracoes");
    expect(await env.t.run((ctx) => ctx.db.query("integrations").collect())).toEqual([]);
    expect(await env.t.run((ctx) => ctx.db.query("oauthAccounts").collect())).toEqual([]);
  });

  it("token Unified com validade expirada vira erro acionável em vez de parecer saudável", async () => {
    const env = await setup();
    await enableUnified();
    const { state } = await startState(env);
    const fetchMock = vi.fn();
    mockUnifiedExchange(fetchMock);
    vi.stubGlobal("fetch", fetchMock);
    await voltar(env, state);
    await env.t.run(async (ctx) => {
      const account = await ctx.db.query("oauthAccounts").first();
      await ctx.db.patch(account!._id, { tokenExpiresAt: Date.now() - 1000 });
    });

    await env.t.action(internal.oauth.refreshAll, {});
    const integration = await env.t.run(async (ctx) =>
      ctx.db
        .query("integrations")
        .withIndex("by_business_provider", (q) => q.eq("businessId", env.ids.businessId).eq("provider", "instagram"))
        .unique(),
    );
    expect(integration?.status).toBe("erro");
    expect(integration?.lastError).toContain("Reconecte a conta");
  });

  it("acesso sem data de vencimento continua conectado depois da checagem diária", async () => {
    const env = await setup();
    await enableUnified();
    const { state } = await startState(env);
    const fetchMock = vi.fn();
    mockUnifiedExchange(fetchMock);
    vi.stubGlobal("fetch", fetchMock);
    await voltar(env, state);
    await env.t.run(async (ctx) => {
      const account = await ctx.db.query("oauthAccounts").first();
      await ctx.db.patch(account!._id, { tokenExpiresAt: undefined });
    });

    await env.t.action(internal.oauth.refreshAll, {});
    expect(await env.t.query(internal.oauth.expiredUnifiedInstagramAccounts, { now: Date.now() })).toEqual([]);
    expect((await env.t.run((ctx) => ctx.db.query("oauthAccounts").first()))?.refreshError).toBeUndefined();
    expect((await env.t.run((ctx) => ctx.db.query("integrations").first()))?.status).toBe("ok");
  });

  it("não entra no fluxo de renovação do Instagram Login legado", async () => {
    const env = await setup();
    await enableUnified();
    const { state } = await startState(env);
    const fetchMock = vi.fn();
    mockUnifiedExchange(fetchMock);
    vi.stubGlobal("fetch", fetchMock);
    await voltar(env, state);

    await env.t.run(async (ctx) => {
      const account = await ctx.db.query("oauthAccounts").first();
      await ctx.db.patch(account!._id, { tokenChangedAt: Date.now() - 2 * DAY, tokenExpiresAt: Date.now() + 20 * DAY });
    });
    expect(await env.t.query(internal.oauth.expiringInstagramAccounts, { now: Date.now(), before: Date.now() + 30 * DAY })).toEqual([]);
    await expect(env.t.action(internal.oauth.refreshInstagramConnection, { businessId: env.ids.businessId })).resolves.toEqual({
      ok: true,
      skipped: true,
    });
  });
});
