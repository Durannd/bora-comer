/// <reference types="vite/client" />
// Entrar com o Google: quem conecta, o que é lido, o que é publicado e o que nunca muda com tudo desligado.
import { convexTest } from "convex-test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import { googleContaLiberada } from "../convex/integrations";
import { providersDue } from "../convex/lib/alerts";
import schema from "../convex/schema";
import { separar } from "../lib/avaliacoes";

const modules = import.meta.glob("../convex/**/*.*s");
const ESCOPO = "https://www.googleapis.com/auth/business.manage";
const DIA = 86400000;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

type Review = Record<string, unknown> & { reviewId: string };
const review = (id: string, extra: Record<string, unknown> = {}): Review => ({
  reviewId: id,
  reviewer: { displayName: `Cliente ${id}` },
  starRating: "FIVE",
  comment: `Texto da ${id}`,
  createTime: new Date(Date.now() - 10 * DIA).toISOString(),
  updateTime: new Date(Date.now() - 10 * DIA).toISOString(),
  ...extra,
});
const local = (id: string, title = "Ateliê da Rosa") => ({ name: `locations/${id}`, title, storefrontAddress: { addressLines: ["Rua A, 1"], locality: "Campinas" }, metadata: { placeId: `ChIJlugar${id}000` } });

/** O Google de mentira: contas, negócios, avaliações em páginas de 50 e respostas. */
function google(over: { locais?: unknown[]; reviews?: Review[]; escopo?: string } = {}) {
  const g = {
    locais: over.locais ?? [local("1")],
    reviews: over.reviews ?? [],
    puts: [] as Array<{ url: string; comment: string }>,
    chamadas: [] as string[],
    renovacao: () => json({ access_token: "acesso-novo" }),
    put: () => json({}),
  };
  vi.stubGlobal("fetch", async (input: unknown, init?: RequestInit) => {
    const url = new URL(String(input));
    const metodo = init?.method ?? "GET";
    g.chamadas.push(`${metodo} ${url.host}${url.pathname}`);
    if (url.host === "oauth2.googleapis.com" && url.pathname === "/revoke") return json({});
    if (url.host === "oauth2.googleapis.com") {
      const body = new URLSearchParams(String(init?.body));
      if (body.get("grant_type") === "refresh_token") {
        expect(body.get("refresh_token")).toBe("renovacao-secreta");
        return g.renovacao();
      }
      expect(body.get("redirect_uri")).toBe("https://teste.convex.site/oauth/google/callback");
      return json({ access_token: "acesso-1", refresh_token: "renovacao-secreta", scope: over.escopo ?? ESCOPO });
    }
    if (url.host === "mybusinessaccountmanagement.googleapis.com") return json({ accounts: [{ name: "accounts/9" }] });
    if (url.host === "mybusinessbusinessinformation.googleapis.com") return json({ locations: g.locais });
    if (url.host === "mybusiness.googleapis.com") {
      expect((init?.headers as Record<string, string>).Authorization).toMatch(/^Bearer acesso-/);
      const id = /\/reviews\/([^/]+)/.exec(url.pathname)?.[1];
      const r = g.reviews.find((x) => x.reviewId === id);
      if (metodo === "PUT") {
        const { comment } = JSON.parse(String(init!.body)) as { comment: string };
        g.puts.push({ url: url.pathname, comment });
        const res = g.put();
        if (res.ok && r) r.reviewReply = { comment, updateTime: new Date().toISOString(), reviewReplyState: "PENDING" };
        return res;
      }
      if (id) return r ? json(r) : json({}, 404);
      const de = Number(url.searchParams.get("pageToken") ?? 0);
      return json({ reviews: g.reviews.slice(de, de + 50), averageRating: 4.7, totalReviewCount: g.reviews.length, ...(g.reviews.length > de + 50 ? { nextPageToken: String(de + 50) } : {}) });
    }
    return json({});
  });
  return g;
}

