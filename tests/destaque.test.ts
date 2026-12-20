// Destaque de palavra: qual palavra, de que jeito, com que cor, e o que o dono pede em palavras.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { compor, quebrar, type Pedido } from "../components/studio/konva/letras";
import { comporArte, MIOLOS } from "../convex/lib/arte";
import { corDoNome, destacarFrases, fundoDoTexto, palavraForte, resolverRealce, trechoPedido } from "../convex/lib/destaque";
import { ESTILOS, razao } from "../convex/lib/direcao";
import { applyPostEdit, type EditablePost } from "../convex/lib/postEdit";
import { restyleSlides } from "../convex/lib/looks";
import { normalizeSlides, textLayer, validateSlides, type Slide, type TextLayer } from "../convex/lib/slides";
import { tocarPalavra } from "../convex/lib/visual";

const principal = (s: Slide) => s.layers.find((l): l is TextLayer => l.kind === "texto" && ["titulo", "corpo", "cta"].includes(l.role ?? ""))!;
const cenas = ["O smash que estala na chapa", "Queijo derretido de verdade", "Combo por R$ 39,90", "Feito na hora"].map((texto, i) => ({ mediaId: `m${i}`, texto, foco: { x: 0.3, y: 0.3, w: 0.4, h: 0.35 } }));
const arte = (extra: object = {}) => comporArte({ estilo: "revista", cenas, cta: "Peça pelo WhatsApp", marca: "Tina", cor: "#c2410c", semente: 7, ...extra });

describe("qual palavra destacar", () => {
  it.each([
    ["Combo completo por R$ 39,90", "R$ 39,90", "preco"],
    ["Costela desfiada por 12 horas", "12 horas", "numero"],
    ["Peça pelo WhatsApp", "WhatsApp", "palavra"],
    ["O smash que estala na chapa", "smash", "palavra"],
    ["Crosta dourada de verdade", "Crosta", "palavra"],
    ["Gelado de chocolate com calda da casa", "chocolate", "palavra"],
    ["Escova e hidratação sem pressa", "sem pressa", "palavra"],
    ["Só até domingo", "domingo", "prazo"],
  ])("%s → %s", (frase, trecho, tipo) => expect(palavraForte(frase)).toMatchObject({ trecho, tipo }));
  it("locução com complemento não é locução, e uma palavra só não tem destaque", () => {
    expect(palavraForte("Peça para cortar na hora de buscar")?.trecho).not.toBe("na hora");
    expect(palavraForte("Batata")).toBeUndefined();
  });
  it("o destaque sugerido vale quando está na frase; o preço vem antes; nem todo slide tem", () => {
    const frases = ["Um lugar tranquilo", "Mesa grande para todos", "Cadeiras de madeira clara", "Leve dois por R$ 20"].map((texto, i) => ({ texto, papel: i ? ("miolo" as const) : ("capa" as const) }));
    const r = destacarFrases(frases, { estilo: "revista", semente: 2, pedidos: ["tranquilo", "pizza", "dois"], temEnfase: true });
    expect(r[0]![0].trecho).toBe("tranquilo");
    expect(r[3]![0].trecho).toBe("R$ 20");
    expect(r.some((x) => !x?.length)).toBe(true);
  });
});

