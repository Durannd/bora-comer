// S1 · "Jogo de cintura" na escolha do formato. O dono pediu um formato (story, Reel, carrossel, post);
// os dados dele (Instagram, avaliações, concorrentes) dizem que outro rende mais? Então o Ravi SUGERE,
// com 2–3 motivos que citam números reais do dossiê, e deixa o dono escolher. Nunca força, nunca insiste.
// Puro e determinístico: a decisão de sugerir sai daqui, não do humor do modelo.
// Regras dos dados: o Instagram só mede reel/carrossel/foto (não há números de Stories) e o snapshot cobre
// os últimos posts sincronizados (não um período): nada de "Stories" nem "últimas 4 semanas" nos motivos.
import { formatRatioText, type Dossie, type Formato } from "./dossie";
import { plural } from "../../lib/plural";

export type PedidoFormato = "reel" | "carrossel" | "post" | "story";
export type Pedido = { formato?: PedidoFormato | string; tema?: string; objetivo?: string };
/** Mídias PRONTAS que quem pediu enxerga na biblioteca. */
export type Biblioteca = { images: number; videos: number };
export type Confianca = "alta" | "media" | "baixa";

export type Recomendacao = {
  recomendado: Formato;
  confianca: Confianca;
  /** Frases curtas (minúsculas no começo) com os fatos que sustentam o recomendado. */
  motivos: string[];
  /** Sugerir trocar o formato pedido? Só com dado numérico forte e o pedido diferente do recomendado. */
  alternativaAoPedido?: boolean;
  /** Pedido de story: o formato de post mais perto que a biblioteca permite (story não sai sozinho, só junto de um post). */
  storyVira?: Formato;
};

type DossieView = Pick<Dossie, "instagram" | "avaliacoes" | "concorrentes">;
type Motivo = { format: Formato; texto: string; peso: number; numerico: boolean };

const FORMATS: Formato[] = ["reel", "carrossel", "foto"];
const PLURAL: Record<Formato, string> = { reel: "Reels", carrossel: "carrosséis", foto: "posts de foto" };
/** Nome do formato para o dono (botões e texto). */
export const FORMAT_NAME: Record<Formato, string> = { reel: "Reel", carrossel: "carrossel", foto: "post de foto" };
export const PEDIDO_NAME: Record<PedidoFormato, string> = { reel: "Reel", carrossel: "carrossel", post: "post", story: "story" };
/** Formato do post → valor de `formato` do criar_rascunho_post. */
export const PEDIDO_OF: Record<Formato, PedidoFormato> = { reel: "reel", carrossel: "carrossel", foto: "post" };

export const isPedidoFormato = (x: unknown): x is PedidoFormato => x === "reel" || x === "carrossel" || x === "post" || x === "story";

/** O que a biblioteca permite: Reel precisa de vídeo; carrossel de 2+ mídias; foto de 1. */
export function allowedFormats(lib: Biblioteca): Set<Formato> {
  const total = lib.images + lib.videos;
  const out = new Set<Formato>();
  if (lib.videos >= 1 && total >= 1) out.add("reel");
  if (total >= 2) out.add("carrossel");
  if (total >= 1) out.add("foto");
  return out;
}

/** Story não é formato de post: o mais perto é um Reel curto vertical (com vídeo) ou um post de foto. */
export const storyTarget = (lib: Biblioteca): Formato => (lib.videos >= 1 ? "reel" : "foto");

/** Formato de post que o pedido vira (story → o mais perto que a biblioteca permite). */
export function pedidoFormat(formato: string | undefined, lib: Biblioteca): Formato | undefined {
  if (formato === "reel" || formato === "carrossel") return formato;
  if (formato === "post") return "foto";
  if (formato === "story") return storyTarget(lib);
  return undefined;
}

// Temas das avaliações (rótulos do dossiê) → formato que mostra melhor aquilo.
const PRAISE_FORMAT: Record<string, { format: Formato; why: string }> = {
  sabor: { format: "carrossel", why: "um prato por slide mostra isso de perto" },
  "porção": { format: "carrossel", why: "um carrossel mostra o tamanho de verdade" },
  "cardápio": { format: "carrossel", why: "um item por slide vira vitrine" },
  embalagem: { format: "carrossel", why: "um carrossel mostra o detalhe" },
  ambiente: { format: "reel", why: "um Reel mostra o lugar em movimento" },
  atendimento: { format: "reel", why: "um Reel de bastidor mostra quem atende" },
};
const COMPLAINT_FORMAT: Record<string, { format: Formato; why: string }> = {
  "porção": { format: "carrossel", why: "um carrossel com o tamanho real responde isso" },
  "preço": { format: "carrossel", why: "um carrossel com o que vem no prato mostra o valor" },
  "tempo de espera": { format: "reel", why: "um Reel do preparo mostra o cuidado por trás da espera" },
};

