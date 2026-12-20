// Movimento do Reel: o que o dono pede em palavras, destaque na frase, transições na hora certa e cor que se lê.
import { describe, expect, it } from "vitest";
import { vestir } from "../components/studio/reel/direcao/cores";
import { pontosDaVolta } from "../components/studio/reel/direcao/formas";
import { ajustarDirecao, assuntoNaJanela, cabeca, destaquePadrao, direcaoDoPost, direcaoPadrao, direcaoValida, ENQUADRAMENTOS, ESTILO, ESTILOS, faixaLivre, MOVIMENTOS, paletaDe, razao, recortar, type Estilo } from "../convex/lib/direcao";
import { andamento, CAUDA, EFEITOS, entre, gesto, itensDe, lerAjustes, letrasAVista, numeroEm, REPERTORIO, temAjuste, transicoesDaHistoria, ZOOM_MAX, type Camera } from "../convex/lib/movimento";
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
  it("no miolo, destaque em no máximo metade das cenas; preço sempre; palavra morna nunca", () => {
    for (const e of ESTILOS)
      for (let s = 0; s < 40; s++) {
        const d = nova(e, s);
        expect(d.cenas[2].destaques?.[0].trecho).toBe("R$ 39,90");
        expect(d.cenas.filter((c) => c.destaques?.length).length).toBeLessThanOrEqual(2);
        expect(d.cenas.flatMap((c) => c.destaques ?? []).some((x) => /verdade|turma/.test(x.trecho))).toBe(false);
      }
    expect(destaquePadrao("Três motivos para pedir hoje", "retro", () => 0)[0].trecho).toBe("hoje");
  });
  it("só vídeo que se sabe sem som muda de velocidade", () => {
    const com = (mudo?: boolean) => direcaoPadrao({ estilo: "bastidor", motivo: "Teste.", semente: 3, efeitos: "forte", cenas: [{ video: true, segundos: 3, texto: "Na brasa", ...(mudo ? { mudo } : {}) }] });
    expect(com().cenas[0].rampa).toBeUndefined();
    expect(com(true).cenas[0].rampa).toBe(true);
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

describe("preço, hora e número", () => {
  it("em nenhum quadro aparece um valor diferente do certo", () => {
    for (const p of ["39,90", "R$39,90", "22h", "50%", "1.299,00"]) {
      for (let q = -5; q < 40; q++) expect(numeroEm(p, q).letras.map((l) => l.ch).join("")).toBe(p);
      // Todos os algarismos começam a subir juntos: nunca "3" sozinho antes de "39".
      const { letras } = numeroEm(p, 1);
      expect(letras.every((l) => l.e > 0)).toBe(true);
      expect(numeroEm(p, 30).letras.every((l) => l.e === 1)).toBe(true);
      for (let n = -2; n < 12; n++) expect(["", p]).toContain(letrasAVista(p, n));
    }
    expect(letrasAVista("chapa", 3)).toBe("cha");
  });
});

describe("recorte e rosto", () => {
  const janelas = [[1080, 1920], [1080, 900], [500, 460], [1080, 350], [352, 344], [1000, 1250]].map(([w, h]) => ({ w, h }));
  it("rosto nunca é cortado, em janela, zoom e modo nenhum", () => {
    for (const foto of [{ w: 1600, h: 1200 }, { w: 1200, h: 1600 }])
      for (const rosto of [{ x: 0, y: 0, w: 0.2, h: 0.3 }, { x: 0.05, y: 0.1, w: 0.9, h: 0.4 }, { x: 0.6, y: 0.05, w: 0.3, h: 0.25 }])
        for (const janela of janelas)
          for (const modo of ENQUADRAMENTOS)
            for (const zoom of [1, 1.24]) {
              const r = assuntoNaJanela(recortar(foto, janela, { foco: { x: 0.5, y: 0.4, w: 0.3, h: 0.5 }, rosto, perto: { x: 0.6, y: 0.7 } }, modo, zoom), cabeca(rosto));
              expect(r.x).toBeGreaterThanOrEqual(-0.5);
              expect(r.y).toBeGreaterThanOrEqual(-0.5);
              expect(r.x + r.w).toBeLessThanOrEqual(janela.w + 0.5);
              expect(r.y + r.h).toBeLessThanOrEqual(janela.h + 0.5);
            }
  });
  it("sem rosto, a foto sempre cobre a janela e não passa de 1,9 ponto de tela por ponto da foto", () => {
    const foto = { w: 1600, h: 1200 };
    for (const janela of janelas)
      for (const modo of ENQUADRAMENTOS) {
        const q = recortar(foto, janela, { foco: { x: 0.4, y: 0.4, w: 0.1, h: 0.1 } }, modo);
        expect(q.falta).toBe(false);
        expect(q.w / foto.w).toBeLessThanOrEqual(1.9);
      }
  });
  it("texto não vai para a faixa onde há rosto", () => {
    expect(faixaLivre({ y: 1200, h: 300, rosto: { y: 300, h: 200 } })).toBeNull();
    expect(faixaLivre({ y: 1500, h: 300 })).toBe("alto");
    expect(faixaLivre({ y: 700, h: 300, rosto: { y: 260, h: 200 } })).toBe("baixo");
  });
  it("o rosto e o ponto de close seguem a foto quando a ordem muda", () => {
    const rosto = { x: 0.1, y: 0.1, w: 0.2, h: 0.2 };
    const d = direcaoPadrao({ estilo: "revista", motivo: "Teste.", semente: 1, cenas: [{ midia: "a", rosto }, { midia: "b", perto: { x: 0.5, y: 0.5 } }] });
    const t = direcaoDoPost({ direcao: d, takes: [{ mediaId: "b" }, { mediaId: "a" }] })!;
    expect(t.cenas[0].rosto).toBeUndefined();
    expect(t.cenas[0].perto).toEqual({ x: 0.5, y: 0.5 });
    expect(t.cenas[1].rosto).toEqual(rosto);
  });
});

describe("traço em volta da palavra", () => {
  it("a volta passa por fora das letras, em palavra curta ou comprida", () => {
    for (const [w, h] of [[120, 90], [420, 110], [800, 130], [260, 160]])
      for (let s = 0; s < 12; s++)
        for (const [x, y] of pontosDaVolta(w, h, h * 0.35, h * 0.27, s)) expect(x < -4 || x > w + 4 || y < -4 || y > h + 4, `${w}x${h} ${s}: ${x},${y}`).toBe(true);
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

describe("câmera: uma foto, um gesto", () => {
  const casos: Camera[] = [];
  for (const efeitos of EFEITOS)
    for (const movimento of MOVIMENTOS)
      for (const abertura of [false, true])
        for (const video of [false, true])
          for (const sentido of [undefined, 1, -1] as const)
            // Todo estilo usa esta mesma conta; o que muda entre eles é a força.
            for (const forca of [0.07, 0.08, 0.1, 0.12, 0.14, 0.34])
              for (const deriva of [0, 1, 2]) for (let quadros = 30; quadros <= 150; quadros += 15) casos.push({ efeitos, movimento, abertura, video, sentido, forca, deriva, quadros });
  const caminho = (c: Camera, de: "zoom" | "x" | "y") => Array.from({ length: c.quadros + CAUDA + 1 }, (_, f) => entre(gesto(c)[de], andamento(c, f)));
  const passos = (v: number[]) => v.slice(1).map((x, i) => x - v[i]);

  it("o zoom anda num sentido só, do primeiro quadro ao fim da cauda, sem parar nem passar do limite", () => {
    const ruins = casos.filter((c) => {
      const z = caminho(c, "zoom");
      const total = Math.abs(z[z.length - 1] - z[0]);
      const lado = c.movimento === "desliza" && !c.abertura;
      return (
        z.some((x) => x < 1 - 1e-9 || x > 1 + ZOOM_MAX + 1e-9) ||
        passos(z).some((p) => p * gesto(c).sentido <= 1e-5) ||
        (c.video ? total > 0.04 : total < (lado ? 0.03 : 0.048))
      );
    });
    expect(ruins.slice(0, 3)).toEqual([]);
  });

  it("a velocidade não salta entre quadros vizinhos, e o passeio segue a mesma curva", () => {
    const ruins = casos.filter((c) => {
      const solto = c.abertura && !c.video;
      const vz = passos(caminho(c, "zoom"));
      // Na abertura o arranque só perde força; no resto, a mudança por quadro é invisível.
      const salta = vz.slice(1).some((v, i) => (solto ? Math.abs(v) > Math.abs(vz[i]) + 1e-9 || Math.abs(v - vz[i]) > 0.0008 : Math.abs(v - vz[i]) > 0.0001));
      return salta || (["x", "y"] as const).some((e) => new Set(passos(caminho(c, e)).filter((v) => Math.abs(v) > 1e-9).map(Math.sign)).size > 1);
    });
    expect(ruins.slice(0, 3)).toEqual([]);
  });

  it("cenas comuns avançam e recuam com velocidade parecida", () => {
    const v = (movimento: "aproxima" | "afasta", quadros: number) => Math.abs(gesto({ efeitos: "medio", movimento, quadros }).zoom[1] - gesto({ efeitos: "medio", movimento, quadros }).zoom[0]) / (quadros + CAUDA);
    for (const q of [45, 60, 90, 110]) expect(v("aproxima", q) / v("afasta", 75)).toBeGreaterThan(0.75);
    for (const q of [45, 60, 90, 110]) expect(v("aproxima", q) / v("afasta", 75)).toBeLessThan(1.35);
  });
});
