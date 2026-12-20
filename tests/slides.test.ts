import { describe, expect, it } from "vitest";
import {
  coverRect,
  deriveSlides,
  duplicateSlide,
  historyOf,
  imageLayer,
  LIMITS,
  moveItem,
  normalizeRotation,
  normalizeSlides,
  parseHashtags,
  pushHistory,
  redo,
  shapeLayer,
  slideMediaIds,
  slideTexts,
  snap,
  stickerLayer,
  textLayer,
  undo,
  validateSlides,
  wrapLines,
  type ImageLayer,
  type Layer,
  type ShapeKind,
  type ShapeLayer,
  type Slide,
  type StickerLayer,
  type TextLayer,
} from "../convex/lib/slides";

const takes = [
  { mediaId: "m1", start: 0, overlay: "", kind: "image" as const },
  { mediaId: "m2", start: 2.5, overlay: "Queijo puxando", kind: "video" as const },
  { mediaId: "m3", start: 0, overlay: "", kind: "image" as const },
];

describe("deriveSlides", () => {
  it("carrossel: um slide por corte, capa com o gancho e overlay como texto", () => {
    const { aspect, slides } = deriveSlides({ format: "carrossel", hook: "O smash que estala", takes });
    expect(aspect).toBe("4:5");
    expect(slides).toHaveLength(3);
    expect(slides[0].mediaId).toBe("m1");
    // Título quebrado em linhas balanceadas ("\n"); o texto é o mesmo.
    expect((slides[0].layers[0] as TextLayer).text.replace(/\n/g, " ")).toBe("O smash que estala");
    expect((slides[1].layers[0] as TextLayer).text).toBe("Queijo puxando");
    expect(slides[1].frameAt).toBe(2.5);
    // Sem texto do corte: só a numeração.
    expect(slides[2].layers.map((l) => (l as TextLayer).text)).toEqual(["3/3"]);
    expect(validateSlides(slides)).toBeNull();
  });

  it("carrossel com chamada: capa com 'arrasta', numeração e último slide de CTA, até 10 slides", () => {
    const { slides } = deriveSlides({ format: "carrossel", hook: "O smash que estala", takes, cta: { text: "Peça no WhatsApp" } });
    expect(slides).toHaveLength(4);
    expect(slides[0].layers.map((l) => (l as TextLayer).text)).toContain("Arrasta pro lado →");
    expect(slides[1].layers.map((l) => (l as TextLayer).text)).toContain("2/4");
    const last = slides[3].layers.filter((l): l is TextLayer => l.kind === "texto").map((l) => l.text.replace(/\n/g, " "));
    expect(last).toContain("Peça no WhatsApp");
    expect(last).toContain("4/4");
    expect(validateSlides(normalizeSlides(slides))).toBeNull();
    expect(JSON.stringify(slides)).not.toContain("null");
    const many = Array.from({ length: 14 }, (_, i) => ({ mediaId: `m${i}`, start: 0, overlay: "x" }));
    expect(deriveSlides({ format: "carrossel", hook: "", takes: many, cta: { text: "Peça" } }).slides).toHaveLength(LIMITS.slides);
  });

  it("foto: só a capa, sem numeração nem slide de CTA (2+ imagens virariam carrossel)", () => {
    const { slides } = deriveSlides({ format: "foto", hook: "Fila na porta", takes: takes.slice(0, 1), cta: { text: "Peça" } });
    expect(slides).toHaveLength(1);
    expect(slides[0].layers).toHaveLength(1);
  });

  it("reel: só a capa 9:16 com o gancho", () => {
    const { aspect, slides } = deriveSlides({ format: "reel", hook: "Fila na porta", takes });
    expect(aspect).toBe("9:16");
    expect(slides).toHaveLength(1);
    expect((slides[0].layers[0] as TextLayer).text).toBe("Fila na porta");
  });

  it("sem mídia usa fundo sólido e limita a 10 slides", () => {
    expect(deriveSlides({ format: "carrossel", hook: "Oi", takes: [] }).slides[0].bg).toBeTruthy();
    const many = Array.from({ length: 14 }, (_, i) => ({ mediaId: `m${i}`, start: 0, overlay: "x" }));
    expect(deriveSlides({ format: "carrossel", hook: "", takes: many }).slides).toHaveLength(LIMITS.slides);
  });
});