const metricOf = (f: { avgReach: number; avgInteractions: number }, m: "avgReach" | "avgInteractions") => f[m];

/**
 * Recomenda o formato e explica por quê (motivos com números do dossiê). `alternativaAoPedido` só quando:
 * o dono pediu um formato, o recomendado é outro, a confiança é alta/média, há fato numérico e o
 * recomendado ganha do pedido com folga (2+ pontos). A biblioteca limita o que se recomenda.
 */
export function recommendFormat(
  dossie: DossieView,
  pedido: Pedido,
  lib: Biblioteca,
  /** Ids dos concorrentes de exemplo (demo): citados com "(exemplo)". */
  exemplos: ReadonlySet<string> = new Set(),
): Recomendacao {
  const allowed = allowedFormats(lib);
  const asked = pedidoFormat(pedido.formato, lib);
  const score: Record<Formato, number> = { reel: 0, carrossel: 0, foto: 0 };
  const motivos: Motivo[] = [];
  const add = (m: Motivo) => {
    score[m.format] += m.peso;
    motivos.push(m);
  };

  // 1. Instagram: alcance médio por formato (2+ posts e base > 0); sem alcance, interações.
  const ig = dossie.instagram;
  if (ig) {
    const pick = (m: "avgReach" | "avgInteractions") => ig.formatos.filter((f) => f.count >= 2 && metricOf(f, m) > 0);
    const metric: "avgReach" | "avgInteractions" = pick("avgReach").length >= 2 ? "avgReach" : "avgInteractions";
    const metricName = metric === "avgReach" ? "o alcance médio" : "as interações médias";
    const rows = pick(metric).sort((a, b) => metricOf(b, metric) - metricOf(a, metric));
    if (rows.length >= 2) {
      const best = rows[0];
      const ratio = (a: (typeof rows)[number], b: (typeof rows)[number]) => Math.round((metricOf(a, metric) / metricOf(b, metric)) * 10) / 10;
      const askedRow = asked ? rows.find((r) => r.format === asked) : undefined;
      if (askedRow && askedRow.format === best.format) {
        // O pedido é o que mais rende: ponto para ele (e nada de sugerir outro).
        const r = ratio(best, rows[1]);
        if (r >= 1.2)
          add({
            format: best.format,
            texto: `nos seus posts analisados, ${PLURAL[best.format]} tiveram ${formatRatioText(r)} ${metricName} dos ${PLURAL[rows[1].format]}`,
            peso: 3,
            numerico: true,
          });
      } else {
        const base = askedRow ?? rows[rows.length - 1];
        const r = ratio(best, base);
        if (r >= 1.2)
          add({
            format: best.format,
            texto: `nos seus posts analisados, ${PLURAL[best.format]} tiveram ${formatRatioText(r)} ${metricName} dos ${PLURAL[base.format]}`,
            // Comparado com o próprio formato pedido pesa mais que "melhor x pior".
            peso: r >= 1.5 ? (askedRow ? 3 : 2) : 1,
            numerico: true,
          });
      }
    }
  }

  // 2. Avaliações: o que o cliente elogia (ou reclama) e qual formato mostra isso melhor.
  const elogio = dossie.avaliacoes.elogios.find((e) => e.count >= 3 && PRAISE_FORMAT[e.tema]);
  if (elogio) {
    const m = PRAISE_FORMAT[elogio.tema];
    add({ format: m.format, texto: `${plural(elogio.count, "avaliação elogia", "avaliações elogiam")} o ${elogio.tema}: ${m.why}`, peso: 1, numerico: true });
  }
  const queixa = dossie.avaliacoes.reclamacoes.find((e) => e.count >= 3 && COMPLAINT_FORMAT[e.tema]);
  if (queixa) {
    const m = COMPLAINT_FORMAT[queixa.tema];
    add({ format: m.format, texto: `${plural(queixa.count, "avaliação reclama", "avaliações reclamam")} de ${queixa.tema}: ${m.why}`, peso: 1, numerico: true });
  }

  // 3. Concorrentes que se destacam com o formato (sem número: só apoio, nunca decide sozinho).
  for (const [format, re] of [
    ["reel", /\breels?\b/i],
    ["carrossel", /carross/i],
  ] as Array<[Formato, RegExp]>) {
    const c = dossie.concorrentes.find((x) => x.formatos.slice(0, 2).some((f) => re.test(f)));
    if (c) add({ format, texto: `${c.name}${exemplos.has(c.id) ? " (exemplo)" : ""} se destaca com ${format === "reel" ? "Reels" : "carrosséis"}`, peso: 1, numerico: false });
  }

  // 4. Objetivo dito pelo dono.
  if (pedido.objetivo === "alcance")
    add({ format: "reel", texto: "para alcançar gente nova, Reel é o que o Instagram mais mostra para quem não segue", peso: 1, numerico: false });
  else if (pedido.objetivo === "engajamento")
    add({ format: "carrossel", texto: "para conversar com quem já segue, carrossel é mais salvo", peso: 1, numerico: false });

  // Escolha: o de maior pontuação que a biblioteca permite; empate fica com o pedido.
  const candidates = FORMATS.filter((f) => allowed.has(f));
  const fallback: Formato = asked && allowed.has(asked) ? asked : (candidates[0] ?? "foto");
  let recomendado = fallback;
  for (const f of candidates) if (score[f] > score[recomendado]) recomendado = f;

  const mine = motivos.filter((m) => m.format === recomendado).sort((a, b) => Number(b.numerico) - Number(a.numerico) || b.peso - a.peso);
  const numeric = mine.some((m) => m.numerico);
  const s = score[recomendado];
  const confianca: Confianca = s >= 4 && numeric ? "alta" : s >= 2 && numeric ? "media" : "baixa";
  const lead = asked ? s - score[asked] : 0;
  const alternativaAoPedido = Boolean(pedido.formato && asked && recomendado !== asked && confianca !== "baixa" && numeric && lead >= 2);

  return {
    recomendado,
    confianca,
    // Curto: com 2 fatos numéricos, o apoio sem número fica de fora.
    motivos: (mine.filter((m) => m.numerico).length >= 2 ? mine.filter((m) => m.numerico) : mine).slice(0, 3).map((m) => m.texto),
    ...(alternativaAoPedido ? { alternativaAoPedido: true } : {}),
    ...(pedido.formato === "story" ? { storyVira: storyTarget(lib) } : {}),
  };
}

