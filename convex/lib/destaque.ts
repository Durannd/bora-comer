// Destaque de palavra na frase: qual palavra merece, de que jeito e com que cor. Aqui mora o critério de
// designer: nem toda frase tem destaque, o preço vale mais que o adjetivo, e a cor sempre dá para ler.
// Quem desenha é o slide (components/studio/konva). Lógica pura, sem IA.
import { ateContraste, misturar, razao, type Estilo } from "./direcao";
import { palavrasDe, realcesValidos, type ModoRealce, type Realce } from "./realce";
import { hexToRgb } from "./reelStyle";
import type { Slide, TextLayer } from "./slides";

// ---------- cor ----------

const NANQUIM = "#14100d";
const CREME = "#fff8ec";
/** Cor média de uma foto já escurecida pelo véu: é contra ela que o texto claro precisa aparecer. */
export const FOTO_ESCURA = "#3d342e";

const hsl = (hex: string): [number, number, number] => {
  const [r, g, b] = (hexToRgb(hex) ?? [0, 0, 0]).map((c) => c / 255);
  const [max, min] = [Math.max(r, g, b), Math.min(r, g, b)];
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
};
export const deHsl = (h: number, s: number, l: number): string => {
  const f = (n: number) => {
    const k = (n + (((h % 360) + 360) % 360) / 30) % 12;
    return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  return `#${[f(0), f(8), f(4)].map((n) => n.toString(16).padStart(2, "0")).join("")}`;
};
export const matiz = hsl;

/** Distância entre duas cores como o olho sente, por alto (média ponderada de RGB). 0 = iguais, ~760 = preto e branco. */
export function distancia(a: string, b: string): number {
  const [x, y] = [hexToRgb(a) ?? [0, 0, 0], hexToRgb(b) ?? [0, 0, 0]];
  const m = (x[0] + y[0]) / 2;
  const [r, g, z] = [x[0] - y[0], x[1] - y[1], x[2] - y[2]];
  return Math.sqrt((2 + m / 256) * r * r + 4 * g * g + (2 + (255 - m) / 256) * z * z);
}

const escuro = (c: string) => razao(CREME, c) > razao(NANQUIM, c);
/** A letra que se lê em cima desta cor. */
export const letraSobre = (fundo: string) => (razao(CREME, fundo) >= 4.5 || escuro(fundo) ? ateContraste(CREME, fundo, "#ffffff") : NANQUIM);

/** Cor de destaque que se lê no fundo E não se confunde com a letra em volta. Começa pela cor da casa. No escuro, a letra de título (grande) pede menos. */
export function corDeDestaque(fundo: string, tinta: string, marca?: string | null, min = escuro(fundo) ? 3.4 : 4.5): string {
  const m = hexToRgb(marca ?? "") ? marca! : "#c2410c";
  const [h, s, l] = hsl(m);
  const alvo = escuro(fundo) ? "#ffffff" : NANQUIM;
  // No escuro a cor da casa acende no próprio matiz: clareada com branco, verde vira cinza.
  const acesa = s > 0.15 ? deHsl(h, Math.max(0.58, Math.min(s, 0.85)), Math.max(l, 0.64)) : m;
  const opcoes = escuro(fundo)
    ? // Fundo escuro ou da cor da casa: a casa clareada, um dourado quente, um tom vizinho.
      // Em cima da própria cor da casa, o tom vizinho some ou vira neon: dourado primeiro.
      [...(distancia(fundo, m) < 160 && s > 0.15 ? ["#ffc845", "#ffdf8e", acesa] : [acesa, "#ffc845", "#ffdf8e"]), deHsl(h + 40, Math.max(0.7, s), 0.72), "#ffe9c4"]
    : // Amarelo escurecido vira oliva: casa amarela destaca em vermelho no papel claro.
      [m, ...(h > 36 && h < 80 ? [] : [deHsl(h, Math.max(0.75, s), 0.34)]), "#b3261e", "#1c5d46"];
  for (const c of opcoes) {
    const pronta = ateContraste(c, fundo, alvo, min);
    // Muito clareada ou escurecida, a cor vira outra: passa a vez.
    if (distancia(pronta, tinta) > 150 && distancia(pronta, c) < 130) return pronta;
  }
  return ateContraste(opcoes[1], fundo, alvo, min);
}

/** Cor de bloco atrás da palavra: quem precisa aparecer é o bloco, então vale a cor cheia, sem clarear nem escurecer. */
function corDeBloco(fundo: string, marca: string | null | undefined, opcoes: string[]): string {
  const m = hexToRgb(marca ?? "") ? [marca!] : ["#c2410c"];
  return [...m, ...opcoes].find((c) => distancia(c, fundo) > 170 && (razao(c, fundo) > 1.3 || distancia(c, fundo) > 260)) ?? (escuro(fundo) ? CREME : NANQUIM);
}

export type RealcePronto = { modo: ModoRealce; /** Cor da letra do trecho. */ letra: string; /** Cor do traço, do marca-texto ou da placa. */ cor: string };

/**
 * O destaque com as cores finais para este fundo. Cor pedida que não se lê como letra (amarelo no papel) não
 * vira lama: passa para trás da palavra, como marca-texto, na cor que o dono pediu.
 */
export function resolverRealce(r: Realce, o: { fundo: string; tinta: string; marca?: string | null; foto?: boolean }): RealcePronto {
  const { fundo, tinta } = o;
  const alvo = escuro(fundo) ? "#ffffff" : NANQUIM;
  // Foto tem claros e escuros: em cima dela a cor precisa de mais folga.
  const casa = corDeDestaque(fundo, tinta, o.marca, o.foto ? 5 : undefined);
  const pedida = r.cor && hexToRgb(r.cor) ? r.cor.toLowerCase() : undefined;
  const comoLetra = pedida ? ateContraste(pedida, fundo, alvo) : casa;
  let modo = r.modo;
  if (pedida && (modo === "cor" || modo === "enfase" || modo === "maior" || modo === "contorno") && (distancia(comoLetra, pedida) > 130 || distancia(comoLetra, tinta) < 70)) modo = "marca";
  if (modo === "marca") {
    // Marca-texto: a cor fica clara atrás de letra escura, ou cheia quando a frase é clara.
    const cor = pedida ?? (escuro(fundo) ? corDeBloco(fundo, o.marca, ["#ffc845"]) : distancia("#ffd75e", fundo) > 110 ? "#ffd75e" : "#ffffff");
    const letra = razao(tinta, cor) >= 4.5 ? tinta : letraSobre(cor);
    return { modo, letra, cor };
  }
  if (modo === "placa") {
    const cor = pedida && razao(pedida, fundo) >= 1.35 ? pedida : pedida ? ateContraste(pedida, fundo, alvo, 1.6) : corDeBloco(fundo, o.marca, ["#ffc845", "#b3261e"]);
    return { modo, letra: letraSobre(cor), cor };
  }
  if (modo === "sublinha" || modo === "circula") return { modo, letra: tinta, cor: pedida ? ateContraste(pedida, fundo, alvo, 2.6) : casa };
  return { modo, letra: comoLetra, cor: comoLetra };
}

// ---------- qual palavra ----------

const limpa = (t: string) => t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9$%]/g, "");
const LIGA = new Set("a o as os um uma uns umas de do da dos das no na nos nas em por para pra pro com sem e ou que se so mais muito muita bem ja aqui ali la seu sua seus suas meu minha nosso nossa e ta vem vai foi ser ter tem isso esse essa este esta quem como quando onde porque mas ate ao aos pela pelo toda todo todos todas voce cada tudo nao".split(" "));
/** Verbo de chamada não é notícia: quem ganha o destaque é o canal ou o produto. */
const VERBO = new Set("peca pede pedir chama chame reserve reserva saiba vem venha conheca descubra experimente prove garanta compre leve aproveite fala fale manda mande veja olha salva siga marca marque retire retira abrimos estamos temos fazemos chega".split(" "));
const INFINITIVO = /^\w{2,}(ar|er|ir)$/;
const FORTE = /^(nov[oa]s?|novidade|hoje|agora|amanha|artesana\w*|caseir[oa]s?|fresc[oa]s?|fresquinh[oa]s?|quentinh[oa]s?|crocantes?|macias?|macios?|dourad[oa]s?|suculent[oa]s?|cremos[oa]s?|derretid[oa]s?|unic[oa]s?|exclusiv[oa]s?|ultim[oa]s?|limitad[oa]s?|gratis|presentes?|segredo|original|favorit[oa]s?)$/;
/** Onde a pessoa pede: é o que a chamada precisa deixar na cabeça. */
const CANAL = /^(whatsapp|zap|ifood|direct|instagram|site|link|telefone)$/;
/** Locuções que são a notícia: dizem o que o cliente ganha. Só fazem sentido juntas. */
const BENEFICIO = /^(a mao|sem pressa|sem fila|sem gluten|sem lactose|sem acucar|sem juros|sem frete|sem taxa|em familia|em dobro)$/;
/** Enchimento: está em todo post de todo mundo, então destacar não diz nada. */
const VAZIA = /^(de verdade|da casa|na hora|na chapa|na brasa|todo dia|do dia|da vovo|em casa|de sempre|com carinho|com amor|de novo|de perto|bem feit[oa]|que voce)$/;
/** O que se vende: entre o adjetivo e o produto, quem ganha o destaque é o produto. */
const PRODUTO =
  /^(burger|hamburguer|smash|costela|carne|picanha|queijo|cheddar|bacon|batata|crosta|pao|pizza|massa|lasanha|molho|milkshake|sorvete|acai|chocolate|brigadeiro|bolo|torta|doce|cafe|cookie|brownie|combo|frango|peixe|camarao|sushi|pastel|coxinha|salgado|salada|suco|cerveja|chopp|drink|cebola|almoco|jantar|brunch|marmita|feijoada|cesta|kit|presente|caneca|vela|buque|flor|bolsa|mochila|carteira|vestido|blusa|camisa|camiseta|calca|jeans|saia|tenis|sapato|sandalia|bota|joia|anel|brinco|pulseira|relogio|oculos|armacao|lente|perfume|batom|maquiagem|esmalte|unha|cilio|sobrancelha|cabelo|barba|mecha|escova|hidratacao|progressiva|pele|massagem|depilacao|banho|tosa|racao|petisco|coleira|brinquedo|tecido|couro|linho|algodao|seda|madeira|encomenda|entrega|delivery)(s|es)?$/;
