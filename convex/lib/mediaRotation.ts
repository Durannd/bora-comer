// F5: rodízio de verdade da biblioteca e trava de título/gancho repetido.
// Antes o rodízio só informava "usos" no prompt: 108 cenas de 25 posts usavam 23 mídias e duas fotos
// tinham 18 usos cada; títulos saíam iguais ("Seu pequeno luxo de sábado" duas vezes na semana).
// Aqui fica a parte pura: janela dos posts recentes (por mídia ORIGINAL: a versão melhorada conta como a
// mesma foto), escolha das candidatas, capa nunca repetida em posts próximos, trecho novo do vídeo e
// comparação de títulos normalizada (sem acento, caixa, pontuação, emoji e palavras de ligação).
import { corta } from "./text";
import { rotationScore, type RotationMedia } from "./rotation";

const DAY = 86400000;
/** Janela do rodízio: no mínimo os últimos 10 posts e tudo dos últimos 7 dias (teto de 20). */
export const RECENT_POSTS = 10;
export const RECENT_WINDOW_DAYS = 7;
const WINDOW_CAP = 20;
/** Capa (1ª cena) não se repete entre os últimos N posts. */
export const COVER_POSTS = 6;
/** Títulos e ganchos comparados: os últimos N posts. */
export const TITLE_POSTS = 20;
/** A partir daqui dois textos são "o mesmo título". */
export const SIMILAR = 0.75;

const ACTIVE = new Set(["rascunho", "aprovacao", "aprovado", "agendado", "publicando", "publicado"]);

type Take = { mediaId: string; start: number; end: number };
export type WindowPost = { status: string; createdAt: number; takes: Take[]; title?: string; hook?: string };
type Segment = { start: number; end: number };

export type RecentUse = {
  /** Em quantos posts da janela cada mídia (original) apareceu. */
  uses: Map<string, number>;
  /** Mídias (originais) que foram capa nos últimos COVER_POSTS posts. */
  covers: Set<string>;
  /** Trechos de vídeo já usados na janela, por mídia original. */
  segments: Map<string, Segment[]>;
};

const identity = (id: string) => id;

/** Posts ativos (não rejeitados) mais recentes primeiro: os últimos 10 e tudo dos últimos 7 dias. */
export function rotationWindow<T extends WindowPost>(posts: T[], now: number): T[] {
  const since = now - RECENT_WINDOW_DAYS * DAY;
  return posts
    .filter((p) => ACTIVE.has(p.status))
    .sort((a, b) => b.createdAt - a.createdAt)
    .filter((p, i) => i < RECENT_POSTS || p.createdAt >= since)
    .slice(0, WINDOW_CAP);
}

/** Uso recente por mídia ORIGINAL (`rootOf` leva a versão melhorada à foto de origem). */
export function recentUse(posts: WindowPost[], now: number, rootOf: (id: string) => string = identity): RecentUse {
  const uses = new Map<string, number>();
  const covers = new Set<string>();
  const segments = new Map<string, Segment[]>();
  rotationWindow(posts, now).forEach((p, i) => {
    if (!p.takes.length) return;
    if (i < COVER_POSTS) covers.add(rootOf(p.takes[0].mediaId));
    const seen = new Set<string>();
    for (const t of p.takes) {
      const id = rootOf(t.mediaId);
      segments.set(id, [...(segments.get(id) ?? []), { start: t.start, end: t.end }]);
      if (seen.has(id)) continue;
      seen.add(id);
      uses.set(id, (uses.get(id) ?? 0) + 1);
    }
  });
  return { uses, covers, segments };
}

type Candidate = RotationMedia & { _id: string; kind: string };

/** Nota do rodízio: qualidade − uso histórico − 3 por post recente − 3 se foi capa há pouco. */
export function freshScore(m: Candidate, use: RecentUse, now: number, rootOf: (id: string) => string = identity): number {
  const id = rootOf(m._id);
  return rotationScore(m, now) - 3 * (use.uses.get(id) ?? 0) - (use.covers.has(id) ? 3 : 0);
}

/**
 * Candidatas que vão para a Nina. Do tema pedido: sempre (o assunto manda). Vídeos: sempre (sem eles não há
 * Reel; o trecho é que varia). As demais: fora as que já apareceram em 2+ posts recentes, a menos que faltem
 * fotos para chegar a `min`. Ordem: menos usada recentemente, depois a melhor nota.
 */
