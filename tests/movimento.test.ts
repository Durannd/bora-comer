// Movimento do Reel: o que o dono pede em palavras, destaque na frase, transições na hora certa e cor que se lê.
import { describe, expect, it } from "vitest";
import { vestir } from "../components/studio/reel/direcao/cores";
import { ajustarDirecao, direcaoDoPost, direcaoPadrao, direcaoValida, ESTILO, ESTILOS, paletaDe, razao, type Estilo } from "../convex/lib/direcao";
import { destaquePadrao, itensDe, lerAjustes, REPERTORIO, temAjuste, transicoesDaHistoria } from "../convex/lib/movimento";
import { REALCES } from "../convex/lib/realce";

const cenas = ["Crosta de verdade", "Burger, batata e milkshake", "Só R$ 39,90", "Queijo derretendo", "Chama a turma"].map((texto, i) => ({ midia: `m${i}`, texto, segundos: 3, video: i === 3 }));
const post = { cenas, gancho: "Combo completo por R$ 39,90", chamada: "Peça pelo WhatsApp" };
const nova = (estilo: Estilo, semente = 7, efeitos?: "calmo" | "medio" | "forte") => direcaoPadrao({ estilo, motivo: "Teste.", semente, marca: "#c2410c", ...post, ...(efeitos ? { efeitos } : {}) });

describe("o pedido do dono em palavras", () => {
  it.each([
    ["mais rápido", { ritmo: 0.8 }],
    ["deixa o vídeo mais lento", { ritmo: 1.25 }],
    ["transição mais suave", { transicao: "suave" }],
    ["menos efeito", { efeitos: "calmo" }],
    ["quero mais movimento", { efeitos: "forte" }],
    ["tira os destaques", { semDestaque: true }],
    ["destaca o preço", { destacar: [{ alvo: "preco", preco: true }] }],
    ["deixa queijo em amarelo", { destacar: [{ alvo: "queijo", modo: "cor", cor: "#ffcf24" }] }],
    ["sublinha crosta", { destacar: [{ alvo: "crosta", modo: "sublinha" }] }],
  ])("%s", (frase, quer) => {
    expect(lerAjustes(frase)).toMatchObject(quer);
  });
  it("pedido de estilo não é ajuste, e os dois juntos se separam", () => {
    expect(temAjuste(lerAjustes("quero no estilo retrô"))).toBe(false);
    const a = lerAjustes("estilo retrô e destaca o preço");
    expect(a.destacar).toHaveLength(1);
    expect(a.resto).toContain("retro");
  });
  it("todo ajuste dá direção válida em todo estilo, sem trocar o estilo nem o desenho", () => {
    const frases = ["mais rápido", "mais lento", "transição mais suave", "transição mais forte", "menos efeito", "mais efeito", "destaca o preço", "deixa queijo em amarelo", "tira os destaques", "transição de zoom"];
    for (const e of ESTILOS)
      for (const f of frases) {
        const antes = nova(e);
        const { direcao, dito } = ajustarDirecao(antes, lerAjustes(f), post);
        expect(direcaoValida(direcao), `${e} ${f}`).toBeDefined();
        expect(direcao.cenas.map((c) => c.layout)).toEqual(antes.cenas.map((c) => c.layout));
        expect(dito.length).toBeGreaterThan(5);
      }
  });
  it("menos efeito limpa câmera rápida e apoio solto; preço destacado em todo texto que tem preço", () => {
    const calmo = ajustarDirecao(nova("retro", 7, "forte"), lerAjustes("menos efeito"), post).direcao;
    expect(calmo.cenas.some((c) => c.rampa || c.apoio === "selo")).toBe(false);
    const d = ajustarDirecao(nova("cartaz"), lerAjustes("destaca o preço"), post).direcao;
    expect(d.destaquesGancho?.[0].trecho).toBe("R$ 39,90");
    expect(d.cenas[2].destaques?.[0].trecho).toBe("R$ 39,90");
  });
  it("conta quando não achou a palavra e não mexe no tempo de corte casado com a música", () => {
    expect(ajustarDirecao(nova("revista"), lerAjustes("destaca a pizza"), post).dito).toMatch(/Não achei "pizza"/);
    const antes = nova("revista");
    const r = ajustarDirecao(antes, lerAjustes("mais rápido"), { ...post, naMusica: true });
    expect(r.direcao.cenas.map((c) => c.segundos)).toEqual(antes.cenas.map((c) => c.segundos));
    expect(r.dito).toMatch(/batida/);
  });
});

