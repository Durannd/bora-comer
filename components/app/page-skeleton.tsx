import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/**
 * Esqueletos com a forma dos cartões finais (no lugar de "Carregando…"): a página não pula quando os
 * dados chegam. Todos anunciam "Carregando" uma vez só para leitor de tela.
 */

/** Cartão no formato de `Section` (título, dica e algumas linhas). */
export function CardSkeleton({ lines = 3, className, label }: { lines?: number; className?: string; label?: string }) {
  return (
    <div className={cn("bg-card rounded-2xl border p-5", className)} role={label ? "status" : undefined} aria-label={label}>
      <Skeleton className="h-5 w-40" />
      <Skeleton className="mt-2 h-3 w-64 max-w-full" />
      <div className="mt-5 space-y-3">
        {Array.from({ length: lines }, (_, i) => (
          <Skeleton key={i} className={cn("h-4", i % 3 === 2 ? "w-3/5" : i % 2 ? "w-4/5" : "w-full")} />
        ))}
      </div>
    </div>
  );
}

/** Grade de números no formato de `Stat`. */
export function StatGridSkeleton({ count = 4, className }: { count?: number; className?: string }) {
  return (
    <div className={cn("grid grid-cols-2 gap-3 lg:grid-cols-4", className)} aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="bg-card min-h-32 rounded-2xl border p-4">
          <Skeleton className="h-3 w-24" />
          <Skeleton className="mt-3 h-8 w-16" />
          <Skeleton className="mt-3 h-3 w-full" />
        </div>
      ))}
    </div>
  );
}

/** Lista de itens (avaliações, ações, posts…). */
export function ListSkeleton({ rows = 4, className }: { rows?: number; className?: string }) {
  return (
    <ul className={cn("space-y-3", className)} aria-hidden="true">
      {Array.from({ length: rows }, (_, i) => (
        <li key={i} className="bg-card flex gap-3 rounded-2xl border p-4">
          <Skeleton className="size-10 shrink-0 rounded-full" />
          <div className="min-w-0 flex-1 space-y-2">
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-3 w-full" />
            <Skeleton className="h-3 w-4/5" />
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Página genérica: números no topo + dois cartões. Usada pelo shell enquanto o negócio carrega. */
export function PageSkeleton({ className }: { className?: string }) {
  return (
    <div className={cn("space-y-6", className)} role="status" aria-label="Carregando">
      <StatGridSkeleton />
      <div className="grid gap-6 lg:grid-cols-3">
        <CardSkeleton lines={5} className="lg:col-span-2" />
        <CardSkeleton lines={4} />
      </div>
    </div>
  );
}