export function pickCandidates<T extends Candidate>(
  rows: T[],
  use: RecentUse,
  now: number,
  opts: { isTheme?: (m: T) => boolean; rootOf?: (id: string) => string; max?: number; min?: number } = {},
): T[] {
  const rootOf = opts.rootOf ?? identity;
  const max = opts.max ?? 24;
  const min = Math.min(opts.min ?? 10, rows.length);
  const recent = (m: T) => use.uses.get(rootOf(m._id)) ?? 0;
  const ranked = rows
    .map((m, i) => ({ m, i, r: recent(m), s: freshScore(m, use, now, rootOf) }))
    .sort((a, b) => Number(a.r >= 2) - Number(b.r >= 2) || b.s - a.s || a.i - b.i);
  const keep = new Set<T>();
  for (const x of ranked) if (opts.isTheme?.(x.m) || x.m.kind === "video" || x.r < 2) keep.add(x.m);
  for (const x of ranked) if (keep.size < min) keep.add(x.m);
  return ranked
    .map((x) => x.m)
    .filter((m) => keep.has(m))
    .slice(0, max);
}

/** Campos do rodízio para a Nina ler em cada mídia da biblioteca. */
export function rotationHints(m: { _id: string; kind: string }, use: RecentUse, rootOf: (id: string) => string = identity) {
  const id = rootOf(m._id);
  const n = use.uses.get(id) ?? 0;
  const segs = m.kind === "video" ? (use.segments.get(id) ?? []) : [];
  return {
    usadaNosUltimosPosts: n,
    ...(use.covers.has(id) ? { capaRecente: true } : {}),
    ...(segs.length ? { trechosJaUsados: segs.slice(0, 4).map((s) => `${round(s.start)}-${round(s.end)}s`) } : {}),
  };
}

const round = (n: number) => Math.round(n * 10) / 10;
const overlaps = (a: Segment, b: Segment) => a.start < b.end - 0.3 && b.start < a.end - 0.3;

type MediaInfo = { _id: string; kind: string; durationSec?: number; scenes?: Array<{ start: number; end: number; score: number }> };

/** Trecho de vídeo que não repete um trecho já usado: a melhor cena livre, senão logo depois do último uso. */
export function freshSegment(take: Segment, m: MediaInfo, used: Segment[]): Segment {
  if (m.kind !== "video" || !used.some((u) => overlaps(u, take))) return take;
  const len = Math.max(0.8, take.end - take.start);
  const scenes = [...(m.scenes ?? [])].sort((a, b) => b.score - a.score);
  for (const s of scenes) {
    const seg = { start: s.start, end: Math.min(s.end, s.start + Math.max(len, 0.8)) };
    if (seg.end - seg.start >= 0.8 && !used.some((u) => overlaps(u, seg))) return seg;
  }
  const after = Math.max(...used.map((u) => u.end));
  const dur = m.durationSec ?? Infinity;
  if (after + 0.8 <= dur) return { start: after, end: Math.min(dur, after + len) };
  return take;
}

export type CoverFix = "ok" | "reordenada" | "capa_nova" | "trecho_novo" | "mantida";

/**
 * Trava da capa: a 1ª cena nunca é a mesma mídia que foi capa nos últimos posts.
 * 1) outra cena do próprio roteiro que não foi capa vira a 1ª (o texto da tela vai junto com a cena);
 * 2) senão, uma mídia nova (`fresh`, do mesmo assunto quando há tema) entra na frente, sem texto;
 * 3) senão (só existe aquela mídia do assunto): fica, mas o vídeo usa outro trecho.
 * Também tira mídia repetida dentro do mesmo post e troca trecho de vídeo já usado.
 */
