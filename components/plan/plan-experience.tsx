"use client";

import { Crosshair, LayoutGrid } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { Carousel, CarouselContent, CarouselItem, CarouselNext, CarouselPrevious, type CarouselApi } from "@/components/ui/carousel";
import type { Id } from "@/convex/_generated/dataModel";
import { currentWeekActions, planProgress, sortForFocus, weeklyStreak } from "@/convex/lib/plan";
import { cn } from "@/lib/utils";
import { ActionCard } from "./action-card";
import { celebrate } from "./celebrate";
import { PlanHeader } from "./plan-header";
import { PlanBoard } from "./plan-board";
import type { PlanAction } from "./types";
import { WeeklySummary } from "./weekly-summary";

type View = "foco" | "quadro";

/** Plano da semana imersivo: cabeçalho de progresso + modo foco (uma ação por vez) ou quadro. */
export function PlanExperience({ businessId, actions }: { businessId: Id<"businesses">; actions: PlanAction[] | undefined }) {
  const [now] = useState(() => Date.now());
  const [view, setView] = useState<View>("foco");
  const [carousel, setCarousel] = useState<CarouselApi>();
  const [index, setIndex] = useState(0);
  // Cartões que o Embla considera visíveis: só os FORA da tela ficam inertes (o visível nunca trava).
  const [inView, setInView] = useState<number[]>([]);
  // O carrossel remonta (key) a cada entrada no modo foco, já na posição certa (startIndex).
  const [mount, setMount] = useState({ key: 0, start: 0 });

  const week = useMemo(() => (actions ? currentWeekActions(actions, now) : []), [actions, now]);
  const progress = useMemo(() => planProgress(actions ?? [], now), [actions, now]);
  const streak = useMemo(
    () =>
      weeklyStreak(
        (actions ?? []).map((a) => a.completedAt),
        now,
      ),
    [actions, now],
  );
  const open = useMemo(() => sortForFocus(week.filter((a) => a.status === "aberta")), [week]);

  useEffect(() => {
    if (!carousel) return;
    const sync = () => setIndex(carousel.selectedScrollSnap());
    const syncView = () => setInView(carousel.slidesInView());
    // Ao assentar, índice e visibilidade refletem o cartão em que o carrossel parou.
    const settle = () => {
      sync();
      syncView();
    };
    // O viewport é overflow-hidden: o navegador ainda pode rolá-lo (foco, trackpad) e o Embla não fica
    // sabendo — o carrossel parava no meio. Zera a rolagem nativa e encaixa no cartão mais próximo.
    const root = carousel.rootNode();
    const onNativeScroll = () => {
      if (root.scrollLeft === 0 && root.scrollTop === 0) return;
      const width = root.clientWidth || 1;
      const nearest = Math.round(root.scrollLeft / width) + carousel.selectedScrollSnap();
      root.scrollLeft = 0;
      root.scrollTop = 0;
      carousel.scrollTo(Math.min(Math.max(0, nearest), carousel.scrollSnapList().length - 1), true);
    };
    sync();
    syncView();
    carousel.on("select", sync).on("reInit", sync).on("slidesInView", syncView).on("settle", settle);
    root.addEventListener("scroll", onNativeScroll, { passive: true });
    return () => {
      carousel.off("select", sync).off("reInit", sync).off("slidesInView", syncView).off("settle", settle);
      root.removeEventListener("scroll", onNativeScroll);
    };
  }, [carousel]);

  const showFocus = (start: number) => {
    const i = Math.max(0, start);
    setCarousel(undefined);
    setIndex(i);
    setMount((m) => ({ key: m.key + 1, start: i }));
    setView("foco");
  };
  const showBoard = () => {
    setCarousel(undefined);
    setView("quadro");
  };

  if (actions === undefined) {
    return (
      <div className="space-y-3" aria-busy="true">
        <Skeleton className="h-24 w-full rounded-2xl" />
        <Skeleton className="h-96 w-full rounded-2xl" />
      </div>
    );
  }
  if (week.length === 0) {
    return <p className="text-muted-foreground text-sm">Sem plano ainda. Clique em “Atualizar análise”.</p>;
  }

  const allDone = open.length === 0;
  const current = Math.min(index, Math.max(0, open.length - 1));
  const onCompleted = () => {
    // Última ação da semana: festa maior (e o carrossel some para o resumo).
    if (open.length === 1) {
      setCarousel(undefined);
      setIndex(0);
      setMount((m) => ({ key: m.key + 1, start: 0 }));
      setTimeout(() => celebrate(null, true), 250);
    }
  };

  return (
    <div className="min-w-0 space-y-4">
      <PlanHeader businessId={businessId} progress={progress} streak={streak} />

      <div className="flex items-center justify-between gap-2">
        <h2 className="font-display text-lg">{view === "foco" ? (allDone ? "Tudo feito" : "Próxima ação") : "Quadro da semana"}</h2>
        <div className="bg-muted inline-flex rounded-lg p-0.5" role="group" aria-label="Modo de visualização">
          {(
            [
              ["foco", "Foco", Crosshair],
              ["quadro", "Quadro", LayoutGrid],
            ] as const
          ).map(([key, label, Icon]) => (
            <button
              key={key}
              type="button"
              onClick={() => (key === "foco" ? view !== "foco" && showFocus(0) : showBoard())}
              aria-pressed={view === key}
              className={cn(
                "inline-flex min-h-11 items-center gap-1.5 rounded-md px-3 text-sm transition-colors md:min-h-9",
                view === key ? "bg-background font-medium shadow-sm" : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Icon className="size-4" aria-hidden="true" /> {label}
            </button>
          ))}
        </div>
      </div>

      {view === "quadro" ? (
        <PlanBoard
          actions={week}
          onOpen={(a) => {
            if (a.status === "feita") return;
            showFocus(open.findIndex((x) => x._id === a._id));
          }}
        />
      ) : allDone ? (
        <WeeklySummary actions={week} progress={progress} streak={streak} onBoard={showBoard} />
      ) : (
        <div className="space-y-2">
          <Carousel
            key={mount.key}
            setApi={setCarousel}
            opts={{ align: "start", startIndex: mount.start }}
            className="min-w-0"
            aria-label="Ações da semana, uma por vez"
          >
            {/* No celular cada cartão tem a própria altura (sem o vão do cartão mais alto). */}
            <CarouselContent className="items-start sm:items-stretch">
              {open.map((a, i) => {
                // Inerte só o que está fora da tela e não é o atual (nunca o cartão que a pessoa vê).
                const hidden = i !== current && !inView.includes(i);
                return (
                  <CarouselItem
                    key={a._id}
                    aria-hidden={hidden}
                    inert={hidden}
                    // Foco (Tab, leitor de tela) num cartão vizinho: o carrossel vai até ele.
                    onFocusCapture={() => {
                      if (carousel && i !== carousel.selectedScrollSnap()) carousel.scrollTo(i);
                    }}
                  >
                    <ActionCard action={a} businessId={businessId} position={`${i + 1}/${open.length}`} onCompleted={onCompleted} />
                  </CarouselItem>
                );
              })}
            </CarouselContent>
            {open.length > 1 && (
              // Setas na mesma linha dos pontos, dentro do carrossel: não cobrem o texto nem ficam cortadas na borda.
              <div className="mt-2 flex items-center justify-center gap-1">
                <CarouselPrevious aria-label="Ação anterior" className="static size-11 translate-x-0 translate-y-0 rotate-0 md:size-8" />
                <div className="flex items-center justify-center" aria-hidden="true">
                  {open.map((a, i) => (
                    // O ponto é pequeno, mas a área de toque é o botão inteiro (≈ 44 px de altura).
                    <button
                      key={a._id}
                      type="button"
                      tabIndex={-1}
                      onClick={() => carousel?.scrollTo(i)}
                      className="group grid h-11 min-w-7 place-items-center px-1 md:h-8 md:min-w-5"
                    >
                      <span
                        className={cn(
                          "block h-1.5 rounded-full transition-all motion-reduce:transition-none",
                          i === current ? "bg-ember w-6" : "bg-muted-foreground/30 group-hover:bg-muted-foreground/60 w-1.5",
                        )}
                      />
                    </button>
                  ))}
                </div>
                <CarouselNext aria-label="Próxima ação" className="static size-11 translate-x-0 translate-y-0 rotate-0 md:size-8" />
              </div>
            )}
          </Carousel>
          <p className="text-muted-foreground text-center text-xs">
            {open.length > 1 ? (
              <>
                Arraste para o lado<span className="hidden pointer-fine:inline"> ou use ← →</span> para ver as próximas.
              </>
            ) : (
              "Última ação da semana — bora!"
            )}
          </p>
        </div>
      )}
    </div>
  );
}