describe("destaque com medida", () => {
  const papel = (i: number, n: number) => (i === 0 ? ("capa" as const) : i === n - 1 ? ("fecho" as const) : ("miolo" as const));
  const escolhe = (textos: string[], semente: number) => destacarFrases(textos.map((texto, i) => ({ texto, papel: papel(i, textos.length) })), { estilo: "colagem", semente, temEnfase: true }).map((r) => r?.[0]?.trecho);
  it("no meio, no máximo metade e nunca em vizinhos; expressão vazia nunca", () => {
    const textos = ["O smash que estala na chapa", "Crosta dourada de verdade", "Batata com casca", "Queijo da casa", "Pão macio", "Feito na hora", "Bacon crocante", "Chama no WhatsApp"];
    for (let s = 0; s < 6; s++) {
      const r = escolhe(textos, s);
      expect(r.slice(1, -1).filter(Boolean).length).toBeLessThanOrEqual(3);
      r.forEach((x, i) => i && expect(Boolean(x && r[i - 1])).toBe(false));
      expect(r.join(" ")).not.toMatch(/verdade|casa|hora|chapa/);
    }
  });
  it("preço, número e prazo sempre aparecem, mesmo lado a lado", () => {
    expect(escolhe(["Semana do burger", "Combo por R$ 29,90", "Pronto em 15 minutos", "Só até sábado", "Peça no direct"], 1)).toEqual(["burger", "R$ 29,90", "15 minutos", "sábado", "direct"]);
  });
  it("sugestão vazia da Nina é ignorada", () => {
    const [r] = destacarFrases([{ texto: "Chocolate de verdade", papel: "capa" }], { estilo: "revista", semente: 1, pedidos: ["de verdade"], temEnfase: true });
    expect(r![0].trecho).toBe("Chocolate");
  });
});

describe("destaque desenhado", () => {
  // Régua de mentira: cada letra tem meio quadrado de largura.
  const antes = globalThis.document;
  const regua = { font: "", measureText(t: string) { const px = Number(/([\d.]+)px/.exec(this.font)![1]); return { width: t.length * px * 0.5, actualBoundingBoxAscent: px * 0.7, actualBoundingBoxDescent: 0, actualBoundingBoxLeft: 0, fontBoundingBoxAscent: px * 0.9, fontBoundingBoxDescent: px * 0.2 }; } };
  beforeAll(() => void Object.assign(globalThis, { document: { createElement: () => ({ getContext: () => regua }) } }));
  afterAll(() => void Object.assign(globalThis, { document: antes }));
  const letra = { familia: "x", peso: 700 };
  const pedido = (frase: string, trecho: string, modo: "marca" | "circula" | "placa" | "sublinha", w: number, extra: Partial<Pedido> = {}): Pedido => {
    const palavras = frase.split(" ");
    const alvo = trecho.split(" ");
    const i0 = palavras.indexOf(alvo[0]);
    return { palavras, letra, enfase: letra, grupo: palavras.map((_, i) => (i >= i0 && i < i0 + alvo.length ? 0 : -1)), prontos: [{ modo, letra: "#000", cor: "#fc0" }], reserva: [{ modo: "cor", letra: "#c00", cor: "#c00" }], caixa: { w, h: 700 }, max: 260, min: 40, linha: 1, alinha: "left", ancora: "topo", margem: 50, ...extra };
  };
  it("círculo, placa, marca e sublinha nunca se partem em duas linhas", () => {
    for (const modo of ["marca", "circula", "placa", "sublinha"] as const)
      for (const cartaz of [false, true])
        for (const w of [300, 420, 600, 900])
          for (const [f, t] of [["Feita na hora", "na hora"], ["Costela por 12 horas no fogo", "12 horas"], ["Venha sem pressa nenhuma hoje", "sem pressa"]]) {
            const linhas = compor(pedido(f, t, modo, w, { cartaz })).linhas.filter((l) => l.trechos.some((x) => x.n === 0 && x.pronto!.modo !== "cor"));
            expect(linhas.length, `${modo} ${w} ${f}`).toBeLessThanOrEqual(1);
          }
  });
  it("tem respiro dos dois lados, e no começo da linha a letra fica na margem", () => {
    const { linhas } = compor(pedido("Dois queijo aqui", "queijo", "circula", 2000, { max: 100 }));
    const [a, b, c] = linhas[0].trechos;
    const espaco = 50;
    expect(b.x - b.folga - (a.x + a.w)).toBeGreaterThan(espaco + 10);
    expect(c.x - (b.x - b.folga + b.w)).toBeGreaterThan(espaco + 10);
    const placa = compor(pedido("Queijo derretido no prato", "Queijo", "placa", 500)).linhas;
    expect(placa[0].x + placa[0].trechos[0].x).toBeCloseTo(0, 0);
  });
});

