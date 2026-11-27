import { describe, expect, it } from "vitest";
import {
  coverRect,
  deriveSlides,
  duplicateSlide,
  historyOf,
  LIMITS,
  moveItem,
  normalizeSlides,
  parseHashtags,
  pushHistory,
  redo,
  snap,
  textLayer,
  undo,
  validateSlides,
  wrapLines,
  type Slide,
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
    expect(slides[0].layers[0].text).toBe("O smash que estala");
    expect(slides[1].layers[0].text).toBe("Queijo puxando");
    expect(slides[1].frameAt).toBe(2.5);
    expect(slides[2].layers).toHaveLength(0);
    expect(validateSlides(slides)).toBeNull();
  });

  it("reel: só a capa 9:16 com o gancho", () => {
    const { aspect, slides } = deriveSlides({ format: "reel", hook: "Fila na porta", takes });
    expect(aspect).toBe("9:16");
    expect(slides).toHaveLength(1);
    expect(slides[0].layers[0].text).toBe("Fila na porta");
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
    const layers = Array.from({ length: 7 }, (_, i) => textLayer("x", {}, `l${i}`));
    expect(validateSlides([{ ...base, layers }])).toMatch(/6 textos/);
    expect(validateSlides([{ ...base, layers: [textLayer("a".repeat(221), {}, "a")] }])).toMatch(/220/);
  });

  it("rejeita cor inválida, slide vazio e ids repetidos", () => {
    expect(validateSlides([{ ...base, layers: [textLayer("x", { color: "red" }, "a")] }])).toMatch(/cor/);
    expect(validateSlides([{ layers: [] }])).toMatch(/foto/);
    expect(validateSlides([{ ...base, layers: [textLayer("x", {}, "a"), textLayer("y", {}, "a")] }])).toMatch(/repetido/);
  });

  it("prende posição/tamanho nas faixas e não cria chaves undefined", () => {
    const [s] = normalizeSlides([{ mediaId: "m1", layers: [{ ...textLayer("x", {}, "a"), x: 2, y: -1, size: 1, weight: 900, maxWidth: undefined }] }]);
    const l = s.layers[0];
    expect([l.x, l.y, l.size, l.weight]).toEqual([1, 0, 0.16, 800]);
    expect("maxWidth" in l).toBe(false);
    expect("frameAt" in s).toBe(false);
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
    expect(copy.layers[0].text).toBe("x");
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
