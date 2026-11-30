"use client";

import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import type { Doc } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import { PostItem } from "./post-card";
import type { IgState, PostRow } from "./post-meta";
import { agendaWeek } from "@/lib/agenda";
import { brtParts, weekStart, type DayKey } from "./week-grid";

const WEEKDAY = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];
const WEEKDAY_LONG = ["Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado", "Domingo"];
const MONTH = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

const dayNum = (key: DayKey) => Number(key.slice(8, 10));
const monthOf = (key: DayKey) => MONTH[Number(key.slice(5, 7)) - 1];

function rangeLabel(first: DayKey, last: DayKey): string {
  return monthOf(first) === monthOf(last)
    ? `${dayNum(first)} – ${dayNum(last)} de ${monthOf(last)}`
    : `${dayNum(first)} de ${monthOf(first)} – ${dayNum(last)} de ${monthOf(last)}`;
}

type Props = {
  posts: PostRow[];
  business: Doc<"businesses">;
  ig: IgState;
  profileText: string;
  openPostId: string | null;
  onOpenPost: (id: string | null) => void;
  onGoToQueue: () => void;
};

/** Semana (seg a dom, fuso de Brasília): agendados e publicados, mais os sugeridos esperando o OK (tracejados). */
export function StudioCalendar({ posts, business, ig, profileText, openPostId, onOpenPost, onGoToQueue }: Props) {
  const [now] = useState(() => Date.now());
  const [offset, setOffset] = useState(0);
  const today = brtParts(now).key;
  const monday = weekStart(now, offset);
  // Agendados/publicados e, junto no mesmo dia, os sugeridos esperando o OK (marcados): QA L19.
  const agenda = useMemo(() => agendaWeek(posts, monday, now), [posts, monday, now]);
  const days = useMemo(
    () =>
      agenda.scheduled.map((d, i) => ({
        key: d.key,
        items: [
          ...d.items.map((it) => ({ ...it, waiting: false })),
          ...agenda.waiting[i].items.map((it) => ({ ...it, waiting: true })),
        ].sort((a, b) => a.time - b.time),
      })),
    [agenda],
  );
  const total = days.reduce((s, d) => s + d.items.length, 0);

  const item = (post: PostRow) => (
    <PostItem
      post={post}
      business={business}
      ig={ig}
      profileText={profileText}
      variant="chip"
      open={openPostId === post._id}
      onOpenChange={(o) => onOpenPost(o ? post._id : null)}
    />
  );

  return (
    <section className="bg-card rounded-2xl border p-4 sm:p-5" aria-labelledby="cal-title">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="min-w-0 flex-1">
          <h2 id="cal-title" className="font-display text-lg leading-tight">
            {rangeLabel(days[0].key, days[6].key)}
          </h2>
          <p className="text-muted-foreground text-xs" aria-live="polite">
            {agenda.summary} · horário de Brasília
          </p>
        </div>
        <div className="flex items-center gap-1">
          <Button
            variant="outline"
            size="icon"
            className="max-md:size-11"
            onClick={() => setOffset((o) => o - 1)}
            aria-label="Semana anterior"
          >
            <ChevronLeft />
          </Button>
          <Button variant="outline" className="max-md:min-h-11" onClick={() => setOffset(0)} disabled={offset === 0}>
            Hoje
          </Button>
          <Button
            variant="outline"
            size="icon"
            className="max-md:size-11"
            onClick={() => setOffset((o) => o + 1)}
            aria-label="Próxima semana"
          >
            <ChevronRight />
          </Button>
        </div>
      </div>

      {posts.length === 0 ? (
        <div className="grid place-items-center gap-3 rounded-xl border border-dashed p-8 text-center">
          <CalendarDays className="text-muted-foreground size-8" aria-hidden="true" />
          <div>
            <p className="font-medium">Seu calendário ainda está vazio</p>
            <p className="text-muted-foreground text-sm">Aprove um post da fila e ele aparece aqui no dia e horário marcados.</p>
          </div>
          <Button variant="outline" onClick={onGoToQueue} className="max-md:min-h-11">
            Ver os posts esperando você
          </Button>
        </div>
      ) : (
        // Uma lista só (um PostItem por post, uma gaveta): 7 colunas no computador, lista por dia no celular.
        <>
          {total === 0 && offset !== 0 && (
            <p className="text-muted-foreground mb-3 rounded-xl border border-dashed px-3 py-2 text-sm md:hidden">
              Nenhum post nesta semana. Use as setas para ver outras semanas.
            </p>
          )}
          <ol className="space-y-3 md:grid md:grid-cols-7 md:gap-2 md:space-y-0">
            {days.map((d, i) => {
              const isToday = d.key === today;
              return (
                <li
                  key={d.key}
                  aria-current={isToday ? "date" : undefined}
                  className={cn(
                    "min-w-0 md:flex md:min-h-40 md:flex-col md:rounded-xl md:border md:p-1.5",
                    isToday ? "md:border-mustard md:bg-mustard/10" : "md:bg-muted/20",
                    // Celular: só hoje e os dias com post.
                    !d.items.length && !isToday && "max-md:hidden",
                  )}
                >
                  <p
                    className={cn(
                      "mb-1.5 flex items-baseline gap-1 text-sm md:px-1 md:text-xs",
                      isToday ? "font-semibold" : "text-muted-foreground",
                    )}
                  >
                    <span className="md:hidden">
                      {WEEKDAY_LONG[i]}, {dayNum(d.key)} de {monthOf(d.key)}
                    </span>
                    <span className="hidden md:inline">{WEEKDAY[i]}</span>
                    <span className="font-display text-foreground hidden text-base tabular-nums md:inline">{dayNum(d.key)}</span>
                    {isToday && <span className="bg-mustard ml-2 rounded-full px-1.5 text-[10px] text-stone-900 md:ml-auto">hoje</span>}
                  </p>
                  {d.items.length === 0 ? (
                    isToday && (
                      <p className="text-muted-foreground rounded-xl border border-dashed px-3 py-2 text-sm md:hidden">
                        Nada marcado para hoje.
                      </p>
                    )
                  ) : (
                    <ul className="space-y-2 md:space-y-1.5">
                      {d.items.map(({ post, label, waiting }) => (
                        <li
                          key={post._id}
                          className={cn("flex items-center gap-2 md:block", waiting && "rounded-lg border border-dashed opacity-80 md:p-0.5")}
                        >
                          <time className="text-muted-foreground w-11 shrink-0 text-xs tabular-nums md:block md:w-auto md:px-1 md:text-[11px]">
                            {label}
                            {waiting && <span className="block text-[10px] font-medium">sugerido, falta seu OK</span>}
                          </time>
                          <div className="min-w-0 flex-1">{item(post)}</div>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ol>
        </>
      )}
    </section>
  );
}