async function casa(over: Record<string, unknown> = {}, env: Record<string, string> = {}) {
  vi.useFakeTimers();
  for (const [k, v] of Object.entries({
    INTEGRATIONS_KEY: Buffer.alloc(32, 7).toString("base64"),
    OAUTH_REDIRECT_BASE: "https://teste.convex.site",
    SITE_URL: "https://app.test",
    GOOGLE_OAUTH_CLIENT_ID: "cliente",
    GOOGLE_OAUTH_CLIENT_SECRET: "segredo",
    GOOGLE_PLACES_API_KEY: "",
    GEMINI_API_KEY: "",
    ...env,
  }))
    vi.stubEnv(k, v);
  const t = convexTest(schema, modules);
  const now = Date.now();
  const criar = async (slug: string, email: string) => {
    const ids = await t.run(async (ctx) => {
      const userId = await ctx.db.insert("users", { email } as never);
      const businessId = await ctx.db.insert("businesses", { name: "Ateliê da Rosa", slug, latitude: 0, longitude: 0, niche: "artesanato", neighborhood: "Centro", city: "Campinas, SP", tone: "simples", audience: "", goal: "", menuHighlights: [], ctas: {}, isDemo: false, createdAt: now, features: { avaliacoes: true }, ...over } as never);
      await ctx.db.insert("memberships", { businessId, userId, role: "dono", createdAt: now } as never);
      return { businessId, userId };
    });
    return { ...ids, como: t.withIdentity({ subject: `${ids.userId}|s-${slug}` }) };
  };
  const rosa = await criar("rosa", "dona@casa.test");
  const outra = await criar("outra", "outra@casa.test");
  /** Só o que já está na hora: o prazo de 30 dias fica de fora. */
  const andar = async () => {
    for (let i = 0; i < 8; i++) {
      vi.advanceTimersByTime(3000);
      await t.finishInProgressScheduledFunctions();
    }
  };
  const signals = (businessId: Id<"businesses"> = rosa.businessId) => t.run(async (ctx) => (await ctx.db.query("signals").collect()).filter((s) => s.businessId === businessId));
  const linha = () => t.run(async (ctx) => (await ctx.db.query("integrations").collect()).find((r) => r.provider === "google_business"));
  const bilhete = async () => {
    const { authorizationUrl } = await rosa.como.action(api.googleAvaliacoes.iniciar, { businessId: rosa.businessId });
    const state = new URL(authorizationUrl).searchParams.get("state")!;
    const res = await t.fetch(`/oauth/google/callback?code=codigo&state=${state}`);
    return { state, authorizationUrl, ticket: res.headers.get("location")!.split("#")[1] };
  };
  const entrar = async () => {
    const out = await rosa.como.action(api.googleAvaliacoes.terminar, { ticket: (await bilhete()).ticket });
    await andar();
    return out;
  };
  const ler = async (auto = false) => {
    await t.action(internal.ingest.sync.syncProvider, { businessId: rosa.businessId, provider: "google_business", auto });
    await andar();
  };
  return { t, rosa, outra, andar, signals, linha, bilhete, entrar, ler };
}

