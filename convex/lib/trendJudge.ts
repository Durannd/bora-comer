// Juiz das tendências (método do last30days, MIT, adaptado): junta candidatos de todas as fontes,
// deduplica, mede recência, fontes independentes e engajamento, dá o rótulo de momento e escolhe as
// 3 a 5 pautas da semana com um "porquê" que sempre cita número ou fonte. Lógica pura e testável.

import { corta } from "./text";

const DAY = 86400000;
const WINDOW = 30;

export type Momentum = "subindo" | "no_pico" | "esfriando";
export const MOMENTUM_LABEL: Record<Momentum, string> = { subindo: "Subindo", no_pico: "No pico", esfriando: "Esfriando" };

export type JudgeEvidence = { source: string; term: string; detail: string; url?: string; date?: string };
export type JudgeKind = "busca" | "data" | "clima" | "evento" | "nicho" | "social";
export type JudgeCandidate = {
  key: string;
  label: string;
  kind: JudgeKind;
  velocity: number;
  deadline: number;
  evidence: JudgeEvidence[];
  /** 0 a 1, quando a fonte traz volume (Google Trends, views do YouTube). */
  engagement?: number;
  /** Veio da pesquisa dos últimos 30 dias (web). */
  web?: boolean;
};

const STOP = new Set(
  "a o e de da do das dos em no na nos nas um uma para por com sem que se ao aos as os mais como sua seu suas seus the and of em alta novo nova".split(" "),
);

export function tokens(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^a-z0-9 ]+/g, " ")
      .split(" ")
      .filter((w) => w.length > 2 && !STOP.has(w)),
  );
}

/** Jaccard de palavras (sem acento e sem palavras vazias). */
export function similarity(a: string, b: string): number {
  const ta = tokens(a);
  const tb = tokens(b);
  if (!ta.size || !tb.size) return 0;
  let inter = 0;
  for (const t of ta) if (tb.has(t)) inter++;
  return inter / (ta.size + tb.size - inter);
}