const DIA = /^(segunda|terca|quarta|quinta|sexta|sabado|domingo|feriado|natal)s?$/;
const UNIDADE = /^(h|hs|horas?|min|minutos?|dias?|anos?|meses|semanas?|kg|g|ml|l|reais|vezes|x|andares|queijos|pecas?|unidades?|sabores)$/;

export type Candidato = { trecho: string; tipo: "preco" | "numero" | "prazo" | "palavra"; nota: number };

/** A palavra (ou trecho curto) que um designer destacaria nesta frase, ou undefined. */
export function palavraForte(texto: string): Candidato | undefined {
  const ps = palavrasDe(texto);
  if (ps.length < 2) return undefined;
  const cs = ps.map(limpa);
  const junta = (i: number, n: number) => ps.slice(i, i + n).join(" ").replace(/^[^\p{L}\p{N}$#@%]+|[^\p{L}\p{N}$#@%]+$/gu, "");
  const cabe = (trecho: string) => realcesValidos(texto, [{ trecho, modo: "cor" }]).length > 0;
  let melhor: Candidato | undefined;
  const tenta = (c: Candidato) => {
    if ((!melhor || c.nota > melhor.nota) && cabe(c.trecho)) melhor = c;
  };
  const ultima = cs.reduce((u, c, i) => (c.length > 2 && !LIGA.has(c) ? i : u), -1);
  cs.forEach((c, i) => {
    if (/^r\$$/.test(c) && /^\d/.test(cs[i + 1] ?? "")) return tenta({ trecho: junta(i, 2), tipo: "preco", nota: 20 });
    if (/^r\$\d/.test(c)) return tenta({ trecho: junta(i, 1), tipo: "preco", nota: 20 });
    if (/^\d/.test(c)) {
      const n = UNIDADE.test(cs[i + 1] ?? "") ? 2 : 1;
      // Número solto vale menos (pode ser endereço ou data); com unidade ou porcento, é notícia.
      return tenta({ trecho: junta(i, n), tipo: "numero", nota: n === 2 || /%|h$/.test(c) ? 12 : 5 });
    }
    if (c.length < 3 || LIGA.has(c) || VERBO.has(c) || /mente$/.test(c)) return;
    const par = `${cs[i - 1] ?? ""} ${c}`;
    if (VAZIA.test(par) || VAZIA.test(`${c} ${cs[i + 1] ?? ""}`)) return;
    if (/^(hoje|amanha)$/.test(c) || (DIA.test(c) && /\b(ate|so|somente|antes)\b/.test(cs.slice(0, i).join(" ")))) return tenta({ trecho: junta(i, 1), tipo: "prazo", nota: 11 });
    if (BENEFICIO.test(par) && !/^(de|do|da|que)$/.test(cs[i + 1] ?? "") && cabe(junta(i - 1, 2))) return tenta({ trecho: junta(i - 1, 2), tipo: "palavra", nota: 9 });
    if (CANAL.test(c)) return tenta({ trecho: junta(i, 1), tipo: "palavra", nota: 8.5 });
    if (PRODUTO.test(c)) return tenta({ trecho: junta(i, 1), tipo: "palavra", nota: 8 - i * 0.01 });
    tenta({ trecho: junta(i, 1), tipo: "palavra", nota: 1.8 + Math.min(c.length, 9) * 0.22 + (i === ultima ? 1.2 : 0) + (FORTE.test(c) || DIA.test(c) ? 3 : 0) - (INFINITIVO.test(c) && !/^(lugar|mulher|prazer)$/.test(c) ? 3 : 0) });
  });
  return melhor && melhor.nota >= 4 ? melhor : undefined;
}

// ---------- de que jeito ----------

/** Jeitos que combinam com cada estilo, do mais característico ao mais discreto. */
export const JEITOS: Record<Estilo, readonly ModoRealce[]> = {
  revista: ["enfase", "cor", "sublinha"],
  cartaz: ["placa", "contorno", "cor"],
  bastidor: ["marca", "circula", "sublinha"],
  cinema: ["enfase", "cor"],
  colagem: ["marca", "circula", "enfase", "sublinha"],
  vitrine: ["cor", "placa", "enfase"],
  retro: ["cor", "placa", "sublinha"],
};

export type FraseParaDestaque = { texto: string; papel: "capa" | "miolo" | "fecho"; /** A frase fica em cima da foto. */ foto?: boolean; /** Letra de cartaz, uma linha por vez. */ cartaz?: boolean };

/**
 * Os destaques do carrossel inteiro, de uma vez. Destaque em tudo não destaca nada: preço, número e prazo
 * sempre; capa e chamada quando há palavra que mereça; no meio, no máximo metade dos slides e nunca em dois
 * vizinhos. Um jeito principal se repete (é o que dá unidade) e um segundo fica para o fecho. `pedidos` são
 * trechos sugeridos por quem escreveu.
 */
export function destacarFrases(frases: FraseParaDestaque[], o: { estilo: Estilo; semente: number; pedidos?: string[]; temEnfase: boolean }): Array<Realce[] | undefined> {
  const jeitos = JEITOS[o.estilo].filter((m) => m !== "enfase" || o.temEnfase);
  const principal = jeitos[o.semente % Math.min(2, jeitos.length)];
  const segundo = jeitos.find((m) => m !== principal) ?? principal;
  const vazio = (t: string) => VAZIA.test(palavrasDe(t).map(limpa).join(" "));
  const escolhas = frases.map((f) => {
    const auto = palavraForte(f.texto);
    if (auto && auto.tipo !== "palavra" && auto.nota >= 8) return auto;
    const sugerido = (o.pedidos ?? []).find((t) => !vazio(t) && realcesValidos(f.texto, [{ trecho: t, modo: "cor" }]).length);
    return sugerido ? { trecho: sugerido, tipo: "palavra" as const, nota: 9.5 } : auto;
  });
  const noticia = (i: number) => Boolean(escolhas[i] && escolhas[i]!.tipo !== "palavra" && escolhas[i]!.nota >= 8);
  const entra = frases.map((f, i) => noticia(i) || (f.papel !== "miolo" && Boolean(escolhas[i])));
  const miolos = frases.flatMap((f, i) => (f.papel === "miolo" ? [i] : []));
  let vagas = Math.floor(miolos.length / 2) - miolos.filter((i) => entra[i]).length;
  for (const i of miolos.filter((i) => !entra[i] && (escolhas[i]?.nota ?? 0) >= 6).sort((a, b) => escolhas[b]!.nota - escolhas[a]!.nota || a - b)) {
    if (vagas <= 0) break;
    if (entra[i - 1] || entra[i + 1]) continue;
    entra[i] = true;
    vagas--;
  }
  return frases.map((f, i) => {
    const c = escolhas[i];
    if (!c || !entra[i]) return undefined;
    let modo: ModoRealce = c.tipo === "preco" ? (jeitos.includes("placa") ? "placa" : jeitos.includes("marca") ? "marca" : "cor") : f.papel === "fecho" ? segundo : principal;
    // Contorno só aguenta letra enorme; volta à mão em cima de foto ou em trecho comprido vira sujeira.
    if (modo === "contorno" && (!f.cartaz || /\d/.test(c.trecho))) modo = f.cartaz ? "placa" : "cor";
    if (modo === "circula" && (f.foto || c.trecho.length > 12)) modo = jeitos.includes("marca") ? "marca" : "sublinha";
    if (modo === "enfase" && /\d/.test(c.trecho)) modo = "cor";
    return realcesValidos(f.texto, [{ trecho: c.trecho, modo }]);
  });
}

// ---------- o pedido do dono ----------

const CORES_PT: Array<[RegExp, string]> = [
  [/amarel/, "#ffd21f"],
  [/dourad|\bouro/, "#d9a520"],
  [/laranj/, "#f26b1d"],
  [/vermelh/, "#d7263d"],
  [/vinho|bordo/, "#7a1f35"],
  [/rosa|\bpink/, "#ec4f8f"],
  [/rox|lilas|violeta/, "#7a3fb5"],
  [/azul (?:clar|beb)|\bceu\b/, "#6cb8f0"],
  [/azul/, "#1f5fd0"],
  [/verde (?:clar|lim)/, "#a6d94a"],
  [/verde/, "#1f8a4c"],
  [/marrom|cafe|chocolate/, "#6b3f22"],
  [/bege|creme/, "#ecdcbc"],
  [/pret/, "#14100d"],
  [/branc/, "#ffffff"],
  [/cinz/, "#8a8680"],
];
/** "amarelo", "azul claro" ou "#ffcc00" → cor. Nome que não conheço: undefined. */
export function corDoNome(nome?: string | null): string | undefined {
  const t = (nome ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
  if (/^#[0-9a-f]{6}$/.test(t)) return t;
  return CORES_PT.find(([re]) => re.test(t))?.[1];
}
const JEITO_PT: Array<[RegExp, ModoRealce]> = [
  [/marca ?-?texto|grifa|grifo|marcad|marca$/, "marca"],
  [/sublinh|risc|embaixo/, "sublinha"],
  [/circul|volta|redond/, "circula"],
  [/contorn|vazad|\boca\b/, "contorno"],
  [/placa|bloco|caixa|tarja|fundo/, "placa"],
  [/maior|grande|cresc|aument/, "maior"],
  [/outra letra|fonte|italic|cursiv|manuscrit|enfase/, "enfase"],
  [/cor|pinta|colorid/, "cor"],
];
export function jeitoDoNome(nome?: string | null): ModoRealce | undefined {
  const t = (nome ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
  return t ? JEITO_PT.find(([re]) => re.test(t))?.[1] : undefined;
}
/** "o preço", "o número" → o trecho da frase; outra coisa → o próprio trecho, se estiver na frase. */
export function trechoPedido(pedido: string, texto: string): string | undefined {
  const t = limpa(pedido.replace(/^\s*(o|a|os|as)\s+/i, ""));
  const auto = palavraForte(texto);
  if (/^(preco|valor)$/.test(t)) return auto?.tipo === "preco" ? auto.trecho : undefined;
  if (/^(numero|quantidade)$/.test(t)) return auto && (auto.tipo === "numero" || auto.tipo === "preco") ? auto.trecho : undefined;
  const limpo = pedido.trim().replace(/^["“'”]+|["“'”]+$/g, "");
  return realcesValidos(texto, [{ trecho: limpo, modo: "cor" }]).length ? limpo : undefined;
}

// ---------- o que há atrás do texto ----------

/** Cor atrás do começo do texto. `foto`: está em cima de foto (a cor é a do véu, e a letra ganha sombra). */
export function fundoDoTexto(slide: Pick<Slide, "bg" | "mediaId" | "arte" | "layers">, layer: TextLayer): { cor: string; foto: boolean } {
  if (layer.bgColor) return { cor: layer.bgColor.slice(0, 7), foto: false };
  const claro = (hexToRgb(layer.color.slice(0, 7)) ?? [0, 0, 0]).reduce((a, b) => a + b, 0) > 380;
  const foto = { cor: claro ? FOTO_ESCURA : "#e9e2d8", foto: true };
  const h = layer.estilo?.h ?? 0;
  const y = layer.estilo?.ancora === "base" ? layer.y + h / 2 - 0.03 : layer.estilo?.ancora === "meio" ? layer.y : layer.y - h / 2 + 0.03;
  for (let i = slide.layers.findIndex((l) => l.id === layer.id) - 1; i >= 0; i--) {
    const l = slide.layers[i];
    if (l.kind !== "forma" && l.kind !== "imagem") continue;
    if (Math.abs(l.x - layer.x) > l.w / 2 || Math.abs(l.y - y) > l.h / 2) continue;
    if (l.kind === "imagem" || l.grad) return foto;
    if ((l.opacity ?? 1) < 0.6 || ENFEITE.has(l.shape)) continue;
    return { cor: l.fill.slice(0, 7), foto: false };
  }
  return !slide.arte && slide.mediaId ? foto : { cor: (slide.bg ?? "#23170f").slice(0, 7), foto: false };
}
/** Formas vazadas ou de traço: o que está atrás delas continua aparecendo. */
const ENFEITE = new Set(["raios", "traco", "seta", "volta", "brilho"]);