describe("validateSlides / normalizeSlides", () => {
  const base: Slide = { mediaId: "m1", layers: [textLayer("Oi", {}, "a")] };

  it("rejeita excesso de slides, camadas e texto longo", () => {
    expect(validateSlides([])).toMatch(/pelo menos/);
    expect(validateSlides(Array.from({ length: 11 }, () => base))).toMatch(/10 slides/);
    const layers = Array.from({ length: LIMITS.layers + 1 }, (_, i) => textLayer("x", {}, `l${i}`));
    expect(validateSlides([{ ...base, layers }])).toMatch(/28 elementos/);
    expect(validateSlides([{ ...base, layers: layers.slice(0, LIMITS.layers) }])).toBeNull();
    expect(validateSlides([{ ...base, layers: [textLayer("a".repeat(221), {}, "a")] }])).toMatch(/220/);
  });

  it("rejeita cor inválida, slide vazio e ids repetidos", () => {
    expect(validateSlides([{ ...base, layers: [textLayer("x", { color: "red" }, "a")] }])).toMatch(/cor/);
    expect(validateSlides([{ layers: [] }])).toMatch(/foto/);
    expect(validateSlides([{ ...base, layers: [textLayer("x", {}, "a"), textLayer("y", {}, "a")] }])).toMatch(/repetido/);
  });

  it("prende posição/tamanho nas faixas e não cria chaves undefined", () => {
    const [s] = normalizeSlides([{ mediaId: "m1", layers: [{ ...textLayer("x", {}, "a"), x: 2, y: -1, size: 1, weight: 900, maxWidth: undefined }] }]);
    const l = s.layers[0] as TextLayer;
    expect([l.x, l.y, l.size, l.weight]).toEqual([1, 0, 0.16, 800]);
    expect("maxWidth" in l).toBe(false);
    expect("frameAt" in s).toBe(false);
  });

  it("post antigo (só textos, sem rotation/font) continua válido e igual", () => {
    const old = { mediaId: "m1", layers: [{ id: "a", kind: "texto" as const, text: "Oi", x: 0.5, y: 0.5, size: 0.06, weight: 800, color: "#ffffff", align: "center" as const }] };
    const [s] = normalizeSlides([old]);
    expect(s).toEqual(old);
    expect(validateSlides([s])).toBeNull();
  });
});

describe("camadas novas (forma, imagem, figurinha)", () => {
  const slide = (layers: Layer[]): Slide => ({ bg: "#23170f", layers });

  it("fábricas geram camadas válidas e a ordem do array é preservada", () => {
    const layers = [shapeLayer("faixa", {}, "f"), imageLayer("m2", {}, "i"), stickerLayer("🔥", {}, "s"), textLayer("Oi", {}, "t")];
    const [s] = normalizeSlides([slide(layers)]);
    expect(s.layers.map((l) => l.kind)).toEqual(["forma", "imagem", "figurinha", "texto"]);
    expect(validateSlides([s])).toBeNull();
  });

  it("normaliza giro, tamanhos e opacidade nas faixas", () => {
    const [s] = normalizeSlides([
      slide([
        shapeLayer("circulo", { w: 9, h: 0, rotation: -90, opacity: 3, radius: 2 }, "f"),
        imageLayer("m2", { w: 0.001, rotation: 725 }, "i"),
        stickerLayer("  ⭐ ", { size: 5, rotation: 360 }, "s"),
        textLayer("Oi", { rotation: 450 }, "t"),
      ]),
    ]);
    const [f, i, st, t] = s.layers as [ShapeLayer, ImageLayer, StickerLayer, TextLayer];
    expect([f.w, f.h, f.rotation, f.opacity, f.radius]).toEqual([1.6, 0.03, 270, 1, 0.5]);
    expect([i.w, i.rotation]).toEqual([0.03, 5]);
    expect([st.emoji, st.size, st.rotation]).toEqual(["⭐", 0.6, 0]);
    expect(t.rotation).toBe(90);
  });

  it("remove campos de outro tipo (o validator do Convex recusaria) e chaves undefined", () => {
    const dirty = { ...stickerLayer("🔥", {}, "s"), text: "intruso", w: 0.5, locked: false, rotation: undefined } as unknown as StickerLayer;
    const [s] = normalizeSlides([slide([dirty])]);
    expect(Object.keys(s.layers[0]).sort()).toEqual(["emoji", "id", "kind", "size", "x", "y"]);
  });

  it("rejeita cor de forma inválida, figurinha vazia e foto sem mídia", () => {
    expect(validateSlides([slide([shapeLayer("selo", { fill: "laranja" }, "f")])])).toMatch(/cor/);
    expect(validateSlides([slide([stickerLayer("  ", {}, "s")])])).toMatch(/figurinha/);
    expect(validateSlides([slide([stickerLayer("x".repeat(17), {}, "s")])])).toMatch(/figurinha/);
    // Texto livre como "figurinha" escaparia da trava anti-promessa: só vale a grade de emojis.
    expect(validateSlides([slide([stickerLayer("FRETE GRÁTIS", {}, "s")])])).toMatch(/figurinha/);
    expect(validateSlides([slide([stickerLayer("🌶️", {}, "s")])])).toBeNull();
    expect(validateSlides([slide([imageLayer("", {}, "i")])])).toMatch(/mídia/);
    expect(validateSlides([slide([shapeLayer("estrela" as ShapeKind, {}, "f")])])).toMatch(/forma/);
  });

  it("slideTexts só lê textos e slideMediaIds junta fundo + fotos sobrepostas", () => {
    const s: Slide = { mediaId: "m1", layers: [stickerLayer("🔥", {}, "s"), textLayer("Oi", {}, "t"), imageLayer("m2", {}, "i"), imageLayer("m1", {}, "j")] };
    expect(slideTexts(s)).toEqual(["Oi"]);
    expect(slideMediaIds(s)).toEqual(["m1", "m2"]);
  });

  it("normalizeRotation fica em [0, 360)", () => {
    expect([normalizeRotation(-45), normalizeRotation(360), normalizeRotation(359.999), normalizeRotation(Number.NaN)]).toEqual([315, 0, 0, 0]);
  });

  it("duplicateSlide copia todos os tipos com ids novos", () => {
    let n = 0;
    const copy = duplicateSlide(slide([shapeLayer("retangulo", {}, "a"), stickerLayer("🍔", {}, "b")]), () => `n${n++}`);
    expect(copy.layers.map((l) => l.id)).toEqual(["n0", "n1"]);
    expect(copy.layers[0].kind).toBe("forma");
  });
});