const urlKey = (u?: string) => (u ? u.replace(/^https?:\/\/(www\.)?/, "").replace(/[?#].*$/, "").replace(/\/$/, "") : "");

/**
 * Deduplica: mesma chave, mesma URL ou rótulos parecidos (≥ threshold) viram um candidato só, com as
 * evidências somadas. Datas comerciais e clima não se fundem com nada (têm prazo próprio).
 */
export function dedupeCandidates(list: JudgeCandidate[], threshold = 0.5): JudgeCandidate[] {
  const out: JudgeCandidate[] = [];
  for (const c of list) {
    const fixed = c.kind === "data" || c.kind === "clima";
    const urls = new Set(c.evidence.map((e) => urlKey(e.url)).filter(Boolean));
    const twin = fixed
      ? out.find((o) => o.key === c.key)
      : out.find(
          (o) =>
            o.kind !== "data" &&
            o.kind !== "clima" &&
            (o.key === c.key || o.evidence.some((e) => e.url && urls.has(urlKey(e.url))) || similarity(o.label, c.label) >= threshold),
        );
    if (!twin) {
      out.push({ ...c, evidence: [...c.evidence] });
      continue;
    }
    for (const e of c.evidence)
      if (!twin.evidence.some((o) => (e.url && urlKey(o.url) === urlKey(e.url)) || (o.source === e.source && o.detail === e.detail))) twin.evidence.push(e);
    twin.velocity = Math.max(twin.velocity, c.velocity);
    twin.deadline = Math.max(twin.deadline, c.deadline);
    twin.engagement = Math.max(twin.engagement ?? 0, c.engagement ?? 0) || undefined;
    twin.web = twin.web || c.web;
  }
  return out;
}

/**
 * Agrupa pelo NOME que o juiz deu ao assunto (como o last30days faz): "CWBurguer Fest" e "Funcionamento
 * do CWBurguer Fest" viram um grupo. Itens com `skip` (sinais fixos) ficam sozinhos. Devolve os índices.
 */
export function clusterByName(names: string[], skip: boolean[] = [], threshold = 0.5, texts: string[] = []): number[][] {
  // Também junta quando o nome curto de um (2+ palavras) aparece inteiro no texto do outro:
  // "CWBurguer Fest" e "As 40 hamburguerias do CWBurguer Fest abriram no feriado".
  const contains = (name: string, text: string | undefined) => {
    const n = tokens(name);
    if (n.size < 2 || !text) return false;
    const t = tokens(text);
    return [...n].every((w) => t.has(w));
  };
  const same = (a: number, b: number) =>
    similarity(names[a], names[b]) >= threshold || contains(names[a], texts[b]) || contains(names[b], texts[a]);
  const clusters: number[][] = [];
  names.forEach((_, i) => {
    const home = skip[i] ? undefined : clusters.find((g) => !skip[g[0]] && g.some((k) => same(k, i)));
    if (home) home.push(i);
    else clusters.push([i]);
  });
  return clusters;
}

/** Junta as evidências de um grupo no candidato principal (sem repetir link). */
export function mergeInto(head: JudgeCandidate, others: JudgeCandidate[]): JudgeCandidate {
  const out: JudgeCandidate = { ...head, evidence: [...head.evidence] };
  for (const o of others) {
    for (const e of o.evidence) if (!out.evidence.some((x) => (e.url ? urlKey(x.url) === urlKey(e.url) : x.detail === e.detail))) out.evidence.push(e);
    out.deadline = Math.max(out.deadline, o.deadline);
    out.velocity = Math.max(out.velocity, o.velocity);
    out.engagement = Math.max(out.engagement ?? 0, o.engagement ?? 0) || undefined;
  }
  return out;
}

/** Idade em dias (negativa = data futura, ex.: evento marcado). */
export function ageDays(date: string | undefined, now: number): number | null {
  if (!date) return null;
  const t = Date.parse(`${date}T12:00:00-03:00`);
  return Number.isFinite(t) ? Math.floor((now - t) / DAY) : null;
}

/** Recência linear como no last30days: hoje = 1, 30 dias = 0; futuro = 1; sem data = 0,4. */
export function recencyScore(date: string | undefined, now: number): number {
  const age = ageDays(date, now);
  if (age === null) return 0.4;
  if (age <= 0) return 1;
  if (age >= WINDOW) return 0;
  return Math.round((1 - age / WINDOW) * 100) / 100;
}

const hostOf = (url?: string) => {
  if (!url) return "";
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
};

/** Fontes independentes: domínios diferentes (ou nomes de fonte, quando não há link). */
export function independentSources(evidence: JudgeEvidence[]): string[] {
  const names = evidence.map((e) => (hostOf(e.url) && !hostOf(e.url).endsWith("vertexaisearch.cloud.google.com") ? hostOf(e.url) : e.source.toLowerCase()));
  return [...new Set(names.filter(Boolean))];
}

/** Bônus de confirmação cruzada: 1 fonte = 0; 4 ou mais = 1. */
export const corroboration = (n: number) => Math.min(1, Math.max(0, n - 1) / 3);

/** "Calor" do assunto: recência (50%), fontes independentes (30%) e engajamento (20%). */
export function heatScore(c: JudgeCandidate, now: number): number {
  const recency = Math.max(0, ...c.evidence.map((e) => recencyScore(e.date, now)));
  const n = independentSources(c.evidence).length;
  const v = 0.5 * recency + 0.3 * corroboration(n) + 0.2 * (c.engagement ?? 0);
  return Math.round(v * 100) / 100;
}

const MONTHS = ["janeiro", "fevereiro", "marco", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

/**
 * "Segue até 13 de dezembro", "até 26/12": último dia de um evento em andamento (AAAA-MM-DD), se for
 * hoje ou depois. Assim um festival lançado há 3 semanas e ainda rolando não aparece como "esfriando".
 */
export function ongoingUntil(text: string, now: number): string | null {
  const t = text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const today = brtDate(now);
  const year = Number(today.slice(0, 4));
  const found: string[] = [];
  for (const m of t.matchAll(/ate (?:o dia |dia )?(\d{1,2})(?: de ([a-z]+)|\/(\d{1,2}))/g)) {
    const day = Number(m[1]);
    const month = m[2] ? MONTHS.indexOf(m[2]) + 1 : Number(m[3]);
    if (!month || month > 12 || day < 1 || day > 31) continue;
    for (const y of [year, year + 1]) {
      const iso = `${y}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      // Só conta "até" dentro dos próximos 4 meses (dezembro → janeiro vira o ano; novembro passado não).
      if (iso >= today && Date.parse(`${iso}T12:00:00-03:00`) - now <= 120 * DAY) {
        found.push(iso);
        break;
      }
    }
  }
  return found.sort()[0] ?? null;
}

/**
 * Momento do assunto:
 * - "esfriando": a menção mais nova tem mais de 14 dias;
 * - "subindo": mais menções nos últimos 7 dias (ou evento por vir) do que nas semanas anteriores;
 * - "no pico": o resto (falado de forma constante, evento em andamento, ou busca com volume alto agora).
 * Data comercial e evento marcado estão sempre "subindo" até o dia; prior de nicho e clima não têm rótulo.
 */
export function momentumOf(c: JudgeCandidate, now: number): Momentum | undefined {
  if (c.kind === "data") return c.deadline < now ? "esfriando" : "subindo";
  if (c.kind === "clima" || (c.kind === "nicho" && !c.web)) return undefined;
  if (c.kind === "busca") return (c.engagement ?? 0) >= 0.6 ? "no_pico" : "subindo";
  const ages = c.evidence.map((e) => ageDays(e.date, now)).filter((a): a is number => a !== null);
  if (!ages.length) return undefined;
  const newest = Math.min(...ages);
  const running = c.evidence.some((e) => ongoingUntil(e.detail, now));
  // QA-C2 A3: evento cujo dia já passou (prazo vencido e nada "até dia X" valendo) esfria.
  if (c.kind === "evento" && c.deadline < now && !running) return "esfriando";
  if (newest > 14) return running ? "no_pico" : "esfriando";
  const recent = ages.filter((a) => a <= 7).length;
  const older = ages.length - recent;
  return recent > older ? "subindo" : "no_pico";
}

/**
 * Prazo de um achado da pesquisa: o dia do evento (data futura), o último dia de algo em andamento, ou 5 dias
 * para o que não é evento. Evento com data que já passou: null (não entra como pauta ativa).
 */
export function findingDeadline(f: { text: string; date?: string }, isEvent: boolean, now: number): number | null {
  const at = (d: string) => Date.parse(`${d}T23:00:00-03:00`);
  if (f.date && at(f.date) > now) return at(f.date);
  const until = ongoingUntil(f.text, now);
  if (until) return at(until);
  if (isEvent && f.date) return null;
  const end = new Date(now + 5 * DAY - 3 * 3600000);
  end.setUTCHours(23, 59, 59, 999);
  return end.getTime() + 3 * 3600000;
}

/**
 * QA-C2 M5: como o em_alta apresenta a pauta. Sem fonte (prior do nicho, palpite) é "ideia", nunca "em alta";
 * esfriando ou evento que passou também não é "em alta".
 */
const PAST_EVENT = /\b(aconteceu|reuniu|rolou|foi realizad[oa]|terminou|encerrou|encerrad[oa])\b/i;

/**
 * Datas citadas como dia do evento (AAAA-MM-DD): `evidence.date` e "dia 26/11", "26/11", "26 de novembro"
 * no detalhe (o "até 13/12" de algo em andamento fica com o ongoingUntil). Ano: o atual, ou o anterior se a
 * data cairia mais de 4 meses à frente (dezembro lido em janeiro).
 */
export function eventDates(evidence: Array<{ detail?: string; date?: string }>, now: number): string[] {
  const today = brtDate(now);
  const year = Number(today.slice(0, 4));
  const out = new Set<string>();
  for (const e of evidence) {
    if (e.date && /^\d{4}-\d{2}-\d{2}/.test(e.date)) out.add(e.date.slice(0, 10));
    const t = (e.detail ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
    for (const m of t.matchAll(/(ate (?:o )?(?:dia )?)?\b(\d{1,2})(?: de ([a-z]+)|\/(\d{1,2}))(?:\/(\d{2,4}))?/g)) {
      if (m[1]) continue;
      const day = Number(m[2]);
      const month = m[3] ? MONTHS.indexOf(m[3]) + 1 : Number(m[4]);
      if (!month || month > 12 || day < 1 || day > 31) continue;
      let y = m[5] ? Number(m[5].length === 2 ? `20${m[5]}` : m[5]) : year;
      const iso = (yy: number) => `${yy}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      if (!m[5] && Date.parse(`${iso(y)}T12:00:00-03:00`) - now > 120 * DAY) y -= 1;
      out.add(iso(y));
    }
  }
  return [...out].sort();
}

/**
 * QA2 N2: evento cujo dia já passou, pela DATA (não pelo tempo verbal): tem data de evento, todas antes de
 * hoje (Brasília), e nada "até dia X" ainda valendo. Vale também para pauta gravada antes da correção do
 * Radar (com o prazo esticado).
 */
export function eventPassed(t: { kind: string; evidence: Array<{ detail?: string; date?: string }> }, now: number): boolean {
  if (t.kind !== "evento") return false;
  const dates = eventDates(t.evidence, now);
  if (!dates.length) return false;
  if (t.evidence.some((e) => ongoingUntil(e.detail ?? "", now))) return false;
  return dates.every((d) => d < brtDate(now));
}

/** Pauta vencida: prazo passou ou o evento já aconteceu. Sai de "ativa" no ciclo e nunca aparece como ativa. */
export const trendExpired = (t: { kind: string; deadline: number; evidence: Array<{ detail?: string; date?: string }> }, now: number) =>
  t.deadline <= now || eventPassed(t, now);

export function pautaClass(
  t: { kind: string; deadline: number; momentum?: Momentum; evidence: Array<{ url?: string; detail?: string; date?: string }> },
  now: number,
): "em_alta" | "ideia" | "passou" {
  if (t.deadline <= now || t.momentum === "esfriando") return "passou";
  if (eventPassed(t, now)) return "passou";
  // Pauta antiga (de antes do QA-C2) de evento contado no passado ("reuniu", "aconteceu") também já passou.
  if (t.kind === "evento" && t.evidence.length && t.evidence.every((e) => PAST_EVENT.test(e.detail ?? ""))) return "passou";
  const sourced = t.evidence.some((e) => e.url) || t.kind === "busca" || t.kind === "data" || t.kind === "clima";
  return sourced ? "em_alta" : "ideia";
}

const dm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const brtDate = (ms: number) => new Date(ms - 3 * 3600000).toISOString().slice(0, 10);

/** O porquê da pauta, sempre com número ou fonte (nunca um adjetivo solto). */
export function pautaWhy(c: JudgeCandidate, now: number): string {
  const e0 = c.evidence[0];
  if (c.kind === "data") return `Data comercial em ${dm(brtDate(c.deadline))}, faltam ${Math.max(0, Math.ceil((c.deadline - now) / DAY))} dias`;
  if (c.kind === "clima") return corta(`${e0.source}: ${e0.detail.replace(/^(\d{4}-\d{2}-\d{2}):\s*/, (_, d: string) => `${dm(d)}, `)}`, 160);
  if (c.kind === "busca") return corta(`${e0.detail.split("·")[0].trim()} no ${e0.source} hoje`, 160);
  const hosts = independentSources(c.evidence);
  const dated = c.evidence.map((e) => e.date).filter((d): d is string => Boolean(d)).sort();
  if (!c.web || !hosts.length) return corta(`${e0.source}: ${e0.detail}`, 160);
  const past = dated.filter((d) => d <= brtDate(now));
  const future = dated.filter((d) => d > brtDate(now));
  const n = hosts.length;
  const base = `${n} ${n === 1 ? "fonte" : "fontes"} nos últimos 30 dias (${hosts.slice(0, 2).join(", ")})`;
  const until = c.evidence.map((e) => ongoingUntil(e.detail, now)).find(Boolean);
  const when = future[0]
    ? `, acontece em ${dm(future[0])}`
    : until
      ? `, segue até ${dm(until)}`
      : past.length
        ? `, a mais recente de ${dm(past[past.length - 1])}`
        : "";
  return corta(`${base}${when}`, 160);
}

/**
 * Pautas da semana: as melhores ativas, no máximo 2 do mesmo tipo (variedade), entre min e max.
 * Se a variedade deixar menos que `min`, completa com as próximas melhores.
 */
export function pickPautas<T extends { key: string; kind: string; score: number; active: boolean }>(items: T[], min = 3, max = 5): string[] {
  const ranked = items.filter((i) => i.active && i.score > 0).sort((a, b) => b.score - a.score);
  const picked: T[] = [];
  const perKind = new Map<string, number>();
  for (const i of ranked) {
    if (picked.length >= max) break;
    if ((perKind.get(i.kind) ?? 0) >= 2) continue;
    picked.push(i);
    perKind.set(i.kind, (perKind.get(i.kind) ?? 0) + 1);
  }
  for (const i of ranked) {
    if (picked.length >= min) break;
    if (!picked.includes(i)) picked.push(i);
  }
  return picked.map((i) => i.key);
}

/** Encaixe por palavras com o negócio (reserva quando a IA não responde): fração de palavras do assunto no perfil. */
export function lexicalFit(text: string, profile: string): number {
  const t = tokens(text);
  const p = tokens(profile);
  if (!t.size || !p.size) return 0;
  let hits = 0;
  for (const w of t) if (p.has(w)) hits++;
  return Math.round(Math.min(1, hits / Math.min(4, t.size)) * 100) / 100;
}
