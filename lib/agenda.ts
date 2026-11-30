// Agenda do Estúdio (QA L19): a semana mostra o que está agendado/publicado e, separado, os posts
// "sugeridos esperando seu OK" no dia e na hora previstos. Antes só agendados entravam: com 15 posts
// esperando aprovação a semana dizia "Nada nesta semana". Puro (a grade vem de components/studio/week-grid).
import { bucketWeek, type DayKey, type WeekDay } from "../components/studio/week-grid";

type AgendaPost = { status: string; scheduledFor: number; publishedAt?: number; publishMode?: string };

export type AgendaWeek<T> = {
  /** Agendados e publicados, no horário marcado (ou em que saíram). */
  scheduled: WeekDay<T>[];
  /** Esperando aprovação, no horário sugerido (só os que ainda não passaram). */
  waiting: WeekDay<T>[];
  counts: { scheduled: number; waiting: number };
  /** "3 agendados · 15 sugeridos esperando seu OK" / "Nada nesta semana". */
  summary: string;
};

const count = <T>(days: WeekDay<T>[]) => days.reduce((s, d) => s + d.items.length, 0);

export function agendaWeek<T extends AgendaPost>(posts: T[], monday: DayKey, now: number): AgendaWeek<T> {
  const scheduled = bucketWeek(
    posts.filter((p) => p.status === "agendado" || p.status === "publicado"),
    monday,
  );
  const waiting = bucketWeek(
    posts.filter((p) => p.status === "aprovacao" && p.scheduledFor >= now),
    monday,
  );
  const counts = { scheduled: count(scheduled), waiting: count(waiting) };
  // QA2: post que já saiu não é "agendado". Publicados contam à parte, com os simulados (histórico da demo) indicados.
  const shown = scheduled.flatMap((d) => d.items.map((it) => it.post));
  const pending = shown.filter((p) => p.status === "agendado").length;
  const published = shown.filter((p) => p.status === "publicado");
  const simulated = published.filter((p) => p.publishMode === "simulado").length;
  const parts = [
    pending ? `${pending} ${pending === 1 ? "agendado" : "agendados"}` : "",
    published.length
      ? `${published.length} ${published.length === 1 ? "publicado" : "publicados"}${
          simulated ? ` (${simulated} ${simulated === 1 ? "simulado" : "simulados"})` : ""
        }`
      : "",
    counts.waiting ? `${counts.waiting} ${counts.waiting === 1 ? "sugerido esperando seu OK" : "sugeridos esperando seu OK"}` : "",
  ].filter(Boolean);
  return { scheduled, waiting, counts, summary: parts.length ? parts.join(" · ") : "Nada nesta semana" };
}
