/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import { cipherContext } from "../convex/integrations";
import { encryptSecret } from "../convex/lib/crypto";
import { autoReplyDecision } from "../convex/lib/autonomy";
import { normalizeInstagramComments } from "../convex/lib/ingest";
import schema from "../convex/schema";
import { separar } from "../lib/avaliacoes";

const modules = import.meta.glob("../convex/**/*.*s");
const KEY = Buffer.alloc(32, 7).toString("base64");
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function casa(over: Record<string, unknown> = {}) {
  vi.useFakeTimers();
  vi.stubEnv("INTEGRATIONS_KEY", KEY);
  vi.stubEnv("GOOGLE_PLACES_API_KEY", "chave-de-teste");
  const t = convexTest(schema, modules);
  const now = Date.now();
  const { businessId, userId } = await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { email: "dona@casa.test" } as never);
    const businessId = await ctx.db.insert("businesses", { name: "Ateliê da Rosa", slug: "rosa", latitude: 0, longitude: 0, niche: "artesanato", neighborhood: "Centro", city: "Campinas, SP", tone: "simples", audience: "", goal: "", menuHighlights: [], ctas: {}, isDemo: false, createdAt: now, features: { avaliacoes: true }, ...over } as never);
    await ctx.db.insert("memberships", { businessId, userId, role: "dono", createdAt: now } as never);
    return { businessId, userId };
  });
  const sealed = await encryptSecret("EAAtoken", KEY, cipherContext(businessId, "instagram"));
  await t.run((ctx) =>
    ctx.db.insert("integrations", { businessId, provider: "instagram", ...sealed, last4: "oken", status: "ok", updatedAt: now, config: { igUserId: "1784", igUsername: "ateliedarosa" } } as never),
  );
  const dona = t.withIdentity({ subject: `${userId}|s1` });
  const comentario = (extra: Record<string, unknown> = {}) =>
    t.run((ctx) =>
      ctx.db.insert("signals", { businessId, source: "instagram", kind: "comment", author: "Cliente", text: "Amei!", date: now, analyzed: true, sentiment: "positivo", collectedVia: "instagram_graph", externalId: "ig:17900000001", ...extra } as never),
    );
  const espera = () => t.finishAllScheduledFunctions(vi.runAllTimers);
  return { t, dona, businessId, comentario, espera };
}

describe("responder comentário do Instagram", () => {
  it("publica uma vez só no comentário e tira da fila", async () => {
    const { t, dona, comentario, espera } = await casa();
    const id = await comentario();
    const calls: string[] = [];
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      calls.push(`${init?.method ?? "GET"} ${new URL(url).pathname}`);
      if (init?.method === "POST") expect(String(init.body)).toContain("message=Obrigada");
      return json(init?.method === "POST" ? { id: "1" } : {});
    });
    await dona.mutation(api.avaliacoes.responder, { signalId: id, text: "Obrigada!" });
    await expect(dona.mutation(api.avaliacoes.responder, { signalId: id, text: "Obrigada!" })).rejects.toThrow(/já está indo/);
    await espera();
    expect(calls.filter((c) => c.startsWith("POST"))).toEqual([expect.stringMatching(/\/17900000001\/replies$/)]);
    expect((await t.run((ctx) => ctx.db.get(id)))?.repliedAt).toBeTruthy();
    await expect(dona.mutation(api.avaliacoes.responder, { signalId: id, text: "De novo" })).rejects.toThrow(/já foi respondido/);
  });

  it("quando a dona já respondeu lá, não publica em dobro", async () => {
    const { t, dona, comentario, espera } = await casa();
    const id = await comentario();
    const post = vi.fn();
    vi.stubGlobal("fetch", async (_: string, init?: RequestInit) => {
      if (init?.method === "POST") post();
      return json({ replies: { data: [{ username: "AtelieDaRosa" }] } });
    });
    await dona.mutation(api.avaliacoes.responder, { signalId: id, text: "Obrigada!" });
    await espera();
    expect(post).not.toHaveBeenCalled();
    expect((await t.run((ctx) => ctx.db.get(id)))?.repliedAt).toBeTruthy();
  });

  it("se o Instagram recusa, continua na fila com o aviso e sem tentar de novo sozinho", async () => {
    const { t, dona, comentario, espera } = await casa();
    const id = await comentario();
    let posts = 0;
    vi.stubGlobal("fetch", async (_: string, init?: RequestInit) => (init?.method === "POST" ? (posts++, json({ error: {} }, 403)) : json({})));
    await dona.mutation(api.avaliacoes.responder, { signalId: id, text: "Obrigada!" });
    await espera();
    const s = (await t.run((ctx) => ctx.db.get(id)))!;
    expect(posts).toBe(1);
    expect(s.repliedAt).toBeUndefined();
    expect(s.replyError).toMatch(/Instagram/);
    expect(separar([s]).responder).toHaveLength(1);
  });

  it("com a flag desligada e na demo, nada é publicado", async () => {
    for (const over of [{ features: {} }, { isDemo: true }]) {
      const { dona, comentario } = await casa(over);
      const id = await comentario();
      await expect(dona.mutation(api.avaliacoes.responder, { signalId: id, text: "Obrigada!" })).rejects.toThrow();
    }
  });
});

