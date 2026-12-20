// @vitest-environment edge-runtime
/// <reference types="vite/client" />
// Só usa o Ravi quem tem plano ativo ou resgatou um código. Ponta a ponta no banco, rede simulada.
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import { DIA_MS, resumoAcesso, SEM_ACESSO, somarDias } from "../convex/lib/acesso";
import { recursoDoPlano } from "../convex/lib/planos";
import schema from "../convex/schema";

const modules = import.meta.glob("../convex/**/*.ts");
const TOKEN = "123456:token-de-teste_TG";
const SECRET = "segredo_de-teste-42";
const TG = 930001;
const AGORA = Date.parse("2026-12-19T10:20:00-03:00");
const WA = "5541999990000";

const ENV = { ...process.env };
let rede: Array<{ url: string; body: string }> = [];
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(AGORA);
  rede = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      rede.push({ url: String(input instanceof Request ? input.url : input), body: String(init?.body ?? "") });
      return Response.json({ ok: true, result: { message_id: rede.length } });
    }),
  );
  Object.assign(process.env, {
    ACESSO_EXIGE_PLANO: "true",
    GEMINI_API_KEY: "chave-de-teste",
    TELEGRAM_BOT_TOKEN: TOKEN,
    TELEGRAM_WEBHOOK_SECRET: SECRET,
    TELEGRAM_BOT_USERNAME: "@BocaTesteBot",
    DAILY_BUDGET_UNITS: "300",
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  process.env = { ...ENV };
});

async function setup() {
  const t = convexTest(schema, modules);
  const negocio = (name: string, slug: string, extra: Record<string, unknown> = {}) =>
    t.run((ctx) =>
      ctx.db.insert("businesses", {
        niche: "artesanato",
        city: "Curitiba, PR",
        neighborhood: "Centro",
        latitude: -25.4,
        longitude: -49.2,
        audience: "",
        tone: "",
        menuHighlights: [],
        ctas: {},
        goal: "",
        name,
        slug,
        ...extra,
      }),
    );
  const pessoa = (email: string) => t.run((ctx) => ctx.db.insert("users", { email }));
  const entra = (userId: Id<"users">, businessId: Id<"businesses">, role: "dono" | "equipe", extra: Record<string, unknown> = {}) =>
    t.run((ctx) => ctx.db.insert("memberships", { userId, businessId, role, createdAt: AGORA, ...extra }));
  const ana = await pessoa("ana@exemplo.com");
  const bia = await pessoa("bia@exemplo.com");
  const atelie = await negocio("Ateliê da Ana", "atelie-da-ana", { storeSlug: "loja-da-ana", storeActive: true });
  const outro = await negocio("Doces da Ana", "doces-da-ana");
  await entra(ana, atelie, "dono", { telegramUserId: String(TG), phone: WA });
  await entra(ana, outro, "dono");
  await entra(bia, atelie, "equipe");
  return { t, ana, bia, atelie, outro, pessoa, negocio, entra, como: (u: Id<"users">) => t.withIdentity({ subject: `${u}|sessao` }) };
}
type S = Awaited<ReturnType<typeof setup>>;

const liberar = (s: S, slug = "atelie-da-ana", dias = 30) => s.t.mutation(internal.acesso.liberar, { negocio: slug, plano: "basico", dias });
const criar = (s: S, extra: Record<string, unknown> = {}) => s.t.mutation(internal.acesso.criarCodigo, { plano: "premium", dias: 30, ...extra });
const drain = (s: S) => s.t.finishAllScheduledFunctions(() => vi.runAllTimers());
const novoPost = (s: S) =>
  s.t.run((ctx) =>
    ctx.db.insert("posts", {
      businessId: s.atelie,
      origin: "manual",
      title: "Bolsa azul",
      format: "foto",
      hook: "",
      takes: [],
      caption: "Bolsa azul",
      hashtags: [],
      cta: { channel: "whatsapp", text: "" },
      audio: { kind: "original", name: "" },
      scheduledFor: AGORA,
      rationale: "",
      status: "agendado",
      render: { status: "preview" },
      createdAt: AGORA,
    }),
  );
let seq = 9000;
const telegram = (s: S, message: Record<string, unknown>) =>
  s.t.fetch("/telegram/webhook", {
    method: "POST",
    headers: { "content-type": "application/json", "x-telegram-bot-api-secret-token": SECRET },
    body: JSON.stringify({
      update_id: ++seq,
      message: { message_id: seq, from: { id: TG, is_bot: false, first_name: "Ana" }, chat: { id: TG, type: "private" }, date: Math.floor(Date.now() / 1000), ...message },
    }),
  });
