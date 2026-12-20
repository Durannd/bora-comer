"use client";

import { ArrowRight, Loader2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef } from "react";
import { useDemoSignIn } from "@/hooks/use-demo-sign-in";
import { cn } from "@/lib/utils";
import s from "./landing.module.css";

/** Os dois caminhos da página pública: começar com o próprio negócio (principal) e o exemplo, discreto. */
export function LandingCta({ where }: { where: string }) {
  const demo = useDemoSignIn();
  return (
    <div className="flex flex-col items-center gap-2 sm:flex-row sm:gap-4">
      <Link href="/novo-negocio?comecar=1" prefetch={false} data-where={where} className={cn(s.pill, s.pillPrimary, s.pillStart)}>
        Começar agora <ArrowRight className="size-5" aria-hidden="true" />
      </Link>
      <button
        type="button"
        className="focus-visible:ring-ember/50 inline-flex min-h-12 items-center gap-2 rounded-full px-4 text-base underline underline-offset-4 outline-none focus-visible:ring-2 disabled:opacity-70"
        disabled={demo.busy}
        aria-busy={demo.busy}
        onClick={() => void demo.enter()}
      >
        {demo.busy && <Loader2 className="size-4 animate-spin" aria-hidden="true" />} Ver um exemplo
      </button>
      {demo.falha && (
        <p role="alert" className={s.toast}>
          {demo.falha.texto}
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
    highlightWord(ref.current?.parentElement?.querySelector("h1"), "post pronto");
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