describe("responder sozinho", () => {
  const rodar = async (over: Record<string, unknown>, sinal: Record<string, unknown>, draft = "Obrigada pelo carinho!") => {
    const w = await casa(over);
    await w.dona.mutation(api.copilot.setAutonomy, { businessId: w.businessId, tipo: "resposta_positiva", modo: "automatico" });
    vi.advanceTimersByTime(1000);
    const id = await w.comentario({ alertEligible: true, analyzed: false, ...sinal });
    let posts = 0;
    vi.stubGlobal("fetch", async (_: string, init?: RequestInit) => ((init?.method === "POST" && posts++), json({})));
    await w.t.mutation(internal.signals.saveAnalysis, { items: [{ id, sentiment: (sinal.sentiment as "positivo") ?? "positivo", themes: [], replyDraft: draft }] });
    await w.espera();
    return { posts, signal: (await w.t.run((ctx) => ctx.db.get(id)))! };
  };

  it("elogio novo do Instagram sai; reclamação, pergunta, antigo e flag desligada não", async () => {
    expect((await rodar({}, {})).posts).toBe(1);
    expect((await rodar({}, { sentiment: "negativo", text: "Horrível" })).posts).toBe(0);
    expect((await rodar({}, { text: "Amei! Qual o preço?" })).posts).toBe(0);
    expect((await rodar({}, { alertEligible: false })).posts).toBe(0);
    expect((await rodar({ features: {} }, {})).posts).toBe(0);
  });

  it("elogio do Google fica na fila até a dona colar", async () => {
    const { signal } = await rodar({}, { source: "google", kind: "review", rating: 5, collectedVia: "google_places_api", externalId: "gplaces:1" });
    expect(signal.replyStatus).toBe("rascunho");
  });

  it("reclamação em comentário nunca vai sozinha, nem com tudo no automático", () => {
    const s = { kind: "comment", source: "instagram", replyDraft: "Sinto muito", _creationTime: 10, sentiment: "negativo" };
    expect(autoReplyDecision(s, false, () => ({ mode: "automatico", since: 1 }), null)).toBeNull();
  });
});

describe("ligar o Google num toque", () => {
  const google = (nome: string) =>
    vi.stubGlobal("fetch", async (url: string) =>
      String(url).includes("searchText") ? json({ places: [{ id: "ChIJlugar12345" }] }) : json({ displayName: { text: nome }, formattedAddress: "Rua A, 1", rating: 4.8, userRatingCount: 12 }),
    );
  const placeOf = async (t: Awaited<ReturnType<typeof casa>>["t"], id: Id<"businesses">) => (await t.run((ctx) => ctx.db.get(id)))!;

  it("nome bate: liga e já busca as avaliações", async () => {
    const { t, dona, businessId, espera } = await casa();
    google("Ateliê da Rosa");
    expect(await dona.action(api.avaliacoes.conectarGoogle, { businessId })).toMatchObject({ status: "ok", endereco: "Rua A, 1" });
    await espera();
    expect((await dona.query(api.avaliacoes.fontes, { businessId })).google).toMatchObject({ ligado: true, nota: { valor: 4.8, total: 12 } });

    await dona.mutation(api.avaliacoes.desligarGoogle, { businessId });
    const b = await placeOf(t, businessId);
    expect(b.placeId).toBeUndefined();
    expect(b.rejectedPlaceIds).toEqual(["ChIJlugar12345"]);
    // O recusado não volta sozinho, nem pelo botão nem pela coleta de hora em hora.
    expect(await dona.action(api.avaliacoes.conectarGoogle, { businessId })).toEqual({ status: "nao_achou" });
    await t.action(internal.ingest.sync.syncProvider, { businessId, provider: "google_places" });
    expect((await placeOf(t, businessId)).placeId).toBeUndefined();
  });

  it("nome diferente: pergunta antes de ligar", async () => {
    const { t, dona, businessId } = await casa();
    google("Padaria do João");
    expect(await dona.action(api.avaliacoes.conectarGoogle, { businessId })).toMatchObject({ status: "confira", nome: "Padaria do João" });
    expect((await placeOf(t, businessId)).placeId).toBeUndefined();
  });

  it("link que não é do Maps não liga nada", async () => {
    const { dona, businessId } = await casa();
    google("x");
    expect(await dona.action(api.avaliacoes.conectarGoogle, { businessId, link: "https://exemplo.com/loja" })).toEqual({ status: "link_invalido" });
  });
});

it("comentário que a casa já respondeu no Instagram chega marcado", () => {
  const c = (id: string, replies?: string) => ({ id, text: "Lindo", username: "ana", ...(replies ? { replies: { data: [{ username: replies }] } } : {}) });
  const out = normalizeInstagramComments({ username: "casa", media: { data: [{ id: "1", comments: { data: [c("1", "casa"), c("2", "bia"), c("3")] } }] } });
  expect(out.map((s) => Boolean(s.answered))).toEqual([true, false, false]);
});
