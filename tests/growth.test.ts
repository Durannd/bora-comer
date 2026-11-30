// @vitest-environment edge-runtime
// Link rastreado, alertas e aprovação em lote com convex-test: isolamento entre negócios e contagem honesta.
/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { api, internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import schema from "../convex/schema";

const modules = import.meta.glob("../convex/**/*.ts");

const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.1 Mobile/15E148 Safari/604.1";

async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const now = Date.now();
    const userA = await ctx.db.insert("users", { email: "a@exemplo.com" });
    const userB = await ctx.db.insert("users", { email: "b@exemplo.com" });
    const staffB = await ctx.db.insert("users", { email: "equipe@exemplo.com" });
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
      goal: "",
    };
    const bizA = await ctx.db.insert("businesses", {
      ...base,
      slug: "a",
      name: "Negócio A",
      isDemo: false,
      ctas: { whatsapp: "+55 41 98765-4321" },
    });
    const bizB = await ctx.db.insert("businesses", {
      ...base,
      slug: "b",
      name: "Negócio B",
      isDemo: false,
      ctas: { whatsapp: "+55 41 93322-1100" },
    });
    const demo = await ctx.db.insert("businesses", {
      ...base,
      slug: "bora-comer",
      name: "Bora Comer",
      isDemo: true,
      ctas: { whatsapp: "+55 41 99999-0000" },
    });
    await ctx.db.insert("memberships", { userId: userA, businessId: bizA, role: "dono", createdAt: now });
    await ctx.db.insert("memberships", { userId: userB, businessId: bizB, role: "dono", createdAt: now });
    await ctx.db.insert("memberships", { userId: staffB, businessId: bizB, role: "equipe", createdAt: now });
    await ctx.db.insert("memberships", { userId: guest, businessId: demo, role: "convidado", createdAt: now });
    const post = (businessId: Id<"businesses">) =>
      ctx.db.insert("posts", {
        businessId,
        origin: "manual",
        title: "Smash duplo",
        format: "foto",
        hook: "",
        takes: [],
        caption: "",
        hashtags: [],
        cta: { channel: "whatsapp", text: "" },
        audio: { kind: "original", name: "" },
        scheduledFor: now,
        rationale: "",
        status: "agendado",
        render: { status: "preview" },
        createdAt: now,
      });
    const postB = await post(bizB);
    const postDemo = await post(demo);
    return { userA, userB, staffB, guest, bizA, bizB, demo, postB, postDemo };
  });
  const as = (userId: Id<"users">) => t.withIdentity({ subject: `${userId}|sessao-${userId}` });
  return { t, ids, as };
}

const NO_ACCESS = /Sem acesso a este negócio/;
const NOT_FOUND = /Item não encontrado/;

const ENV = { ...process.env };
beforeEach(() => {
  process.env.DAILY_BUDGET_UNITS = "300";
  process.env.DEMO_DAILY_BUDGET_UNITS = "150";
});
afterEach(() => {
  process.env = { ...ENV };
});

const click = (code: string, over: Partial<{ visitor: string; ua: string; method: string; purpose: string }> = {}) => ({
  code,
  visitor: over.visitor ?? "v1",
  device: "mobile" as const,
  ua: over.ua ?? IPHONE,
  method: over.method ?? "GET",
  purpose: over.purpose,
});

