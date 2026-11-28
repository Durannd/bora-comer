"use client";

import { ShieldCheck } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

export type GuardMark = { flags: string[]; fix: string } | undefined | null;

/** Explicação curta do que a trava mexeu (o texto removido não é guardado; só os rótulos). */
export function guardExplanation(guard: NonNullable<GuardMark>): string {
  const numbers = guard.flags.filter((f) => f.startsWith("número ")).map((f) => f.slice(7));
  const terms = guard.flags.filter((f) => !f.startsWith("número "));
  const parts: string[] = [];
  if (terms.length) parts.push(`“${terms.slice(0, 3).join("”, “")}”`);
  if (numbers.length) parts.push(`número sem fonte (${numbers.slice(0, 2).join(", ")})`);
  const what = parts.join(" e ") || "um trecho";
  if (guard.fix === "convertido")
    return `Tiramos ${what} do texto para o público: não está nas suas ofertas cadastradas. Virou uma decisão sua no plano.`;
  if (guard.fix === "abrandado") return `Abrandamos ${what}: descrevemos o que os clientes disseram, sem julgar ninguém.`;
  const verb = guard.fix === "trocado" ? "Trocamos pelo texto calculado em código" : "Tiramos";
  return `${verb} ${guard.fix === "trocado" ? `(havia ${what})` : what}: não tinha base nos seus dados nem nas suas ofertas.`;
}

/** Chip "Ajustado pela trava": a IA escreveu algo que a trava determinística corrigiu. */
export function GuardBadge({ guard, className }: { guard: GuardMark; className?: string }) {
  if (!guard || !guard.flags.length) return null;
  const text = guardExplanation(guard);
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          title={text}
          aria-label={`Ajustado pela trava. ${text}`}
          className={cn(
            "inline-flex min-h-6 items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[11px] font-medium text-sky-900 hover:bg-sky-100",
            className,
          )}
        >
          <ShieldCheck className="size-3" aria-hidden="true" /> Ajustado pela trava
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-72 text-xs" align="start">
        <p className="font-medium">Trava anti-promessa e anti-acusação</p>
        <p className="text-muted-foreground mt-1">{text}</p>
      </PopoverContent>
    </Popover>
  );
}
