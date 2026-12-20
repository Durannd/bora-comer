import { describe, expect, it } from "vitest";
import { comporArte, corViva, type CenaArte } from "../convex/lib/arte";
import { arteDoPost } from "../convex/lib/arteDoPost";
import { ESTILOS, razao, type Estilo } from "../convex/lib/direcao";
import { medidaDaIa } from "../convex/lib/medida";
import { deriveStyledSlides, restyleSlides } from "../convex/lib/looks";
import { normalizeSlides, slideTexts, validateSlides, type ImageLayer, type Slide, type TextLayer } from "../convex/lib/slides";

const foco = { x: 0.2, y: 0.25, w: 0.55, h: 0.5 };
const cena = (n: number, texto: string, extra: Partial<CenaArte> = {}): CenaArte => ({ mediaId: `m${n}`, foco, perto: { x: 0.4, y: 0.5 }, texto, ...extra });
const cenas = [cena(1, "Sua lista de Natal ainda está incompleta?"), cena(2, "Práticas e organizadas"), cena(3, "Tecido japonês"), cena(3, "Feito à mão"), cena(4, "Cabe na bolsa")];
const textos = (s: Slide) => s.layers.filter((l): l is TextLayer => l.kind === "texto");
/** Desenho do slide sem os textos: onde ficam as fotos e com que recorte. */
const desenho = (s: Slide) => JSON.stringify(s.layers.filter((l): l is ImageLayer => l.kind === "imagem").map((l) => [l.x, l.y, l.w, l.h, l.modo]));
const sementes = Array.from({ length: 25 }, (_, i) => i * 7919 + 1);

