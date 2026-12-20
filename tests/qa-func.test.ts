// @vitest-environment edge-runtime
/// <reference types="vite/client" />
// QA funcional de 29/11 (convex-test, sem Gemini e sem WhatsApp de verdade): contra-ataque e
// conteúdo-resposta pelo copiloto, página pública, personagens, avisos sem token e série de nutrição.
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import schema from "../convex/schema";

const modules = import.meta.glob("../convex/**/*.ts");

type T = ReturnType<typeof convexTest>;
const drain = (t: T) => t.finishAllScheduledFunctions(() => vi.runAllTimers());

async function seedBusiness(t: T, over: { isDemo?: boolean; slug?: string } = {}) {
  return t.run(async (ctx) => {
    const now = Date.now();
    const owner = await ctx.db.insert("users", { email: "dono@exemplo.com" });
    const businessId = await ctx.db.insert("businesses", {
      slug: over.slug ?? "real",
      name: "Burger Real",
      isDemo: over.isDemo ?? false,
      niche: "hamburgueria",
      city: "Curitiba, PR",
      neighborhood: "Centro",
      latitude: -25.4,
      longitude: -49.2,
      audience: "",
      tone: "",
      menuHighlights: ["Smash duplo"],
      ctas: { whatsapp: "+55 41 99999-0000" },
      goal: "",
    });
    await ctx.db.insert("memberships", { userId: owner, businessId, role: "dono", createdAt: now });
    for (let i = 0; i < 3; i++)
      await ctx.db.insert("media", {
        businessId,
        filename: `burger-${i}.jpg`,
        contentType: "image/jpeg",
        kind: "image",
        status: "pronto",
        description: "Smash duplo na chapa",
        createdAt: now,
      });
    const threadId = await ctx.db.insert("chatThreads", { businessId, userId: owner, title: "pedido", createdAt: now, updatedAt: now });
    return { owner, businessId, threadId };
  });
}

/** Cartão pendente do copiloto (como o respond grava), para confirmar pela web. */
async function pendingCard(t: T, threadId: Id<"chatThreads">, tool: string, args: Record<string, unknown>) {
  return t.run(async (ctx) => {
    const a = JSON.stringify(args);
    return ctx.db.insert("chatMessages", {
      threadId,
      role: "assistant",
      content: "Confirme no cartão abaixo.",
      status: "ok",
      toolCalls: [{ name: tool, args: a, status: "aguardando_confirmacao" }],
      pendingAction: { tool, args: a, label: tool },
      createdAt: Date.now(),
    });
  });
}

const unitsUsed = async (t: T, businessId: Id<"businesses">) =>
  (await t.run((ctx) => ctx.db.query("usage").collect())).filter((u) => u.businessId === businessId).reduce((s, u) => s + u.units, 0);

const lastAssistant = async (t: T, threadId: Id<"chatThreads">) =>
  (await t.run((ctx) => ctx.db.query("chatMessages").collect())).filter((m) => m.threadId === threadId && m.role === "assistant").at(-1)
    ?.content;

const ENV = { ...process.env };
beforeEach(() => {
  vi.useFakeTimers();
  delete process.env.GEMINI_API_KEY;
  delete process.env.WHATSAPP_TOKEN;
  delete process.env.WHATSAPP_PHONE_NUMBER_ID;
  delete process.env.RESEND_API_KEY;
  process.env.DAILY_BUDGET_UNITS = "300";
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  process.env = { ...ENV };
});

