// Movimento do Reel (lógica pura): o repertório de transições, entradas de letra e apoios, qual palavra ganha
// destaque, onde cai a transição forte e o que o dono pediu com as palavras dele. Quem desenha é
// components/studio/reel/direcao; quem grava é convex/direcao.ts. Nada aqui sorteia sem semente.
import type { Estilo, Transicao } from "./direcao";
import { palavrasDe, realcePorPalavra, realcesValidos, type ModoRealce, type Realce } from "./realce";
import { keywordIndex } from "./reelStyle";

/** Quanto movimento o vídeo tem. Direção sem este campo é antiga e sai no desenho de quando foi feita. */
export const EFEITOS = ["calmo", "medio", "forte"] as const;
export type Efeitos = (typeof EFEITOS)[number];

/** Como a letra entra. */
export const ENTRADAS = ["linha", "suave", "corta", "mola", "letra", "cruza", "maquina", "carimbo"] as const;
export type Entrada = (typeof ENTRADAS)[number];

/** Peça de apoio da cena, sempre feita com o que o post já diz: preço que roda, lista que se monta, selo, seta. */
export const APOIOS = ["nenhum", "numero", "lista", "selo", "seta", "faixa"] as const;
export type Apoio = (typeof APOIOS)[number];

type Repertorio = {
  /** A maioria dos cortes. */
  simples: readonly Transicao[];
  /** Momentos-chave: depois do gancho, na frase grande e na chamada. */
  fortes: readonly Transicao[];
  entradas: readonly Entrada[];
  /** Jeitos de destacar uma palavra, do mais usado para o menos. */
  palavra: readonly ModoRealce[];
  preco: readonly ModoRealce[];
  apoios: readonly Apoio[];
};

export const REPERTORIO: Record<Estilo, Repertorio> = {
  revista: { simples: ["corte", "pagina"], fortes: ["encaixe", "cortina", "empurra"], entradas: ["linha", "linha", "letra"], palavra: ["enfase", "sublinha", "marca"], preco: ["circula", "sublinha"], apoios: ["nenhum"] },
  cartaz: { simples: ["corte"], fortes: ["fatias", "empurra", "atravessa"], entradas: ["corta", "cruza", "carimbo"], palavra: ["cor", "placa", "contorno"], preco: ["placa"], apoios: ["faixa", "nenhum"] },
  bastidor: { simples: ["corte"], fortes: ["chicote", "clarao", "empurra"], entradas: ["corta", "maquina"], palavra: ["marca", "cor", "sublinha"], preco: ["marca"], apoios: ["nenhum"] },
  cinema: { simples: ["funde"], fortes: ["clarao", "atravessa"], entradas: ["suave", "letra"], palavra: ["cor", "enfase"], preco: ["cor", "sublinha"], apoios: ["nenhum"] },
  colagem: { simples: ["corte"], fortes: ["rasga", "empurra"], entradas: ["corta", "mola"], palavra: ["marca", "circula", "sublinha"], preco: ["circula", "placa"], apoios: ["seta", "nenhum"] },
  vitrine: { simples: ["corte"], fortes: ["varre", "iris", "encaixe"], entradas: ["linha", "letra"], palavra: ["cor", "maior", "sublinha"], preco: ["maior", "placa"], apoios: ["nenhum"] },
  retro: { simples: ["corte"], fortes: ["estrela", "iris", "fatias"], entradas: ["carimbo", "cruza", "mola"], palavra: ["placa", "cor", "contorno"], preco: ["placa"], apoios: ["selo", "nenhum"] },
};

// ---------- o que a frase tem ----------

const PRECO = /R\$\s?\d[\d.]*(?:,\d{1,2})?/i;
/** O preço da frase, do jeito que está escrito. */
export const precoEm = (t: string) => t.match(PRECO)?.[0].trim();
const numeroEm = (t: string) => precoEm(t) ?? t.match(/\b\d{1,3}\s?%/)?.[0] ?? t.match(/\b\d{1,2}h(?:\d{2})?\b/i)?.[0];
const semAcento = (t: string) => t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
export const temNumero = (t: string) => Boolean(numeroEm(t));

