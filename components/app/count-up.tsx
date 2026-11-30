"use client";

import { useEffect, useRef, useState } from "react";

const reducedMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Número que "sobe" de 0 até o valor na primeira vez que aparece. Depois disso (atualização ao vivo
 * do Convex) só troca o valor, sem animar de novo. Com "reduzir movimento", mostra o valor final direto.
 * O leitor de tela lê só o valor final.
 */
export function CountUp({
  value,
  format = (n) => String(Math.round(n)),
  duration = 900,
}: {
  value: number;
  format?: (n: number) => string;
  duration?: number;
}) {
  // Decide uma vez, na montagem: anima só se houver movimento permitido e a aba estiver visível
  // (com a aba oculta o requestAnimationFrame não roda e o número ficaria parado no meio).
  const [animate] = useState(() => typeof document !== "undefined" && !document.hidden && !reducedMotion());
  const [display, setDisplay] = useState<number | null>(animate ? 0 : null);
  const finished = useRef(!animate);

  useEffect(() => {
    if (finished.current) return;
    let frame = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / duration);
      if (p < 1) {
        setDisplay(value * (1 - Math.pow(1 - p, 3)));
        frame = requestAnimationFrame(tick);
      } else {
        finished.current = true;
        setDisplay(null);
      }
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value, duration]);

  // L31: parado, um texto só (antes o valor saía duas vezes ao copiar ou ler a página como texto).
  if (display === null) return <span className="tabular-nums">{format(value)}</span>;
  return (
    <>
      <span aria-hidden="true" className="tabular-nums">
        {format(display ?? value)}
      </span>
      <span className="sr-only">{format(value)}</span>
    </>
  );
}