describe("copiloto · contra-ataque e conteúdo-resposta", () => {
  it("contra-ataque confirmado cobra o orçamento uma vez só e gera o post ligado ao concorrente", async () => {
    const t = convexTest(schema, modules);
    const ids = await seedBusiness(t);
    const competitorId = await t.run((ctx) =>
      ctx.db.insert("competitors", {
        businessId: ids.businessId,
        name: "Smash do Largo",
        neighborhood: "Largo",
        rating: 4.5,
        reviewCount: 100,
        postsPerWeek: 4,
        topFormats: ["Reels de bastidor da chapa"],
        strengths: ["bastidor"],
        notes: "",
        origin: "seed",
        sources: [],
        updatedAt: Date.now(),
      }),
    );
    const messageId = await pendingCard(t, ids.threadId, "gerar_contra_ataque", { concorrente_id: competitorId });
    const as = t.withIdentity({ subject: `${ids.owner}|sessao` });
    await as.mutation(api.copilot.confirmAction, { messageId, accept: true });
    await drain(t);

    const posts = await t.run((ctx) => ctx.db.query("posts").collect());
    expect(posts).toHaveLength(1);
    expect(posts[0].sourceRef).toEqual({ kind: "contra_ataque", competitorId });
    // Antes: 2 na confirmação + 2 de novo no Theo.
    expect(await unitsUsed(t, ids.businessId)).toBe(2);
    expect(await lastAssistant(t, ids.threadId)).toMatch(/^A Nina terminou/);
  });

  it("pergunta fora das medidas da Vera: responde a medida, avisa qual foi e cobra uma vez", async () => {
    const t = convexTest(schema, modules);
    const ids = await seedBusiness(t);
    const measured = "Onde comer hambúrguer artesanal no Centro de Curitiba?";
    await t.run((ctx) =>
      ctx.db.insert("visibilityRuns", {
        businessId: ids.businessId,
        engine: "gemini",
        status: "pronto",
        samplesPerPrompt: 1,
        prompts: [
          {
            prompt: measured,
            intent: "descoberta",
            samples: [{ mentioned: false, position: 0, restaurants: [{ name: "Outro", reason: "" }], domains: [], excerpt: "" }],
          },
        ],
        createdAt: Date.now(),
      }),
    );
    const messageId = await pendingCard(t, ids.threadId, "responder_pergunta_ia", { pergunta: "vocês abrem no domingo?" });
    const as = t.withIdentity({ subject: `${ids.owner}|sessao` });
    await as.mutation(api.copilot.confirmAction, { messageId, accept: true });
    await drain(t);

    const faq = await t.run((ctx) => ctx.db.query("faqEntries").collect());
    const posts = await t.run((ctx) => ctx.db.query("posts").collect());
    expect(faq).toHaveLength(1);
    // Texto livre do dono não vira FAQ público: entra a pergunta medida, em rascunho, ligada ao post.
    expect(faq[0]).toMatchObject({ question: measured, status: "rascunho", postId: posts[0]._id });
    expect(faq[0].answer).toContain("Burger Real");
    expect(posts[0].sourceRef).toEqual({ kind: "vera", question: measured });
    expect(await lastAssistant(t, ids.threadId)).toContain(`respondi “${measured}”`);
    expect(await unitsUsed(t, ids.businessId)).toBe(2);
  });
});

describe("página pública", () => {
  async function withPage(t: T, active: boolean) {
    const ids = await seedBusiness(t);
    await t.run(async (ctx) => {
      await ctx.db.patch(ids.businessId, { publicSlug: "burger-real", publicPageActive: active });
      const now = Date.now();
      await ctx.db.insert("knowledge", { businessId: ids.businessId, kind: "nao_fazer", text: "nunca falar do sócio", createdAt: now });
      await ctx.db.insert("faqEntries", {
        businessId: ids.businessId,
        question: "Tem rascunho?",
        answer: "não publicar",
        source: "vera",
        status: "rascunho",
        updatedAt: now,
      });
    });
    return ids;
  }

  it("desativada, inexistente e slug inválido dão null", async () => {
    const t = convexTest(schema, modules);
    await withPage(t, false);
    expect(await t.query(api.businesses.publicPage, { slug: "burger-real" })).toBeNull();
    expect(await t.query(api.businesses.publicPage, { slug: "nao-existe" })).toBeNull();
    expect(await t.query(api.businesses.publicPage, { slug: "../Burger Real" })).toBeNull();
  });

  it("ativa: só os campos públicos (sem telefone cru, 'não fazer' nem FAQ em rascunho)", async () => {
    const t = convexTest(schema, modules);
    await withPage(t, true);
    const page = await t.query(api.businesses.publicPage, { slug: "burger-real" });
    expect(page).not.toBeNull();
    expect(Object.keys(page!).sort()).toEqual(
      [
        "about",
        "city",
        "faq",
        "food",
        "highlights",
        "hours",
        "ifoodUrl",
        "instagramUrl",
        "isDemo",
        "latitude",
        "longitude",
        "name",
        "neighborhood",
        "niche",
        "offers",
        "rating",
        "reviews",
        "slug",
        "updatedAt",
        "whatsappPath",
      ].sort(),
    );
    const text = JSON.stringify(page);
    expect(text).not.toContain("99999");
    expect(text).not.toContain("sócio");
    expect(text).not.toContain("não publicar");
    // Sem placeId (ficha pública no Google), a coordenada não sai.
    expect(page!.latitude).toBeNull();
  });
});

