import { describe, expect, it } from "vitest";
import type { PublicCatalogItem } from "../lib/close-types";
import {
  bestTextOn,
  contrastRatio,
  ensureContrast,
  groupCatalogItems,
  HOUSE,
  hueFromString,
  initialsOf,
  isHexColor,
  itemCategory,
  itemFeatured,
  itemImageUrl,
  itemTags,
  mixHex,
  mutedOnSurface,
  normalizeHex,
  parseStorefrontPreview,
  relativeLuminance,
  resolveMotion,
  resolveStorefrontFonts,
  resolveStorefrontPalette,
  resolveTemplate,
} from "../lib/storefront-theme";

function item(partial: Partial<PublicCatalogItem> & { id: string; name: string }): PublicCatalogItem {
  return { kind: "produto", currency: "BRL", availability: "disponivel", ...partial };
}

describe("hex", () => {
  it("valida só #rgb e #rrggbb", () => {
    expect(isHexColor("#abc")).toBe(true);
    expect(isHexColor("#A1B2C3")).toBe(true);
    expect(isHexColor("#abcd")).toBe(false);
    expect(isHexColor("red")).toBe(false);
    expect(isHexColor("#gggggg")).toBe(false);
    expect(isHexColor(42)).toBe(false);
    expect(isHexColor(undefined)).toBe(false);
  });

  it("normaliza para #RRGGBB maiúsculo e rejeita o inválido", () => {
    expect(normalizeHex("#abc")).toBe("#AABBCC");
    expect(normalizeHex("#c2410c")).toBe("#C2410C");
    expect(normalizeHex("  #C2410C ")).toBe("#C2410C");
    expect(normalizeHex("banana")).toBeNull();
    expect(normalizeHex(null)).toBeNull();
  });

  it("mistura cores nos extremos e no meio", () => {
    expect(mixHex("#000000", "#FFFFFF", 0)).toBe("#000000");
    expect(mixHex("#000000", "#FFFFFF", 1)).toBe("#FFFFFF");
    expect(mixHex("#000000", "#FFFFFF", 0.5)).toBe("#808080");
  });
});

describe("contraste", () => {
  it("luminância e razão seguem a tabela WCAG", () => {
    expect(relativeLuminance("#000000")).toBeCloseTo(0, 5);
    expect(relativeLuminance("#FFFFFF")).toBeCloseTo(1, 5);
    expect(contrastRatio("#000000", "#FFFFFF")).toBeCloseTo(21, 1);
    expect(contrastRatio("#FFFFFF", "#FFFFFF")).toBeCloseTo(1, 5);
    // Simetria: a ordem não importa.
    expect(contrastRatio("#C2410C", "#FBF7F2")).toBeCloseTo(contrastRatio("#FBF7F2", "#C2410C"), 6);
  });

  it("bestTextOn escolhe a opção mais legível", () => {
    expect(bestTextOn("#FFFFFF")).toBe(HOUSE.ink);
    expect(bestTextOn("#17110C")).toBe("#FFFFFF");
  });

  it("ensureContrast escurece cor clara demais sobre fundo claro até AA", () => {
    const fixed = ensureContrast("#F9A825", "#FBF7F2");
    expect(contrastRatio(fixed, "#FBF7F2")).toBeGreaterThanOrEqual(4.5);
    // Continua amarelada: a correção preserva o matiz em vez de pular para preto.
    expect(fixed).not.toBe("#000000");
  });

  it("ensureContrast clareia cor escura demais sobre fundo escuro", () => {
    const fixed = ensureContrast("#23170F", "#17110C");
    expect(contrastRatio(fixed, "#17110C")).toBeGreaterThanOrEqual(4.5);
  });

  it("cor já legível não muda", () => {
    expect(ensureContrast("#C2410C", "#FBF7F2")).toBe("#C2410C");
  });

  it("muted é fração do texto sem cair abaixo de AA", () => {
    const muted = mutedOnSurface("#23170F", "#FBF7F2");
    expect(contrastRatio(muted, "#FBF7F2")).toBeGreaterThanOrEqual(4.5);
    expect(muted).not.toBe("#23170F");
  });
});

