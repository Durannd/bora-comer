// Pesquisa "últimos 30 dias" (método do last30days, MIT, adaptado): perguntas expandidas, busca com
// Google Search grounding do Gemini e um parser que só aceita achado com fonte ("sem fonte, não afirma").
// Fontes: só a busca do Google via Gemini. Nada de raspar Reddit, X, TikTok, Instagram etc.
import { corta } from "./text";
import { isFoodNiche } from "./niche";

const DAY = 86400000;
export const RESEARCH_WINDOW_DAYS = 30;
/**
 * Teto de consultas de grounding por ciclo do Radar e validade do cache. A busca do Google é o maior custo por cliente,
 * então roda 1x por semana: meio dia a menos que 7 para a rodada do mesmo horário, na semana seguinte, já renovar.
 */
export const MAX_RADAR_QUERIES = 4;
export const RESEARCH_TTL_MS = 6.5 * 24 * 3600000;

export type FindingSource = { title: string; url: string };
export type Finding = {
  /** AAAA-MM-DD (publicação ou data do evento); ausente quando a fonte não diz. */
  date?: string;
  /** Só na pesquisa de concorrente: promocao | novidade | evento | comentario. */
  kind?: string;
  text: string;
  sources: FindingSource[];
};

/** Dia (AAAA-MM-DD) no fuso de Brasília. */
export const brtDate = (ms: number) => new Date(ms - 3 * 3600000).toISOString().slice(0, 10);
const brShort = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

type BusinessLike = { name: string; niche: string; city: string; neighborhood: string; menuHighlights: string[] };

const cityOf = (city: string) => city.split(",")[0].trim();

/**
 * Expansão de consultas (como o planner do last30days): o mesmo assunto visto por ângulos diferentes,
 * do mais local ao mais amplo. No máximo MAX_RADAR_QUERIES.
 */
export function radarQueries(b: BusinessLike): string[] {
  const city = cityOf(b.city);
  const food = isFoodNiche(b.niche);
  const queries = [
    `novidades, lançamentos, festivais e promoções de ${b.niche} em ${city}`,
    `eventos, feiras e novidades no bairro ${b.neighborhood} e arredores, em ${city}`,
    `tendências de ${b.niche} no Brasil: ${food ? "sabores, pratos e formatos" : "produtos, serviços e formatos"} que viralizaram`,
    `eventos e datas em ${city} nas próximas três semanas que movimentam ${food ? "bares, restaurantes e delivery" : `o comércio de ${b.niche}`}`,
  ];
  return queries.slice(0, MAX_RADAR_QUERIES);
}

/** Pergunta de pesquisa com janela explícita e formato de linha fácil de conferir. */
export function researchPrompt(query: string, now: number): string {
  const since = brtDate(now - RESEARCH_WINDOW_DAYS * DAY);
  return [
    `Hoje é ${brShort(brtDate(now))}. Use a busca do Google (faça de 2 a 3 buscas diferentes) para achar o que saiu nos últimos ${RESEARCH_WINDOW_DAYS} dias (desde ${brShort(since)}) sobre: ${query}.`,
    "Responda SÓ com até 6 linhas, uma por achado, neste formato:",
    "AAAA-MM-DD | achado em uma frase, com os nomes e números que aparecem nas fontes",
    "Use a data de publicação ou a data do evento; escreva ? se não souber. Só o que estiver nas fontes, sem opinião e sem introdução.",
    "Ignore política, crime, tragédia e religião. Se não houver nada desses últimos 30 dias, responda só NADA.",
  ].join("\n");
}

export const COMPETITOR_KINDS = ["promocao", "novidade", "evento", "comentario"] as const;

