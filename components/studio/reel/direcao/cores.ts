// Cor do destaque dentro da frase: sempre legível no fundo da frase e diferente da tinta dela. A cor que o dono
// pediu manda; quando ela some no fundo (amarelo no papel), vira placa atrás da palavra em vez de virar lama.
import { ateContraste, razao, type Paleta } from "../../../../convex/lib/direcao";
import type { ModoRealce, Realce } from "../../../../convex/lib/realce";
import { hexToRgb } from "../../../../convex/lib/reelStyle";

const SOL = "#ffd23f";
const CREME = "#fff5e6";
const NANQUIM = "#14100d";

const longe = (a: string, b: string) => {
  const [x, y] = [hexToRgb(a)!, hexToRgb(b)!];
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
};
export const tintaSobre = (fundo: string) => (razao(CREME, fundo) >= razao(NANQUIM, fundo) ? CREME : NANQUIM);

export type Vestido = { modo: ModoRealce; /** Cor da letra destacada. */ letra: string; /** Cor do traço, da marca ou da placa. */ traco: string };

/** O modo e as cores de um destaque sobre um fundo. `foto` = a frase está em cima da imagem. */
export function vestir(r: Realce, fundo: string, tinta: string, p: Paleta, foto = false, temEnfase = true): Vestido {
  const pedida = r.cor?.toLowerCase();
  const serve = (c: string, min: number) => razao(c, fundo) >= min && longe(c, tinta) > 110;
  const destaque = [p.destaque, SOL, p.fundo2, p.fundo, CREME, NANQUIM].find((c) => serve(c, 3)) ?? tinta;
  let modo = r.modo;
  // Sem segunda cor que leia neste fundo, o destaque vira placa: mudar para a mesma cor não destaca nada.
  if (!pedida && destaque === tinta && (modo === "cor" || modo === "enfase" || modo === "marca")) modo = "placa";
  // Marca clara (amarelo, rosa bebê): escurecida ela vira lama. Sobre a própria cor, placa escura com a letra da
  // marca; no papel, a marca entra atrás da palavra, como caneta marca-texto.
  if (!pedida && razao(NANQUIM, p.fundo2) >= 8 && razao(NANQUIM, tinta) < 4) {
    const naCor = longe(fundo, p.fundo2) < 70;
    if (modo === "sublinha" || modo === "circula" || modo === "contorno") return { modo, letra: tinta, traco: NANQUIM };
    return naCor ? { modo: "placa", letra: p.fundo2, traco: NANQUIM } : { modo: modo === "placa" ? "placa" : "marca", letra: NANQUIM, traco: p.fundo2 };
  }
  if (modo === "enfase" && !temEnfase) modo = "cor";
  if (modo === "contorno" && foto) modo = "cor";
  if (pedida && (modo === "cor" || modo === "enfase" || modo === "maior" || modo === "contorno") && razao(pedida, fundo) < 2.6) modo = "placa";
  if (modo === "placa") {
    const cor = pedida ?? [p.destaque, p.fundo2, SOL, p.fundo, NANQUIM, CREME].find((c) => razao(c, fundo) >= 1.9 && longe(c, fundo) > 110) ?? destaque;
    return { modo, letra: tintaSobre(cor), traco: cor };
  }
  if (modo === "marca") {
    const cor = pedida ?? destaque;
    // Tinta escura: a marca clareia até a letra continuar lendo. Tinta clara: a letra troca quando a marca passa.
    if (razao(NANQUIM, tinta) < 4) {
      const clara = ateContraste(cor, tinta, "#ffffff", pedida ? 4 : 8);
      if (longe(clara, fundo) > 60) return { modo, letra: tinta, traco: clara };
      // Marca clara demais some no papel claro: vira placa cheia.
      return { modo: "placa", letra: tintaSobre(cor), traco: cor };
    }
    return { modo, letra: tintaSobre(cor), traco: cor };
  }
  if (modo === "sublinha" || modo === "circula") return { modo, letra: tinta, traco: pedida && razao(pedida, fundo) >= 1.8 ? pedida : destaque };
  const cor = pedida ?? destaque;
  return { modo, letra: cor, traco: cor };
}
