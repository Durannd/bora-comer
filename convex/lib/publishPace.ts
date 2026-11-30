// F5: ritmo de publicação. No domingo 29/11 saíram 15 posts reais em 4h30 e "O favorito do Mercês" foi ao
// ar duas vezes no mesmo dia: o perfil ficou inundado de posts quase iguais. Regras (puras, testadas):
// - pelo menos 3 h entre duas publicações do mesmo negócio e no máximo 3 por dia (dia de Brasília);
// - o sugeridor nunca põe dois posts no mesmo horário (conta agendados, publicados e os sugeridos);
// - título igual (normalizado) a um publicado nas últimas 48 h não sai sem o dono confirmar.
// "Publicar agora" pedido pelo dono ignora o ritmo, mas recebe o aviso.
import { findRepeat } from "./mediaRotation";

const HOUR = 3600000;
const DAY = 24 * HOUR;
/** Brasília é UTC−3 (sem horário de verão). */
const TZ = 3 * HOUR;
export const PACE_GAP_MS = 3 * HOUR;
export const DAILY_CAP = 3;
export const DUP_TITLE_MS = 48 * HOUR;

type PostLike = { _id: string; status: string; title: string; scheduledFor: number; publishedAt?: number };

const brtDay = (ts: number) => Math.floor((ts - TZ) / DAY);
const hhmm = (ts: number) => new Date(ts - TZ).toISOString().slice(11, 16);

/** Quando cada post já ocupa a agenda. `queue`: conta também os agendados e os sugeridos (aprovação). */
export function takenTimes(posts: PostLike[], excludeId: string, opts: { queue?: boolean } = {}): number[] {
  const out: number[] = [];
  for (const p of posts) {
    if (p._id === excludeId) continue;
    if (p.status === "publicado") out.push(p.publishedAt ?? p.scheduledFor);
    else if (p.status === "publicando") out.push(p.scheduledFor);
    else if (opts.queue && (p.status === "agendado" || p.status === "aprovacao")) out.push(p.scheduledFor);
  }
  return out;
}

export type PaceProblem = { kind: "intervalo"; near: number } | { kind: "teto"; count: number };

/**
 * O que impede publicar em `at`: outro post a menos de 3 h, ou o dia já com 3. `committed`: o que conta
 * no teto do dia (só o que já está marcado; sugestões na fila só disputam o horário, não o dia).
 */
export function paceProblem(at: number, taken: number[], committed: number[] = taken): PaceProblem | undefined {
  const near = taken.filter((t) => Math.abs(t - at) < PACE_GAP_MS);
  if (near.length) return { kind: "intervalo", near: Math.max(...near) };
  const count = committed.filter((t) => brtDay(t) === brtDay(at)).length;
  if (count >= DAILY_CAP) return { kind: "teto", count };
  return undefined;
}

/**
 * Primeiro horário a partir de `at` que respeita o ritmo (e, se informado, o horário da casa): conflito de
 * intervalo empurra para 3 h depois do vizinho; dia cheio vai para o mesmo horário do dia seguinte.
 */
export function nextPacedTime(
  at: number,
  taken: number[],
  opts: { isOpen?: (t: number) => boolean; committed?: number[] } = {},
): number {
  const isOpen = opts.isOpen ?? (() => true);
  let t = at;
  for (let i = 0; i < 200; i++) {
    const problem = paceProblem(t, taken, opts.committed ?? taken);
    if (problem?.kind === "intervalo") t = problem.near + PACE_GAP_MS;
    else if (problem?.kind === "teto") t = (brtDay(t) + 1) * DAY + TZ + ((t - TZ) % DAY);
    else if (!isOpen(t)) t += 30 * 60000;
    else return t;
  }
  return t;
}

/** Aviso para quem pediu "Publicar agora" fora do ritmo (undefined = tudo certo). */
export function paceWarning(at: number, taken: number[]): string | undefined {
  const p = paceProblem(at, taken);
  if (!p) return undefined;
  return p.kind === "intervalo"
    ? `já saiu um post às ${hhmm(p.near)}; com menos de 3 h entre eles o perfil parece repetitivo`
    : `hoje já saíram ${p.count} posts; mais que ${DAILY_CAP} por dia cansa quem segue`;
}

/** Post publicado nas últimas 48 h com o mesmo título (normalizado), se houver. */
export function duplicateTitleOf<T extends PostLike>(post: Pick<PostLike, "_id" | "title">, posts: T[], now: number): T | undefined {
  const recent = posts.filter(
    (p) => p._id !== post._id && p.status === "publicado" && now - (p.publishedAt ?? p.scheduledFor) < DUP_TITLE_MS,
  );
  const hit = findRepeat(post.title, recent.map((p) => p.title));
  return hit === undefined ? undefined : recent.find((p) => p.title === hit);
}