describe("composição Sob medida", () => {
  it.each(ESTILOS)("%s: válida, sem molde repetido ao lado e com todos os textos", (estilo: Estilo) => {
    for (const semente of sementes) {
      const slides = comporArte({ estilo, cenas, cta: "Chama no WhatsApp", marca: "Quimie", handle: "@tanaka.presentes", cor: "#a3161f", semente });
      expect(slides).toHaveLength(6);
      expect(validateSlides(normalizeSlides(slides))).toBeNull();
      const tudo = slides.flatMap((s) => textos(s).map((t) => t.text));
      for (const t of [...cenas.map((c) => c.texto), "Chama no WhatsApp"]) expect(tudo, `${estilo} ${semente}`).toContain(t);
      slides.forEach((s, i) => i && expect(`${desenho(s)}|${s.mediaId}`, `${estilo} ${semente} slide ${i + 1}`).not.toBe(`${desenho(slides[i - 1])}|${slides[i - 1].mediaId}`));
      for (const s of slides) for (const t of textos(s)) {
        // Frase deitada na lateral: largura e altura trocam de lugar (slide 4:5).
        const [w, h] = t.rotation === 270 ? [t.estilo!.h / 0.8, t.maxWidth! * 0.8] : [t.maxWidth!, t.estilo!.h];
        expect(t.x - w / 2).toBeGreaterThanOrEqual(0);
        expect(t.x + w / 2).toBeLessThanOrEqual(1);
        expect(t.y - h / 2).toBeGreaterThanOrEqual(0);
        expect(t.y + h / 2).toBeLessThanOrEqual(1.0001);
      }
    }
  });

  it("texto sobre cor chapada tem contraste em qualquer cor de marca", () => {
    for (const estilo of ESTILOS) for (const cor of [undefined, "#a3161f", "#f5e663", "#ffffff", "#111111", "#7fb3d5"]) for (const semente of sementes.slice(0, 8))
      for (const s of comporArte({ estilo, cenas, cta: "Peça aqui", marca: "Casa", semente, cor })) {
        if (s.layers.some((l) => l.kind === "forma" && l.grad)) continue;
        for (const t of textos(s)) {
          const i = s.layers.indexOf(t);
          const atras = s.layers.slice(0, i).reverse().find((l) => "h" in l && l.h > 0.02 && Math.abs(l.x - t.x) < l.w / 2 && Math.abs(l.y - t.y) < l.h / 2);
          if (atras?.kind === "imagem") continue;
          expect(razao(t.color, atras?.kind === "forma" ? atras.fill : s.bg!), `${estilo} ${cor} ${t.role}`).toBeGreaterThanOrEqual(t.role === "corpo" || t.role === "titulo" || t.role === "cta" ? 3 : 4.4);
        }
      }
  });

  it("foto única, sem foto, vídeo e foto sem medida não quebram", () => {
    for (const estilo of ESTILOS) for (const semente of sementes) {
      const uma = comporArte({ estilo, cenas: [cena(1, "Só hoje")], cta: "Vem", semente });
      expect(uma).toHaveLength(1);
      expect(textos(uma[0]).some((t) => t.role === "arrasta" || t.role === "numero")).toBe(false);
      const misto = comporArte({ estilo, cenas: [cena(1, "", { video: true, foco: undefined }), { texto: "Sem foto" }, cena(2, "", { foco: undefined })], cta: "Vem", semente });
      expect(validateSlides(normalizeSlides(misto))).toBeNull();
    }
  });

  it("trocar para um molde e voltar mantém os textos", () => {
    const post = { format: "carrossel" as const, hook: "O smash que estala", takes: [{ mediaId: "a", start: 0, overlay: "", kind: "image" as const }, { mediaId: "b", start: 0, overlay: "Crosta dourada", kind: "image" as const }], cta: { text: "Peça no WhatsApp" } };
    const arte = deriveStyledSlides({ ...post, look: { id: "autoral", brand: "Bora Comer", arte: { estilo: "revista", semente: 3, focos: { a: foco } } } }).slides;
    const molde = restyleSlides(arte, "editorial", { brand: "Bora Comer" });
    expect(molde.every((s) => !s.arte && s.layers.every((l) => !(l.kind === "imagem") && !(l.kind === "texto" && l.estilo)))).toBe(true);
    const volta = restyleSlides(molde, "autoral", { brand: "Bora Comer" });
    const limpo = (ss: Slide[]) => ss.map((s) => slideTexts(s).join(" ").replace(/\s+/g, " "));
    for (const t of ["O smash que estala", "Crosta dourada", "Peça no WhatsApp"]) for (const v of [arte, molde, volta]) expect(limpo(v).join(" | ")).toContain(t);
  });
});

describe("o que a foto decide", () => {
  it("cor vem do produto; branco, preto e cinza não viram cor da casa", () => {
    expect(corViva(["#f4f4f2", "#a3161f", "#222222"])).toBe("#a3161f");
    expect(corViva(["#f4f4f2", "#808080", undefined])).toBeUndefined();
  });
  it("medida torta da IA é descartada, não usada", () => {
    expect(medidaDaIa({ assunto: [100, 200, 900, 800], perto: [500, 500], cores: ["#A3161F", "vermelho", "#123"] })).toEqual({ foco: { x: 0.2, y: 0.1, w: 0.6, h: 0.8 }, perto: { x: 0.5, y: 0.5 }, cores: ["#a3161f"] });
    expect(medidaDaIa({ assunto: [100, 200, 900], perto: [50, 50], cores: "x" })).toEqual({});
    expect(medidaDaIa({ assunto: [100, 200, 900, 800], perto: [950, 50] }).perto).toBeUndefined();
  });
  it("não repete o estilo do último post e obedece ao pedido do dono", () => {
    for (const ultimo of ESTILOS) expect(arteDoPost({ chave: "x", nicho: "presentes", textos: ["Natal"], midias: [], recentes: [ultimo] }).arte.estilo).not.toBe(ultimo);
    expect(arteDoPost({ chave: "x", nicho: "presentes", textos: [], midias: [], recentes: ["revista"], pedido: "quero estilo revista" }).arte.estilo).toBe("revista");
  });
});