describe("cor do destaque sempre se lê", () => {
  const fundos = ["#f8f3ea", "#c2410c", "#14100d", "#f2c230", "#1d4ed8", "#e0628f", "#ffffff"];
  it.each(["cor", "marca", "placa", "enfase", "contorno", "sublinha"] as const)("modo %s, com e sem cor pedida", (modo) => {
    for (const fundo of fundos)
      for (const marca of fundos)
        for (const cor of [undefined, "#ffd21f", "#ffffff", "#14100d", "#1f5fd0"]) {
          const tinta = razao("#ffffff", fundo) > 4.5 ? "#ffffff" : "#14100d";
          const p = resolverRealce({ trecho: "x", modo, ...(cor ? { cor } : {}) }, { fundo, tinta, marca });
          const atras = p.modo === "marca" || p.modo === "placa" ? p.cor : fundo;
          expect(razao(p.letra, atras), `${modo} ${fundo} ${marca} ${cor}`).toBeGreaterThanOrEqual(3.3);
        }
  });
  it("amarelo pedido no papel claro vira marca-texto amarelo, não lama", () => {
    expect(resolverRealce({ trecho: "x", modo: "cor", cor: "#ffd21f" }, { fundo: "#f8f3ea", tinta: "#14100d" })).toMatchObject({ modo: "marca", cor: "#ffd21f" });
  });
});

describe("quebra de linha", () => {
  it("não separa o preço nem deixa palavra curta sozinha no fim", () => {
    const ps = "Combo completo por R$ 39,90".split(" ");
    const { linhas } = quebrar(ps, ps.map((p) => p.length * 10), 5, 2);
    expect(linhas.map((l) => l.map((i) => ps[i]).join(" "))).toContain("por R$ 39,90");
    const qs = "A mesa do domingo é aqui".split(" ");
    expect(quebrar(qs, qs.map((p) => p.length * 10), 5, 2).linhas.at(-1)!.length).toBeGreaterThan(1);
  });
});

describe("composições novas", () => {
  it("todo estilo, muitas sementes: slide válido depois de gravar, e texto principal sem mudar", () => {
    for (const estilo of ESTILOS)
      for (const tom of [undefined, "claro", "escuro", "vivo"] as const)
        for (let semente = 0; semente < 12; semente++) {
          const slides = normalizeSlides(arte({ estilo, semente, tom, escala: semente % 3 ? 1 : 1.5 }));
          expect(validateSlides(slides)).toBeNull();
          expect(slides.map((s) => principal(s).text)).toEqual([...cenas.map((c) => c.texto), "Peça pelo WhatsApp"]);
        }
  });
  it("a letra se lê sobre o fundo chapado em qualquer tom pedido", () => {
    for (const estilo of ESTILOS)
      for (const tom of ["claro", "escuro", "vivo"] as const)
        for (const cor of ["#c2410c", "#f2c230", "#14100d", "#ffffff", "#1d4ed8"])
          for (const s of arte({ estilo, tom, cor })) {
            const l = principal(s);
            const { cor: fundo, foto } = fundoDoTexto(s, l);
            if (!foto) expect(razao(l.color, fundo), `${estilo} ${tom} ${cor}`).toBeGreaterThanOrEqual(3);
          }
  });
  it("há desenho de sobra para os estilos não se repetirem", () => expect(new Set(MIOLOS).size).toBeGreaterThan(15));
});

