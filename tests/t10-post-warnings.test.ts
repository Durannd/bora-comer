// @vitest-environment edge-runtime
/// <reference types="vite/client" />
// T10 · avisos do post na fila: leitura/escrita do formato da Nina e a manutenção posts:recheckWarnings
// (refaz o aviso de mídia sem o falso positivo do "Pão brioche da casa" e tira o "sem taxa" velho).
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { internal } from "../convex/_generated/api";
import { buildRationale, parseRationale, recheckRationale } from "../convex/lib/postWarnings";
import schema from "../convex/schema";

const modules = import.meta.glob("../convex/**/*.ts");

const OLD =
  '⚠️ Revise: o texto cita "sem taxa", que não está nas ofertas cadastradas pelo dono; confira o horário de sábado; fala de Pão brioche da casa, mas nenhuma imagem usada mostra isso. 📓 Baseado no diário de hoje. Smash é o mais pedido.';

describe("avisos do post (lógica pura)", () => {
  it("lê e remonta o formato da Nina sem perder nada", () => {
    const p = parseRationale(OLD)!;
    expect(p.warnings.map((w) => w.kind)).toEqual(["promessa", "confira", "midia"]);
    expect(p.base).toBe("📓 Baseado no diário de hoje. Smash é o mais pedido.");
    expect(buildRationale(p.warnings.map((w) => w.text), p.base)).toBe(OLD);
    expect(parseRationale("Motivo simples.")).toEqual({ warnings: [], base: "Motivo simples." });
  });

  it("refaz promessa e mídia, mantém os outros e é idempotente", () => {
    const once = recheckRationale(OLD, { promises: [], missingDishes: [] });
    expect(once).toEqual({ rationale: "⚠️ Revise: o texto confira o horário de sábado. 📓 Baseado no diário de hoje. Smash é o mais pedido.", changed: true });
    expect(recheckRationale(once.rationale, { promises: [], missingDishes: [] }).changed).toBe(false);
    const all = recheckRationale("⚠️ Revise: o texto usa clichê (imperdível). Base.", { promises: ["sem taxa"], missingDishes: ["Pão de queijo"] });
    expect(all.rationale).toBe(
      '⚠️ Revise: o texto cita "sem taxa", que não está nas ofertas cadastradas pelo dono; fala de Pão de queijo, mas nenhuma imagem usada mostra isso; usa clichê (imperdível). Base.',
    );
    expect(recheckRationale("⚠️ Revise: o texto fala de Pão brioche da casa, mas nenhuma imagem usada mostra isso. Base.", { promises: [], missingDishes: [] }).rationale).toBe("Base.");
  });

  it("formato desconhecido não é tocado", () => {
    expect(recheckRationale("⚠️ Revise: o texto algo que ninguém conhece. Base.", { promises: [], missingDishes: [] }).changed).toBe(false);
  });
});

describe("posts:recheckWarnings (convex-test, sem Gemini)", () => {
  it("limpa o falso positivo e o aviso velho da demo; rodar de novo não muda nada", async () => {
    delete process.env.GEMINI_API_KEY;
    const t = convexTest(schema, modules);
    const { postId, other } = await t.run(async (ctx) => {
      const { seedDemo } = await import("../convex/seed");
      const business = await seedDemo(ctx);
      const smash = (
        await ctx.db
          .query("media")
          .withIndex("by_business", (q) => q.eq("businessId", business))
          .collect()
      ).find((m) => m.kind === "image" && /smash/i.test(m.description ?? ""))!;
      const base = {
        businessId: business,
        origin: "manual" as const,
        format: "foto" as const,
        takes: [{ mediaId: smash._id, start: 0, end: 3, overlay: "Chapa quente" }],
        hashtags: ["#curitiba"],
        cta: { channel: "whatsapp", text: "Peça pelo WhatsApp" },
        audio: { kind: "original" as const, name: "Som original" },
        scheduledFor: Date.now() + 86400000,
        render: { status: "preview" as const },
        createdAt: Date.now(),
      };
      const postId = await ctx.db.insert("posts", {
        ...base,
        title: "O campeão de pedidos do Mercês",
        hook: "O campeão do Mercês",
        caption: "Smash duplo no pão brioche da casa, direto da chapa. Peça pelo WhatsApp!",
        rationale: OLD,
        status: "aprovacao",
      });
      const other = await ctx.db.insert("posts", {
        ...base,
        title: "Pão de queijo",
        hook: "Pão de queijo quentinho",
        caption: "Pão de queijo quentinho saindo agora. Peça pelo WhatsApp!",
        rationale: "Teste.",
        status: "aprovacao",
      });
      return { postId, other };
    });
    const first = await t.action(internal.posts.recheckWarnings, {});
    const post = await t.run((ctx) => ctx.db.get(postId));
    expect(post!.rationale).toBe("⚠️ Revise: o texto confira o horário de sábado. 📓 Baseado no diário de hoje. Smash é o mais pedido.");
    // Post sem aviso nenhum continua igual.
    expect((await t.run((ctx) => ctx.db.get(other)))!.rationale).toBe("Teste.");
    expect(first.changed.length).toBeGreaterThanOrEqual(1);
    const again = await t.action(internal.posts.recheckWarnings, {});
    expect(again.changed).toEqual([]);
  });
});