describe("login", () => {
  it("pede só a permissão do perfil, guarda a chave cifrada e nada conecta antes da sessão de quem começou", async () => {
    const w = await casa();
    google();
    const { authorizationUrl, ticket, state } = await w.bilhete();
    const q = new URL(authorizationUrl).searchParams;
    expect([q.get("scope"), q.get("access_type")]).toEqual([ESCOPO, "offline"]);
    expect(ticket).toMatch(/^[0-9a-f]{64}$/);
    expect(await w.linha()).toBeFalsy();
    // O state já foi usado.
    expect((await w.t.fetch(`/oauth/google/callback?code=x&state=${state}`)).headers.get("location")).toBe("https://app.test/escuta?google=nao_reconhecido");
    expect(await w.rosa.como.action(api.googleAvaliacoes.terminar, { ticket })).toEqual({ ok: true });
    expect(await w.rosa.como.action(api.googleAvaliacoes.terminar, { ticket })).toEqual({ ok: false, erro: "nao_reconhecido" });
    const row = await w.linha();
    expect(row?.googleConta?.local?.local).toBe("locations/1");
    expect(JSON.stringify(row)).not.toMatch(/renovacao-secreta|acesso-1/);
    expect(JSON.stringify(await w.rosa.como.query(api.avaliacoes.fontes, { businessId: w.rosa.businessId }))).not.toMatch(/cipher|reta"/);
  });

  it("bilhete de outra pessoa, do Instagram ou vencido não conecta", async () => {
    const w = await casa();
    google();
    const a = await w.bilhete();
    expect(await w.outra.como.action(api.googleAvaliacoes.terminar, { ticket: a.ticket })).toEqual({ ok: false, erro: "outra_pessoa" });
    expect(await w.rosa.como.action(api.googleAvaliacoes.terminar, { ticket: a.ticket })).toEqual({ ok: false, erro: "nao_reconhecido" });
    const b = await w.bilhete();
    expect(await w.rosa.como.action(api.oauth.finishInstagramOAuth, { ticket: b.ticket })).toEqual({ ok: false, error: "ig_state" });
    vi.advanceTimersByTime(11 * 60_000);
    expect(await w.rosa.como.action(api.googleAvaliacoes.terminar, { ticket: b.ticket })).toEqual({ ok: false, erro: "demorou" });
    expect(await w.linha()).toBeFalsy();
  });

  it("um negócio não começa, escolhe nem sai pelo outro", async () => {
    const w = await casa();
    google();
    await w.entrar();
    const { businessId } = w.rosa;
    await expect(w.outra.como.action(api.googleAvaliacoes.iniciar, { businessId })).rejects.toThrow();
    await expect(w.outra.como.mutation(api.googleAvaliacoes.escolherLocal, { businessId, local: "locations/1" })).rejects.toThrow();
    await expect(w.outra.como.mutation(api.googleAvaliacoes.sair, { businessId })).rejects.toThrow();
    await expect(w.outra.como.mutation(api.googleAvaliacoes.autorizarSozinho, { businessId, ligado: true })).rejects.toThrow();
    expect(await w.linha()).toBeTruthy();
  });

  it("vários negócios esperam a escolha; fora da lista não vale; nenhum explica; permissão desmarcada avisa", async () => {
    const w = await casa();
    google({ locais: [local("1"), local("2", "Outra Loja")], reviews: [review("a")] });
    await w.entrar();
    const { businessId, como } = w.rosa;
    const conta = async () => (await como.query(api.avaliacoes.fontes, { businessId })).google.conta;
    expect(await conta()).toMatchObject({ estado: "escolher", locais: [{ local: "locations/1", endereco: "Rua A, 1, Campinas" }, { nome: "Outra Loja" }] });
    expect(await w.signals()).toHaveLength(0);
    await expect(como.mutation(api.googleAvaliacoes.escolherLocal, { businessId, local: "locations/7" })).rejects.toThrow(/Não achei/);
    await como.mutation(api.googleAvaliacoes.escolherLocal, { businessId, local: "locations/2" });
    await w.andar();
    expect(await conta()).toMatchObject({ estado: "ligada", nome: "Outra Loja", locais: [] });
    expect((await w.signals())[0].externalId).toBe("gbp:locations/2/reviews/a");

    google({ locais: [] });
    expect(await w.entrar()).toEqual({ ok: false, erro: "sem_negocio" });
    google({ escopo: "openid" });
    expect(await w.entrar()).toEqual({ ok: false, erro: "permissao" });
  });

  it("sair apaga a chave e as avaliações da conta, e cancela no Google", async () => {
    const w = await casa();
    const g = google({ reviews: [review("a")] });
    await w.entrar();
    expect(await w.signals()).toHaveLength(1);
    await w.rosa.como.mutation(api.googleAvaliacoes.sair, { businessId: w.rosa.businessId });
    await w.andar();
    expect(await w.linha()).toBeFalsy();
    expect(await w.signals()).toHaveLength(0);
    expect(g.chamadas).toContain("POST oauth2.googleapis.com/revoke");
  });
});

describe("tudo desligado", () => {
  it("sem a flag, sem as chaves ou na demo: nada aparece e o servidor recusa", async () => {
    for (const [over, env] of [
      [{ features: {} }, {}],
      [{}, { GOOGLE_OAUTH_CLIENT_ID: "" }],
      [{}, { GOOGLE_OAUTH_CLIENT_SECRET: "" }],
    ] as const) {
      const w = await casa(over, env);
      const g = google();
      const { businessId, como } = w.rosa;
      expect((await como.query(api.avaliacoes.fontes, { businessId })).google.conta).toBeNull();
      await expect(como.action(api.googleAvaliacoes.iniciar, { businessId })).rejects.toThrow(/ainda não está disponível/);
      await expect(como.action(api.ingest.sync.runProvider, { businessId, provider: "google_business" })).rejects.toThrow();
      expect(g.chamadas).toEqual([]);
    }
    await casa();
    expect([googleContaLiberada({ features: { avaliacoes: true } }), googleContaLiberada({ isDemo: true })]).toEqual([true, false]);
  });

  it("desligar a flag depois de conectar para a leitura e a publicação", async () => {
    const w = await casa();
    const g = google({ reviews: [review("a")] });
    await w.entrar();
    await w.t.run((ctx) => ctx.db.patch(w.rosa.businessId, { features: {} }));
    g.chamadas.length = 0;
    await w.ler();
    await expect(w.rosa.como.mutation(api.avaliacoes.responder, { signalId: (await w.signals())[0]._id, text: "Oi" })).rejects.toThrow();
    expect(g.chamadas).toEqual([]);
  });
});

describe("leitura", () => {
  it("lê todas as páginas, com as só de nota, marca as respondidas e não repete a da busca pública", async () => {
    const w = await casa();
    const reviews = Array.from({ length: 120 }, (_, i) => review(`r${i}`));
    reviews[0].comment = undefined;
    reviews[1].reviewReply = { comment: "Obrigada!", updateTime: new Date().toISOString(), reviewReplyState: "APPROVED" };
    google({ reviews });
    const publica = (text: string, n: number) =>
      w.t.run((ctx) => ctx.db.insert("signals", { businessId: w.rosa.businessId, source: "google", kind: "review", author: "x", text, rating: 5, date: Date.now() - 10 * DIA, analyzed: true, collectedVia: "google_places_api", externalId: `gplaces:${n}`, replyDraft: "Rascunho pronto", replyStatus: "rascunho" }));
    const mesma = await publica("Texto da r2", 2);
    await publica("Editada depois", 3);
    await w.entrar();
    const todas = await w.signals();
    expect(todas).toHaveLength(120);
    expect(todas.find((s) => s._id === mesma)).toMatchObject({ externalId: "gbp:locations/1/reviews/r2", replyDraft: "Rascunho pronto" });
    expect(todas.find((s) => s.externalId?.endsWith("/r0"))?.text).toBe("");
    const { responder, respondidas } = separar(todas, true);
    expect([responder.length, respondidas.length]).toEqual([119, 1]);
    expect(respondidas[0].replyDraft).toBe("Obrigada!");
    // Histórico não avisa nem é respondido sozinho.
    expect(todas.some((s) => s.externalId?.startsWith("gbp:") && s.alertEligible)).toBe(false);
    // Ler de novo não repete nem mexe.
    await w.ler();
    expect(await w.signals()).toHaveLength(120);
    expect((await w.rosa.como.query(api.avaliacoes.fontes, { businessId: w.rosa.businessId })).google.nota).toEqual({ valor: 4.7, total: 120 });
  });

  it("a coleta automática lê só a primeira página; apagada no Google some na leitura completa", async () => {
    const w = await casa();
    const g = google({ reviews: Array.from({ length: 120 }, (_, i) => review(`r${i}`)) });
    await w.entrar();
    const paginas = () => g.chamadas.filter((c) => c.endsWith("/reviews")).length;
    g.chamadas.length = 0;
    vi.advanceTimersByTime(6 * 3600_000);
    await w.ler(true);
    expect(paginas()).toBe(1);
    g.reviews.splice(5, 1);
    await w.ler();
    expect(await w.signals()).toHaveLength(119);
    // Lista vazia (perfil sem verificação) não apaga nada.
    g.reviews.length = 0;
    await w.ler();
    expect(await w.signals()).toHaveLength(119);
  });

  it("acesso cancelado: pede para entrar de novo, e em 30 dias o conteúdo guardado sai", async () => {
    const w = await casa();
    const g = google({ reviews: [review("a")] });
    await w.entrar();
    g.renovacao = () => json({ error: "invalid_grant" }, 400);
    await w.ler();
    expect((await w.rosa.como.query(api.avaliacoes.fontes, { businessId: w.rosa.businessId })).google.conta?.estado).toBe("reconectar");
    expect(await w.signals()).toHaveLength(1);
    // Direto na função: o relógio de mentira não agenda mais de 24 dias.
    const vencer = async () => w.t.mutation(internal.googleAvaliacoes.vencer, { businessId: w.rosa.businessId, lidaAt: (await w.linha())!.googleConta!.lidaAt! });
    await vencer();
    expect(await w.signals()).toHaveLength(1);
    vi.setSystemTime(Date.now() + 29 * DIA);
    await vencer();
    expect(await w.signals()).toHaveLength(0);
  });

  it("sem cron novo: entra na coleta do Google que já existe, e só com a conta ligada", () => {
    const now = Date.now();
    expect(providersDue(null, [{ provider: "google_business", status: "ok", lastSyncAt: now - DIA }], now)).toEqual(["google_places"]);
    expect(providersDue(null, [{ provider: "google_business", status: "ok", lastSyncAt: now - 3600_000 }], now)).toEqual([]);
  });
});

describe("resposta", () => {
  const pronta = async (extra: Record<string, unknown> = {}) => {
    const w = await casa();
    const g = google({ reviews: [review("a", extra)] });
    await w.entrar();
    const id = (await w.signals())[0]._id;
    const enviar = (text: string) => w.rosa.como.mutation(api.avaliacoes.responder, { signalId: id, text });
    const ver = async () => (await w.signals())[0];
    return { ...w, g, id, enviar, ver };
  };

  it("clique duplo publica uma vez só, com acesso renovado na hora", async () => {
    const w = await pronta();
    w.g.chamadas.length = 0;
    await w.enviar("Obrigada!");
    await expect(w.enviar("Obrigada!")).rejects.toThrow(/já está indo/);
    await w.andar();
    expect(w.g.puts).toEqual([{ url: "/v4/accounts/9/locations/1/reviews/a/reply", comment: "Obrigada!" }]);
    expect(w.g.chamadas[0]).toBe("POST oauth2.googleapis.com/token");
    expect((await w.ver()).repliedAt).toBeTruthy();
    await expect(w.enviar("De novo")).rejects.toThrow(/já foi respondido/);
  });

  it("retomada de envio que já tinha chegado não publica de novo", async () => {
    const w = await pronta();
    await w.enviar("Obrigada!");
    await w.andar();
    // A confirmação se perdeu: a linha ainda parece estar indo.
    await w.t.run((ctx) => ctx.db.patch(w.id, { repliedAt: undefined, replySendingAt: Date.now() - 5 * 60_000 }));
    await w.enviar("Obrigada!");
    await w.andar();
    expect(w.g.puts).toHaveLength(1);
    expect((await w.ver()).repliedAt).toBeTruthy();
  });

  it("resposta que a dona já deu no Google fica como está, e o texto daqui não se perde", async () => {
    const w = await pronta();
    w.g.reviews[0].reviewReply = { comment: "Respondi por lá", updateTime: new Date().toISOString() };
    await w.enviar("Texto daqui");
    await w.andar();
    expect(w.g.puts).toHaveLength(0);
    expect(await w.ver()).toMatchObject({ replyDraft: "Texto daqui", replyError: expect.stringMatching(/já tinha uma resposta/) });
  });

  it("erro do Google vira frase simples, o texto fica e dá para enviar de novo ou copiar", async () => {
    const w = await pronta();
    w.g.put = () => json({ error: { message: "PERMISSION_DENIED detalhe interno" } }, 403);
    await w.enviar("Meu texto");
    await w.andar();
    const s = await w.ver();
    expect(s).toMatchObject({ replyDraft: "Meu texto", replyStatus: "rascunho", replyError: expect.stringMatching(/não deixou/) });
    expect(s.replyError).not.toMatch(/PERMISSION|HTTP/);
    // A leitura da IA que chega depois não troca o texto da dona.
    await w.t.mutation(internal.signals.saveAnalysis, { items: [{ id: w.id, sentiment: "positivo", themes: [], replyDraft: "Rascunho da IA" }] });
    expect((await w.ver()).replyDraft).toBe("Meu texto");
    w.g.put = () => json({});
    await w.enviar("Meu texto");
    await w.andar();
    expect((await w.ver()).repliedAt).toBeTruthy();
  });

  it("recusada na moderação do Google volta para a fila e a próxima substitui", async () => {
    const w = await pronta();
    await w.enviar("Primeira");
    await w.andar();
    w.g.reviews[0].reviewReply = { comment: "Primeira", updateTime: new Date().toISOString(), reviewReplyState: "REJECTED" };
    await w.ler();
    expect(await w.ver()).toMatchObject({ replyDraft: "Primeira", replyError: expect.stringMatching(/não aceitou/) });
    expect((await w.ver()).repliedAt).toBeUndefined();
    await w.enviar("Segunda");
    await w.andar();
    expect(w.g.puts.map((p) => p.comment)).toEqual(["Primeira", "Segunda"]);
  });
});

describe("responder sozinho no Google", () => {
  const rodar = async ({ autorizado, starRating = "FIVE", sentiment = "positivo" as const }: { autorizado: boolean; starRating?: string; sentiment?: "positivo" | "negativo" }) => {
    const w = await casa();
    const g = google({ reviews: [review("antiga")] });
    await w.entrar();
    const { businessId, como } = w.rosa;
    for (const tipo of ["resposta_positiva", "resposta_negativa"] as const) await como.mutation(api.copilot.setAutonomy, { businessId, tipo, modo: "automatico" });
    if (autorizado) await como.mutation(api.googleAvaliacoes.autorizarSozinho, { businessId, ligado: true });
    vi.advanceTimersByTime(60_000);
    const agora = new Date().toISOString();
    g.reviews.unshift(review("nova", { starRating, createTime: agora, updateTime: agora }));
    // Sem a Lia no meio: o rascunho chega pela mesma gravação que ela usa.
    await w.t.action(internal.ingest.sync.syncProvider, { businessId, provider: "google_business", auto: true });
    for (const s of await w.signals())
      await w.t.mutation(internal.signals.saveAnalysis, { items: [{ id: s._id, sentiment, themes: [], replyDraft: "Obrigada pelo carinho!" }] });
    await w.andar();
    return g.puts.map((p) => p.url.split("/").at(-2));
  };

  it("só o elogio novo, e só com a autorização do Google; negativa nunca", async () => {
    expect(await rodar({ autorizado: true })).toEqual(["nova"]);
    expect(await rodar({ autorizado: false })).toEqual([]);
    expect(await rodar({ autorizado: true, starRating: "ONE", sentiment: "negativo" })).toEqual([]);
  });
});