describe("geometria", () => {
  it("snap encosta no centro só perto da guia", () => {
    expect(snap(0.51)).toEqual({ value: 0.5, guide: 0.5 });
    expect(snap(0.6)).toEqual({ value: 0.6, guide: null });
    expect(snap(1.4).value).toBe(1);
  });

  it("coverRect corta a sobra da foto horizontal num slide vertical", () => {
    const r = coverRect(2000, 1000, 1080, 1350);
    expect(r.sh).toBeCloseTo(1000);
    expect(r.sw).toBeCloseTo(800);
    expect(r.sx).toBeCloseTo(600);
    expect(r.sy).toBeCloseTo(0);
  });

  it("wrapLines quebra por palavra e respeita \\n", () => {
    const measure = (s: string) => s.length * 10;
    expect(wrapLines("um dois tres quatro", 90, measure)).toEqual(["um dois", "tres", "quatro"]);
    expect(wrapLines("a\nb", 500, measure)).toEqual(["a", "b"]);
    expect(wrapLines("palavragigante", 20, measure)).toEqual(["palavragigante"]);
  });
});

describe("edição", () => {
  it("moveItem reordena e ignora índices inválidos", () => {
    expect(moveItem(["a", "b", "c"], 0, 2)).toEqual(["b", "c", "a"]);
    const list = ["a"];
    expect(moveItem(list, 0, 3)).toBe(list);
  });

  it("duplicateSlide gera ids novos", () => {
    let n = 0;
    const copy = duplicateSlide({ mediaId: "m1", layers: [textLayer("x", {}, "a")] }, () => `n${n++}`);
    expect(copy.layers[0].id).toBe("n0");
    expect((copy.layers[0] as TextLayer).text).toBe("x");
  });

  it("histórico desfaz e refaz; nova edição limpa o futuro", () => {
    let h = historyOf(1);
    h = pushHistory(h, 2);
    h = pushHistory(h, 3);
    h = undo(h);
    expect(h.present).toBe(2);
    h = redo(h);
    expect(h.present).toBe(3);
    h = pushHistory(undo(h), 9);
    expect(h.future).toEqual([]);
    expect(undo(historyOf(1)).present).toBe(1);
    expect(pushHistory(historyOf(0), 1, 2).past.length).toBeLessThanOrEqual(2);
  });

  it("parseHashtags limpa, deduplica e adiciona #", () => {
    expect(parseHashtags("#smash, curitiba  #smash hambúrguer!")).toEqual(["#smash", "#curitiba", "#hambúrguer"]);
  });
});