const gastoIA = () => rede.filter((r) => r.url.includes("generativelanguage"));

describe("trava no servidor", () => {
  it("sem plano: telas, conversa, envio de foto e gasto de IA são recusados", async () => {
    const s = await setup();
    const ana = s.como(s.ana);
    const businessId = s.atelie;
    await expect(ana.query(api.posts.list, { businessId })).rejects.toThrow(SEM_ACESSO);
    await expect(ana.mutation(api.copilot.send, { businessId, text: "cria um post" })).rejects.toThrow(SEM_ACESSO);
    await expect(ana.mutation(api.media.generateUploadUrl, {})).rejects.toThrow(SEM_ACESSO);
    await expect(ana.action(api.instagram.syncNow, { businessId })).rejects.toThrow(SEM_ACESSO);
    await expect(s.t.mutation(internal.nina.chargeBudget, { businessId })).rejects.toThrow(SEM_ACESSO);
    const postId = await novoPost(s);
    await expect(ana.mutation(api.posts.unschedule, { postId })).rejects.toThrow(SEM_ACESSO);
    expect(gastoIA()).toEqual([]);
  });

  it("sem negócio também não gasta IA (cadastro conversado)", async () => {
    const s = await setup();
    const nova = await s.pessoa("nova@exemplo.com");
    await expect(s.t.mutation(internal.onboarding.chargeTalk, { userId: nova, units: 1 })).rejects.toThrow("escolha um plano");
    process.env.ACESSO_EXIGE_PLANO = "";
    await s.t.mutation(internal.onboarding.chargeTalk, { userId: nova, units: 1 });
  });

  it("com plano ativo tudo volta a funcionar; vencido, para de novo e nada é apagado", async () => {
    const s = await setup();
    const ana = s.como(s.ana);
    await novoPost(s);
    await liberar(s);
    expect(await ana.query(api.posts.list, { businessId: s.atelie })).toHaveLength(1);
    expect(await ana.mutation(api.media.generateUploadUrl, {})).toBeTruthy();
    vi.setSystemTime(AGORA + 30 * DIA_MS + 60000);
    await expect(ana.query(api.posts.list, { businessId: s.atelie })).rejects.toThrow(SEM_ACESSO);
    await liberar(s);
    expect(await ana.query(api.posts.list, { businessId: s.atelie })).toHaveLength(1);
  });

  it("o acesso é do negócio: a equipe usa, o outro negócio do mesmo dono não", async () => {
    const s = await setup();
    await liberar(s);
    expect(await s.como(s.bia).query(api.posts.list, { businessId: s.atelie })).toEqual([]);
    await expect(s.como(s.ana).query(api.posts.list, { businessId: s.outro })).rejects.toThrow(SEM_ACESSO);
    const lista = await s.como(s.ana).query(api.tenancy.myBusinesses, {});
    expect(lista.map((m) => [m.business.slug, m.acesso.liberado]).sort()).toEqual([
      ["atelie-da-ana", true],
      ["doces-da-ana", false],
    ]);
  });

  it("chave desligada: todo mundo usa como antes", async () => {
    process.env.ACESSO_EXIGE_PLANO = "";
    const s = await setup();
    expect(await s.como(s.ana).query(api.posts.list, { businessId: s.atelie })).toEqual([]);
    await s.t.mutation(internal.nina.chargeBudget, { businessId: s.atelie });
  });

  it("a demo segue aberta, mas o visitante dela não entra num negócio real", async () => {
    const s = await setup();
    const demo = await s.negocio("Bora Comer", "bora-comer", { isDemo: true });
    const visitante = await s.pessoa("demo@bocaaboca.app");
    await s.entra(visitante, demo, "equipe");
    await s.entra(visitante, s.atelie, "equipe");
    await liberar(s);
    expect(await s.como(visitante).query(api.posts.list, { businessId: demo })).toEqual([]);
    await s.t.mutation(internal.nina.chargeBudget, { businessId: demo });
    await expect(s.como(visitante).query(api.posts.list, { businessId: s.atelie })).rejects.toThrow("Sem acesso a este negócio.");
  });

  it("a loja pública fecha sem plano e reabre com ele", async () => {
    const s = await setup();
    expect(await s.t.query(internal.close.publicStore, { slug: "loja-da-ana" })).toBeNull();
    await liberar(s);
    expect(await s.t.query(internal.close.publicStore, { slug: "loja-da-ana" })).not.toBeNull();
  });

  it("sem plano a pessoa ainda desconecta o Instagram", async () => {
    const s = await setup();
    await s.t.run((ctx) => ctx.db.insert("integrations", { businessId: s.atelie, provider: "instagram", status: "ok", updatedAt: AGORA } as never));
    const ana = s.como(s.ana);
    expect(await ana.query(api.acesso.instagramConectado, { businessId: s.atelie })).toBe(true);
    await ana.mutation(api.integrations.disconnect, { businessId: s.atelie, provider: "instagram" });
    expect(await ana.query(api.acesso.instagramConectado, { businessId: s.atelie })).toBe(false);
  });
});

