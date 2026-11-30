import { describe, expect, it } from "vitest";
import {
  allThemes,
  applyThemeToSlides,
  brandKitPrompt,
  colorsFromPalette,
  contrastLevel,
  contrastRatio,
  defaultTheme,
  deriveThemedSlides,
  extractPalette,
  fullColors,
  identityPatchFromArgs,
  identitySummary,
  kitMissing,
  reelBrandOf,
  sanitizeSuggestion,
  sanitizeTheme,
  themesFromKit,
} from "../convex/lib/brandKit";
import type { BrandKit } from "../convex/lib/contracts/brand";
import { deriveStyledSlides } from "../convex/lib/looks";
import { validateSlides } from "../convex/lib/slides";

/** Imagem RGBA sintética: `n` pixels de cada cor. */
function image(parts: Array<[number, number, number, number, number]>): number[] {
  const out: number[] = [];
  for (const [r, g, b, a, n] of parts) for (let i = 0; i < n; i++) out.push(r, g, b, a);
  return out;
}

const KIT: BrandKit = {
  colors: { primary: "#1B5E20", secondary: "#F9A825", accent: "#D84315", background: "#FFF8E7", text: "#1F1A17" },
  fonts: { heading: "Oswald", body: "Lato" },
  logoUrl: "https://exemplo.convex.cloud/api/storage/abc",
  voice: "Fala como vizinho, sem formalidade.",
  dos: ["Mostrar o prato de perto"],
  donts: ["Fundo bagunçado"],
  confirmed: true,
  updatedAt: 1,
};

const POST = {
  format: "carrossel" as const,
  hook: "O segredo do nosso molho",
  takes: [
    { mediaId: "m1", start: 0, overlay: "Tomate fresco", kind: "image" as const },
    { mediaId: "m2", start: 0, overlay: "Cozido por horas", kind: "image" as const },
  ],
  cta: { text: "Peça pelo WhatsApp" },
};