/** Pergunta "o que mudou no concorrente" (1 por concorrente por dia). */
export function competitorPrompt(name: string, b: Pick<BusinessLike, "niche" | "city">, now: number): string {
  const since = brtDate(now - RESEARCH_WINDOW_DAYS * DAY);
  return [
    `Hoje é ${brShort(brtDate(now))}. Use a busca do Google para achar o que mudou nos últimos ${RESEARCH_WINDOW_DAYS} dias (desde ${brShort(since)}) em "${name}", ${b.niche} em ${cityOf(b.city)}: promoção, item novo, evento ou o que estão falando dele na imprensa e em sites.`,
    "Responda SÓ com até 4 linhas, uma por achado, neste formato:",
    "AAAA-MM-DD | tipo | achado em uma frase que começa com o nome do lugar",
    `tipo é um destes: ${COMPETITOR_KINDS.join(", ")}. Use ? quando não souber a data.`,
    `Só o que a busca mostrar e for sobre "${name}" em ${cityOf(b.city)}. Responda só depois de buscar; se a busca não achar nada desses últimos 30 dias, responda só NADA.`,
  ].join("\n");
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9%$ ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** Sem travessão nem meia-risca no texto que chega ao dono (regra de estilo). */
export const noDashes = (s: string) => s.replace(/\s*[—–]\s*/g, ", ").replace(/\s+/g, " ").trim();

type Answer = { text: string; sources: Array<{ title: string; uri: string }>; supports: Array<{ text: string; sources: number[] }> };

/**
 * Lê as linhas "data | [tipo |] achado" e devolve só as sustentadas por pelo menos uma fonte do
 * grounding (groundingSupports). Linha sem fonte é descartada: não afirmamos o que a busca não mostrou.
 * Datas fora da janela (mais velhas que 30 dias ou além de 60 dias à frente) também saem.
 */
export function parseFindings(answer: Answer, now: number, opts: { withKind?: boolean; max?: number } = {}): Finding[] {
  if (!answer.text || /^\s*nada\.?\s*$/i.test(answer.text)) return [];
  // Um trecho sustentado pode cobrir mais de uma linha: cada linha dele herda as mesmas fontes.
  const supports = answer.supports.flatMap((s) => s.text.split("\n").map((part) => ({ text: norm(part.replace(/^.*?\|\s*/, "")), sources: s.sources })));
  const out: Finding[] = [];
  for (const raw of answer.text.split("\n")) {
    const line = raw.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").replace(/^\**data\**\s*:?\s*/i, "").trim();
    const m = line.match(/^(\d{4}-\d{2}-\d{2}|\?)\s*\|\s*(.+)$/);
    if (!m) continue;
    let body = m[2].trim();
    let kind: string | undefined;
    if (opts.withKind) {
      const k = body.match(/^([a-zçãéá_]+)\s*\|\s*(.+)$/i);
      if (!k) continue;
      const nk = norm(k[1]).replace(/ /g, "_");
      kind = (COMPETITOR_KINDS as readonly string[]).includes(nk) ? nk : "comentario";
      body = k[2].trim();
    }
    const nl = norm(body);
    if (nl.length < 12) continue;
    // Fonte do achado: os supports cujo trecho está nesta linha (ou a contém).
    const idx = new Set<number>();
    for (const s of supports) {
      if (s.text.length < 12) continue;
      if (nl.includes(s.text) || s.text.includes(nl) || norm(line).includes(s.text)) s.sources.forEach((i) => idx.add(i));
    }
    const sources = [...idx]
      .map((i) => answer.sources[i])
      .filter((s): s is { title: string; uri: string } => Boolean(s?.uri))
      .map((s) => ({ title: s.title || hostOf(s.uri), url: s.uri }))
      .filter((s, i, arr) => arr.findIndex((o) => o.url === s.url) === i);
    if (!sources.length) continue;
    const date = m[1] === "?" ? undefined : m[1];
    if (date) {
      const t = Date.parse(`${date}T12:00:00-03:00`);
      if (!Number.isFinite(t) || t < now - (RESEARCH_WINDOW_DAYS + 1) * DAY || t > now + 60 * DAY) continue;
    }
    out.push({ ...(date ? { date } : {}), ...(kind ? { kind } : {}), text: corta(noDashes(body).replace(/\.$/, ""), 280), sources });
    if (out.length >= (opts.max ?? 6)) break;
  }
  return out;
}

/** Quantas linhas no formato de achado a resposta trouxe (para registrar as descartadas por falta de fonte). */
export function claimLines(text: string): number {
  return text.split("\n").filter((l) => /^\s*(?:[-*•]\s*)?(?:\**data\**\s*:?\s*)?(\d{4}-\d{2}-\d{2}|\?)\s*\|/i.test(l)).length;
}

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

const GENERIC_NAME = new Set(["hamburgueria", "burger", "burguer", "lanchonete", "restaurante", "bar", "cafe", "pizzaria", "loja", "studio", "salao", "curitiba", "the"]);

/** O achado fala MESMO do concorrente? Exige uma palavra marcante do nome no texto. */
export function mentionsName(text: string, name: string): boolean {
  const t = ` ${norm(text)} `;
  const words = norm(name)
    .split(" ")
    .filter((w) => w.length >= 4 && !GENERIC_NAME.has(w));
  if (!words.length) return t.includes(` ${norm(name)} `);
  return words.some((w) => t.includes(` ${w} `));
}

/** Junta achados de várias consultas, sem repetir o mesmo texto ou a mesma fonte única. */
export function mergeFindings(lists: Finding[][], max = 16): Finding[] {
  const out: Finding[] = [];
  for (const f of lists.flat()) {
    const key = norm(f.text);
    if (out.some((o) => norm(o.text) === key)) continue;
    out.push(f);
    if (out.length >= max) break;
  }
  return out;
}