describe("Telegram, WhatsApp e tarefas agendadas", () => {
  it("Telegram sem plano: um recado para texto, áudio e foto, sem IA nem arquivo baixado", async () => {
    const s = await setup();
    for (const m of [{ text: "cria um post" }, { voice: { file_id: "a", duration: 3 } }, { photo: [{ file_id: "f", width: 1, height: 1 }] }]) {
      rede = [];
      await telegram(s, m);
      await drain(s);
      expect(rede.filter((r) => r.url.endsWith("/sendMessage")).map((r) => JSON.parse(r.body).text)).toEqual([SEM_ACESSO]);
      expect(rede.some((r) => r.url.endsWith("/getFile"))).toBe(false);
      expect(gastoIA()).toEqual([]);
    }
  });

  it("a trava também vale direto nas funções dos canais, nos dois", async () => {
    const s = await setup();
    for (const [provider, address] of [["telegram", String(TG)], ["whatsapp", WA]] as const) {
      const who = { provider, address, businessId: s.atelie, userId: s.ana };
      await expect(s.t.mutation(internal.messaging.chargeAudio, who)).rejects.toThrow(SEM_ACESSO);
    }
  });

  it("a análise diária só roda para quem tem plano", async () => {
    const s = await setup();
    const agendadas = async () => {
      await s.t.mutation(internal.scheduled.radarAll, {});
      return s.t.run(async (ctx) => (await ctx.db.system.query("_scheduled_functions").collect()).length);
    };
    expect(await agendadas()).toBe(0);
    await liberar(s);
    expect(await agendadas()).toBe(1);
  });

  it("post agendado não sai com o plano vencido, fica guardado e sai se o plano voltar", async () => {
    const s = await setup();
    const postId = await novoPost(s);
    expect(await s.t.mutation(internal.posts.claimPublish, { postId })).toBe(false);
    const parado = await s.t.run((ctx) => ctx.db.get(postId));
    expect(parado?.status).toBe("agendado");
    expect(parado?.publishBlock?.reason).toContain("plano");
    await liberar(s);
    expect(await s.t.mutation(internal.posts.claimPublish, { postId })).toBe(true);
    expect((await s.t.run((ctx) => ctx.db.get(postId)))?.status).toBe("publicando");
  });
});

