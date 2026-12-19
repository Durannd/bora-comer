// Trava de fatos: o post só fala de material, nota ou elogio de cliente que esteja nos dados do negócio.
// Caso real (18/12): carteira de tecido virou "couro" no título e "5/5 no Google" sem nenhuma avaliação. Puro.

/** Materiais que mudam o que o cliente está comprando. Fora da lista o que tem outro sentido comum ("batata palha", "hora de ouro"). */
const MATERIALS = [
  "couro", "camurça", "tecido", "algodão", "linho", "seda", "veludo", "cetim", "feltro", "jeans", "crochê", "tricô", "macramê",
  "madeira", "bambu", "vidro", "cerâmica", "porcelana", "resina", "acrílico", "aço inox", "banhado a ouro", "folheado a ouro", "prata 925",
];
const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const has = (text: string, word: string) => new RegExp(`(^|[^a-z])${norm(word)}s?(?![a-z])`).test(norm(text));

const RATING = /\b[1-5](?:[.,]\d)?\s*(?:\/|de)\s*5\b|\b(?:5|cinco)\s+estrelas|\bnota\s+(?:\d|máxima|maxima)|\bavaliaç(?:ão|ões)\b[^.!?\n]*\bgoogle\b/i;
const PRAISE = /\b(?:dizem|diz|contam|falam|elogiam|amam|aprovam)\s+(?:os\s+|as\s+|o\s+|a\s+)?(?:(?:nossos|nossas|meus|minhas)\s+)?client(?:es|e)\b|\bclientes\s+(?:dizem|contam|falam|elogiam|amam|aprovam)\b/iu;

/** Afirmações que só o dono pode fazer. Valem se os dados da casa já dizem a mesma coisa (com o mesmo número). */
const CLAIMS: Array<{ label: string; re: RegExp; proof?: RegExp; /** A prova precisa ser a mesma frase. */ exata?: boolean }> = [
  { label: "prêmio", re: /\bpremiad[oa]s?\b|\bpr[êe]mios?\s+(?:de|do|da)\b|\beleit[oa]s?\b/i },
  { label: "mais vendido", re: /\b(?:mais|campe(?:ão|ã|ões|ãs)\s+de)\s+(?:vendid[oa]s?|pedid[oa]s?|vendas)\b|\bqueridinh[oa]s?\s+d[oae]s?\s+client/i },
  { label: "melhor da região", re: /\b(?:[oa]s?\s+)?melhor(?:es)?\s+(?:[\p{L}]+\s+){0,3}(?:d[aeo]s?|em)\s+(?:cidade|bairro|regi[ãa]o|brasil|pa[íi]s|mundo|s[ãa]o paulo|sp|rio|zona)(?!\p{L})|\bn(?:º|°|úmero|umero)\s*(?:1|um)\b/iu },
  // Vale mesmo com avaliações no cadastro: "todo mundo" ninguém mediu.
  { label: "elogio exagerado", re: /\btodo mundo\s+(?:\p{L}+\s+)?(?:elogia|comenta|aprova|ama|adora|recomenda|fala)\b|\bmais\s+(?:elogiad|amad|comentad|famos)[oa]s?\b|\bquem\s+(?:já\s+)?(?:prov|experiment|compr|conhec)\p{L}+(?:\s+[^\s.!?]+){0,6}\s+(?:volta|aprova|recomenda|dúvida|elogia)\b|\b(?:queridinh|favorit)[oa]s?\s+d[aeo]s?\s+(?:casa|galera|clientela|pessoal|client|bairro)/iu, exata: true },
  { label: "melhor da região", re: /\b[Mm]elhor(?:es)?\s+(?:\p{L}+\s+){0,3}(?:d[aeo]s?|em|n[ao])\s+(?!Natal|P[áa]scoa|Dia|Ano|Carnaval|R[ée]veillon)\p{Lu}\p{L}+/u },
  { label: "artesanal", re: /\bartesana(?:l|is)\b/i, proof: /artesa|(?<!\p{L})[àa] m[ãa]o(?!\p{L})|manual|handmade|ateli|fermenta[çc][ãa]o natural/iu },
  { label: "tempo de casa", re: /\b(?:há|a)?\s*(?:mais de\s+)?\d+\s+anos\s+(?:de\s+(?:tradi[çc][ãa]o|hist[óo]ria|mercado|experi[êe]ncia|casa)|cuidando|fazendo|servindo|atendendo)|\bhá\s+(?:mais de\s+)?\d+\s+anos\b|\bdesde\s+(?:19|20)\d\d\b/i },
  { label: "número de clientes", re: /(?:\+\s?|mais de\s+)?\b\d[\d.]*\s*(?:mil\s+)?(?:client(?:es|e)|pedidos|vendas|fam[íi]lias|pessoas atendidas)\b/i },
  { label: "selo ou composição", re: /\borg[âa]nic[oa]s?\b|\bvegan[oa]s?\b|\b(?:sem|zero)\s+(?:gl[úu]ten|lactose|a[çc][úu]car|conservantes?)\b|\bhipoalerg[êe]nic[oa]s?\b|\bcertificad[oa]s?\b/i },
  { label: "feito à mão", re: /\b(?:feit[oa]s?|costurad[oa]s?|pintad[oa]s?|produzid[oa]s?)\s+(?:todo\s+|tudo\s+)?[àa]\s+m[ãa]o(?!\p{L})/iu, proof: /artesa|(?<!\p{L})[àa] m[ãa]o(?!\p{L})|manual|handmade|ateli/iu },
];
const digits = (s: string) => s.replace(/\D/g, "");
const claimProven = (text: string, known: string, c: (typeof CLAIMS)[number]) => {
  const said = text.match(c.re)?.[0] ?? "";
  if (c.proof) return c.proof.test(known);
  const there = known.match(new RegExp(c.re.source, `${c.re.flags}g`)) ?? [];
  return there.some((k) => (c.exata ? norm(k) === norm(said) : digits(k) === digits(said)));
};

