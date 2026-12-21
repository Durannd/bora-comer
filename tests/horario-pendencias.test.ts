/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import { PACE_GAP_MS } from "../convex/lib/publishPace";
import schema from "../convex/schema";

const modules = import.meta.glob("../convex/**/*.*s");
const DIA = 24 * 3600_000;

describe("tarefa de hora em hora dos horários sugeridos", () => {
  it("troca horário vencido ou colado, sem mexer no agendado nem em outro negócio", async () => {
    const t = convexTest(schema, modules);
    const now = Date.now();
    const livre = now + 3 * DIA;
    const ids = await t.run(async (ctx) => {
      const casa = () =>
        ctx.db.insert("businesses", { name: "Casa", slug: "casa", latitude: -23.5, longitude: -46.6, niche: "artesanato", neighborhood: "Centro", city: "São Paulo, SP", tone: "simples", audience: "", goal: "", menuHighlights: [], ctas: {}, isDemo: false, createdAt: now } as never);
      const [a, b] = [await casa(), await casa()];
      const post = (businessId: Id<"businesses">, status: string, scheduledFor: number) =>
        ctx.db.insert("posts", { businessId, status, scheduledFor, format: "foto", title: "Post", hook: "Oi", caption: "Oi", hashtags: [], takes: [], audio: { kind: "original", name: "-" }, cta: { text: "Vem", channel: "whatsapp" }, rationale: "", origin: "manual", render: { status: "preview" }, createdAt: now } as never);
      return {
        vencido: await post(a, "aprovacao", now - DIA),
        colado: await post(a, "aprovacao", livre + 60_000),
        agendado: await post(a, "agendado", livre),
        outro: await post(b, "aprovacao", livre),
      };
    });
    const { fixed } = await t.mutation(internal.posts.refreshStaleSlots, {});
    const at = await t.run(async (ctx) => Object.fromEntries(await Promise.all(Object.entries(ids).map(async ([k, id]) => [k, (await ctx.db.get(id))!.scheduledFor] as const))));
    expect(fixed).toBe(2);
    expect(at.agendado).toBe(livre);
    expect(at.outro).toBe(livre);
    expect(at.vencido).toBeGreaterThan(now);
    const daCasa = [at.vencido, at.colado, at.agendado].sort((x, y) => x - y);
    expect(daCasa[1] - daCasa[0]).toBeGreaterThanOrEqual(PACE_GAP_MS);
    expect(daCasa[2] - daCasa[1]).toBeGreaterThanOrEqual(PACE_GAP_MS);
    // Rodar de novo não mexe em nada.
    expect((await t.mutation(internal.posts.refreshStaleSlots, {})).fixed).toBe(0);
  });
});