// ---------- Texto e escolha (canal e chat) ----------

/** Aviso honesto de story: avulso não existe; o post aprovado pode ir também para os stories (nunca "criei o story"). */
export function storyNote(vira: Formato): string {
  return vira === "reel"
    ? "Story sozinho eu ainda não faço, então a Nina faz um Reel curto e vertical. Depois que ele sai no seu perfil, pode ir também para os stories: eu te mostro isso antes de você aprovar."
    : "Story sozinho eu ainda não faço, então a Nina faz um post de foto. Depois que ele sai no seu perfil, pode ir também para os stories: eu te mostro isso antes de você aprovar.";
}

const joinPt = (xs: string[]) => (xs.length <= 1 ? (xs[0] ?? "") : `${xs.slice(0, -1).join("; ")} e ${xs[xs.length - 1]}`);

/** `aberto` (QA-T5): o dono não disse o formato; `pedido` é só a outra opção oferecida. */
export type FormatChoice = { pedido: PedidoFormato; recomendado: Formato; aberto?: boolean };

/** Botões da sugestão: [Fazer recomendado, Manter pedido] (cabem nos 20 caracteres do WhatsApp). */
export const choiceButtons = (c: FormatChoice): [string, string] =>
  c.aberto
    ? [`Fazer ${FORMAT_NAME[c.recomendado]}`, `Fazer ${c.pedido === "post" ? "post de foto" : PEDIDO_NAME[c.pedido]}`]
    : [`Fazer ${FORMAT_NAME[c.recomendado]}`, `Manter ${PEDIDO_NAME[c.pedido]}`];

// ---------- QA-T5 · pedido de post sem formato (foto com legenda, "faz um post") ----------