export type Item = { texto: string; /** Índice da primeira palavra do item na frase (para casar com a voz). */ palavra: number };
/** "Burger, batata e milkshake" vira três itens. Frase comum, com vírgula de pausa, não vira lista. */
export function itensDe(texto: string): Item[] | null {
  const pedacos = texto.trim().replace(/[.!]+$/, "").split(/\s*(?:,(?!\d)|\+|•|;)\s*|\s+e\s+/i).map((p) => p.trim()).filter(Boolean);
  if (pedacos.length < 3 || pedacos.length > 5 || pedacos.some((p) => p.length > 22 || palavrasDe(p).length > 3)) return null;
  const ps = palavrasDe(texto).map((p) => p.replace(/[,;.!]+$/, ""));
  let de = 0;
  return pedacos.map((p) => {
    const i = ps.indexOf(palavrasDe(p)[0], de);
    if (i >= 0) de = i + 1;
    return { texto: p[0].toLocaleUpperCase("pt-BR") + p.slice(1), palavra: Math.max(0, i) };
  });
}

const FRACA = /^(?:vem|venha|vamos|bora|peca|pede|pedir|pelo|pela|chama|chame|chega|chegou|toda|todas|todo|todos|tudo|aqui|dentro|feito|feita|hoje|para|voce|seu|sua|nosso|nossa|quando|porque|mais|muito|passado|passada|esta|esse|essa|isso|[a-z]{2,}[aei]r)$/;

/** Destaque de quem não pediu nada: o número manda; sem número, a palavra mais forte. Frase de uma palavra não ganha. */
export function destaquePadrao(texto: string, estilo: Estilo, r: () => number): Realce[] {
  const m = REPERTORIO[estilo];
  const ps = palavrasDe(texto);
  if (ps.length < 2) return [];
  const numero = numeroEm(texto);
  // Verbo e palavra de apoio não vendem nada: saem antes de procurar a mais forte.
  const fortes = ps.map((p) => (FRACA.test(semAcento(p).replace(/[^a-z]/g, "")) ? "" : p));
  const chave = keywordIndex(fortes.filter(Boolean).join(" "));
  const trecho = numero ?? (chave >= 0 ? fortes.filter(Boolean)[chave] : undefined);
  if (!trecho) return [];
  const modos = numero ? m.preco : m.palavra;
  // O primeiro da lista sai em metade das vezes; os outros dividem o resto.
  const k = r() < 0.5 ? 0 : Math.floor(r() * modos.length);
  return realcesValidos(texto, [{ trecho, modo: modos[k] }]);
}

// ---------- transições e ritmo ----------

/**
 * A transição serve à história: quase tudo é simples, e as fortes caem na saída do gancho, na frase grande e na
 * chamada. Duas fortes nunca ficam coladas no medio.
 */
export function transicoesDaHistoria(n: number, frase: number, estilo: Estilo, efeitos: Efeitos, r: () => number): { cenas: Transicao[]; fecho: Transicao } {
  const { simples, fortes } = REPERTORIO[estilo];
  let k = Math.floor(r() * fortes.length);
  const forte = () => fortes[k++ % fortes.length];
  const chave = (i: number) => efeitos !== "calmo" && (i === frase || (i === 0 && frase !== 1) || (efeitos === "forte" && i % 2 === (frase < 0 ? 0 : frase % 2)));
  const cenas = Array.from({ length: n }, (_, i) => (chave(i) ? forte() : simples[i % simples.length]));
  return { cenas, fecho: efeitos === "calmo" ? simples[simples.length - 1] : forte() };
}

/** Curva de ritmo: abre curto, respira no meio e fecha com calma. Multiplica a duração da foto. */
export function curva(i: number, n: number): number {
  if (n < 3) return 1;
  const t = i / (n - 1);
  return Math.round((t < 0.5 ? 0.86 + 0.5 * t : 1.11 - 0.14 * (t - 0.5)) * 100) / 100;
}

// ---------- o que o dono pediu ----------

