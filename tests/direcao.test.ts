// Direção de arte do Reel: validação, contraste, não repetição, área segura e a frase do dono.
import { describe, expect, it } from "vitest";
import {
  AREA,
  dentroDaArea,
  direcaoDaIa,
  direcaoDoPost,
  direcaoPadrao,
  direcaoValida,
  enquadrar,
  ESTILO,
  ESTILOS,
  estiloNoAssunto,
  faixaLivre,
  focoDoGemini,
  lerPedido,
  ordenarEstilos,
  paletaDe,
  razao,
  type Estilo,
} from "../convex/lib/direcao";
import { reelInputProps } from "../convex/lib/render";
import { renderBody } from "../lib/render/schemas";

const cenas = [
  { midia: "a", texto: "Crosta de verdade", segundos: 2 },
  { midia: "b", texto: "Carne na brasa", segundos: 3, video: true },
  { midia: "c", texto: "Queijo derretendo", segundos: 2 },
  { midia: "d", texto: "", segundos: 2 },
  { midia: "e", texto: "Mesa cheia é o melhor tempero", segundos: 2 },
];
const padrao = (estilo: Estilo, semente = 7, marca?: string) => direcaoPadrao({ estilo, motivo: "Porque sim.", cenas, semente, marca });
const CORES = ["#c2410c", "#f2b705", "#f7e08a", "#1f6f5c", "#8a2be2", "#ffffff", "#000000", "#808080", "#ff0000", "#00ff66", "xx"];

describe("direção padrão", () => {
  it("é válida em qualquer estilo, semente e cor de marca", () => {
    for (const e of ESTILOS) for (const cor of CORES) for (let s = 0; s < 40; s++) expect(direcaoValida(padrao(e, s * 37, cor)), `${e} ${cor} ${s}`).toBeDefined();
  });
  it("não repete o desenho em cenas vizinhas e não divide vídeo em recortes", () => {
    for (const e of ESTILOS)
      for (let s = 0; s < 60; s++) {
        const c = padrao(e, s).cenas;
        c.forEach((x, i) => i && expect(x.layout, `${e} ${s} ${i}`).not.toBe(c[i - 1].layout));
        expect(["detalhe", "dupla", "contato"]).not.toContain(c[1].layout);
      }
  });
  it("sempre tem uma cena de letreiro, com texto e fora da abertura", () => {
    for (const e of ESTILOS) {
      const c = padrao(e).cenas;
      const i = c.findIndex((x) => x.layout === "letreiro");
      expect(i).toBeGreaterThan(0);
      expect(cenas[i].texto).toBeTruthy();
    }
  });
  it("dá tempo de ler e respeita o corte do vídeo", () => {
    const c = direcaoPadrao({ estilo: "bastidor", motivo: "x", semente: 1, cenas: [{ texto: "uma frase bem comprida com dez palavras para o dono ler" }, { video: true, segundos: 3.3 }] }).cenas;
    expect(c[0].segundos).toBeGreaterThanOrEqual(3.5);
    expect(c[1].segundos).toBe(3.3);
  });
  it("mesma semente, mesma direção; sem cenas ainda é válida", () => {
    expect(padrao("revista", 5)).toEqual(padrao("revista", 5));
    expect(direcaoValida(direcaoPadrao({ estilo: "cinema", motivo: "x", semente: 1, cenas: [] }))).toBeDefined();
  });
});

describe("contraste", () => {
  it("texto passa de 4,5 em toda cor de marca", () => {
    for (const e of ESTILOS)
      for (const cor of CORES)
        for (const v of [0, 1]) {
          const p = paletaDe(e, cor, v);
          expect(razao(p.tinta, p.fundo), `${e} ${cor}`).toBeGreaterThanOrEqual(4.5);
          expect(razao(p.destaque, p.fundo), `${e} ${cor}`).toBeGreaterThanOrEqual(4.5);
          expect(razao(p.tinta2, p.fundo2), `${e} ${cor}`).toBeGreaterThanOrEqual(4.5);
        }
  });
  it("direção com contraste baixo é recusada", () => {
    const d = padrao("revista");
    expect(direcaoValida({ ...d, paleta: { ...d.paleta, tinta: d.paleta.fundo } })).toBeUndefined();
  });
});

