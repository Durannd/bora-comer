// F4 (QA do Estúdio/Identidade): tipo real da logo pelos bytes, nome das cores, regra de legenda da
// identidade, teto do material do Instagram e mensagem de falha, e limpeza da biblioteca da demo.
import { describe, expect, it } from "vitest";
import { applyCaptionRules, captionEndingOf, colorNamePt, identitySummary, pickVisionImages, suggestFailureMessage, VISION_LIMITS } from "../convex/lib/brandKit";
import type { BrandKit } from "../convex/lib/contracts/brand";
import { sniffImage } from "../convex/lib/imageSniff";
import { libraryNoise } from "../convex/lib/libraryNoise";

const bytes = (...xs: number[]) => new Uint8Array([...xs, ...new Array(40).fill(0)]);

describe("sniffImage (S-10)", () => {
  it("PNG com tamanho pelo IHDR", () => {
    const b = bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 32, 0, 0, 0, 40);
    expect(sniffImage(b)).toEqual({ mime: "image/png", width: 32, height: 40 });
  });
  it("JPEG com tamanho pelo SOF0 (depois de um APP0)", () => {
    const b = bytes(0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 11, 8, 0x01, 0x2c, 0x02, 0x58);
    expect(sniffImage(b)).toEqual({ mime: "image/jpeg", width: 600, height: 300 });
  });
  it("texto renomeado para .png não é imagem; HEIC é reconhecido", () => {
    expect(sniffImage(new TextEncoder().encode("isto é um arquivo de texto comum, não uma logo"))).toBeNull();
    const heic = bytes(0, 0, 0, 24, ...[..."ftypheic"].map((c) => c.charCodeAt(0)));
    expect(sniffImage(heic)?.mime).toBe("image/heic");
  });
});

describe("nome das cores (S-18)", () => {
  it("dá o nome em português da cor mais próxima", () => {
    expect(colorNamePt("#556B2F")).toBe("verde-musgo");
    expect(colorNamePt("#C2410C")).toBe("laranja queimado");
    expect(colorNamePt("#FBF7F0")).toBe("creme");
    expect(colorNamePt("#1F1A17")).toBe("preto");
  });
  it("ver_identidade responde com nome e código", () => {
    const s = identitySummary({ colors: { primary: "#6A1B9A" }, updatedAt: 1 });
    expect(s.cores?.principal).toBe("roxo (#6A1B9A)");
  });
});

describe("regra de legenda da identidade (S-26)", () => {
  const kit = (dos: string[], confirmed = true): BrandKit => ({ dos, confirmed, updatedAt: 1 });
  it("acha a frase final só quando é frase de verdade", () => {
    expect(captionEndingOf(["terminar a legenda com Bora?"])).toBe("Bora?");
    expect(captionEndingOf(["Termine com “Partiu, piá?”"])).toBe("Partiu, piá?");
    expect(captionEndingOf(["terminar com uma pergunta"])).toBeUndefined();
    expect(captionEndingOf(["mostrar o prato de perto"])).toBeUndefined();
  });
  it("acrescenta no fim quando a IA esqueceu; não duplica; sugestão não confirmada não mexe", () => {
    const cap = "Smash na chapa.\n\nPeça pelo WhatsApp";
    expect(applyCaptionRules(cap, kit(["terminar a legenda com Bora?"]))).toBe(`${cap}\n\nBora?`);
    expect(applyCaptionRules(`${cap}\n\nBora?`, kit(["terminar a legenda com Bora?"]))).toBe(`${cap}\n\nBora?`);
    expect(applyCaptionRules(cap, kit(["terminar a legenda com Bora?"], false))).toBe(cap);
  });
});

describe("material do Instagram para o Gemini (S-08)", () => {
  it("só imagem de verdade, com teto por foto e no total, na ordem", () => {
    const big = { mime: "image/jpeg", size: VISION_LIMITS.eachBytes + 1 };
    const ok = (n: number) => ({ mime: "image/jpeg", size: 1_000_000, n });
    const picked = pickVisionImages([{ mime: null, size: 10 }, big, { mime: "image/gif", size: 10 }, ok(1), ok(2), ok(3), ok(4), ok(5), ok(6), ok(7)]);
    expect(picked.map((p) => ("n" in p ? p.n : 0))).toEqual([1, 2, 3, 4, 5, 6]);
  });
  it("ocupado pede para tentar em 1 minuto; o resto dá o caminho manual", () => {
    expect(suggestFailureMessage(new Error("Cota do Gemini atingida (HTTP 429)."))).toMatch(/1 minuto/);
    expect(suggestFailureMessage(new Error("O Gemini retornou JSON inválido."))).toMatch(/monte pela logo/);
  });
});

describe("libraryNoise (S-20)", () => {
  const row = (id: string, filename: string, description: string, extra: Record<string, unknown> = {}) => ({ _id: id, filename, description, _creationTime: 1, ...extra });
  it("foto de grupo em evento e HEIC saem; prato fica", () => {
    const out = libraryNoise([
      row("a", "whatsapp.jpg", "Grupo grande de pessoas reunidas em um evento dentro do restaurante, posando para foto"),
      row("b", "IMG_6126 2.HEIC", "Prato de batata rústica", { contentType: "image/heic" }),
      row("c", "smash.jpg", "Smash duplo com cheddar"),
    ]);
    expect(out.map((x) => x.id)).toEqual(["a", "b"]);
  });
});
