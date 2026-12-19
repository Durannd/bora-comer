// Rodízio da biblioteca: a Nina prefere foto boa que ainda não cansou o público.
// score = qualidade (0–10) − penalidade de uso (quantas vezes já foi ao ar) − penalidade de recência (<14 dias).

const DAY = 86400000;
export const RECENT_DAYS = 14;

export type RotationMedia = { quality?: number; usageCount?: number; lastUsedAt?: number };

/** Quanto tirar da qualidade: cada uso pesa 1,2 (até 5) e um uso recente pesa até 4 (decai em 14 dias). */
export function usagePenalty(m: RotationMedia, now: number): number {
  const uses = Math.max(0, m.usageCount ?? 0);
  const byUse = Math.min(5, uses * 1.2);
  const age = m.lastUsedAt ? (now - m.lastUsedAt) / DAY : Infinity;
  const byRecency = age < RECENT_DAYS ? 4 * (1 - Math.max(0, age) / RECENT_DAYS) : 0;
  return Math.round((byUse + byRecency) * 100) / 100;
}

export function rotationScore(m: RotationMedia, now: number): number {
  return (m.quality ?? 5) - usagePenalty(m, now);
}

/** Ordena do melhor para o pior score (estável: empate mantém a ordem de entrada). */
export function rankForRotation<T extends RotationMedia>(rows: T[], now: number): T[] {
  return rows
    .map((m, i) => ({ m, i, s: rotationScore(m, now) }))
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .map((x) => x.m);
}

/** Dias desde o último uso (null = nunca usada) — vai para o prompt da Nina. */
export function daysSinceUse(m: RotationMedia, now: number): number | null {
  return m.lastUsedAt ? Math.max(0, Math.floor((now - m.lastUsedAt) / DAY)) : null;
}

/** Contagem de uso a partir dos posts aprovados (backfill idempotente): um post conta 1x por mídia. */
export function usageFromPosts(
  posts: Array<{ status: string; takes: Array<{ mediaId: string }>; publishedAt?: number; scheduledFor: number }>,
  now: number,
): Map<string, { usageCount: number; lastUsedAt: number }> {
  const out = new Map<string, { usageCount: number; lastUsedAt: number }>();
  for (const p of posts) {
    if (!["aprovado", "agendado", "publicando", "publicado"].includes(p.status)) continue;
    const at = p.publishedAt ?? Math.min(p.scheduledFor, now);
    for (const id of new Set(p.takes.map((t) => t.mediaId))) {
      const prev = out.get(id);
      out.set(id, { usageCount: (prev?.usageCount ?? 0) + 1, lastUsedAt: Math.max(prev?.lastUsedAt ?? 0, at) });
    }
  }
  return out;
}

/** Quantas gerações recentes entram no rodízio antes de o dono aprovar. */
export const QUEUE_WINDOW = 5;

/**
 * Posts ainda na fila (rascunho/aprovação) não passaram por markMediaUsed, então a próxima geração via a
 * mesma foto "nunca usada" e repetia. Entre os `QUEUE_WINDOW` posts mais recentes, cada um na fila conta
 * como 1 uso (uma vez por post) e data de uso = criação. Os aprovados já estão em usageCount.
 */
export function withQueuedUse<T extends RotationMedia & { _id: string }>(
  media: T[],
  recentPosts: Array<{ status: string; createdAt: number; takes: Array<{ mediaId: string }> }>,
): T[] {
  const queued = new Map<string, { uses: number; at: number }>();
  const latest = [...recentPosts].sort((a, b) => b.createdAt - a.createdAt).slice(0, QUEUE_WINDOW);
  for (const p of latest) {
    if (p.status !== "aprovacao" && p.status !== "rascunho") continue;
    for (const id of new Set(p.takes.map((t) => t.mediaId))) {
      const prev = queued.get(id);
      queued.set(id, { uses: (prev?.uses ?? 0) + 1, at: Math.max(prev?.at ?? 0, p.createdAt) });
    }
  }
  if (!queued.size) return media;
  return media.map((m) => {
    const q = queued.get(m._id);
    return q ? { ...m, usageCount: (m.usageCount ?? 0) + q.uses, lastUsedAt: Math.max(m.lastUsedAt ?? 0, q.at) } : m;
  });
}
