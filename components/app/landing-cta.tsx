"use client";

import { ArrowRight, Loader2, Play, Store } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef } from "react";
import { useDemoSignIn } from "@/hooks/use-demo-sign-in";
import { cn } from "@/lib/utils";
import s from "./landing.module.css";

/** Os dois caminhos da página pública: a demo de um clique e o cadastro do próprio negócio. */
export function LandingCta({ where, describedBy }: { where: string; describedBy?: string }) {
  const demo = useDemoSignIn();
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
      <button
        type="button"
        className={cn(s.pill, s.pillPrimary)}
        disabled={demo.busy}
        aria-busy={demo.busy}
        aria-describedby={describedBy}
        onClick={() => void demo.enter()}
        data-where={where}
      >
        <span className={s.pillIcon} aria-hidden="true">
          {demo.busy ? <Loader2 className="size-4 animate-spin" /> : <Play className="size-4 fill-current" />}
        </span>
        Ver a demo
      </button>
      <Link href="/novo-negocio" prefetch={false} className={cn(s.pill, s.pillGhost)}>
        <Store className="size-4" aria-hidden="true" /> Usar no meu negócio
        <span className={s.pillArrow} aria-hidden="true">
          <ArrowRight className="size-4" />
        </span>
      </Link>
      {demo.error && (
        <p role="alert" className={s.toast}>
          {demo.error}
        </p>
      )}
    </div>
  );
}

/** Pinta uma palavra do título sem criar tag no meio dele (CSS Custom Highlight; sem suporte, fica na cor do texto). */
function highlightWord(title: Element | null | undefined, word: string) {
  const text = title?.firstChild;
  const start = text?.textContent?.indexOf(word) ?? -1;
  if (!text || start < 0 || typeof Highlight === "undefined" || !CSS.highlights) return;
  const range = new Range();
  range.setStart(text, start);
  range.setEnd(text, start + word.length);
  CSS.highlights.set("destaque", new Highlight(range));
}

/** Detalhes do herói que são do navegador: a palavra em cor e o brilho que segue o mouse (sem "reduzir movimento"). */
export function HeroGlow() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    highlightWord(ref.current?.parentElement?.querySelector("h1"), "influencer");
    return () => {
      if (typeof CSS !== "undefined" && CSS.highlights) CSS.highlights.delete("destaque");
    };
  }, []);
  useEffect(() => {
    const glow = ref.current;
    const hero = glow?.parentElement;
    if (!glow || !hero) return;
    if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0;
    const onMove = (e: PointerEvent) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const r = hero.getBoundingClientRect();
        glow.style.setProperty("--mx", `${e.clientX - r.left}px`);
        glow.style.setProperty("--my", `${e.clientY - r.top}px`);
      });
    };
    hero.addEventListener("pointermove", onMove, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      hero.removeEventListener("pointermove", onMove);
    };
  }, []);
  return <div ref={ref} className={s.glow} aria-hidden="true" />;
}
