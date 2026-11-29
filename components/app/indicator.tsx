import type { ReactNode } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/**
 * Indicador do Painel: rótulo > número grande > contexto. `extra` fica embaixo (minigráfico, botão de detalhe).
 * Sem valor ainda (`loading`), mostra o esqueleto no lugar do número, com a mesma altura.
 */
export function Indicator({
  label,
  icon,
  value,
  hint,
  extra,
  loading,
  className,
}: {
  label: string;
  icon?: ReactNode;
  value: ReactNode;
  hint?: ReactNode;
  extra?: ReactNode;
  loading?: boolean;
  className?: string;
}) {
  return (
    <div className={cn("bg-card flex min-w-0 flex-col rounded-2xl border p-4", className)}>
      <p className="text-muted-foreground flex items-center gap-1.5 text-xs">
        {icon}
        <span className="min-w-0">{label}</span>
      </p>
      {loading ? (
        <Skeleton className="mt-2 h-9 w-20" />
      ) : (
        <p className="font-display mt-1 text-4xl leading-none tracking-tight tabular-nums">{value}</p>
      )}
      {hint && !loading && <div className="text-muted-foreground mt-2 text-xs leading-snug">{hint}</div>}
      {extra && <div className="mt-auto pt-3">{extra}</div>}
    </div>
  );
}