describe("links rastreados", () => {
  it("outro negócio não lista nem cria link com id cruzado", async () => {
    const { ids, as } = await setup();
    await expect(as(ids.userA).query(api.links.list, { businessId: ids.bizB })).rejects.toThrow(NO_ACCESS);
    await expect(as(ids.userA).mutation(api.links.ensureForPost, { businessId: ids.bizA, postId: ids.postB })).rejects.toThrow(NOT_FOUND);
    await expect(as(ids.userA).query(api.links.stats, { businessId: ids.bizB })).rejects.toThrow(NO_ACCESS);
  });

  it("equipe não desativa link (só dono) e não cria link da bio", async () => {
    const { ids, as } = await setup();
    const link = await as(ids.userB).mutation(api.links.ensureForPost, { businessId: ids.bizB, postId: ids.postB });
    await expect(as(ids.staffB).mutation(api.links.setActive, { businessId: ids.bizB, linkId: link._id, active: false })).rejects.toThrow(
      /Só o dono/,
    );
    await expect(as(ids.staffB).mutation(api.links.ensureBio, { businessId: ids.bizB })).rejects.toThrow(/Só o dono/);
    // Dono de outro negócio não desativa link do B passando o próprio businessId.
    await expect(as(ids.userA).mutation(api.links.setActive, { businessId: ids.bizA, linkId: link._id, active: false })).rejects.toThrow(
      NOT_FOUND,
    );
  });

  it("conta só clique real: duplicado, bot, HEAD e prefetch ficam de fora", async () => {
    const { t, ids, as } = await setup();
    const link = await as(ids.userB).mutation(api.links.ensureForPost, { businessId: ids.bizB, postId: ids.postB });
    const again = await as(ids.userB).mutation(api.links.ensureForPost, { businessId: ids.bizB, postId: ids.postB });
    expect(again.code).toBe(link.code); // idempotente
    const first = await t.mutation(internal.links.recordClick, click(link.code));
    expect(first.kind).toBe("redirect");
    if (first.kind === "redirect") {
      expect(first.url).toMatch(/^https:\/\/wa\.me\/5541933221100\?text=/);
      expect(decodeURIComponent(first.url)).toContain(`cód. ${link.code}`);
    }
    expect(Object.keys(first).sort()).toEqual(["kind", "url"]); // nunca devolve ids nem contagem
    await t.mutation(internal.links.recordClick, click(link.code)); // duplicado
    await t.mutation(internal.links.recordClick, click(link.code, { visitor: "v2", ua: "WhatsApp/2.23.20.0 A" }));
    await t.mutation(internal.links.recordClick, click(link.code, { visitor: "v3", method: "HEAD" }));
    await t.mutation(internal.links.recordClick, click(link.code, { visitor: "v4", purpose: "prefetch" }));
    await t.mutation(internal.links.recordClick, click(link.code, { visitor: "v5" })); // outra pessoa conta
    const stats = await as(ids.userB).query(api.links.stats, { businessId: ids.bizB });
    expect(stats.total).toBe(2);
    expect(stats.ignored).toBe(4);
    const posts = await as(ids.userB).query(api.posts.list, { businessId: ids.bizB });
    expect(posts.find((p) => p._id === ids.postB)?.realWhatsappClicks).toBe(2);
    const rows = await t.run((ctx) => ctx.db.query("linkClicks").collect());
    expect(JSON.stringify(rows)).not.toMatch(/\d+\.\d+\.\d+\.\d+/); // nenhum IP
  });

  it("código inexistente e desativado dão a mesma resposta", async () => {
    const { t, ids, as } = await setup();
    const link = await as(ids.userB).mutation(api.links.ensureForPost, { businessId: ids.bizB, postId: ids.postB });
    await as(ids.userB).mutation(api.links.setActive, { businessId: ids.bizB, linkId: link._id, active: false });
    expect(await t.mutation(internal.links.recordClick, click(link.code))).toEqual({ kind: "notfound" });
    expect(await t.mutation(internal.links.recordClick, click("zzzzzzz"))).toEqual({ kind: "notfound" });
    expect(await t.mutation(internal.links.recordClick, click("../../x"))).toEqual({ kind: "notfound" });
  });

  it("demo: convidado gera o link da bio, o clique conta e vai para a página de exemplo", async () => {
    const { t, ids, as } = await setup();
    const bio = await as(ids.guest).mutation(api.links.ensureBio, { businessId: ids.demo });
    expect(bio.target).toBe("exemplo");
    expect(await t.mutation(internal.links.recordClick, click(bio.code))).toEqual({ kind: "exemplo" });
    expect((await as(ids.guest).query(api.links.stats, { businessId: ids.demo })).total).toBe(1);
    expect(await t.query(internal.links.preview, { code: bio.code })).toEqual({ businessName: "Bora Comer", message: bio.message });
    // Código de negócio real na página de exemplo: igual a não encontrado.
    const real = await as(ids.userB).mutation(api.links.ensureBio, { businessId: ids.bizB });
    expect(await t.query(internal.links.preview, { code: real.code })).toBeNull();
    // Convidado não desativa.
    await expect(as(ids.guest).mutation(api.links.setActive, { businessId: ids.demo, linkId: bio._id, active: false })).rejects.toThrow();
  });
});

async function addSignal(
  t: Awaited<ReturnType<typeof setup>>["t"],
  businessId: Id<"businesses">,
  over: Record<string, unknown> = {},
): Promise<Id<"signals">> {
  return t.run((ctx) =>
    ctx.db.insert("signals", {
      businessId,
      source: "google",
      kind: "review",
      author: "Cliente",
      rating: 5,
      text: "Muito bom!",
      date: Date.now() - 3600000,
      analyzed: true,
      sentiment: "positivo",
      replyDraft: "Obrigado pela visita!",
      replyStatus: "rascunho",
      collectedVia: "google_places_api",
      ...over,
    } as never),
  );
}