export function enforceRotation<T extends Take & { overlay: string }>(
  takes: T[],
  use: RecentUse,
  mediaOf: (id: string) => MediaInfo | undefined,
  opts: { rootOf?: (id: string) => string; fresh?: MediaInfo } = {},
): { takes: T[]; fix: CoverFix } {
  const rootOf = opts.rootOf ?? identity;
  const seen = new Set<string>();
  let out = takes.filter((t) => {
    const id = rootOf(t.mediaId);
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
  let fix: CoverFix = "ok";
  if (out.length && use.covers.has(rootOf(out[0].mediaId))) {
    const j = out.findIndex((t) => !use.covers.has(rootOf(t.mediaId)));
    if (j > 0) {
      out = [out[j], ...out.slice(0, j), ...out.slice(j + 1)];
      fix = "reordenada";
    } else if (opts.fresh && !seen.has(rootOf(opts.fresh._id)) && !use.covers.has(rootOf(opts.fresh._id))) {
      const f = opts.fresh;
      const scene = f.kind === "video" ? [...(f.scenes ?? [])].sort((a, b) => b.score - a.score)[0] : undefined;
      const start = scene?.start ?? 0;
      const end = f.kind === "video" ? (scene?.end ?? Math.min(f.durationSec ?? 3, 3)) : 2.5;
      const seg = { start, end: Math.max(start + 0.8, end) };
      // Post de uma cena só (foto): troca a mídia no lugar (mesmo assunto, o texto continua valendo);
      // senão a nova entra na frente, sem texto.
      out =
        out.length === 1
          ? [{ ...out[0], mediaId: f._id, ...(f.kind === "video" ? seg : {}) }]
          : [{ ...out[0], mediaId: f._id, ...seg, overlay: "" }, ...out];
      fix = "capa_nova";
    } else fix = "mantida";
  }
  out = out.map((t, i) => {
    const m = mediaOf(t.mediaId);
    const used = use.segments.get(rootOf(t.mediaId)) ?? [];
    if (!m || m.kind !== "video" || !used.length) return t;
    const seg = freshSegment(t, m, used);
    if (seg.start === t.start && seg.end === t.end) return t;
    if (i === 0 && fix === "mantida") fix = "trecho_novo";
    return { ...t, start: seg.start, end: seg.end };
  });
  return { takes: out, fix };
}

/**
 * Capa nova que conversa com o post: a candidata (na ordem do rodízio) que divide alguma palavra de assunto
 * (4+ letras, sem as genéricas) com as mídias do roteiro. Sem nenhuma: undefined (nada de foto aleatória
 * de outro assunto abrindo o post; a trava cai para "trecho novo"/"mantida").
 */
export function relatedFresh<T>(candidates: T[], refs: string[], textOf: (m: T) => string): T | undefined {
  const GENERIC = new Set(["banco", "imagens", "exemplo", "imagem", "foto", "video", "close", "vista", "sobre", "mostrando", "pessoa", "pessoas"]);
  const terms = (s: string) => new Set(words(s).filter((w) => w.length >= 4 && !GENERIC.has(w)));
  const ref = terms(refs.join(" "));
  if (!ref.size) return undefined;
  return candidates.find((m) => [...terms(textOf(m))].some((w) => ref.has(w)));
}

// ---------- Títulos e ganchos ----------

const STOP = new Set(
  "a o as os de do da dos das e em no na nos nas um uma uns umas pra pro pras pros para com por seu sua seus suas teu tua meu minha nosso nossa que o".split(
    " ",
  ),
);

/** Sem acento, caixa, pontuação nem emoji; espaços colapsados. */
export function normalizeText(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const words = (s: string) => normalizeText(s).split(" ").filter((w) => w && !STOP.has(w));

function bigrams(s: string): string[] {
  const t = normalizeText(s).replace(/ /g, "");
  return Array.from({ length: Math.max(0, t.length - 1) }, (_, i) => t.slice(i, i + 2));
}

function dice(a: string[], b: string[]): number {
  if (!a.length || !b.length) return 0;
  const pool = new Map<string, number>();
  for (const x of b) pool.set(x, (pool.get(x) ?? 0) + 1);
  let hit = 0;
  for (const x of a) {
    const n = pool.get(x) ?? 0;
    if (n > 0) {
      hit++;
      pool.set(x, n - 1);
    }
  }
  return (2 * hit) / (a.length + b.length);
}

/** 0 a 1: o maior entre palavras em comum (sem as de ligação) e pares de letras em comum. */
export function textSimilarity(a: string, b: string): number {
  if (normalizeText(a) === normalizeText(b)) return normalizeText(a) ? 1 : 0;
  return Math.max(dice(words(a), words(b)), dice(bigrams(a), bigrams(b)));
}

/** O texto anterior de que `text` é praticamente cópia (ou undefined). */
export function findRepeat(text: string, previous: readonly string[], threshold = SIMILAR): string | undefined {
  if (!normalizeText(text)) return undefined;
  return previous.find((p) => textSimilarity(text, p) >= threshold);
}

/** Títulos e ganchos dos últimos posts ativos (o que vai para o prompt e para a conferência). */
export function recentTexts(posts: WindowPost[]): { titles: string[]; hooks: string[] } {
  const latest = posts
    .filter((p) => ACTIVE.has(p.status))
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, TITLE_POSTS);
  const uniq = (xs: Array<string | undefined>) => [...new Set(xs.map((x) => x?.trim() ?? "").filter(Boolean))];
  return { titles: uniq(latest.map((p) => p.title)), hooks: uniq(latest.map((p) => p.hook)) };
}

/**
 * Variação determinística quando a reescrita não resolveu: tenta "texto: complemento" com cada complemento
 * (texto da 1ª cena, assunto da mídia, dia do post), até achar um que não repita; respeita o limite.
 */
export function distinctVariant(text: string, previous: readonly string[], extras: readonly string[], max: number): string {
  if (!findRepeat(text, previous)) return text;
  const base = text.trim().replace(/[.!…\s]+$/u, "");
  for (const extra of extras.map((e) => e.trim().replace(/[.!…\s]+$/u, "")).filter(Boolean)) {
    if (normalizeText(base).includes(normalizeText(extra))) continue;
    for (const v of [`${base}: ${extra}`, `${extra}: ${base}`]) {
      const c = v.length > max ? corta(v, max).trimEnd() : v;
      if (!findRepeat(c, previous)) return c;
    }
  }
  // Último recurso: só o complemento (ainda não usado) ou o original com um marcador curto.
  const solo = extras.map((e) => e.trim()).find((e) => e && !findRepeat(e, previous));
  return corta(solo ?? `${base}, de novo do jeito certo`, max);
}
