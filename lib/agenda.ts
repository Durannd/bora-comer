// Agenda do Estúdio (QA L19): a semana mostra o que está agendado/publicado e, separado, os posts
// "sugeridos esperando seu OK" no dia e na hora previstos. Antes só agendados entravam: com 15 posts
// esperando aprovação a semana dizia "Nada nesta semana". Puro (a grade vem de components/studio/week-grid).
import { bucketWeek, type DayKey, type WeekDay } from "../components/studio/week-grid";

type AgendaPost = { _id?: string; status: string; scheduledFor: number; publishedAt?: number; publishMode?: string };

/** Agendado, publicando e publicado: o horário já é do dono (o "publicando" não some da grade). */
const ON_AGENDA = new Set(["agendado", "publicando", "publicado"]);

export type AgendaWeek<T> = {
  /** Agendados e publicados, no horário marcado (ou em que saíram). */
  scheduled: WeekDay<T>[];
  /** Esperando aprovação, no horário sugerido (só os que ainda não passaram). */
  waiting: WeekDay<T>[];
  counts: { scheduled: number; waiting: number };
  /** Quantos dos "scheduled" já saíram (o resumo não chama publicado de agendado). */
  published: number;
  /** "3 agendados · 15 sugeridos esperando seu OK" / "Nada nesta semana". */
  summary: string;
};

const count = <T>(days: WeekDay<T>[]) => days.reduce((s, d) => s + d.items.length, 0);

export function agendaWeek<T extends AgendaPost>(rows: T[], monday: DayKey, now: number): AgendaWeek<T> {
  // F5: um post aparece uma vez só na semana, mesmo se a lista vier com ele repetido.
  const seen = new Set<string>();
  const posts = rows.filter((p) => !p._id || (!seen.has(p._id) && Boolean(seen.add(p._id))));
  const scheduled = bucketWeek(
    posts.filter((p) => ON_AGENDA.has(p.status)),
    monday,
  );
  const waiting = bucketWeek(
    posts.filter((p) => p.status === "aprovacao" && p.scheduledFor >= now),
    monday,
  );
  const counts = { scheduled: count(scheduled), waiting: count(waiting) };
  // QA2: post que já saiu não é "agendado". Publicados contam à parte, com os simulados (histórico da demo) indicados.
  const shown = scheduled.flatMap((d) => d.items.map((it) => it.post));
  const pending = shown.filter((p) => p.status !== "publicado").length;
  const publishedPosts = shown.filter((p) => p.status === "publicado");
  const published = publishedPosts.length;
  const simulated = publishedPosts.filter((p) => p.publishMode === "simulado").length;
  const parts = [
    pending ? `${pending} ${pending === 1 ? "agendado" : "agendados"}` : "",
    published
      ? `${published} ${published === 1 ? "publicado" : "publicados"}${
          simulated ? ` (${simulated} ${simulated === 1 ? "simulado" : "simulados"})` : ""
        }`
      : "",
    counts.waiting ? `${counts.waiting} ${counts.waiting === 1 ? "sugerido esperando seu OK" : "sugeridos esperando seu OK"}` : "",
  ].filter(Boolean);
  return { scheduled, waiting, counts, published, summary: parts.length ? parts.join(" · ") : "Nada nesta semana" };
}