/**
 * "faz um post", foto com legenda: o formato não foi dito ("post" genérico conta como não dito, a não ser
 * que ele fale em foto). A legenda da biblioteca ("Mandei uma foto pela biblioteca…") não conta como "foto".
 */
export function formatUnspecified(formato: string | undefined, question: string): boolean {
  if (!formato || !isPedidoFormato(formato)) return true;
  if (!question.trim()) return false; // sem a fala do dono (chamada interna): vale o formato passado
  const asked = question.replace(/^Mandei (?:uma foto|um v[ií]deo) pela biblioteca do \S+ com esta legenda:/i, "");
  // O modelo pode "decidir" (ex.: Reel na foto com legenda): só vale o formato que o dono escreveu.
  if (formato === "post") return !/\b(fotos?|imagem|post de foto|foto [uú]nica)\b/i.test(asked);
  return !NAMES[formato].test(asked);
}

/** A outra opção para oferecer ao lado do recomendado (o que a biblioteca permite). */
export function alternativeFormat(rec: Formato, lib: Biblioteca): Formato | null {
  const allowed = allowedFormats(lib);
  return (["carrossel", "reel", "foto"] as Formato[]).find((f) => f !== rec && allowed.has(f)) ?? null;
}

/** "Bora! Para X, sugiro carrossel: <motivo com número>. Prefere carrossel ou post de foto?" */
export function openSuggestionText(rec: Recomendacao, alt: Formato, tema?: string): string {
  const t = tema ? temaSemFormato(tema).slice(0, 60) : "";
  const motivos = rec.motivos.slice(0, 2);
  const why = motivos.length
    ? `: ${joinPt(motivos)}`
    : " (ainda não tenho números da sua página para comparar formatos, vou pelo que costuma render no seu nicho)";
  return `Bora fazer${t ? ` o post de “${t}”` : " esse post"}! Minha sugestão é ${FORMAT_NAME[rec.recomendado]}${why}. Prefere ${FORMAT_NAME[rec.recomendado]} ou ${FORMAT_NAME[alt]}? Só gero depois da sua escolha.`;
}

/** Tema sem o formato ("story do smash" → "smash"): o formato vem à parte (e pode ter mudado). */
export const temaSemFormato = (tema: string) =>
  tema
    .replace(/\b(um |uma |o |a )?(stor(?:y|ies)|reels?|carross\S*|post(?: de foto)?|foto)\s+(d[eoa]s?|com|sobre)\s+/gi, "")
    .replace(/\s+/g, " ")
    .trim();

/** Mensagem curta e amigável: sim ao pedido + a ideia com até 3 motivos + "qual prefere?". */
export function suggestionText(rec: Recomendacao, pedido: { formato: PedidoFormato; tema?: string }): string {
  const tema = pedido.tema ? temaSemFormato(pedido.tema).slice(0, 60) : undefined;
  const opener =
    pedido.formato === "story"
      ? `Faço sim! ${storyNote(rec.storyVira ?? "foto")}`
      : `Posso fazer o ${PEDIDO_NAME[pedido.formato]}, sim!`;
  const motivos = rec.motivos.slice(0, 3);
  const what = `Um ${FORMAT_NAME[rec.recomendado]}${tema ? ` de “${tema}”` : ""}`;
  return `${opener} Só uma ideia: ${joinPt(motivos)}. ${what} costuma dar mais resultado. Qual prefere?`;
}

const NAMES: Record<PedidoFormato, RegExp> = {
  reel: /\b(reels?|v[ií]deo)\b/i,
  carrossel: /\b(carross?[eé]is|carross?el|carousel)\b/i,
  post: /\b(post(?:zinho)?|foto)\b/i,
  story: /\b(stor(?:y|ies|ys)|storie)\b/i,
};
const nameRe = (f: Formato | PedidoFormato) => NAMES[f === "foto" ? "post" : f];

const CHOICE_WORDS = new Set(
  (
    "1 2 1) 2) opção opcao primeira segunda fazer faz faça faca fazê fazer pode ser vai vamos bora de o a os as um uma " +
    "manter mantém mantem mantenha manteria quero prefiro melhor então entao sim não nao mesmo esse essa este esta isso " +
    "deixa como assim fica com no na segue do da jeito que eu pedi em vez ao invés inves lugar ok beleza fechado " +
    "né ne por favor pfv pf mesmo"
  ).split(" "),
);