describe("teto de links da demo", () => {
  it("links órfãos (post apagado no reset) não ocupam vaga", async () => {
    const { t, ids, as } = await setup();
    const now = Date.now();
    await t.run(async (ctx) => {
      for (let i = 0; i < 10; i++) {
        const postId = await ctx.db.insert("posts", {
          businessId: ids.demo,
          origin: "manual",
          title: `velho ${i}`,
          format: "foto",
          hook: "",
          takes: [],
          caption: "",
          hashtags: [],
          cta: { channel: "whatsapp", text: "" },
          audio: { kind: "original", name: "" },
          scheduledFor: now,
          rationale: "",
          status: "agendado",
          render: { status: "preview" },
          createdAt: now,
        });
        await ctx.db.insert("trackedLinks", {
          businessId: ids.demo,
          code: `old${String(i).padStart(4, "0")}`,
          origin: "post",
          postId,
          label: "x",
          message: "x",
          target: "exemplo",
          active: true,
          clicks: 0,
          createdAt: now,
        });
        await ctx.db.delete(postId);
      }
    });
    const link = await as(ids.guest).mutation(api.links.ensureForPost, { businessId: ids.demo, postId: ids.postDemo });
    expect(link.target).toBe("exemplo");
  });
});

describe("aprovação em lote", () => {
  it("pula negativa, concorrente, outro negócio e promessa; aprova o resto; desfaz exatamente", async () => {
    const { t, ids, as } = await setup();
    const ok1 = await addSignal(t, ids.bizB);
    const ok2 = await addSignal(t, ids.bizB, { source: "ifood", replyDraft: "Valeu demais!" });
    const neg = await addSignal(t, ids.bizB, { rating: 1, sentiment: "negativo" });
    const promo = await addSignal(t, ids.bizB, { replyDraft: "Volte e ganhe 10% de desconto!" });
    const foreign = await addSignal(t, ids.bizA);
    const res = await as(ids.staffB).mutation(api.signals.approveBatch, { businessId: ids.bizB, ids: [ok1, ok2, neg, promo, foreign] });
    expect(res.approved).toBe(2);
    expect(Object.fromEntries(res.skipped.map((s) => [s.id, s.reason]))).toEqual({
      [neg]: "não é elogio",
      [promo]: expect.stringMatching(/^promessa inventada/),
      [foreign]: "não encontrado",
    });
    const after = await t.run((ctx) => ctx.db.get(ok1));
    expect(after?.replyStatus).toBe("aprovada");
    expect(after?.approvedBy).toBe(ids.staffB);
    expect(typeof after?.approvedAt).toBe("number");
    // O sinal do outro negócio não foi tocado.
    expect((await t.run((ctx) => ctx.db.get(foreign)))?.replyStatus).toBe("rascunho");
    // Dono de outro negócio não desfaz o lote do B.
    await expect(as(ids.userA).mutation(api.signals.undoBatch, { businessId: ids.bizA, batchId: res.batchId! })).rejects.toThrow(NOT_FOUND);
    const undo = await as(ids.userB).mutation(api.signals.undoBatch, { businessId: ids.bizB, batchId: res.batchId! });
    expect(undo.restored).toBe(2);
    const restored = await t.run((ctx) => ctx.db.get(ok2));
    expect(restored?.replyStatus).toBe("rascunho");
    expect(restored?.replyDraft).toBe("Valeu demais!");
    expect(restored?.approvedAt).toBeUndefined();
  });

  it("L15: aprovar uma resposta sozinha também tem Desfazer (lote de 1) e volta ao rascunho editado antes", async () => {
    const { t, ids, as } = await setup();
    const s = await addSignal(t, ids.bizB, { rating: 1, sentiment: "negativo", replyDraft: "Sentimos muito." });
    const { batchId } = await as(ids.userB).mutation(api.signals.approveReply, { signalId: s, text: "Sentimos muito, Ana." });
    expect((await t.run((ctx) => ctx.db.get(s)))?.replyStatus).toBe("aprovada");
    const undo = await as(ids.userB).mutation(api.signals.undoBatch, { businessId: ids.bizB, batchId: batchId! });
    expect(undo.restored).toBe(1);
    const back = await t.run((ctx) => ctx.db.get(s));
    expect(back).toMatchObject({ replyStatus: "rascunho", replyDraft: "Sentimos muito." });
  });

  it("filtro de canal e prazo do desfazer", async () => {
    const { t, ids, as } = await setup();
    const g = await addSignal(t, ids.bizB);
    const i = await addSignal(t, ids.bizB, { source: "ifood" });
    const res = await as(ids.userB).mutation(api.signals.approveBatch, { businessId: ids.bizB, ids: [g, i], source: "google" });
    expect(res.approved).toBe(1);
    await t.run(async (ctx) => {
      const b = await ctx.db.query("approvalBatches").first();
      await ctx.db.patch(b!._id, { at: Date.now() - 11 * 60000 });
    });
    await expect(as(ids.userB).mutation(api.signals.undoBatch, { businessId: ids.bizB, batchId: res.batchId! })).rejects.toThrow(
      /prazo para desfazer/,
    );
  });

  it("SLA usa só aprovações com approvedAt", async () => {
    const { t, ids, as } = await setup();
    const s = await addSignal(t, ids.bizB, { rating: 1, sentiment: "negativo", replyDraft: "Sentimos muito." });
    await as(ids.userB).mutation(api.signals.approveReply, { signalId: s, text: "Sentimos muito." });
    const sla = await as(ids.userB).query(api.signals.sla, { businessId: ids.bizB });
    expect(sla.current.count).toBe(1);
    // Importado agora: entra na fila agora (firstSeenAt = max(data, chegada)), não 1 h atrás.
    expect(sla.current.medianHours).toBeLessThan(0.1);
    await expect(as(ids.userA).query(api.signals.sla, { businessId: ids.bizB })).rejects.toThrow(NO_ACCESS);
  });
});

