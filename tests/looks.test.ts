import { describe, expect, it } from "vitest";
import {
  contrastOf,
  deriveStyledSlides,
  LOOK_IDS,
  lookPalette,
  lookScene,
  lookSlots,
  nextLook,
  pickLook,
  restyleSlides,
  slidesLook,
} from "../convex/lib/looks";
import { deriveSlides, normalizeSlides, slideTexts, validateSlides, type TextLayer } from "../convex/lib/slides";

// "Sob medida" (autoral) não é molde: a composição é testada em arte.test.ts.
const MOLDES = LOOK_IDS.filter((id) => id !== "classico" && id !== "autoral");

const takes = [
  { mediaId: "m1", start: 0, overlay: "", kind: "image" as const },
  { mediaId: "m2", start: 0, overlay: "Crosta dourada na chapa", kind: "image" as const },
];
const post = { format: "carrossel" as const, hook: "O smash que estala na chapa", takes, cta: { text: "Peça no WhatsApp" } };
const unbreak = (t: string) => t.replace(/\s*\n\s*/g, " ");

describe("pickLook: a Nina escolhe pelo objetivo, nicho e conteúdo", () => {
  it("oferta → comanda; cardápio de comida → quadro; bastidor → colagem; educativo → editorial", () => {
    expect(pickLook({ text: "Combo smash + batata por R$ 29" }).id).toBe("comanda");
    expect(pickLook({ text: "Cardápio do dia: costela", niche: "hamburgueria" }).id).toBe("quadro");
    expect(pickLook({ text: "Cardápio novo", niche: "pet shop" }).id).not.toBe("quadro");
    expect(pickLook({ text: "6h da manhã", kind: "bastidores" }).id).toBe("colagem");
    expect(pickLook({ text: "3 erros", kind: "educativo" }).id).toBe("editorial");
    expect(pickLook({ text: "Repara nessa crosta", kind: "vitrine" }).id).toBe("rabisco");
    expect(pickLook({ text: "Smash duplo", kind: "vitrine", objective: "alcance" }).id).toBe("bloco");
    expect(pickLook({ text: "Smash duplo", kind: "vitrine" }).id).toBe("recorte");
  });

  it("sempre registra um motivo", () => {
    for (const text of ["promo", "bastidor", "qualquer coisa"]) expect(pickLook({ text }).reason.length).toBeGreaterThan(20);
  });
});

describe("contraste AA do texto principal em todo estilo e cor de marca", () => {
  const accents = [undefined, "#c2410c", "#f5e663", "#1a1a1a", "#2f7d4f", "#e9a23b", "#ffffff"];
  it.each(MOLDES)("%s", (id) => {
    for (const accent of accents) {
      const p = lookPalette(id, accent);
      expect(contrastOf(p.text, p.surface), `${id} ${accent}`).toBeGreaterThanOrEqual(4.5);
      for (const part of ["capa", "miolo", "cta"] as const) {
        const slots = lookSlots(id, part, p, "Texto de exemplo");
        for (const role of ["titulo", "corpo", "cta"] as const) {
          const slot = slots[role]!;
          // Bloco: o texto fica no bloco escuro de baixo (surface = tinta).
          expect(contrastOf(slot.color, p.surface), `${id} ${accent} ${part} ${role}`).toBeGreaterThanOrEqual(4.5);
        }
      }
      if (id === "recorte") expect(contrastOf(p.onAccent, p.accent)).toBeGreaterThanOrEqual(3);
    }
  });
});

