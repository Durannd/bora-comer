// F10 · N-16: depois de o editor reordenar os slides (os takes ficam na ordem antiga), trocar a foto de um
// slide pelos Detalhes troca o take com a mesma foto, não o take da mesma posição.
import { describe, expect, it } from "vitest";
import { applyPostEdit, takeOfSlide, type EditablePost } from "../convex/lib/postEdit";
import { deriveSlides, isText, renumberSlides } from "../convex/lib/slides";

const takes = [
  { mediaId: "smash", start: 0, end: 3, overlay: "Smash na chapa" },
  { mediaId: "batata", start: 0, end: 3, overlay: "Batata da casa" },
  { mediaId: "salao", start: 0, end: 3, overlay: "Nosso salão" },
];
const base: EditablePost = {
  format: "carrossel",
  title: "Combo",
  hook: "Combo",
  takes,
  caption: "O combo chegou.",
  hashtags: [],
  cta: { channel: "whatsapp", text: "Peça pelo WhatsApp" },
};

/** Como o editor deixa: batata arrastada do slide 2 para o 3; os takes continuam smash, batata, salão. */
function reordered(): EditablePost {
  const slides = deriveSlides({ ...base, takes: takes.map((t) => ({ ...t, kind: "image" as const })) }).slides;
  const [s0, s1, s2, ...rest] = slides;
  return { ...base, slides: [s0, s2, s1, ...rest] };
}

describe("N-16: Melhorar pelos Detalhes depois de reordenar", () => {
  it("o take certo é o da foto do slide", () => {
    const p = reordered();
    expect(takeOfSlide(p.takes, p.slides!, 2)).toBe(1);
    expect(takeOfSlide(p.takes, p.slides!, 0)).toBe(0);
  });

  it("troca a batata nos slides e nos takes, sem apagar o salão", () => {
    const r = applyPostEdit(reordered(), { onde: "3", mediaId: "batata-ajustada" });
    if ("erro" in r) throw new Error(r.erro);
    expect(r.patch.takes?.map((t) => t.mediaId)).toEqual(["smash", "batata-ajustada", "salao"]);
    expect(r.patch.slides?.[2].mediaId).toBe("batata-ajustada");
    expect(r.patch.slides?.[1].mediaId).toBe("salao");
  });

  it("N-17: arrastar renumera o 2/4 de cada slide", () => {
    const numbers = (p: EditablePost) => renumberSlides(p.slides!).map((s) => s.layers.filter(isText).find((l) => l.role === "numero")?.text);
    // A capa não tem número.
    expect(numbers(reordered())).toEqual([undefined, "2/4", "3/4", "4/4"]);
  });

  it("sem reordenar, continua pela posição", () => {
    const p = { ...base, slides: deriveSlides({ ...base, takes: takes.map((t) => ({ ...t, kind: "image" as const })) }).slides };
    const r = applyPostEdit(p, { onde: "2", mediaId: "batata-ajustada" });
    if ("erro" in r) throw new Error(r.erro);
    expect(r.patch.takes?.map((t) => t.mediaId)).toEqual(["smash", "batata-ajustada", "salao"]);
  });
});
