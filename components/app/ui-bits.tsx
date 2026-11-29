import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function Section({
  title,
  hint,
  action,
  children,
  className,
}: {
  title: string;
  hint?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("bg-card rounded-2xl border p-5", className)}>
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-lg leading-tight">{title}</h2>
          {hint && <p className="text-muted-foreground mt-0.5 text-xs">{hint}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export function Stat({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  tone?: "good" | "bad" | "neutral";
}) {
  return (
    <div className="bg-card rounded-2xl border p-4">
      <p className="text-muted-foreground text-xs">{label}</p>
      <p className="font-display mt-1 text-3xl tracking-tight">{value}</p>
      {hint && (
        <p className={cn("mt-1 text-xs", tone === "good" ? "text-basil" : tone === "bad" ? "text-destructive" : "text-muted-foreground")}>
          {hint}
        </p>
      )}
    </div>
  );
}

const KIND_STYLE: Record<string, string> = {
  gap: "bg-red-50 text-red-800 border-red-200",
  ameaca: "bg-amber-50 text-amber-900 border-amber-200",
  oportunidade: "bg-sky-50 text-sky-900 border-sky-200",
  forca: "bg-emerald-50 text-emerald-900 border-emerald-200",
  operacional: "bg-stone-100 text-stone-800 border-stone-200",
  reputacao: "bg-violet-50 text-violet-900 border-violet-200",
  conteudo: "bg-ember-soft text-ember border-orange-200",
};
const KIND_LABEL: Record<string, string> = {
  gap: "Está faltando",
  ameaca: "Cuidado",
  oportunidade: "Dá para ganhar",
  forca: "Ponto forte",
  operacional: "Operação",
  reputacao: "Avaliações",
  conteudo: "Conteúdo",
};

export function KindBadge({ kind }: { kind: string }) {
  return (
    <span className={cn("inline-flex rounded-full border px-2 py-0.5 text-[11px] font-medium", KIND_STYLE[kind])}>
      {KIND_LABEL[kind] ?? kind}
    </span>
  );
}

export function ScoreBar({ value, label, hint }: { value: number; label: string; hint?: string }) {
  return (
    <div className="flex items-center gap-2 text-[11px]" title={hint ? `${label}: ${hint}` : undefined}>
      <span className="text-muted-foreground w-20 shrink-0">
        {label}
        {hint && <span className="sr-only">: {hint}</span>}
      </span>
      <span className="bg-muted h-1.5 flex-1 overflow-hidden rounded-full">
        <span className="bg-ember block h-full rounded-full" style={{ width: `${Math.round(value * 100)}%` }} />
      </span>
      <span className="w-7 text-right tabular-nums">{Math.round(value * 100)}</span>
    </div>
  );
}

/** Selo "baseado no diário de hoje" (o agente usou o que o dono anotou hoje). */
export function DiaryBadge() {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-violet-50 px-2 py-0.5 text-[11px] font-medium text-violet-900">
      <span aria-hidden="true">📓</span> Baseado no diário de hoje
    </span>
  );
}