/**
 * Resposta do dono à sugestão: "1", "Fazer carrossel", "pode ser carrossel" → recomendado; "2", "Manter
 * story", "mantém", "não, quero story" → pedido. Ambíguo ou outro assunto → null (segue o modelo).
 */
export function parseFormatChoice(text: string, c: FormatChoice): "recomendado" | "pedido" | null {
  const t = text.trim().toLowerCase().replace(/[!.?]+$/g, "");
  if (!t || t.length > 160) return null;
  // Só resposta "pura" (número, verbo de escolha, nome do formato): "faz um carrossel do brunch" é um
  // pedido novo (outro assunto) e vai para o modelo.
  const words = t.split(/[\s,;:]+/).filter(Boolean);
  if (words.some((w) => !CHOICE_WORDS.has(w) && !Object.values(NAMES).some((re) => re.test(w)))) return null;
  if (/^(1|1\)|op[cç][aã]o 1|a primeira|primeira)$/.test(t)) return "recomendado";
  if (/^(2|2\)|op[cç][aã]o 2|a segunda|segunda)$/.test(t)) return "pedido";
  const rec = nameRe(c.recomendado).test(t);
  const ped = nameRe(c.pedido).test(t);
  const keep = /\b(mant[eé]m|mantem|manter|mantenha|deixa (como|assim)|fica (com|no|assim)|segue com|do jeito que pedi|o que eu pedi)\b/.test(t);
  // "em vez do story" / "no lugar do carrossel": o nome citado é o descartado.
  const instead = /\b(em vez d[eoa]s?|ao inv[eé]s d[eoa]s?|no lugar d[eoa]s?)\s+(?:um |uma |o |a )?(\S+)/.exec(t)?.[2] ?? "";
  if (instead) {
    if (nameRe(c.pedido).test(instead)) return "recomendado";
    if (nameRe(c.recomendado).test(instead)) return "pedido";
  }
  if (keep && !rec) return "pedido";
  // "não quero carrossel" / "carrossel não" recusa o sugerido.
  const refused = new RegExp(String.raw`\bn[aã]o (?:quero |precisa (?:de )?|faz )?(?:um |uma |o |a )?${nameRe(c.recomendado).source}|${nameRe(c.recomendado).source},? n[aã]o\b`, "i");
  if (rec && !ped) return refused.test(t) ? "pedido" : "recomendado";
  if (ped && !rec) return "pedido";
  // "sim", "pode": a pergunta foi "qual prefere?" — não dá para saber qual.
  return null;
}

/** O dono já cravou o formato ("só story", "story mesmo", "tem que ser Reel"): não sugere nada. */
export function insistsOnFormat(text: string, formato: string): boolean {
  if (!isPedidoFormato(formato)) return false;
  const t = text.toLowerCase();
  const n = NAMES[formato].source;
  return new RegExp(
    String.raw`\b(s[oó]|apenas|somente|tem que ser|precisa ser|quero mesmo)\s+(?:um |uma |o |a |em |de )?${n}|${n}\s+mesmo\b|\bnada de (?!${n})|\bn[aã]o quero (?:um |uma |o |a )?(?!${n})(reels?|carross|post|foto|stor)`,
    "i",
  ).test(t);
}

// ---------- F13 · pedido com o personagem do Estúdio ----------

/**
 * Formato de um pedido com o personagem (ele só aparece em Reel): sem formato, Reel ou story → Reel, sem
 * perguntar de novo; carrossel/post → mantém o pedido e o cartão avisa que o personagem fica de fora.
 */
export function characterFormat(formato: string | undefined): { format: "reel"; aviso?: undefined } | { format?: undefined; aviso: string } {
  if (!formato || formato === "reel" || formato === "story") return { format: "reel" };
  const nome = formato === "carrossel" ? "carrossel" : "post de foto";
  return {
    aviso: `O personagem só aparece no Reel: no ${nome} ele fica de fora. Quer que eu faça um Reel com ele? É só dizer “faz Reel”.`,
  };
}

/** Pedido com personagem não passa pela pergunta "carrossel ou Reel?": o formato já está decidido (ou avisado no cartão). */
export const skipsFormatQuestion = (raw: Record<string, unknown>) => raw.com_personagem === true;