describe("o que o dono pede em palavras", () => {
  const post = (slides?: Slide[]): EditablePost => ({
    format: "carrossel", title: "Combo", hook: cenas[0].texto, caption: "", hashtags: [], cta: { channel: "whatsapp", text: "Peça pelo WhatsApp" }, aspect: "4:5",
    takes: cenas.map((c) => ({ mediaId: c.mediaId, start: 0, end: 2, overlay: c.texto })), slides,
  });
  const ok = (r: ReturnType<typeof applyPostEdit>) => {
    if ("erro" in r) throw new Error(r.erro);
    return r;
  };
  const daRevista = () => restyleSlides(arte().map((s) => s), "autoral", { aspect: "4:5", brand: "Tina" });

  it("“o preço” e cor pelo nome", () => {
    expect(trechoPedido("o preço", "Combo por R$ 39,90")).toBe("R$ 39,90");
    expect(corDoNome("azul claro")).toBe("#6cb8f0");
    expect(corDoNome("furta-cor")).toBeUndefined();
  });
  it("destaca a palavra onde ela está, sem dizer o slide", () => {
    const r = ok(applyPostEdit(post(daRevista()), { destacar: "queijo", destaque_cor: "amarelo" }));
    expect(principal(r.patch.slides![1])).toMatchObject({ realcesDoDono: true, realces: [{ trecho: "queijo", modo: "cor", cor: "#ffd21f" }] });
    expect(r.changes[0]).toContain("Slide 2");
    expect(applyPostEdit(post(daRevista()), { destacar: "pizza" })).toHaveProperty("erro");
  });
  it("o destaque do dono fica quando o visual muda; o tirado não volta", () => {
    const marcado = ok(applyPostEdit(post(daRevista()), { destacar: "queijo", destaque_cor: "amarelo" })).patch.slides!;
    const claro = ok(applyPostEdit(post(marcado), { aparencia: "fundo_claro" })).patch.slides!;
    expect(principal(claro[1]).realces).toEqual([{ trecho: "queijo", modo: "cor", cor: "#ffd21f" }]);
    expect(claro[0].arte?.tom).toBe("claro");
    const limpo = ok(applyPostEdit(post(claro), { tirar_destaque: true })).patch.slides!;
    const maior = ok(applyPostEdit(post(limpo), { aparencia: "letra_maior" })).patch.slides!;
    expect(maior.every((s) => s.layers.every((l) => l.kind !== "texto" || !l.realces?.length))).toBe(true);
    expect(maior[0].arte).toMatchObject({ tom: "claro", escala: 1.16 });
    expect(ok(applyPostEdit(post(maior), { aparencia: "cores_da_casa" })).patch.slides![0].arte?.tom).toBeUndefined();
  });
  it("trocar o texto passa o destaque automático para a palavra que importa na frase nova", () => {
    const base = daRevista();
    const r = ok(applyPostEdit(post(base), { onde: "3", texto: "Agora por R$ 29,90" }));
    expect(principal(r.patch.slides![2]).realces?.[0].trecho).toBe("R$ 29,90");
  });
  it("letra maior também no estilo simples; no Reel explica", () => {
    const simples: Slide[] = [{ mediaId: "m0", layers: [textLayer("Oi gente", { size: 0.08, role: "titulo" }, "a")] }];
    expect((ok(applyPostEdit(post(simples), { aparencia: "letra_maior" })).patch.slides![0].layers[0] as TextLayer).size).toBeCloseTo(0.093);
    expect(applyPostEdit({ ...post(), format: "reel" }, { destacar: "smash" })).toHaveProperty("erro");
  });
  it("editor: tocar em palavras vizinhas junta num destaque só; tocar de novo desliga", () => {
    const l = textLayer("Queijo derretido de verdade hoje", {}, "a");
    const um = tocarPalavra(l, 0) as TextLayer;
    const dois = tocarPalavra(um, 1) as TextLayer;
    expect(dois.realces).toEqual([{ trecho: "Queijo derretido", modo: "cor" }]);
    expect((tocarPalavra(tocarPalavra(dois, 0) as TextLayer, 1) as TextLayer).realces).toBeUndefined();
  });
});
