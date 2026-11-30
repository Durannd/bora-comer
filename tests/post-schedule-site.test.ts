// @vitest-environment edge-runtime
/// <reference types="vite/client" />
// L02 · Post agendado no site: "Mudar horário" (approveWith com um instante) e "Desagendar" (unschedule,
// volta para "esperando você"). O disparo antigo nunca publica depois de desagendar.
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import schema from "../convex/schema";

const modules = import.meta.glob("../convex/**/*.ts");

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

async function setup(role: "dono" | "atendimento" = "dono") {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const now = Date.now();
    const owner = await ctx.db.insert("users", { email: "dono@exemplo.com" });
    const businessId = await ctx.db.insert("businesses", {
      slug: "real",
      name: "Burger Real",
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
      isDemo: false,
    });
    await ctx.db.insert("memberships", { userId: owner, businessId, role, createdAt: now });
    const post = (status: "aprovacao" | "agendado" | "publicado") =>
      ctx.db.insert("posts", {
        businessId,
        origin: "manual",
        title: `post ${status}`,
        format: "foto",
        hook: "",
        takes: [],
        caption: "",
        hashtags: [],
        cta: { channel: "whatsapp", text: "" },
        audio: { kind: "original", name: "" },
        scheduledFor: now + 86400000,
        rationale: "",
        status,
        render: { status: "preview" },
        createdAt: now,
        ...(status === "agendado" ? { ownerChoice: { at: now + 86400000, channel: "web" as const } } : {}),
      });
    return { owner, scheduled: await post("agendado"), published: await post("publicado") };
  });
  return { t, ids, as: t.withIdentity({ subject: `${ids.owner}|sessao` }) };
}

describe("post agendado no site", () => {
  it("desagendar volta para esperando você, mantém o horário como sugestão e o disparo antigo não publica", async () => {
    const { t, ids, as } = await setup();
    const before = await t.run((ctx) => ctx.db.get(ids.scheduled));
    await as.mutation(api.posts.unschedule, { postId: ids.scheduled });
    const after = await t.run((ctx) => ctx.db.get(ids.scheduled));
    expect(after).toMatchObject({ status: "aprovacao", scheduledFor: before!.scheduledFor });
    expect(after!.ownerChoice).toBeUndefined();
    // O disparo pendurado (mesmo manual) vê o status mudado e não publica.
    await t.action(internal.posts.publish, { postId: ids.scheduled, manual: true });
    expect((await t.run((ctx) => ctx.db.get(ids.scheduled)))!.status).toBe("aprovacao");
  });

  it("mudar horário de um agendado reagenda no novo instante", async () => {
    const { t, ids, as } = await setup();
    const at = Date.now() + 3 * 86400000;
    const text = await as.mutation(api.posts.approveWith, { postId: ids.scheduled, quando: at });
    expect(text).toMatch(/^reagendado para /);
    expect(await t.run((ctx) => ctx.db.get(ids.scheduled))).toMatchObject({ status: "agendado", scheduledFor: at });
  });

  it("não desagenda o que já saiu nem deixa papel sem conteudo_publicar desagendar", async () => {
    const { ids, as } = await setup();
    await expect(as.mutation(api.posts.unschedule, { postId: ids.published })).rejects.toThrow(/já foi publicado/);
    const other = await setup("atendimento");
    await expect(other.as.mutation(api.posts.unschedule, { postId: other.ids.scheduled })).rejects.toThrow();
  });
});