describe("resposta da IA", () => {
  const assunto = [100, 200, 800, 900];
  const ia = (extra: object = {}) => ({
    estilo: "revista",
    conceito: "O prato como matéria de capa",
    motivo: "Revista combina com prato caprichado.",
    fontes: "bodoni",
    cenas: cenas.map(() => ({ layout: "pagina", enquadramento: "medio", movimento: "aproxima", assunto })),
    ...extra,
  });
  const base = { cenas, semente: 3 };
  it("aceita o que é do estilo, usa o assunto medido e mantém o rodízio", () => {
    const d = direcaoDaIa(ia(), base)!;
    expect(d.por).toBe("ia");
    expect(d.fontes).toBe("bodoni");
    expect(d.cenas[0].foco).toEqual({ x: 0.2, y: 0.1, w: 0.7, h: 0.7 });
    d.cenas.forEach((c, i) => i && expect(c.layout).not.toBe(d.cenas[i - 1].layout));
  });
  it("layout e fonte de outro estilo caem no padrão; faltou cena, completa", () => {
    const d = direcaoDaIa(ia({ fontes: "anton", cenas: [{ layout: "bloco", enquadramento: "close", movimento: "aproxima", assunto }] }), base)!;
    expect(ESTILO.revista.pares).toContain(d.fontes);
    expect(d.cenas).toHaveLength(cenas.length);
    expect(direcaoValida(d)).toBeDefined();
  });
  it("recusa resposta quebrada, estilo trocado e estilo que o dono não quer", () => {
    expect(direcaoDaIa({}, base)).toBeUndefined();
    expect(direcaoDaIa(ia({ estilo: "inventado" }), base)).toBeUndefined();
    expect(direcaoDaIa(ia(), base, { fixo: "cinema" })).toBeUndefined();
    expect(direcaoDaIa(ia(), base, { fora: ["revista"] })).toBeUndefined();
  });
  it("caixa de assunto invertida ou mínima não quebra", () => {
    expect(focoDoGemini([800, 900, 100, 200])).toEqual({ x: 0.2, y: 0.1, w: 0.7, h: 0.7 });
    expect(focoDoGemini([0, 0, 10, 10])).toBeUndefined();
  });
});

describe("escolha do estilo", () => {
  const ctx = { nicho: "Hamburgueria", objetivo: "alcance" as const, texto: "smash na chapa", temVideo: true, semente: 9 };
  it("não repete o estilo dos últimos posts da casa", () => {
    const recentes: Estilo[] = [];
    for (let i = 0; i < 12; i++) {
      const [{ estilo }] = ordenarEstilos({ ...ctx, semente: i, recentes });
      expect(recentes.slice(0, 3)).not.toContain(estilo);
      recentes.unshift(estilo);
    }
  });
  it("o pedido do dono vence, e o que ele recusa sai", () => {
    expect(ordenarEstilos({ ...ctx, pedido: "quero igual revista", recentes: ["revista"] })[0].estilo).toBe("revista");
    expect(ordenarEstilos({ ...ctx, pedido: "menos escuro" }).map((o) => o.estilo).slice(0, 3)).not.toContain("cinema");
  });
  it("lê a frase do dono", () => {
    expect(lerPedido("mais sofisticado").estilo).toBe("revista");
    expect(lerPedido("bem rápido, cara de bastidor")).toMatchObject({ estilo: "bastidor", ritmo: 0.8 });
    expect(lerPedido("não quero cara de cinema").fora).toEqual(["cinema"]);
    expect(lerPedido(undefined)).toEqual({ fora: [], ritmo: 1 });
  });
  it("o assunto do post não vira estilo sem querer", () => {
    expect(estiloNoAssunto("um Reel do burger clássico")).toBeUndefined();
    expect(estiloNoAssunto("reel do burger com cara de revista")).toBeTruthy();
  });
});