export type FactSources = { texts: string[]; hasReviews: boolean; /** Nota média real (null: não há). */ nota?: number | null };

/** "5/5" e "5 estrelas" só com a nota média real do negócio, uma casa decimal. */
const notaErrada = (text: string, nota: number | null | undefined): boolean => {
  if (nota === undefined) return false;
  const dita = text.match(/\b([1-5](?:[.,]\d)?)\s*(?:(?:\/|de)\s*5\b|estrelas)|\bnota\s+(\d(?:[.,]\d)?)/i);
  const n = dita ? Number((dita[1] ?? dita[2]).replace(",", ".")) : /cinco\s+estrelas|nota\s+m[áa]xima/i.test(text) ? 5 : undefined;
  return n !== undefined && (nota === null || Math.abs(n - nota) >= 0.05);
};

/** O que o texto afirma sem prova ("couro", "nota ou elogio de cliente"). */
export function unprovenFacts(text: string, sources: FactSources): string[] {
  const known = sources.texts.join("\n");
  const out = MATERIALS.filter((m) => has(text, m) && !has(known, m));
  if (!sources.hasReviews && ((RATING.test(text) && !RATING.test(known)) || (PRAISE.test(text) && !PRAISE.test(known)))) out.push("nota ou elogio de cliente");
  else if (sources.hasReviews && notaErrada(text, sources.nota) && !RATING.test(known)) out.push("nota ou elogio de cliente");
  for (const c of CLAIMS) if (c.re.test(text) && !claimProven(text, known, c)) out.push(c.label);
  return [...new Set(out)];
}