const CORES: Record<string, string> = {
  amarel: "#ffcf24", vermelh: "#e02424", azul: "#1f6feb", verde: "#1f9d55", laranja: "#f97316", rosa: "#ec4899", rox: "#7c3aed", pret: "#111111",
  branc: "#ffffff", dourad: "#d4a017", marrom: "#7b4a21", lilas: "#b794f4", vinho: "#7b1e3a", turquesa: "#14b8a6", bege: "#e8d8b8",
};
const COR = `(#[0-9a-f]{6}|(?:${Object.keys(CORES).join("|")})[a-z]{0,2})(?:\\s+(?:clar|escur|fort)[oa])?`;
const corDe = (nome: string) => (nome.startsWith("#") ? nome : CORES[Object.keys(CORES).find((k) => nome.startsWith(k)) ?? ""]);

export type Destacar = { alvo: string; preco?: boolean; modo?: ModoRealce; cor?: string };
export type Ajustes = { ritmo?: number; efeitos?: Efeitos; transicao?: "suave" | "forte" | Transicao; destacar: Destacar[]; semDestaque?: boolean; /** O que sobrou da frase (é onde pode haver um estilo). */ resto: string };

const NOMES: Array<[RegExp, Transicao]> = [
  [/rasg/, "rasga"], [/zoom/, "atravessa"], [/chicote/, "chicote"], [/fatia/, "fatias"], [/clarao|\bluz\b/, "clarao"], [/circul/, "iris"], [/estrela/, "estrela"],
  [/empurr|lado/, "empurra"], [/\bseco|\bseca|corte/, "corte"], [/cortina/, "cortina"], [/\bfusao|\bfund/, "funde"],
];

