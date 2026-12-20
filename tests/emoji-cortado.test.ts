// Legenda com emoji cortada no meio dele derrubava todo post do negócio: o Convex recusa meio emoji.
import { describe, expect, it } from "vitest";
import { buildDossie, dossieToPrompt } from "../convex/lib/dossie";
import { corta, cut, cutWords } from "../convex/lib/text";
import { clip, splitMessage } from "../convex/lib/whatsapp";

const meioEmoji = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

describe("texto com emoji cortado em qualquer ponto", () => {
  it("os cortes nunca deixam meio emoji", () => {
    const texto = "a🚀💜".repeat(30);
    for (let n = 1; n < texto.length; n++) for (const f of [corta, cut, cutWords, clip]) expect(f(texto, n)).not.toMatch(meioEmoji);
    expect(corta("oi 🚀", 5)).toBe("oi 🚀");
  });
  it("mensagem longa dividida não perde nem parte emoji", () => {
    const texto = "🚀".repeat(75);
    const partes = splitMessage(texto, 31);
    for (const p of partes) expect(p).not.toMatch(meioEmoji);
    expect(partes.join("")).toBe(texto);
  });
  it("o resumo do negócio sai inteiro com emoji em qualquer posição da legenda", () => {
    for (let antes = 0; antes < 90; antes++) {
      const caption = `${"x".repeat(antes)}${"🚀".repeat(60)}`;
      const d = buildDossie({
        now: 1e12,
        business: { name: "WoHackers" },
        social: {
          at: 1e12, followers: 10, reach: 100, engaged: 5, accountInsightsOk: true, byFormat: {} as never, byHour: [],
          topMedia: [{ id: "1", caption, format: "foto", reach: 50 } as never],
        },
        competitors: [], signals: [], trends: [], posts: [], links: [],
      });
      expect(JSON.stringify(d)).not.toMatch(/\\ud[89a-f]/i);
      expect(dossieToPrompt(d)).not.toMatch(meioEmoji);
    }
  });
});