describe("códigos", () => {
  it("cria aleatório, guarda só o hash e aceita minúsculas, espaços e sem hífen", async () => {
    const s = await setup();
    const { codigo } = await criar(s);
    expect(codigo).toMatch(/^RAVI(-[A-HJ-NP-Z2-9]{4}){3}$/);
    expect(JSON.stringify(await s.t.run((ctx) => ctx.db.query("accessCodes").collect()))).not.toContain(codigo);
    const r = await s.como(s.ana).mutation(api.acesso.resgatar, { businessId: s.atelie, codigo: ` ${codigo.toLowerCase().replaceAll("-", " ")} ` });
    expect(r).toMatchObject({ ok: true, plano: "premium" });
    expect(Math.round(((r.ok ? r.ate : 0) - AGORA) / 60000)).toBe(30 * 24 * 60);
    const [grant] = await s.t.run((ctx) => ctx.db.query("accessGrants").collect());
    expect(grant).toMatchObject({ businessId: s.atelie, userId: s.ana, via: "codigo", dias: 30 });
  });

  it("um uso por pessoa e por negócio: não repete nem libera o outro negócio do dono", async () => {
    const s = await setup();
    const { codigo } = await criar(s, { maxUsos: 10 });
    const ana = s.como(s.ana);
    expect((await ana.mutation(api.acesso.resgatar, { businessId: s.atelie, codigo })).ok).toBe(true);
    for (const businessId of [s.atelie, s.outro]) expect((await ana.mutation(api.acesso.resgatar, { businessId, codigo })).ok).toBe(false);
    await expect(ana.query(api.posts.list, { businessId: s.outro })).rejects.toThrow(SEM_ACESSO);
  });

  it("só o dono resgata, e ninguém resgata para negócio alheio", async () => {
    const s = await setup();
    const { codigo } = await criar(s);
    await expect(s.como(s.bia).mutation(api.acesso.resgatar, { businessId: s.atelie, codigo })).rejects.toThrow("dono");
    await expect(s.como(s.bia).mutation(api.acesso.resgatar, { businessId: s.outro, codigo })).rejects.toThrow("Sem acesso");
  });

  it("uso simultâneo não passa do máximo", async () => {
    const s = await setup();
    const { codigo } = await criar(s, { maxUsos: 2 });
    const donos = await Promise.all(
      [1, 2, 3, 4, 5].map(async (i) => {
        const u = await s.pessoa(`p${i}@exemplo.com`);
        const b = await s.negocio(`Loja ${i}`, `loja-${i}`);
        await s.entra(u, b, "dono");
        return { u, b };
      }),
    );
    const rs = await Promise.all(donos.map(({ u, b }) => s.como(u).mutation(api.acesso.resgatar, { businessId: b, codigo })));
    expect(rs.filter((r) => r.ok)).toHaveLength(2);
    expect((await s.t.run((ctx) => ctx.db.query("accessCodes").first()))?.usos).toBe(2);
  });

  it("inexistente, desativado, vencido e esgotado respondem igual; a 6ª tentativa espera 15 minutos", async () => {
    const s = await setup();
    const ana = s.como(s.ana);
    const tentar = (codigo: string) => ana.mutation(api.acesso.resgatar, { businessId: s.atelie, codigo });
    const inativo = await criar(s);
    await s.t.mutation(internal.acesso.desativarCodigo, { codigo: inativo.codigo });
    const esgotado = await criar(s);
    await s.t.run((ctx) => ctx.db.patch(esgotado.id, { usos: 1 }));
    const vencido = await criar(s);
    await s.t.run((ctx) => ctx.db.patch(vencido.id, { validoAte: AGORA }));
    const respostas = [];
    for (const c of ["RAVI-AAAA-AAAA-AAAA", inativo.codigo, esgotado.codigo, vencido.codigo, "x"]) respostas.push(await tentar(c));
    expect(new Set(respostas.map((r) => JSON.stringify(r))).size).toBe(1);
    const bom = await criar(s);
    expect(await tentar(bom.codigo)).toMatchObject({ ok: false, motivo: expect.stringContaining("15 minutos") });
    vi.setSystemTime(AGORA + 16 * 60000);
    expect((await tentar(bom.codigo)).ok).toBe(true);
  });

  it("somar dias não perde nem promove o tempo que já existia", () => {
    const basico = somarDias(undefined, "basico", 60, AGORA);
    const com = somarDias(basico, "premium", 30, AGORA + 10 * DIA_MS);
    expect(com).toEqual([
      { plano: "premium", ate: AGORA + 40 * DIA_MS },
      { plano: "basico", ate: AGORA + 90 * DIA_MS },
    ]);
    expect(resumoAcesso({ acesso: com })).toMatchObject({ plano: "premium", depois: { plano: "basico", em: AGORA + 40 * DIA_MS }, ate: AGORA + 90 * DIA_MS });
    expect(somarDias(basico, "basico", 10, AGORA + 100 * DIA_MS)).toEqual([{ plano: "basico", ate: AGORA + 110 * DIA_MS }]);
    expect(recursoDoPlano(null, "personagem")).toEqual({ liberado: true, limite: null });
  });

  it("liberar com substituir e 0 dias encerra o acesso", async () => {
    const s = await setup();
    await liberar(s);
    await s.t.mutation(internal.acesso.liberar, { negocio: "atelie-da-ana", plano: "basico", dias: 0, substituir: true });
    await expect(s.como(s.ana).query(api.posts.list, { businessId: s.atelie })).rejects.toThrow(SEM_ACESSO);
  });
});

describe("cortesia", () => {
  it("simula por padrão; aplicada, alcança só negócio real sem acesso, uma vez", async () => {
    const s = await setup();
    await s.negocio("Bora Comer", "bora-comer", { isDemo: true });
    await liberar(s, "doces-da-ana");
    const grants = () => s.t.run(async (ctx) => (await ctx.db.query("accessGrants").collect()).filter((g) => g.via === "cortesia"));
    expect(await s.t.mutation(internal.acesso.cortesia, { dias: 30 })).toMatchObject({ simulacao: true, total: 1, recebem: [{ slug: "atelie-da-ana" }] });
    expect(await grants()).toEqual([]);
    expect(await s.t.mutation(internal.acesso.cortesia, { dias: 30, aplicar: true })).toMatchObject({ simulacao: false, total: 1 });
    expect(await s.como(s.ana).query(api.posts.list, { businessId: s.atelie })).toEqual([]);
    vi.setSystemTime(AGORA + 60 * DIA_MS);
    expect(await s.t.mutation(internal.acesso.cortesia, { aplicar: true })).toMatchObject({ recebem: [{ slug: "doces-da-ana" }] });
    expect(await grants()).toHaveLength(2);
  });
});