/** Lê os ajustes na frase do dono: "mais rápido", "transição mais suave", "destaca o preço", "deixa X em amarelo". */
export function lerAjustes(pedido?: string | null): Ajustes {
  let t = ` ${semAcento(pedido ?? "").replace(/["'“”‘’]/g, "").replace(/\s+/g, " ").trim()} `;
  const a: Ajustes = { destacar: [], resto: "" };
  const tira = (re: RegExp, f: (m: RegExpMatchArray) => void) => {
    t = t.replace(re, (...x) => {
      f(x.slice(0, -2) as unknown as RegExpMatchArray);
      return " ";
    });
  };
  const FIM = String.raw`(?=\s*(?:[,.;!?]|$|\se\s+(?:deixa|destaca|coloca|bota|sublinha|circula|tira|com|mais|menos|usa|faz)))`;
  const limpo = (x: string) => x.replace(/^(?:em |na |no |so )?(?:a palavra |as palavras |o nome |a frase |o |a |os |as )?/, "").replace(/(?:\s+(?:com|e|mas|a|o|de))+$/, "").trim();
  const junta = (alvo: string, resto: Omit<Destacar, "alvo">) => {
    const x = limpo(alvo);
    // "Deixa o vídeo em preto", "o fundo em azul" não é palavra da frase.
    if (!x || /^(video|reel|fundo|letra|letras|texto|tudo|cor|estilo)$/.test(x)) return;
    a.destacar.push({ alvo: x, ...(/^(preco|valor)s?$/.test(x) ? { preco: true } : {}), ...resto });
  };
  tira(/\b(?:(mais|menos|sem|com)\s+)?(?:transic\w+)((?:\s+(?!e\b|destac|deix|coloc|bot|sublinh|circul[ae]\b|tir|com\b|quero)[a-z]+){0,4})/g, (m) => {
    const cauda = m[2] ?? "";
    const nome = NOMES.find(([re]) => re.test(cauda))?.[1];
    if (m[1] === "menos" || m[1] === "sem" || /suave|calm|lent|leve|discret|simples/.test(cauda)) a.transicao = "suave";
    else if (nome) a.transicao = nome;
    else if (m[1] === "mais" || /fort|rapid|marcant|ousad|dinamic|impact|divertid/.test(cauda)) a.transicao = "forte";
  });
  const COISA = "(?:efeitos?|animac\\w+|movimentos?|firulas?|motion|enfeites?)";
  tira(new RegExp(`\\b(?:menos|sem(?: tanto| tantos| tanta)?|tira\\w*|diminui\\w*|nada de)\\s+(?:o |os |a |as )?${COISA}\\b`, "g"), () => (a.efeitos = "calmo"));
  tira(new RegExp(`\\b(?:mais|muito|muitos|bastante|capricha\\w* n[oa]s?|aumenta\\w*)\\s+(?:o |os |a |as )?${COISA}\\b`, "g"), () => (a.efeitos = "forte"));
  tira(/\b(?:(?:um pouco|bem|muito)\s+)?(?:mais|bem|muito|super)\s+(?:rapid|agitad|dinamic|aceler)\w*|\bacelera\w*\b/g, () => (a.ritmo = 0.8));
  tira(/\b(?:(?:um pouco|bem|muito)\s+)?(?:mais|bem|muito|super)\s+(?:lent|devagar|calm)\w*|\bdesacelera\w*\b/g, () => (a.ritmo = 1.25));
  tira(/\b(?:sem|tira\w*|remove\w*|nada de)\s+(?:o |os |a |as )?(?:destaques?|realces?|grifos?|marca texto)\b/g, () => (a.semDestaque = true));
  tira(new RegExp(String.raw`\b(?:deixa|deixe|coloca|coloque|poe|ponha|bota|bote|pinta|pinte|quero|muda|mude|destaca|destaque)\s+([^,.;!?]{2,60}?)\s+(?:em|de|na|com)\s+(?:a\s+)?(?:cor\s+)?${COR}\b`, "g"), (m) => junta(m[1], { modo: "cor", cor: corDe(m[2]) }));
  tira(new RegExp(String.raw`\b(?:deixa|deixe|quero|coloca|bota)\s+([^,.;!?]{2,50}?)\s+(?:bem\s+|muito\s+)?maior(?:es)?\b`, "g"), (m) => junta(m[1], { modo: "maior" }));
  tira(new RegExp(String.raw`\b(destac\w+|destaque|realc\w+|grif\w+|sublinh\w+|circul\w+|aument\w+)\s+(?!(?:em|no|na)\s+(?:tudo|geral))([^,.;!?]{2,50}?)${FIM}`, "g"), (m) =>
    junta(m[2], m[1].startsWith("sublinh") ? { modo: "sublinha" } : m[1].startsWith("circul") ? { modo: "circula" } : m[1].startsWith("grif") ? { modo: "marca" } : m[1].startsWith("aument") ? { modo: "maior" } : {}),
  );
  a.resto = t.replace(/\s+/g, " ").trim();
  return a;
}

export const temAjuste = (a: Ajustes) => Boolean(a.ritmo || a.efeitos || a.transicao || a.destacar.length || a.semDestaque);

/** Coloca os destaques pedidos na frase. O pedido do dono vale mesmo em frase curta; devolve null se nada bateu. */
export function destacarNaFrase(texto: string, atuais: Realce[] | undefined, pedidos: Destacar[], estilo: Estilo): { realces: Realce[]; achou: number[] } | null {
  const ps = palavrasDe(texto);
  const achou: number[] = [];
  const novos: Realce[] = [];
  pedidos.forEach((p, i) => {
    const trecho = p.preco ? precoEm(texto) : p.alvo;
    if (!trecho || !realcePorPalavra(ps, [{ trecho, modo: "cor" }]).includes(0)) return;
    achou.push(i);
    novos.push({ trecho, modo: p.modo ?? REPERTORIO[estilo][p.preco ? "preco" : "palavra"][0], ...(p.cor ? { cor: p.cor } : {}) });
  });
  if (!achou.length) return null;
  // O que o dono pediu passa na frente; destaque antigo na mesma palavra sai.
  const tomadas = realcePorPalavra(ps, novos);
  const ficam = (atuais ?? []).filter((r) => realcePorPalavra(ps, [r]).every((n, i) => n < 0 || tomadas[i] < 0));
  return { realces: [...novos, ...ficam].slice(0, 3), achou };
}