describe("alertas", () => {
  it("avaliação 1★ nova e elegível alerta; seed e backfill não; aprovar resolve", async () => {
    const { t, ids, as } = await setup();
    const fresh = await addSignal(t, ids.bizB, {
      rating: 1,
      analyzed: false,
      replyDraft: undefined,
      replyStatus: undefined,
      alertEligible: true,
    });
    const backfill = await addSignal(t, ids.bizB, {
      rating: 1,
      analyzed: false,
      replyDraft: undefined,
      replyStatus: undefined,
      alertEligible: false,
    });
    const seed = await addSignal(t, ids.bizB, { rating: 1, analyzed: false, collectedVia: "seed", externalId: "seed-1" });
    const items = [fresh, backfill, seed].map((id) => ({
      id,
      sentiment: "negativo" as const,
      themes: ["entrega"],
      replyDraft: "Sentimos muito.",
    }));
    await t.mutation(internal.signals.saveAnalysis, { items });
    await t.mutation(internal.signals.saveAnalysis, { items }); // idempotente
    const open = await as(ids.userB).query(api.alerts.open, { businessId: ids.bizB });
    expect(open.map((a) => a.signalId)).toEqual([fresh]);
    expect(open[0].hasDraft).toBe(true);
    await expect(as(ids.userA).query(api.alerts.open, { businessId: ids.bizB })).rejects.toThrow(NO_ACCESS);
    await as(ids.userB).mutation(api.signals.approveReply, { signalId: fresh, text: "Sentimos muito." });
    expect(await as(ids.userB).query(api.alerts.open, { businessId: ids.bizB })).toEqual([]);
    const row = await t.run((ctx) => ctx.db.query("alerts").first());
    expect(row?.status).toBe("resolvido");
  });

  it("equipe não abre nem salva a configuração; simular só na demo e com intervalo", async () => {
    const { ids, as } = await setup();
    await expect(as(ids.staffB).query(api.alerts.getSettings, { businessId: ids.bizB })).rejects.toThrow(/Só o dono/);
    const autoSync = { google_places: "6h" as const, instagram: "off" as const, apify: "24h" as const };
    await expect(
      as(ids.staffB).mutation(api.alerts.saveSettings, {
        businessId: ids.bizB,
        emailNegative: true,
        quietStart: 22,
        quietEnd: 7,
        autoSync,
      }),
    ).rejects.toThrow(/Só o dono/);
    await as(ids.userB).mutation(api.alerts.saveSettings, {
      businessId: ids.bizB,
      emailNegative: true,
      quietStart: 22,
      quietEnd: 7,
      autoSync,
    });
    expect((await as(ids.userB).query(api.alerts.getSettings, { businessId: ids.bizB })).email).toBe("b@exemplo.com");
    await expect(as(ids.userB).mutation(api.alerts.simulateNegative, { businessId: ids.bizB })).rejects.toThrow(/restaurante de exemplo/);
    await as(ids.guest).mutation(api.alerts.simulateNegative, { businessId: ids.demo });
    await expect(as(ids.guest).mutation(api.alerts.simulateNegative, { businessId: ids.demo })).rejects.toThrow(/Espere/);
  });
});
