// "Deixa a palavra X em amarelo", "fundo mais claro", "letra maior": o pedido do dono sobre o visual do
// carrossel ou da foto, aplicado nos slides. A conversa e o editor usam estas mesmas funções. Lógica pura.
import { corDoNome, jeitoDoNome, trechoPedido } from "./destaque";
import { ESTILO, type Estilo } from "./direcao";
import { MAX_REALCES, palavrasDe, realcePorPalavra, realcesValidos, type ModoRealce, type Realce } from "./realce";
import { restyleSlides, type OpcoesArte, type RestyleOptions } from "./looks";
import { SIZE_RANGE, type Layer, type Slide, type TextLayer } from "./slides";

export const APARENCIAS = ["fundo_claro", "fundo_escuro", "mais_colorido", "cores_da_casa", "letra_maior", "letra_menor", "outra_fonte"] as const;
export type Aparencia = (typeof APARENCIAS)[number];
export const APARENCIA_FEITA: Record<Aparencia, string> = {
  fundo_claro: "fundo mais claro",
  fundo_escuro: "fundo mais escuro",
  mais_colorido: "mais cor nas páginas",
  cores_da_casa: "cores e tamanho de letra de volta ao normal",
  letra_maior: "letra maior",
  letra_menor: "letra menor",
  outra_fonte: "outra letra",
};

const ESCALA = { min: 0.7, max: 1.5, passo: 1.16 };
const principal = (l: Layer): l is TextLayer => l.kind === "texto" && (l.role === "titulo" || l.role === "corpo" || l.role === "cta" || !l.role);
const trocar = (slides: Slide[], i: number, id: string, novo: (l: TextLayer) => TextLayer): Slide[] =>
  slides.map((s, j) => (j === i ? { ...s, layers: s.layers.map((l) => (l.id === id && l.kind === "texto" ? novo(l) : l)) } : s));

/** Grava o destaque que o dono escolheu numa frase (ou tira, sem `realces`). Dali em diante ninguém troca sozinho. */
export function comDestaque(l: TextLayer, realces: Realce[]): TextLayer {
  const { realces: _antes, ...resto } = l;
  void _antes;
  const bons = realcesValidos(l.text, realces);
  return { ...resto, realcesDoDono: true, ...(bons.length ? { realces: bons } : {}) };
}

/** Destaca o trecho (ou "o preço") onde ele aparece; `onde` limita a um slide. */
export function destacarNosSlides(slides: Slide[], p: { trecho: string; cor?: string; jeito?: string; onde?: number }): { slides: Slide[]; feitos: Array<{ slide: number; trecho: string }> } | { erro: string } {
  const cor = p.cor ? corDoNome(p.cor) : undefined;
  if (p.cor && !cor) return { erro: `não conheço a cor “${p.cor}”; diga uma cor simples (amarelo, vermelho, azul, verde) ou o código dela` };
  const jeito = jeitoDoNome(p.jeito);
  const feitos: Array<{ slide: number; trecho: string }> = [];
  let saida = slides;
  let existe = false;
  slides.forEach((s, i) => {
    if (p.onde !== undefined && p.onde !== i) return;
    for (const l of s.layers) {
      if (!principal(l)) continue;
      existe ||= palavrasDe(l.text).length === 1 && l.text.toLowerCase().includes(p.trecho.trim().toLowerCase());
      const trecho = trechoPedido(p.trecho, l.text);
      if (!trecho) continue;
      const antes = (l.realces ?? []).find((r) => r.trecho.toLowerCase() === trecho.toLowerCase());
      // Cor pedida sem dizer o jeito: é a letra que muda de cor (no papel claro vira marca-texto, ver resolverRealce).
      const modo: ModoRealce = jeito ?? (cor ? "cor" : (antes?.modo ?? (l.realces?.[0]?.modo || "cor")));
      const novo: Realce = { trecho, modo, ...(cor ? { cor } : {}) };
      // O destaque automático sai; o que o dono já tinha pedido na mesma frase fica.
      const outros = l.realcesDoDono ? (l.realces ?? []).filter((r) => r !== antes) : [];
      const tentativa = realcesValidos(l.text, [...outros.slice(-2), novo]);
      saida = trocar(saida, i, l.id, (x) => comDestaque(x, tentativa.includes(novo) ? tentativa : [novo]));
      feitos.push({ slide: i, trecho });
      break;
    }
  });
  if (feitos.length) return { slides: saida, feitos };
  if (existe) return { erro: "a frase tem uma palavra só, então não há o que destacar do resto; dá para mudar a cor do texto no Estúdio" };
  return { erro: `não achei “${p.trecho.trim()}” no texto ${p.onde === undefined ? "dos slides" : "desse slide"}; diga a palavra como ela aparece` };
}