describe("limites de cada plano", () => {
  const naFila = async (s: S, extra: Record<string, unknown> = {}) => {
    const id = await novoPost(s);
    await s.t.run((ctx) => ctx.db.patch(id, { status: "aprovacao", createdAt: Date.now(), ...extra }));
    return id;
  };
  const aprovar = (s: S, postId: Id<"posts">) => s.como(s.ana).mutation(api.posts.approve, { postId });
  const premium = (s: S) => s.t.mutation(internal.acesso.liberar, { negocio: "atelie-da-ana", plano: "premium", dias: 90 });

  it("Básico: cinco aprovados por mês; o sexto explica, o mês novo libera e o Premium também", async () => {
    const s = await setup();
    await liberar(s, "atelie-da-ana", 60);
    for (let i = 0; i < 5; i++) await aprovar(s, await naFila(s));
    const sexto = await naFila(s);
    await expect(aprovar(s, sexto)).rejects.toThrow(/5 posts por mês.*Dia 1º.*Premium são 24/);
    expect((await s.t.run((ctx) => ctx.db.get(sexto)))?.status).toBe("aprovacao");
    expect(await s.como(s.ana).query(api.acesso.usoDoMes, { businessId: s.atelie })).toEqual({ posts: 5, limite: 5, stories: 0, limiteStories: 10 });
    expect((await s.t.query(internal.acesso.paraCriar, { businessId: s.atelie, reel: false })).semVaga).toMatch(/5 posts/);
    vi.setSystemTime(Date.parse("2027-01-01T00:10:00-03:00"));
    await aprovar(s, sexto);
    vi.setSystemTime(AGORA);
    await premium(s);
    await aprovar(s, await naFila(s));
  });

  it("Premium: doze vídeos por mês; foto continua", async () => {
    const s = await setup();
    await premium(s);
    for (let i = 0; i < 12; i++) await naFila(s, { format: "reel", status: "publicado", approvedAt: AGORA });
    await expect(aprovar(s, await naFila(s, { format: "reel" }))).rejects.toThrow(/12 vídeos/);
    expect(await s.t.query(internal.acesso.paraCriar, { businessId: s.atelie, reel: false })).toEqual({ semVaga: null, semReel: true, semPersonagem: expect.stringMatching(/Por enquanto não tenho personagem/) });
    await aprovar(s, await naFila(s));
  });

  it("com a flag ligada, personagem e voz só no Premium", async () => {
    const s = await setup();
    await s.t.run((ctx) => ctx.db.patch(s.atelie, { features: { personagem: true } }));
    await liberar(s);
    const subir = () => s.como(s.ana).mutation(api.characters.generateUploadUrl, { businessId: s.atelie, purpose: "miniatura" });
    await expect(subir()).rejects.toThrow(/faz parte do plano Premium/);
    expect((await s.t.query(internal.acesso.paraCriar, { businessId: s.atelie, reel: true })).semPersonagem).toMatch(/plano Premium/);
    await premium(s);
    expect((await s.t.query(internal.acesso.paraCriar, { businessId: s.atelie, reel: true })).semPersonagem).toBeNull();
    expect(await subir()).toBeTruthy();
  });

  it("mensagens: para no limite do mês, soma os dias e não gasta IA depois", async () => {
    const s = await setup();
    await liberar(s);
    await s.t.run(async (ctx) => {
      await ctx.db.insert("usage", { businessId: s.atelie, day: "2026-11-30", units: 1, mensagens: 500 });
      await ctx.db.insert("usage", { businessId: s.atelie, day: "2026-12-10", units: 1, mensagens: 199 });
    });
    const falar = () => s.como(s.ana).mutation(api.copilot.send, { businessId: s.atelie, text: "oi", newThread: true });
    await falar();
    await expect(falar()).rejects.toThrow(/200 mensagens por mês/);
  });

  it("sem plano em vigor (trava desligada ou demo), nada muda", async () => {
    const s = await setup();
    delete process.env.ACESSO_EXIGE_PLANO;
    for (let i = 0; i < 7; i++) await aprovar(s, await naFila(s));
    expect(await s.como(s.ana).query(api.acesso.usoDoMes, { businessId: s.atelie })).toBeNull();
  });
});