describe("área segura e recorte", () => {
  it("a coluna dos botões, o topo e a base ficam livres", () => {
    expect(dentroDaArea({ x: 72, y: 250, w: 936, h: 600 })).toBe(true);
    expect(dentroDaArea({ x: 72, y: 1100, w: 936, h: 300 })).toBe(false);
    expect(dentroDaArea({ x: 72, y: 1262, w: AREA.dirBaixo - AREA.esq, h: 258 })).toBe(true);
    expect(dentroDaArea({ x: 72, y: 200, w: 300, h: 100 })).toBe(false);
  });
  it("a foto sempre cobre a janela", () => {
    for (const modo of ["inteiro", "medio", "close", "detalhe"] as const)
      for (const foto of [{ w: 1600, h: 1067 }, { w: 800, h: 1200 }, { w: 300, h: 300 }]) {
        const q = enquadrar(foto, { w: 1080, h: 1920 }, { x: 0.7, y: 0.05, w: 0.25, h: 0.3 }, modo);
        expect(q.x).toBeLessThanOrEqual(0);
        expect(q.y).toBeLessThanOrEqual(0);
        expect(q.x + q.w).toBeGreaterThanOrEqual(1079.99);
        expect(q.y + q.h).toBeGreaterThanOrEqual(1919.99);
      }
  });
  it("texto vai para o lado sem assunto, ou sai de cima da foto", () => {
    expect(faixaLivre({ y: 900, h: 700 })).toBe("alto");
    expect(faixaLivre({ y: 200, h: 700 })).toBe("baixo");
    expect(faixaLivre({ y: 200, h: 1400 })).toBeNull();
  });
});

describe("compatibilidade", () => {
  const post = { takes: [{ url: "https://x.test/a.jpg", kind: "image" as const, start: 0, end: 2, overlay: "Oi" }], hook: "Gancho", cta: { text: "Peça já" } };
  it("post sem direção ou com direção inválida segue no desenho de sempre", () => {
    expect(direcaoDoPost({ takes: [{ mediaId: "a" }] })).toBeUndefined();
    expect(direcaoDoPost({ takes: [{ mediaId: "a" }], direcao: { v: 1 } })).toBeUndefined();
    expect(reelInputProps(post as never, "@casa", {})).not.toHaveProperty("direcao");
  });
  it("o pedido de render aceita a direção e ignora uma inválida", () => {
    const corpo = (direcao: unknown) => ({ kind: "reel", inputProps: { takes: [{ src: "https://x.test/a.jpg", kind: "image", start: 0, end: 2, overlay: "Oi" }], hook: "G", cta: "P", direcao } });
    const d = padrao("cartaz");
    expect(renderBody.parse(corpo(d))).toMatchObject({ inputProps: { direcao: d } });
    expect((renderBody.parse(corpo({ v: 9 })) as { inputProps: { direcao?: unknown } }).inputProps.direcao).toBeUndefined();
  });
  it("trocar a ordem das mídias leva o recorte junto", () => {
    const d = direcaoPadrao({ estilo: "revista", motivo: "x", semente: 1, cenas: [{ midia: "a", foco: { x: 0.1, y: 0.1, w: 0.2, h: 0.2 } }, { midia: "b", foco: { x: 0.6, y: 0.6, w: 0.2, h: 0.2 } }] });
    const r = direcaoDoPost({ direcao: d, takes: [{ mediaId: "b" }, { mediaId: "nova" }] })!;
    expect(r.cenas[0].foco?.x).toBe(0.6);
    expect(r.cenas[1].foco).toBeUndefined();
  });
});
