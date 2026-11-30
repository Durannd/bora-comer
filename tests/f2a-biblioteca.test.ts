// @vitest-environment edge-runtime
/// <reference types="vite/client" />
// F2a (QA L14): limpeza da biblioteca da demo (lista o que é teste; só aplica com ADMIN_TOKEN; não apaga).
import { convexTest } from "convex-test";
import { afterEach, describe, expect, it } from "vitest";
import { internal } from "../convex/_generated/api";
import schema from "../convex/schema";
import { libraryNoise } from "../convex/lib/libraryNoise";

const modules = import.meta.glob("../convex/**/*.ts");
const row = (id: string, filename: string, description: string, t: number, extra: Record<string, unknown> = {}) => ({
  _id: id,
  filename,
  description,
  _creationTime: t,
  ...extra,
});

describe("libraryNoise", () => {
  it("evento de tecnologia, escritório e duplicata saem; banco de imagens e foto boa ficam", () => {
    const rows = [
      row("a", "whatsapp-01.jpg", "Grupo de quatro mulheres reunidas em volta de um computador em um ambiente de escritório", 1),
      row("b", "whatsapp-02.jpg", "Caneca personalizada e adesivos do evento WoHackathon dispostos sobre a mesa", 2),
      row("c", "IMG_5908 2.heic", "Mesa vermelha com crachás de evento, notebook e material promocional", 3),
      row("d", "smash.jpg", "Smash duplo com cheddar derretido na chapa", 4),
      row("e", "smash (1).jpg", "Smash duplo com cheddar derretido na chapa", 5),
      row("f", "burger.jpg", "Banco de imagens (exemplo): hambúrguer", 6, { publicPath: "/demo/burger.jpg" }),
    ];
    expect(libraryNoise(rows).map((x) => [x.id, x.reason])).toEqual([
      ["a", "fora do nicho (evento de tecnologia/escritório)"],
      ["b", "fora do nicho (evento de tecnologia/escritório)"],
      ["c", "fora do nicho (evento de tecnologia/escritório)"],
      ["e", "duplicata de smash.jpg"],
    ]);
  });
});

describe("seed.cleanDemoLibraryOps", () => {
  afterEach(() => {
    delete process.env.ADMIN_TOKEN;
  });

  it("sem o token não roda; simula por padrão; aplicar só marca excluded", async () => {
    process.env.ADMIN_TOKEN = "tok";
    const t = convexTest(schema, modules);
    const mediaId = await t.run(async (ctx) => {
      const { seedDemo } = await import("../convex/seed");
      const businessId = await seedDemo(ctx);
      return ctx.db.insert("media", {
        businessId,
        filename: "caneca.jpg",
        contentType: "image/jpeg",
        kind: "image",
        status: "pronto",
        description: "Caneca e adesivos do evento WoHackathon",
        createdAt: Date.now(),
      });
    });
    await expect(t.mutation(internal.seed.cleanDemoLibraryOps, { adminToken: "errado" })).rejects.toThrow(/restrita/);
    const dry = await t.mutation(internal.seed.cleanDemoLibraryOps, { adminToken: "tok" });
    expect(dry.applied).toBe(false);
    expect(dry.items.map((i) => i.id)).toContain(mediaId);
    expect((await t.run((ctx) => ctx.db.get(mediaId)))?.excluded).toBeUndefined();
    await t.mutation(internal.seed.cleanDemoLibraryOps, { adminToken: "tok", apply: true });
    const after = await t.run((ctx) => ctx.db.get(mediaId));
    expect(after?.excluded).toBe(true);
  });
});
