"use client";

// Indicador com o número como protagonista: rótulo curto, número grande (Fraunces), variação e minigráfico.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Pontos do minigráfico normalizados para a caixa (puro, testável). */
export function sparkPath(values: number[], width = 96, height = 28): string {
  const pts = values.filter((v) => Number.isFinite(v));
  if (pts.length < 2) return "";
  const min = Math.min(...pts);
  const span = Math.max(...pts) - min || 1;
  const step = width / (pts.length - 1);
  return pts
    .map((v, i) => `${i ? "L" : "M"}${(i * step).toFixed(1)} ${(height - 2 - ((v - min) / span) * (height - 4)).toFixed(1)}`)
    .join(" ");
}

/** Número que sobe até o valor ao aparecer (respeita "reduzir movimento"). */
export function CountUp({ value, decimals = 0, duration = 700 }: { value: number; decimals?: number; duration?: number }) {
  const [shown, setShown] = useState(value);
  const from = useRef(0);
  useEffect(() => {
    if (typeof window === "undefined" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      from.current = value;
      return;
    }
    let raf = 0;
    const start = performance.now();
    const begin = from.current;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - (1 - t) ** 3;
      setShown(begin + (value - begin) * eased);
      if (t < 1) raf = requestAnimationFrame(tick);
      else from.current = value;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, duration]);
  return <>{shown.toLocaleString("pt-BR", { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}</>;
}

export function Kpi({
  label,
  value,
  decimals = 0,
  suffix,
  hint,
  delta,
  spark,
  tone = "neutral",
  icon,
  className,
}: {
  label: string;
  value: number | null;
  decimals?: number;
  suffix?: string;
  hint?: ReactNode;
  /** Variação na janela (ex.: +0,3 na semana); o sinal define a cor. */
  delta?: { value: number; label: string; goodWhenUp?: boolean };
  spark?: number[];
  tone?: "neutral" | "good" | "warn" | "bad";
  icon?: ReactNode;
  className?: string;
}) {
  const path = spark ? sparkPath(spark) : "";
  const up = delta && delta.value > 0;
  const good = delta ? (delta.goodWhenUp ?? true) === Boolean(up) || delta.value === 0 : true;
  return (
    <div
      className={cn(
        "bg-card relative flex min-h-32 flex-col justify-between overflow-hidden rounded-2xl border p-4",
        tone === "bad" && "border-red-200",
        tone === "warn" && "border-amber-200",
        className,
      )}
    >
      <div className="text-muted-foreground flex items-center gap-1.5 text-xs font-medium">
        {icon}
        {label}
      </div>
      <div className="mt-1 flex items-end justify-between gap-3">
        <div className="font-display text-4xl leading-none tracking-tight tabular-nums">
          {value === null ? "—" : <CountUp value={value} decimals={decimals} />}
          {suffix && value !== null && <span className="text-muted-foreground ml-0.5 text-xl">{suffix}</span>}
        </div>
        {path && (
          <svg viewBox="0 0 96 28" width="96" height="28" className="text-ember shrink-0" aria-hidden="true">
            <path d={path} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        )}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
        {delta && (
          <span
            className={cn(
              "rounded-full px-1.5 py-0.5 font-medium tabular-nums",
              good ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-800",
            )}
          >
            {delta.value > 0 ? "▲" : delta.value < 0 ? "▼" : "•"} {delta.label}
          </span>
        )}
        {hint && <span className="text-muted-foreground">{hint}</span>}
      </div>
    </div>
  );
}
