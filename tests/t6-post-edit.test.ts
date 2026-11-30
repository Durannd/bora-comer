// QA-T6 · edição do post pela conversa (lógica pura): slide ↔ corte, hashtags, chamada, foto, ordem,
// remover, encurtar e a trava de instrução interna no texto do dono.
import { describe, expect, it } from "vitest";
import { dropToolTalk, isToolTalk } from "../convex/lib/chatGuards";
import { applyPostEdit, pickMedia, sceneIndex, type EditablePost } from "../convex/lib/postEdit";
import { deriveSlides } from "../convex/lib/slides";

const takes = [
  { mediaId: "m1", start: 0, end: 3, overlay: "Smash na chapa" },
  { mediaId: "m2", start: 0, end: 3, overlay: "Batata da casa" },
  { mediaId: "m3", start: 0, end: 3, overlay: "Milkshake gelado" },
];
const combo: EditablePost = {
  format: "carrossel",
  title: "Combo da semana",
  hook: "Combo da semana",
  takes,
  caption: "O combo chegou. Peça pelo WhatsApp!",
  hashtags: ["#curitiba", "#hamburguer"],
  cta: { channel: "whatsapp", text: "Peça pelo WhatsApp" },
};
const withSlides = (): EditablePost => ({ ...combo, slides: deriveSlides({ ...combo, takes: takes.map((t) => ({ ...t, kind: "image" as const })) }).slides });
const ok = (r: ReturnType<typeof applyPostEdit>) => {
  if ("erro" in r) throw new Error(r.erro);
  return r;
};

describe("T6 · onde: slide/cena pelo jeito que o dono fala", () => {
  it("número, ordinal, capa e chamada", () => {
    expect(sceneIndex(combo, "2")).toBe(1);
    expect(sceneIndex(combo, "2º")).toBe(1);
    expect(sceneIndex(combo, "segundo slide")).toBe(1);
    expect(sceneIndex(combo, "capa")).toBe("capa");
    expect(sceneIndex(combo, "chamada")).toBe(3); // 3 cortes + o slide da chamada
    expect(sceneIndex(combo, "9")).toBeNull();
  });
});