/** Tira as frases sem prova e guarda o resto do texto como estava. */
export function dropUnproven(text: string, sources: FactSources): string {
  if (!unprovenFacts(text, sources).length) return text;
  return text
    .split("\n")
    .map((line) => {
      // A citação com ponto dentro das aspas é uma frase só: "Impecável!", dizem nossos clientes.
      if (PRAISE.test(line) && unprovenFacts(line, sources).length && /["“”]/.test(line)) return null;
      const kept = line.split(/(?<=[.!?…])\s+/).filter((s) => !unprovenFacts(s, sources).length);
      return kept.length || !line.trim() ? kept.join(" ") : null;
    })
    .filter((line): line is string => line !== null)
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const yearOf = (at: number) => new Date(at - 3 * 3600_000).getUTCFullYear();
const badYear = (year: string, at: number, known: string) => Number(year) !== yearOf(at) && Number(year) !== yearOf(at) + 1 && !known.includes(year);

/** Ano que não é o do post nem o seguinte sai do texto ("Natal 2025" em dezembro de 2026 vira "Natal"). Ano que o dono escreveu fica. */
export function fixYears(text: string, at: number, known = ""): string {
  const out = text
    .replace(/(\s+(?:de|em|para|-|\/))?(\s*)\b(20[2-9]\d)\b(?![.,]\d|\s*(?:g|ml|kg|reais|unidades|peças)\b)/gi, (all: string, _prep, _space, year: string, pos: number, whole: string) =>
      /(?:R\$|\d)\s*$/.test(whole.slice(0, pos)) || !badYear(year, at, known) ? all : "",
    );
  if (out === text) return text;
  return out
    .replace(/ {2,}/g, " ")
    .replace(/ +([.,!?])/g, "$1")
    .trim();
}

const flat = (s: string) => norm(s).replace(/[^a-z0-9]/g, "");
/** Promessa, elogio e etiqueta de caçar curtida: não dizem nada do negócio ou dizem o que ninguém provou. */
const TAG_CLAIM = /gratis|desconto|promocao|promo$|oferta|liquida|imperdivel|melhor|maisvendid|premiad|estrelas|avaliac|numero1|garantid|entrega|delivery|organic|vegan|semgluten|semlactose/;
const TAG_NOISE = /^(?:love|instagood|insta(?:gram|daily|mood)?|follow\w*|like\w*|fyp|foryou\w*|explore\w*|viral\w*|trend\w*|sdv|segue\w*|curte\w*|reels?(?:brasil)?|brasil)$/;

/**
 * Hashtags que vão para o post: no máximo 5, sem ano errado, promessa, material sem prova nem etiqueta genérica.
 * Sobrou pouco: entram as do lugar e do ramo, montadas aqui e não pela IA.
 */
export function safeHashtags(tags: string[], e: { at: number; city?: string; neighborhood?: string; niche?: string; known?: string[] }): string[] {
  const known = (e.known ?? []).join("\n");
  const knownFlat = flat(known);
  const out: string[] = [];
  const add = (raw: string) => {
    const tag = raw.replace(/[^\p{L}\p{N}_]/gu, "").replace(/20[2-9]\d/g, (y) => (badYear(y, e.at, known) ? "" : y));
    const key = flat(tag);
    if (key.length < 3 || key.length > 30 || /^\d+$/.test(key) || (TAG_NOISE.test(key) && !norm(known).includes(`#${key}`)) || out.some((t) => flat(t) === key)) return;
    const claim = key.match(TAG_CLAIM)?.[0];
    if (claim && !knownFlat.includes(claim)) return;
    if (MATERIALS.some((m) => flat(m).length > 4 && key.includes(flat(m)) && !has(known, m))) return;
    out.push(`#${tag}`);
  };
  for (const t of tags) add(t);
  const place = [e.neighborhood, e.city?.split(",")[0], e.niche].map((x) => norm(x ?? "").replace(/[^a-z0-9]/g, ""));
  for (const p of place) if (out.length < 3 && p) add(p);
  return out.slice(0, 5);
}
