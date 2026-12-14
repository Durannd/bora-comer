// @vitest-environment edge-runtime
/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import schema from "../convex/schema";

const modules = import.meta.glob("../convex/**/*.ts");

const baseBusiness = {
  slug: "negocio",
  name: "Negócio",
  niche: "loja",
  city: "Curitiba, PR",
  neighborhood: "Centro",
  latitude: 0,
  longitude: 0,
  audience: "",
  tone: "",
  menuHighlights: [],
  ctas: {},
  goal: "",
};

const postRow = (businessId: Id<"businesses">, createdAt: number, status: "publicado" | "publicando", publishAttemptAt?: number) => ({
  businessId,
  origin: "manual" as const,
  title: "Post",
  format: "foto" as const,
  hook: "",
  takes: [],
  caption: "",
  hashtags: [],
  cta: { channel: "whatsapp", text: "" },
  audio: { kind: "original" as const, name: "" },
  scheduledFor: publishAttemptAt ?? createdAt,
  rationale: "",
  status,
  render: { status: "preview" as const },
  createdAt,
  publishAttempt: publishAttemptAt ? { key: `k-${createdAt}`, at: publishAttemptAt, creationId: "creation" } : undefined,
});

describe("watchdog de execuções presas", () => {
  it("encontra estados presos mesmo quando estão fora da janela dos documentos recentes", async () => {
    const t = convexTest(schema, modules);
    const now = Date.now();
    const old = now - 13 * 60 * 1000;
    const ids = await t.run(async (ctx) => {
      const businessId = await ctx.db.insert("businesses", baseBusiness);
      const stuckRun = await ctx.db.insert("agentRuns", {
        businessId,
        agent: "maya",
        task: "ciclo",
        status: "rodando",
        logs: [],
        startedAt: old,
      });
      for (let i = 0; i < 105; i++) {
        await ctx.db.insert("agentRuns", {
          businessId,
          agent: "lia",
          task: `execução ${i}`,
          status: "ok",
          logs: [],
          startedAt: now - i,
          finishedAt: now - i,
        });
      }
      const stuckIngest = await ctx.db.insert("ingestRuns", {
        businessId,
        provider: "google_places",
        status: "rodando",
        fetched: 0,
        inserted: 0,
        startedAt: old,
      });
      for (let i = 0; i < 55; i++) {
        await ctx.db.insert("ingestRuns", {
          businessId,
          provider: "google_places",
          status: "ok",
          fetched: 1,
          inserted: 1,
          startedAt: now - i,
          finishedAt: now - i,
        });
      }
      const stuckPost = await ctx.db.insert("posts", postRow(businessId, old, "publicando", old));
      for (let i = 0; i < 65; i++) await ctx.db.insert("posts", postRow(businessId, now - i, "publicado"));
      const analyzing = await ctx.db.insert("media", {
        businessId,
        filename: "a.jpg",
        contentType: "image/jpeg",
        kind: "image",
        status: "analisando",
        createdAt: old,
      });
      const pending = await ctx.db.insert("media", {
        businessId,
        filename: "p.jpg",
        contentType: "image/jpeg",
        kind: "image",
        status: "pendente",
        createdAt: old,
      });
      const freshRun = await ctx.db.insert("agentRuns", {
        businessId,
        agent: "nina",
        task: "roteiro",
        status: "rodando",
        logs: [],
        startedAt: now,
      });
      return { businessId, stuckRun, stuckIngest, stuckPost, analyzing, pending, freshRun };
    });

    await t.mutation(internal.scheduled.watchdog, {});

    const rows = await t.run(async (ctx) => ({
      stuckRun: await ctx.db.get(ids.stuckRun),
      stuckIngest: await ctx.db.get(ids.stuckIngest),
      stuckPost: await ctx.db.get(ids.stuckPost),
      analyzing: await ctx.db.get(ids.analyzing),
      pending: await ctx.db.get(ids.pending),
      freshRun: await ctx.db.get(ids.freshRun),
    }));
    expect(rows.stuckRun?.status).toBe("erro");
    expect(rows.stuckIngest?.status).toBe("erro");
    expect(rows.stuckPost?.status).toBe("agendado");
    expect(rows.stuckPost?.publishBlock?.reason).toMatch(/interrompida/);
    expect(rows.analyzing?.status).toBe("erro");
    expect(rows.pending?.status).toBe("erro");
    expect(rows.freshRun?.status).toBe("rodando");
  });
});
