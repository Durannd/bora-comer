// Destaque dentro da frase: uma ou mais palavras com outra cor, itálico, marca-texto etc. Vale para slide, story
// e Reel. O destaque aponta para o TRECHO, não para uma posição: se o dono reescreve a frase e a palavra some,
// o destaque some junto, sem cair na palavra errada. Lógica pura.
import { v, type Infer } from "convex/values";

export const REALCES = ["cor", "enfase", "marca", "sublinha", "circula", "contorno", "placa", "maior"] as const;
/**
 * cor: outra cor · enfase: a segunda fonte do par (itálico, manuscrita) · marca: marca-texto atrás ·
 * sublinha: traço à mão embaixo · circula: volta à mão · contorno: só a linha da letra ·
 * placa: palavra num bloco de cor · maior: cresce em relação ao resto.
 */
export type ModoRealce = (typeof REALCES)[number];

export const realceValidator = v.object({
  trecho: v.string(),
  modo: v.union(v.literal("cor"), v.literal("enfase"), v.literal("marca"), v.literal("sublinha"), v.literal("circula"), v.literal("contorno"), v.literal("placa"), v.literal("maior")),
  /** Cor pedida pelo dono (#rrggbb). Sem ela, a de destaque da paleta. Quem desenha garante o contraste. */
  cor: v.optional(v.string()),
});
export type Realce = Infer<typeof realceValidator>;
export const MAX_REALCES = 3;

const limpa = (t: string) =>
  t
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/^[^\p{L}\p{N}$#@%]+|[^\p{L}\p{N}$#@%]+$/gu, "");
export const palavrasDe = (t: string) => t.trim().split(/\s+/).filter(Boolean);

/** Para cada palavra da frase, o índice do destaque que vale nela, ou -1. Só a primeira ocorrência do trecho. */
export function realcePorPalavra(palavras: string[], realces: Realce[] | undefined): number[] {
  const saida = palavras.map(() => -1);
  const frase = palavras.map(limpa);
  (realces ?? []).slice(0, MAX_REALCES).forEach((r, n) => {
    const alvo = palavrasDe(r.trecho).map(limpa).filter(Boolean);
    if (!alvo.length) return;
    for (let i = 0; i + alvo.length <= frase.length; i++)
      if (alvo.every((p, k) => frase[i + k] === p && saida[i + k] < 0)) {
        alvo.forEach((_, k) => (saida[i + k] = n));
        return;
      }
  });
  return saida;
}

/** Só o que existe na frase, sem passar do limite nem pintar a frase inteira (destaque em tudo não destaca nada). */
export function realcesValidos(texto: string, realces: Realce[] | undefined): Realce[] {
  const ps = palavrasDe(texto);
  if (ps.length < 2) return [];
  const bons = (realces ?? []).slice(0, MAX_REALCES).map((r) => (r.cor && !/^#[0-9a-f]{6}$/i.test(r.cor) ? { trecho: r.trecho, modo: r.modo } : r));
  const mapa = realcePorPalavra(ps, bons);
  if (mapa.filter((n) => n >= 0).length > Math.ceil(ps.length * 0.6)) return [];
  return bons.filter((_, n) => mapa.includes(n));
}
