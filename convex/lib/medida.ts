// Medida da foto: onde está o assunto, qual ponto rende um close e as cores do produto. Feita uma vez, no
// envio; a direção de arte (Reel, carrossel e foto) usa daqui e não manda a foto de novo para a IA. Puro.
import { focoDoGemini, type Foco } from "./direcao";
import { hexToRgb } from "./reelStyle";

export type Medida = { foco?: Foco; perto?: { x: number; y: number }; cores?: string[] };

export const MEDIDA_PROPS = {
  assunto: { type: "ARRAY", items: { type: "NUMBER" } },
  perto: { type: "ARRAY", items: { type: "NUMBER" } },
  cores: { type: "ARRAY", items: { type: "STRING" } },
};
export const MEDIDA_REGRA =
  "assunto: a caixa [ymin, xmin, ymax, xmax], de 0 a 1000, em volta do produto ou da pessoa que é o motivo da foto, justa; em vídeo, []. perto: o ponto [y, x], de 0 a 1000, do detalhe mais bonito do produto para um close (textura, estampa, recheio, acabamento), sempre em cima do produto e nunca em fundo vazio; em vídeo, []. cores: até 3 cores em hexadecimal (#rrggbb) do próprio produto, da mais marcante para a menos, sem branco, preto nem a cor do fundo.";

/** Resposta da IA conferida: o que vier torto fica de fora e a composição usa o padrão. */
export function medidaDaIa(out: { assunto?: unknown; perto?: unknown; cores?: unknown }): Medida {
  const numeros = (x: unknown) => (Array.isArray(x) && x.every((n) => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 1000) ? (x as number[]) : undefined);
  const foco = focoDoGemini(numeros(out.assunto));
  const ponto = numeros(out.perto);
  const perto = ponto?.length === 2 ? { x: ponto[1] / 1000, y: ponto[0] / 1000 } : undefined;
  const dentro = perto && foco && perto.x >= foco.x && perto.x <= foco.x + foco.w && perto.y >= foco.y && perto.y <= foco.y + foco.h;
  const cores = (Array.isArray(out.cores) ? out.cores : []).filter((c): c is string => typeof c === "string" && /^#[0-9a-f]{6}$/i.test(c) && Boolean(hexToRgb(c))).map((c) => c.toLowerCase()).slice(0, 3);
  return { ...(foco ? { foco } : {}), ...(dentro ? { perto } : {}), ...(cores.length ? { cores } : {}) };
}