describe("paleta da logo", () => {
  it("acha as cores dominantes e ignora o transparente", () => {
    const px = image([
      [200, 30, 30, 255, 600], // vermelho
      [255, 255, 255, 255, 300], // branco
      [20, 20, 20, 255, 100], // preto
      [0, 200, 0, 0, 5000], // verde transparente (fora)
    ]);
    const p = extractPalette(px);
    expect(p[0].hex).toBe("#C81E1E");
    expect(p.map((s) => s.hex)).not.toContain("#00C800");
    expect(p.reduce((s, x) => s + x.weight, 0)).toBeCloseTo(1, 1);
  });

  it("vira cores da casa: principal viva, fundo claro e texto legível", () => {
    const c = colorsFromPalette(extractPalette(image([[200, 30, 30, 255, 600], [255, 255, 255, 255, 300], [20, 20, 20, 255, 100]])));
    expect(c.primary).toBe("#C81E1E");
    expect(contrastRatio(c.text!, c.background!)).toBeGreaterThanOrEqual(4.5);
  });

  it("logo só preto e branco ainda dá uma principal", () => {
    const c = colorsFromPalette(extractPalette(image([[0, 0, 0, 255, 500], [255, 255, 255, 255, 500]])));
    expect(c.primary).toMatch(/^#[0-9A-F]{6}$/);
    expect(contrastRatio(c.text!, c.background!)).toBeGreaterThanOrEqual(4.5);
  });
});

describe("contraste", () => {
  it("rótulos pelos limites do WCAG", () => {
    expect(contrastLevel(contrastRatio("#000000", "#FFFFFF")).level).toBe("otimo");
    expect(contrastLevel(3.2).level).toBe("titulo");
    expect(contrastLevel(1.5).level).toBe("fraco");
  });
  it("cores completas corrigem texto ilegível", () => {
    const c = fullColors({ primary: "#123456", background: "#FFFFFF", text: "#FAFAFA" });
    expect(contrastRatio(c.text, c.background)).toBeGreaterThanOrEqual(4.5);
  });
});

describe("temas", () => {
  it("4 temas prontos, todos com texto legível sobre o fundo", () => {
    const themes = themesFromKit(KIT);
    expect(themes).toHaveLength(4);
    for (const t of themes) expect(contrastRatio(t.colors.text!, t.colors.background!)).toBeGreaterThanOrEqual(4.5);
    expect(themes[0].fonts).toEqual({ heading: "Oswald", body: "Lato" });
  });

  it("tema do Gemini é saneado: hex inválido cai na casa, fonte fora da lista cai no par da casa", () => {
    const t = sanitizeTheme({ name: "Verão", colors: { primary: "verde", background: "#000000", text: "#111111" }, fontPair: "comic", layout: "xyz" }, KIT, "g1")!;
    expect(t.colors.primary).toBe("#1B5E20");
    expect(contrastRatio(t.colors.text!, t.colors.background!)).toBeGreaterThanOrEqual(4.5);
    expect(t.fonts).toEqual({ heading: "Oswald", body: "Lato" });
    expect(t.layout).toBe("classico");
    expect(t.generated).toBe(true);
  });

  it("gerados entram depois dos prontos e o padrão respeita a escolha", () => {
    const g = sanitizeTheme({ name: "Feira", colors: { primary: "#AA3300", background: "#FFFFFF", text: "#000000" }, fontPair: "elegante", layout: "colagem" }, KIT, "g1")!;
    const kit = { ...KIT, carouselThemes: [g], defaultThemeId: "g1" };
    expect(allThemes(kit).map((t) => t.id)).toEqual(["casa-clara", "casa-cor", "casa-destaque", "casa-noite", "g1"]);
    expect(defaultTheme(kit)?.id).toBe("g1");
  });

  it("sem identidade confirmada não há tema (posts seguem como sempre)", () => {
    expect(defaultTheme(undefined)).toBeUndefined();
    expect(defaultTheme({ ...KIT, confirmed: false })).toBeUndefined();
    expect(deriveThemedSlides(POST, undefined)).toEqual(deriveStyledSlides(POST));
    expect(reelBrandOf({ ...KIT, confirmed: false })).toEqual({});
  });
});

describe("aplicar o tema nos slides", () => {
  it("grava cores/fontes em todos e a logo só na capa e na chamada", () => {
    const { slides } = deriveThemedSlides(POST, KIT);
    expect(slides.every((s) => s.theme?.fonts?.heading === "Oswald")).toBe(true);
    expect(slides.map((s) => Boolean(s.theme?.showLogo))).toEqual(slides.map((_, i) => i === 0 || i === slides.length - 1));
    expect(validateSlides(slides)).toBeNull();
  });

  it("estilo do tema troca o look e passa a cor principal como destaque", () => {
    const { slides } = deriveStyledSlides(POST);
    const cor = themesFromKit(KIT)[1];
    const out = applyThemeToSlides(slides, cor, { aspect: "4:5" });
    expect(out[0].look?.id).toBe("recorte");
    expect(out[0].look?.accent).toBe(cor.colors.primary.toLowerCase());
  });

  it("no Clássico as pílulas da Nina ganham a cor da casa com texto legível", () => {
    const { slides } = deriveStyledSlides(POST);
    const out = applyThemeToSlides(slides, themesFromKit(KIT)[0], { keepLook: true });
    const pills = out.flatMap((s) => s.layers).filter((l) => l.kind === "texto" && l.role && l.bgColor);
    expect(pills.length).toBeGreaterThan(0);
    for (const l of pills) if (l.kind === "texto") expect(contrastRatio(l.color, l.bgColor!.slice(0, 7))).toBeGreaterThanOrEqual(4.5);
  });

  it("Reel recebe a cor, as fontes e a logo do tema padrão", () => {
    expect(reelBrandOf(KIT)).toEqual({ brandColor: "#1b5e20", brandFonts: { heading: "Oswald", body: "Lato" }, logoUrl: KIT.logoUrl });
  });
});

describe("sugestão e prompt", () => {
  it("sugestão do Instagram: corrige cores e fontes, marca perfil fraco", () => {
    const { kit, weak } = sanitizeSuggestion({ colors: { primary: "#c2410c", text: "#ffffff", background: "#ffffff" }, fontPair: "divertida", photoStyle: "Luz natural", weak: false });
    expect(kit.colors?.primary).toBe("#C2410C");
    expect(contrastRatio(kit.colors!.text!, kit.colors!.background!)).toBeGreaterThanOrEqual(4.5);
    expect(kit.fonts).toEqual({ heading: "Baloo 2", body: "Nunito" });
    expect(weak).toBe(false);
    expect(sanitizeSuggestion({ colors: { primary: "vermelho" } }).weak).toBe(true);
  });

  it("bloco do prompt traz voz, faça e não faça; vazio sem identidade", () => {
    const p = brandKitPrompt(KIT);
    expect(p).toContain("siga SEMPRE");
    expect(p).toContain("Fundo bagunçado");
    expect(brandKitPrompt(undefined)).toBe("");
  });

  it("fluxo guiado sabe o que falta", () => {
    expect(kitMissing(undefined)).toEqual(["logo", "cores", "fontes", "foto", "voz"]);
    expect(kitMissing(KIT)).toEqual(["foto"]);
  });
});

describe("ferramenta do Assistente", () => {
  it("muda a cor principal (hex) e confirma; regras são acrescentadas", () => {
    const r = identityPatchFromArgs({ cor_principal: "556b2f", nao_faca: "fundo bagunçado" }, KIT);
    if ("erro" in r) throw new Error(r.erro);
    expect(r.patch.colors?.primary).toBe("#556B2F");
    expect(r.patch.colors?.background).toBe("#FFF8E7");
    expect(r.patch.donts).toEqual(["Fundo bagunçado", "fundo bagunçado"]);
    expect(r.patch.confirmed).toBe(true);
    expect(r.label).toContain("#556B2F");
  });
  it("recusa nome de cor sem hex e pedido vazio", () => {
    expect(identityPatchFromArgs({ cor_principal: "verde-musgo" }, KIT)).toHaveProperty("erro");
    expect(identityPatchFromArgs({}, KIT)).toHaveProperty("erro");
    expect(identityPatchFromArgs({ fontes: "comic" }, KIT)).toHaveProperty("erro");
  });
  it("resumo diz se está montada", () => {
    expect(identitySummary(undefined).montada).toBe(false);
    expect(identitySummary(KIT)).toMatchObject({ montada: true, fontes: expect.stringContaining("Oswald") });
  });
});