describe("personagens", () => {
  const config = (over: Record<string, unknown> = {}) => ({ name: "Seu Burger", ...over });

  it("o primeiro nasce ativo; tirar o ativo promove o próximo; outro negócio não mexe", async () => {
    const t = convexTest(schema, modules);
    const ids = await seedBusiness(t);
    const as = t.withIdentity({ subject: `${ids.owner}|sessao` });
    await t.run((ctx) => ctx.db.patch(ids.businessId, { features: { personagem: true } }));
    const a = await as.mutation(api.characters.save, { businessId: ids.businessId, config: config() });
    const b = await as.mutation(api.characters.save, { businessId: ids.businessId, config: config({ name: "Dona Chapa" }) });
    expect((await t.query(internal.characters.activeFor, { businessId: ids.businessId }))?._id).toBe(a);

    await as.mutation(api.characters.setActive, { characterId: b });
    const rows = await t.run((ctx) => ctx.db.query("characters").collect());
    expect(rows.filter((r) => r.active).map((r) => r._id)).toEqual([b]);

    await as.mutation(api.characters.remove, { characterId: b });
    expect((await t.query(internal.characters.activeFor, { businessId: ids.businessId }))?._id).toBe(a);

    const other = await t.run(async (ctx) => {
      const user = await ctx.db.insert("users", { email: "outro@exemplo.com" });
      const businessId = await ctx.db.insert("businesses", {
        slug: "outro",
        name: "Outro",
        isDemo: false,
        niche: "padaria",
        city: "Curitiba, PR",
        neighborhood: "Batel",
        latitude: 0,
        longitude: 0,
        audience: "",
        tone: "",
        menuHighlights: [],
        ctas: {},
        goal: "",
      });
      await ctx.db.insert("memberships", { userId: user, businessId, role: "dono", createdAt: Date.now() });
      return { user, businessId };
    });
    const intruder = t.withIdentity({ subject: `${other.user}|sessao` });
    await expect(intruder.mutation(api.characters.setActive, { characterId: a })).rejects.toThrow();
    await expect(intruder.mutation(api.characters.remove, { characterId: a })).rejects.toThrow();
    expect(await t.run((ctx) => ctx.db.get(a))).not.toBeNull();
  });

  it("patchConfig sem personagem cria o ativo; mudar a cara derruba a miniatura pronta", async () => {
    const t = convexTest(schema, modules);
    const ids = await seedBusiness(t, { slug: "bora-comer", isDemo: true });
    const created = await t.mutation(internal.characters.patchConfig, { businessId: ids.businessId, patch: { name: "Novo" } });
    expect((await t.query(internal.characters.activeFor, { businessId: ids.businessId }))?._id).toBe(created.characterId);
    await t.run((ctx) => ctx.db.delete(created.characterId));

    // Seed da demo com a miniatura pronta; backfill não mexe de novo (idempotente).
    await t.mutation(internal.characters.seedDemo, { businessId: ids.businessId });
    expect((await t.mutation(internal.characters.backfillDemoThumb, { businessId: ids.businessId })).updated).toBe(0);
    const seeded = await t.query(internal.characters.activeFor, { businessId: ids.businessId });
    expect(seeded?.thumbnailUrl).toMatch(/^\/characters\/thumbs\//);

    // Sem a miniatura (seed antigo): o backfill põe uma vez e depois não mexe mais.
    await t.run(async (ctx) => {
      const doc = (await ctx.db.get(seeded!._id))!;
      const { thumbnailUrl: _drop, ...rest } = doc.config as Record<string, unknown>;
      void _drop;
      await ctx.db.patch(doc._id, { config: rest });
    });
    expect((await t.mutation(internal.characters.backfillDemoThumb, { businessId: ids.businessId })).updated).toBe(1);
    expect((await t.mutation(internal.characters.backfillDemoThumb, { businessId: ids.businessId })).updated).toBe(0);

    // Só o nome: a miniatura continua. Outra cor (ex.: "deixa o avental verde"): a foto pronta deixa de valer.
    const same = await t.mutation(internal.characters.patchConfig, { businessId: ids.businessId, patch: { name: "Seu Bora 2" } });
    expect(same.config.thumbnailUrl).toBeDefined();
    const before = (await t.query(internal.characters.activeFor, { businessId: ids.businessId }))!.config;
    const [key, value] = Object.entries(before.colors)[0];
    const changed = await t.mutation(internal.characters.patchConfig, {
      businessId: ids.businessId,
      patch: { colors: { [key]: value.toLowerCase() === "#2e7d32" ? "#1565c0" : "#2e7d32" } },
    });
    expect(changed.config.thumbnailUrl).toBeUndefined();
  });
});

describe("avisos sem token do WhatsApp", () => {
  async function ownerWithPhone(t: T, email: string | null) {
    const ids = await seedBusiness(t);
    await t.run(async (ctx) => {
      const m = (await ctx.db.query("memberships").collect())[0];
      await ctx.db.patch(m._id, { phone: "5541999990000" });
      if (email === null) await ctx.db.patch(ids.owner, { email: undefined });
    });
    return ids;
  }
  const at19 = () => {
    // Data fixa: com "hoje" do relógio real o teste dependia da hora em que rodava.
    vi.setSystemTime(new Date("2026-11-28T22:05:00Z")); // 19h05 em Brasília
  };

  it("resumo: fica registrado na conversa e o tick do mesmo dia não manda de novo", async () => {
    at19();
    const t = convexTest(schema, modules);
    const ids = await ownerWithPhone(t, null);
    await t.mutation(internal.scheduled.noticesTick, {});
    await drain(t);
    await t.mutation(internal.scheduled.noticesTick, {});
    await drain(t);
    const msgs = (await t.run((ctx) => ctx.db.query("chatMessages").collect())).filter((m) => m.content.startsWith("*Resumo do dia"));
    expect(msgs).toHaveLength(1);
    expect(msgs[0].channel).toBe("web");
    const prefs = await t.run((ctx) => ctx.db.query("ownerPrefs").collect());
    expect(prefs.find((p) => p.userId === ids.owner)?.lastDigestDay).toBeDefined();
  });

  it("resumo com e-mail: sai por e-mail (registrado em reports) sem quebrar", async () => {
    const t = convexTest(schema, modules);
    const ids = await ownerWithPhone(t, "dono@exemplo.com");
    await t.action(internal.whatsapp.sendDigest, { businessId: ids.businessId, userId: ids.owner });
    const reports = await t.run((ctx) => ctx.db.query("reports").collect());
    expect(reports).toHaveLength(1);
    expect(reports[0].subject).toMatch(/Resumo do dia · Burger Real/);
  });
});

describe("autonomia e rodízio na aprovação", () => {
  it("setAutonomy por tipo: autonomyFor muda só o tipo pedido e espelha autoPublish", async () => {
    const t = convexTest(schema, modules);
    const ids = await seedBusiness(t);
    const as = t.withIdentity({ subject: `${ids.owner}|sessao` });
    const mode = (format: string) => t.query(internal.copilot.autonomyFor, { businessId: ids.businessId, format });
    expect(await mode("reel")).toBe("so_com_ok");

    await as.mutation(api.copilot.setAutonomy, { businessId: ids.businessId, tipo: "reel", modo: "automatico" });
    expect(await mode("reel")).toBe("automatico");
    expect(await mode("carrossel")).toBe("so_com_ok");
    expect(await mode("foto")).toBe("so_com_ok");
    expect((await t.run((ctx) => ctx.db.get(ids.businessId)))?.autoPublish).toBe(true);

    await as.mutation(api.copilot.setAutonomy, { businessId: ids.businessId, tipo: "todos", modo: "so_com_ok" });
    expect(await mode("reel")).toBe("so_com_ok");
    expect((await t.run((ctx) => ctx.db.get(ids.businessId)))?.autoPublish).toBe(false);
  });

  it("aprovar soma 1 uso por mídia (uma vez por post, mesmo repetida) e o 2º clique não soma de novo", async () => {
    const t = convexTest(schema, modules);
    const ids = await seedBusiness(t);
    const [m0, m1] = await t.run((ctx) => ctx.db.query("media").collect());
    const postId = await t.run((ctx) =>
      ctx.db.insert("posts", {
        businessId: ids.businessId,
        origin: "manual",
        title: "Post",
        format: "carrossel",
        hook: "Gancho",
        takes: [m0._id, m0._id, m1._id].map((mediaId) => ({ mediaId, start: 0, end: 2, overlay: "" })),
        caption: "Legenda",
        hashtags: [],
        cta: { channel: "whatsapp", text: "Peça" },
        audio: { kind: "original", name: "-" },
        scheduledFor: Date.now() + 86400000,
        rationale: "",
        status: "aprovacao",
        render: { status: "preview" },
        createdAt: Date.now(),
      }),
    );
    const as = t.withIdentity({ subject: `${ids.owner}|sessao` });
    await as.mutation(api.posts.approve, { postId });
    await as.mutation(api.posts.approve, { postId });
    const media = await t.run((ctx) => ctx.db.query("media").collect());
    expect(media.find((m) => m._id === m0._id)?.usageCount).toBe(1);
    expect(media.find((m) => m._id === m1._id)?.usageCount).toBe(1);
    expect(media.filter((m) => m._id !== m0._id && m._id !== m1._id).every((m) => !m.usageCount)).toBe(true);
  });
});

describe("Maya · série de nutrição", () => {
  it("rodar duas vezes troca a série: continua com 4 etapas abertas, na ordem do funil", async () => {
    const t = convexTest(schema, modules);
    const ids = await seedBusiness(t);
    await t.action(internal.maya.nurture, { businessId: ids.businessId });
    await t.action(internal.maya.nurture, { businessId: ids.businessId });
    const open = (await t.run((ctx) => ctx.db.query("actions").collect())).filter((a) => a.status === "aberta");
    expect(open).toHaveLength(4);
    expect(open.map((a) => a.etapa)).toEqual(["descoberta", "educacao", "prova_social", "oferta"]);
    const runs = (await t.run((ctx) => ctx.db.query("agentRuns").collect())).filter((r) => r.agent === "maya");
    expect(runs.every((r) => r.status === "ok")).toBe(true);
  });
});