export function tirarDestaque(slides: Slide[], onde?: number): { slides: Slide[]; quantos: number } {
  let quantos = 0;
  const saida = slides.map((s, i) => {
    if (onde !== undefined && onde !== i) return s;
    const tinha = s.layers.some((l) => l.kind === "texto" && l.realces?.length);
    if (!tinha) return s;
    quantos++;
    return { ...s, layers: s.layers.map((l) => (l.kind === "texto" && l.realces?.length ? comDestaque(l, []) : l)) };
  });
  return { slides: saida, quantos };
}

/** Muda o carrossel inteiro. Os textos, as fotos, a ordem e os destaques pedidos pelo dono continuam. */
export function mudarAparencia(slides: Slide[], a: Aparencia, opts: RestyleOptions = {}): { slides: Slide[] } | { erro: string } {
  const arte = slides.find((s) => s.arte)?.arte;
  const marca = { ...opts, brand: opts.brand ?? slides.find((s) => s.look?.brand)?.look?.brand };
  // Os estilos simples têm fundo fixo, mas a letra cresce no lugar.
  if (!arte && (a === "letra_maior" || a === "letra_menor")) {
    const f = a === "letra_maior" ? ESCALA.passo : 1 / ESCALA.passo;
    let mudou = false;
    const novos = slides.map((s) => ({
      ...s,
      layers: s.layers.map((l) => {
        if (!principal(l)) return l;
        const size = Math.round(Math.min(SIZE_RANGE.max, Math.max(SIZE_RANGE.min, l.size * f)) * 1000) / 1000;
        mudou ||= size !== l.size;
        return { ...l, size };
      }),
    }));
    return mudou ? { slides: novos } : { erro: a === "letra_maior" ? "a letra já está no maior tamanho que cabe" : "a letra já está no menor tamanho que dá para ler" };
  }
  const novo: OpcoesArte = { ...opts.arte, ...(arte ? { estilo: arte.estilo as Estilo, par: arte.par, semente: arte.semente, ...(arte.cor ? { cor: arte.cor } : {}) } : {}) };
  const escala = arte?.escala ?? 1;
  if (a === "letra_maior" || a === "letra_menor") {
    const nova = Math.round(Math.min(ESCALA.max, Math.max(ESCALA.min, a === "letra_maior" ? escala * ESCALA.passo : escala / ESCALA.passo)) * 100) / 100;
    if (nova === escala) return { erro: a === "letra_maior" ? "a letra já está no maior tamanho que cabe" : "a letra já está no menor tamanho que dá para ler" };
    novo.escala = nova;
  } else if (a === "outra_fonte") {
    const estilo = novo.estilo ?? "revista";
    const pares = ESTILO[estilo].pares;
    novo.estilo = estilo;
    novo.par = pares[(pares.indexOf(novo.par ?? pares[0]) + 1) % pares.length];
  } else if (a === "cores_da_casa") {
    novo.tom = null;
    novo.escala = 1;
  } else {
    const tom = a === "fundo_claro" ? "claro" : a === "fundo_escuro" ? "escuro" : "vivo";
    if (arte?.tom === tom) return { erro: tom === "claro" ? "o fundo já está claro" : tom === "escuro" ? "o fundo já está escuro" : "as páginas já estão bem coloridas" };
    novo.tom = tom;
  }
  return { slides: restyleSlides(slides, "autoral", { ...marca, arte: novo }) };
}

/** Toque numa palavra no editor: liga ou desliga o destaque dela. Palavras vizinhas viram um destaque só. */
export function tocarPalavra(l: TextLayer, i: number): TextLayer | { erro: string } {
  const ps = palavrasDe(l.text);
  const mapa = realcePorPalavra(ps, l.realces);
  const ligadas = ps.map((_, k) => (k === i ? mapa[k] < 0 : mapa[k] >= 0));
  const base = l.realces?.[0];
  const novos: Realce[] = [];
  for (let a = 0; a < ps.length; a++) {
    if (!ligadas[a]) continue;
    let b = a;
    while (ligadas[b + 1]) b++;
    const dela = l.realces?.[mapa.slice(a, b + 1).find((n) => n >= 0) ?? -1] ?? base;
    novos.push({ trecho: ps.slice(a, b + 1).join(" "), modo: dela?.modo ?? "cor", ...(dela?.cor ? { cor: dela.cor } : {}) });
    a = b;
  }
  if (novos.length > MAX_REALCES) return { erro: `No máximo ${MAX_REALCES} destaques na mesma frase.` };
  if (novos.length && !realcesValidos(l.text, novos).length) return { erro: "Destaque só uma parte da frase: se tudo tem destaque, nada chama a atenção." };
  return comDestaque(l, novos);
}