describe("restyleSlides", () => {
  it("não muda o texto (só a quebra), grava o estilo em todos os slides e tira o véu do Clássico", () => {
    const base = deriveSlides(post).slides;
    const styled = restyleSlides(base, "comanda", { brand: "Bora Comer" });
    expect(styled.every((s) => s.look?.id === "comanda")).toBe(true);
    expect(styled.map((s) => s.look?.part)).toEqual(["capa", "miolo", "cta"]);
    expect(slideTexts(styled[0]).map(unbreak)).toEqual(slideTexts(base[0]).map(unbreak));
    expect(styled[2].layers.some((l) => l.kind === "forma")).toBe(false);
    expect(validateSlides(normalizeSlides(styled))).toBeNull();
  });

  it("voltar ao Clássico devolve o véu e as posições originais", () => {
    const base = deriveSlides(post).slides;
    const back = restyleSlides(restyleSlides(base, "bloco"), "classico");
    expect(slidesLook(back)).toBe("classico");
    expect(back[2].layers.some((l) => l.kind === "forma" && l.role === "veu")).toBe(true);
    const title = (s: typeof back) => s[0].layers.find((l): l is TextLayer => l.kind === "texto" && l.role === "titulo")!;
    expect({ x: title(back).x, y: title(back).y, size: title(back).size }).toEqual({ x: title(base).x, y: title(base).y, size: title(base).size });
  });

  it("camada travada mantém posição e tamanho; camada do dono (sem papel) fica intacta", () => {
    const base = deriveSlides(post).slides;
    const t = base[0].layers[0] as TextLayer;
    base[0].layers[0] = { ...t, locked: true, x: 0.3, y: 0.2 };
    base[0].layers.push({ id: "dono", kind: "texto", text: "Só hoje", x: 0.1, y: 0.1, size: 0.05, weight: 700, color: "#ffffff", align: "left" });
    const styled = restyleSlides(base, "editorial");
    const locked = styled[0].layers[0] as TextLayer;
    expect([locked.x, locked.y, locked.size]).toEqual([0.3, 0.2, t.size]);
    expect(styled[0].layers.find((l) => l.id === "dono")).toEqual(base[0].layers.find((l) => l.id === "dono"));
  });

  it("deriveStyledSlides usa o estilo e o nome do negócio gravados no post", () => {
    const { slides } = deriveStyledSlides({ ...post, look: { id: "editorial", brand: "Bora Comer" } });
    expect(slides[0].look).toMatchObject({ id: "editorial", brand: "Bora Comer", n: 1 });
    expect(deriveStyledSlides({ ...post, look: { id: "classico" } }).slides[0].look).toBeUndefined();
  });
});

describe("lookScene", () => {
  it("é determinística (preview, exportação e servidor batem) e põe a foto na moldura", () => {
    for (const id of MOLDES) {
      const input = { look: { id, part: "capa" as const, n: 2 }, W: 1080, H: 1350, title: "Smash duplo", hasPhoto: true };
      expect(lookScene(input)).toEqual(lookScene(input));
      expect(lookScene(input).under.some((m) => m.t === "photo"), id).toBe(true);
    }
  });

  it("o que o estilo escreve sozinho é vocabulário fixo ou o próprio título", () => {
    for (const id of LOOK_IDS) {
      const scene = lookScene({ look: { id, part: "capa", n: 3, brand: "Bora Comer" }, W: 1080, H: 1350, title: "Smash duplo", hasPhoto: true });
      for (const m of [...scene.under, ...scene.over])
        if (m.t === "label") expect(m.text, id).toMatch(/^(BORA COMER|COMANDA|Nº 03|PEDIDO Nº 003|SMASH|DUPLO)$/);
    }
  });
});

describe("nextLook (\"muda o estilo\" no chat)", () => {
  it("entende o nome e o pedido; sem pista, vai para o próximo", () => {
    expect(nextLook("classico", "coloca no estilo comanda")).toBe("comanda");
    expect(nextLook("classico", "deixa mais moderno")).toBe("bloco");
    expect(nextLook("bloco", "mais moderno")).toBe("recorte");
    expect(nextLook("classico", "mais elegante")).toBe("editorial");
    expect(nextLook("editorial")).toBe("recorte");
    expect(nextLook("quadro")).toBe("autoral");
    expect(nextLook("classico", "quero algo mais profissional")).toBe("autoral");
    expect(nextLook("autoral")).toBe("editorial");
  });
});
