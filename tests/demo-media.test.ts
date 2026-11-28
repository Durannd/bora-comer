// Banco de imagens da demo (lista pura): todo arquivo existe em public/demo-media, tem crédito no
// CREDITS.md, tipo coerente e fica dentro dos limites (foto < 500 KB, vídeo ≤ 15 s e < 8 MB).
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DEMO_MEDIA, demoMediaPath, fallbackScenes, isDemoMediaPath, STOCK_PREFIX, stockDescription } from "../convex/lib/demoMedia";

const dir = join(__dirname, "..", "public", "demo-media");
const credits = readFileSync(join(dir, "CREDITS.md"), "utf8");

describe("banco de imagens da demo", () => {
  it("nomes únicos, ascii e caminho aceito pelo analyze", () => {
    const names = DEMO_MEDIA.map((m) => m.file);
    expect(new Set(names).size).toBe(names.length);
    for (const n of names) {
      expect(n).toMatch(/^[a-z0-9-]+\.(jpg|mp4)$/);
      expect(isDemoMediaPath(demoMediaPath(n))).toBe(true);
    }
  });

  it("kind/contentType coerentes e vídeo com duração", () => {
    for (const m of DEMO_MEDIA) {
      if (m.kind === "image") expect(m.contentType).toBe("image/jpeg");
      else {
        expect(m.contentType).toBe("video/mp4");
        expect(m.durationSec).toBeGreaterThan(0);
        expect(m.durationSec).toBeLessThanOrEqual(15);
      }
      expect(m.tags.length).toBeGreaterThan(0);
      expect(m.quality).toBeGreaterThanOrEqual(0);
      expect(m.quality).toBeLessThanOrEqual(10);
    }
  });

  it("todo arquivo existe, respeita o tamanho e tem crédito", () => {
    for (const m of DEMO_MEDIA) {
      const path = join(dir, m.file);
      expect(existsSync(path), m.file).toBe(true);
      expect(statSync(path).size).toBeLessThan(m.kind === "image" ? 500 * 1024 : 8 * 1024 * 1024);
      expect(credits).toContain(`| ${m.file} |`);
    }
  });

  it("só aceita caminhos da pasta da demo", () => {
    for (const bad of ["/demo-media/../.env", "https://x.com/a.jpg", "/outro/a.jpg", "/demo-media/A.JPG", undefined])
      expect(isDemoMediaPath(bad)).toBe(false);
  });

  it("rótulo idempotente e trechos de fallback dentro do vídeo", () => {
    const d = stockDescription("Smash");
    expect(d.startsWith(STOCK_PREFIX)).toBe(true);
    expect(stockDescription(d)).toBe(d);
    const scenes = fallbackScenes(12, "x");
    expect(scenes.map((s) => [s.start, s.end])).toEqual([
      [0, 5],
      [5, 10],
      [10, 12],
    ]);
  });
});