describe("movimento padrão", () => {
  it("a maioria dos cortes é simples, e só usa transição do estilo", () => {
    for (const e of ESTILOS)
      for (let s = 0; s < 30; s++) {
        const t = transicoesDaHistoria(8, 3, e, "medio", () => (s % 10) / 10);
        const simples = t.cenas.filter((x) => REPERTORIO[e].simples.includes(x)).length;
        expect(simples).toBeGreaterThanOrEqual(6);
        for (const x of [...t.cenas, t.fecho]) expect(ESTILO[e].transicoes).toContain(x);
      }
  });
  it("lista só quando é lista", () => {
    expect(itensDe("Burger, batata e milkshake")?.map((x) => x.texto)).toEqual(["Burger", "Batata", "Milkshake"]);
    expect(itensDe("Carne na brasa, sem pressa")).toBeNull();
    expect(itensDe("Só R$ 39,90")).toBeNull();
  });
  it("o número manda no destaque; verbo e palavra de apoio ficam de fora", () => {
    expect(destaquePadrao("Batata por R$ 19,90", "retro", () => 0)[0].trecho).toBe("R$ 19,90");
    expect(destaquePadrao("Vem tomar um café", "revista", () => 0)[0].trecho).toBe("café");
  });
  it("direção antiga, sem movimento, continua válida e sem campo novo", () => {
    const { efeitos, transicaoFecho, destaquesGancho, destaquesChamada, ...d } = nova("revista");
    void [efeitos, transicaoFecho, destaquesGancho, destaquesChamada];
    const antiga = { ...d, cenas: d.cenas.map(({ entrada, apoio, destaques, rampa, ...c }) => (void [entrada, apoio, destaques, rampa], { ...c, transicao: "corte" as const })) };
    expect(direcaoValida(antiga)).toEqual(antiga);
  });
  it("a batida só entra quando os cortes foram casados com a música de agora", () => {
    const direcao = nova("cartaz");
    const takes = cenas.map((c) => ({ mediaId: c.midia }));
    const ig = { audioId: "a", bpm: 120 };
    expect(direcaoDoPost({ direcao, takes, audio: { ig, beatSyncedFor: "a" } })?.batida).toBe(120);
    expect(direcaoDoPost({ direcao, takes, audio: { ig, beatSyncedFor: "b" } })?.batida).toBeUndefined();
    expect(direcaoDoPost({ direcao, takes, audio: { ig, beatSyncedFor: "a", off: true } })?.batida).toBeUndefined();
  });
});

describe("cor do destaque", () => {
  it("a palavra destacada se lê em qualquer marca, modo e fundo, mesmo com cor pedida", () => {
    for (const e of ESTILOS)
      for (const marca of ["#c2410c", "#f2b705", "#f7e08a", "#1f6f5c", "#8a2be2", "#ffffff", "#000000", "#808080"]) {
        const p = paletaDe(e, marca, 0);
        for (const [fundo, tinta] of [[p.fundo, p.tinta], [p.fundo2, p.tinta2]])
          for (const modo of REALCES)
            for (const cor of [undefined, "#ffcf24", "#111111", "#1f6feb"]) {
              const v = vestir({ trecho: "x", modo, ...(cor ? { cor } : {}) }, fundo, tinta, p);
              const atras = v.modo === "placa" || v.modo === "marca" ? v.traco : fundo;
              expect(razao(v.letra, atras), `${e} ${marca} ${modo} ${cor} ${fundo}`).toBeGreaterThanOrEqual(2.6);
            }
      }
  });
});