describe("T6 · applyPostEdit", () => {
  it("texto do 2º slide: o corte e a camada do slide mudam, o resto fica", () => {
    const r = ok(applyPostEdit(withSlides(), { onde: "2", texto: "Batata rústica crocante" }));
    expect(r.patch.takes![1].overlay).toBe("Batata rústica crocante");
    expect(r.patch.takes![0].overlay).toBe("Smash na chapa");
    expect(r.patch.slides![1].layers.some((l) => l.kind === "texto" && l.text.replace(/\n/g, " ") === "Batata rústica crocante")).toBe(true);
    expect(r.changes[0]).toBe("Slide 2: “Batata da casa” → “Batata rústica crocante”");
    expect(r.screen).toBe(true);
  });

  it("tira o texto da capa (gancho) e do slide", () => {
    const r = ok(applyPostEdit(withSlides(), { onde: "capa", tirar_texto: true }));
    expect(r.patch.hook).toBe("");
    expect(r.patch.slides![0].layers.some((l) => l.kind === "texto" && l.role === "titulo")).toBe(false);
  });

  it("hashtags: tira, põe e não duplica; tirar a que não existe é erro", () => {
    const r = ok(applyPostEdit(combo, { hashtags_tirar: "#hamburguer", hashtags_por: "smashburger #curitiba" }));
    expect(r.patch.hashtags).toEqual(["#curitiba", "#smashburger"]);
    expect(applyPostEdit(combo, { hashtags_tirar: "#pizza" })).toHaveProperty("erro");
    expect(r.screen).toBe(false);
  });

  it("chamada: WhatsApp → iFood troca o texto, a legenda que repetia e o slide da chamada", () => {
    const r = ok(applyPostEdit(withSlides(), { chamada_canal: "ifood" }));
    expect(r.patch.cta).toEqual({ channel: "ifood", text: "Peça no iFood" });
    expect(r.patch.caption).toBe("O combo chegou. Peça no iFood!");
    const cta = r.patch.slides!.at(-1)!.layers.find((l) => l.kind === "texto" && l.role === "cta");
    expect(cta && cta.kind === "texto" && cta.text.replace(/\n/g, " ")).toBe("Peça no iFood");
  });

  it("foto: troca a mídia do corte e do slide (sem o caminho velho)", () => {
    const r = ok(applyPostEdit(withSlides(), { onde: "2", mediaId: "m9", mediaKind: "image" }));
    expect(r.patch.takes![1].mediaId).toBe("m9");
    expect(r.patch.slides![1].mediaId).toBe("m9");
    expect(r.patch.slides![1].publicPath).toBeUndefined();
  });

  it("mover e remover renumeram os slides; a chamada fica no fim", () => {
    const moved = ok(applyPostEdit(withSlides(), { onde: "2", mover_para: 1 }));
    expect(moved.patch.takes!.map((t) => t.overlay)).toEqual(["Batata da casa", "Smash na chapa", "Milkshake gelado"]);
    const removed = ok(applyPostEdit(withSlides(), { onde: "3", remover: true }));
    expect(removed.patch.takes).toHaveLength(2);
    const nums = removed.patch.slides!.flatMap((s) => s.layers.filter((l) => l.kind === "texto" && l.role === "numero").map((l) => (l.kind === "texto" ? l.text : "")));
    expect(nums).toEqual(["2/3", "3/3"]);
    expect(applyPostEdit(withSlides(), { onde: "chamada", mover_para: 1 })).toHaveProperty("erro");
  });

  it("Reel mais curto: cenas mais rápidas; carrossel não encurta assim", () => {
    const reel: EditablePost = { ...combo, format: "reel", takes: takes.map((t) => ({ ...t, end: 4 })) };
    const r = ok(applyPostEdit(reel, { encurtar: true }));
    expect(r.patch.takes!.reduce((s, t) => s + t.end - t.start, 0)).toBeLessThan(12);
    expect(applyPostEdit(combo, { encurtar: true })).toHaveProperty("erro");
  });

  it("título e pedido sem onde", () => {
    expect(ok(applyPostEdit(combo, { titulo: "Combo especial" })).patch.title).toBe("Combo especial");
    expect(applyPostEdit(combo, { texto: "x" })).toHaveProperty("erro");
  });
});

describe("T6 · foto pela descrição", () => {
  const media = [
    { _id: "a", kind: "image" as const, filename: "delivery-sacola.jpg", description: "Sacola de papel do delivery sendo entregue", tags: ["delivery", "entrega"] },
    { _id: "b", kind: "image" as const, filename: "milkshake.jpg", description: "Milkshake de chocolate", tags: ["milkshake", "sobremesa"] },
    { _id: "c", kind: "image" as const, filename: "smash-1.jpg", description: "Smash burger", tags: ["smash"] },
    { _id: "d", kind: "image" as const, filename: "smash-2.jpg", description: "Smash burger", tags: ["smash"] },
  ];
  it("acha pela tag/descrição; empate pergunta; nada = erro", () => {
    expect(pickMedia("a foto do entregador do delivery", media)).toEqual({ media: media[0] });
    expect(pickMedia("a do milkshake", media)).toEqual({ media: media[1] });
    expect(pickMedia("a do smash", media)).toHaveProperty("erro");
    expect(pickMedia("a da fachada", media)).toHaveProperty("erro");
  });
});

describe("T6 (L06) · instrução interna não chega ao dono", () => {
  it("corta a dica do modelo e mantém o resto", () => {
    const raw = "Não consegui reagendar o post: esse post ainda não foi aprovado: chame aprovar_post com `quando` (o horário que o dono pediu).";
    expect(isToolTalk(raw)).toBe(true);
    expect(dropToolTalk(raw)).toBe("Não consegui reagendar o post: esse post ainda não foi aprovado.");
    expect(dropToolTalk("Pronto! Use editar_post para mudar mais. Quer ver a prévia?")).toBe("Pronto! Quer ver a prévia?");
  });
  it("texto normal, hashtag e link passam intactos", () => {
    const t = "Pus #noite_do_burger e o link https://x.com/a_b_c. Quer aprovar?";
    expect(dropToolTalk(t)).toBe(t);
  });
});