describe("paleta da vitrine", () => {
  it("sem marca devolve a paleta da casa, sempre legível", () => {
    const p = resolveStorefrontPalette(undefined);
    expect(p.primary).toBe(HOUSE.ember);
    expect(p.background).toBe(HOUSE.paper);
    expect(contrastRatio(p.text, p.background)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(p.muted, p.background)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(p.action, p.background)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(p.onDark, p.darkSurface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(p.actionOnDark, p.darkSurface)).toBeGreaterThanOrEqual(4.5);
  });

  it("marca com cores válidas aparece na paleta", () => {
    const p = resolveStorefrontPalette({ colors: { primary: "#1B5E20", secondary: "#F9A825", background: "#FFF8E7", text: "#1F1A17" } });
    expect(p.primary).toBe("#1B5E20");
    expect(p.secondary).toBe("#F9A825");
    expect(p.background).toBe("#FFF8E7");
    expect(p.text).toBe("#1F1A17");
  });

  it("primária clara demais vira ação legível sem perder o matiz", () => {
    const p = resolveStorefrontPalette({ colors: { primary: "#FFD54F" } });
    expect(p.primary).toBe("#FFD54F");
    expect(contrastRatio(p.action, p.background)).toBeGreaterThanOrEqual(4.5);
    expect(p.action).not.toBe(HOUSE.ink);
    expect(contrastRatio(p.onAction, p.action)).toBeGreaterThanOrEqual(4.5);
  });

  it("texto da marca ilegível sobre o fundo é corrigido", () => {
    const p = resolveStorefrontPalette({ colors: { primary: "#C2410C", background: "#FFFFFF", text: "#DDDDDD" } });
    expect(contrastRatio(p.text, p.background)).toBeGreaterThanOrEqual(4.5);
    expect(p.text).not.toBe("#DDDDDD");
  });

  it("fundo escuro da marca inverte o texto para claro", () => {
    const p = resolveStorefrontPalette({ colors: { primary: "#E9A23B", background: "#1E130B", text: "#F6EFE6" } });
    expect(contrastRatio(p.text, p.background)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(p.action, p.background)).toBeGreaterThanOrEqual(4.5);
  });

  it("hex inválido cai no fallback da casa", () => {
    const p = resolveStorefrontPalette({ colors: { primary: "verde", background: "#fffzzz" } as never });
    expect(p.primary).toBe(HOUSE.ember);
    expect(p.background).toBe(HOUSE.paper);
  });

  it("toda combinação crítica de texto e botão alcança AA para uma marca escura", () => {
    const p = resolveStorefrontPalette({ colors: { primary: "#123456", background: "#F4F0EA", text: "#201812" } });
    expect(contrastRatio(p.onAction, p.action)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(p.onActionOnDark, p.actionOnDark)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(p.onDarkMuted, p.darkSurface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(p.onSoft, p.soft)).toBeGreaterThanOrEqual(4.5);
  });
});

describe("fontes", () => {
  it("sem marca usa a pilha da casa sem nada externo", () => {
    const f = resolveStorefrontFonts(undefined);
    expect(f.heading).toBe("Fraunces");
    expect(f.body).toBe("Inter");
    expect(f.external).toEqual([]);
    expect(f.headingStack).toContain("var(--font-fraunces)");
  });

  it("fonte da marca entra na pilha com fallback e vira externa", () => {
    const f = resolveStorefrontFonts({ colors: { primary: "#C2410C" }, fonts: { heading: "Playfair Display", body: "Poppins" } });
    expect(f.external).toEqual(["Playfair Display", "Poppins"]);
    expect(f.headingStack).toContain('"Playfair Display"');
    expect(f.headingStack).toContain("Georgia, serif");
    expect(f.bodyStack).toContain('"Poppins"');
  });

  it("Fraunces ou Inter declarados não viram carga externa", () => {
    const f = resolveStorefrontFonts({ colors: { primary: "#C2410C" }, fonts: { heading: "Fraunces", body: "Inter" } });
    expect(f.external).toEqual([]);
  });

  it("nome estranho de fonte cai na casa", () => {
    const f = resolveStorefrontFonts({ colors: { primary: "#C2410C" }, fonts: { heading: "x\";injected{", body: "" } });
    expect(f.heading).toBe("Fraunces");
    expect(f.body).toBe("Inter");
  });
});

describe("catálogo: campos futuros com defesa", () => {
  it("lê categoria, imagem, destaque e etiquetas só quando válidos", () => {
    const full = item({ id: "a", name: "X-tudo", category: " Lanches ", imageUrl: "https://cdn.exemplo.com/x.jpg", featured: true, tags: ["da casa", "  ", "mais pedido"] });
    expect(itemCategory(full)).toBe("Lanches");
    expect(itemImageUrl(full)).toBe("https://cdn.exemplo.com/x.jpg");
    expect(itemImageUrl(item({ id: "local", name: "Foto local", imageUrl: "/demo-media/foto.jpg" }))).toBe("/demo-media/foto.jpg");
    expect(itemFeatured(full)).toBe(true);
    expect(itemTags(full)).toEqual(["da casa", "mais pedido"]);
  });

  it("ignora valores tortos sem quebrar", () => {
    const weird = item({ id: "b", name: "Sem formato" });
    (weird as Record<string, unknown>).category = 42;
    (weird as Record<string, unknown>).imageUrl = "javascript:alert(1)";
    expect(itemImageUrl(item({ id: "proto", name: "Protocolo relativo", imageUrl: "//evil.example/x.jpg" }))).toBeNull();
    (weird as Record<string, unknown>).tags = "da casa";
    expect(itemCategory(weird)).toBeNull();
    expect(itemImageUrl(weird)).toBeNull();
    expect(itemTags(weird)).toEqual([]);
    expect(itemFeatured(weird)).toBe(false);
  });

  it("sem nenhuma categoria devolve grupo único preservando a ordem", () => {
    const groups = groupCatalogItems([item({ id: "1", name: "A" }), item({ id: "2", name: "B" })]);
    expect(groups).toHaveLength(1);
    expect(groups[0].category).toBeNull();
    expect(groups[0].items.map((i) => i.id)).toEqual(["1", "2"]);
  });

  it("agrupa na ordem de aparecimento e manda sem categoria para o fim", () => {
    const groups = groupCatalogItems([
      item({ id: "1", name: "A", category: "Bebidas" }),
      item({ id: "2", name: "B" }),
      item({ id: "3", name: "C", category: "Lanches" }),
      item({ id: "4", name: "D", category: "Bebidas" }),
    ]);
    expect(groups.map((g) => g.category)).toEqual(["Bebidas", "Lanches", null]);
    expect(groups[0].items.map((i) => i.id)).toEqual(["1", "4"]);
    expect(groups[2].items.map((i) => i.id)).toEqual(["2"]);
  });

  it("respeita sortOrder dentro do grupo e mantém o resto estável", () => {
    const groups = groupCatalogItems([
      item({ id: "1", name: "A", category: "Menu" }),
      item({ id: "2", name: "B", category: "Menu", sortOrder: 1 }),
      item({ id: "3", name: "C", category: "Menu", sortOrder: 0 }),
    ]);
    expect(groups[0].items.map((i) => i.id)).toEqual(["3", "2", "1"]);
  });
});

describe("visuais determinísticos", () => {
  it("matiz é estável e varia entre nomes", () => {
    expect(hueFromString("Smash duplo")).toBe(hueFromString("Smash duplo"));
    expect(hueFromString("Smash duplo")).not.toBe(hueFromString("Pudim de leite"));
    expect(hueFromString("qualquer")).toBeGreaterThanOrEqual(0);
    expect(hueFromString("qualquer")).toBeLessThan(360);
  });

  it("iniciais vêm das duas primeiras palavras", () => {
    expect(initialsOf("Smash duplo")).toBe("SD");
    expect(initialsOf("Pudim")).toBe("P");
    expect(initialsOf("  ")).toBe("?");
    expect(initialsOf("pão de queijo")).toBe("PD");
  });
});

describe("template e motion", () => {
  it("aceita só os três templates e cai no balcão", () => {
    expect(resolveTemplate("balcao")).toBe("balcao");
    expect(resolveTemplate("editorial")).toBe("editorial");
    expect(resolveTemplate("vitrine")).toBe("vitrine");
    expect(resolveTemplate("luxo")).toBe("balcao");
    expect(resolveTemplate(undefined)).toBe("balcao");
    expect(resolveTemplate(3)).toBe("balcao");
  });

  it("motion ausente é expressivo; valores tortos também", () => {
    expect(resolveMotion(undefined)).toBe("suave");
    expect(resolveMotion("minimo")).toBe("minimo");
    expect(resolveMotion("suave")).toBe("suave");
    expect(resolveMotion("lento")).toBe("suave");
  });
});

describe("prévia por hash", () => {
  it("hash vazio não muda nada", () => {
    expect(parseStorefrontPreview("")).toEqual({});
    expect(parseStorefrontPreview("#")).toEqual({});
  });

  it("lê template, motion e checkout", () => {
    const p = parseStorefrontPreview("#template=vitrine&motion=minimo&checkout=off");
    expect(p.template).toBe("vitrine");
    expect(p.motion).toBe("minimo");
    expect(p.checkoutEnabled).toBe(false);
  });

  it("cores sem cerquilha ou com ela viram hex válido", () => {
    const p = parseStorefrontPreview("#primary=aa3300&background=%23FFF8E7");
    expect(p.brand?.colors?.primary).toBe("#AA3300");
    expect(p.brand?.colors?.background).toBe("#FFF8E7");
  });

  it("cor inválida não derruba o resto e template torto é ignorado", () => {
    const p = parseStorefrontPreview("#template=hack&primary=verde");
    expect(p.template).toBeUndefined();
    expect(p.brand).toBeUndefined();
  });

  it("fontes só entram quando as duas são válidas", () => {
    const both = parseStorefrontPreview("#heading=Oswald&body=Lato");
    expect(both.brand?.fonts).toEqual({ heading: "Oswald", body: "Lato" });
    const one = parseStorefrontPreview("#heading=Oswald");
    expect(one.brand?.fonts).toBeUndefined();
  });
});
