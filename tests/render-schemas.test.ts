// Esquemas Zod do pedido de render (lib/render/schemas).
import { describe, expect, it } from "vitest";
import { LIMITS } from "../convex/lib/slides";
import { renderBody } from "../lib/render/schemas";

const take = { src: "https://x.test/a.jpg", kind: "image", start: 0, end: 2, overlay: "Oi" };
const reel = (extra: Record<string, unknown> = {}) => ({ kind: "reel", inputProps: { takes: [take], hook: "Gancho", cta: "Peça já", ...extra } });
const slides = (extra: Record<string, unknown> = {}) => ({
  kind: "slides",
  inputProps: { aspect: "4:5", slides: [{ layers: [], mediaId: "m1" }], media: { m1: { url: "https://x.test/a.jpg", kind: "image" } }, ...extra },
});
const ok = (body: unknown) => renderBody.safeParse(body).success;

describe("esquema do Reel", () => {
  it("aceita o mínimo e mantém marca, narração e estilo", () => {
    const full = reel({
      brandColor: "#aabbcc",
      brandFonts: { heading: "Inter", body: "Inter" },
      look: "classico",
      narration: [{ slot: "gancho", source: "a", text: "a", audioUrl: "https://x.test/a.wav", audioMs: 900 }],
    });
    expect(ok(reel())).toBe(true);
    expect(renderBody.parse(full)).toEqual(full);
  });

  it("só aceita mídia http(s)", () => {
    for (const src of ["file:///etc/passwd", "data:text/html,oi", "javascript:alert(1)", "/a.jpg"])
      expect(ok(reel({ takes: [{ ...take, src }] })), src).toBe(false);
  });

  it("recusa sem corte, cortes demais, cor e estilo inválidos", () => {
    expect(ok(reel({ takes: [] }))).toBe(false);
    expect(ok(reel({ takes: Array(31).fill(take) }))).toBe(false);
    expect(ok(reel({ brandColor: "red" }))).toBe(false);
    expect(ok(reel({ look: "nao-existe" }))).toBe(false);
  });

  it("descarta chave desconhecida", () => {
    expect(renderBody.parse(reel({ invasor: 1 })).inputProps).not.toHaveProperty("invasor");
  });
});

describe("esquema dos slides", () => {
  it("aceita e preserva os campos do slide que o desenho confere", () => {
    expect(renderBody.parse(slides())).toEqual(slides());
  });

  it("recusa proporção, quantidade de slides e de camadas fora do limite", () => {
    expect(ok(slides({ aspect: "16:9" }))).toBe(false);
    expect(ok(slides({ slides: [] }))).toBe(false);
    expect(ok(slides({ slides: Array(LIMITS.slides + 1).fill({ layers: [] }) }))).toBe(false);
    expect(ok(slides({ slides: [{ layers: Array(LIMITS.layers + 1).fill({}) }] }))).toBe(false);
  });

  it("recusa tipo de pedido desconhecido e corpo vazio", () => {
    expect(ok({ ...slides(), kind: "gif" })).toBe(false);
    expect(ok(null)).toBe(false);
  });
});
