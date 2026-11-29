// Estado vazio com ilustração leve (pixel art da marca) e UM próximo passo claro.
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function EmptyState({
  title,
  description,
  action,
  art = "caixa",
  className,
}: {
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  art?: "caixa" | "lupa" | "estrela";
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center gap-3 rounded-2xl border border-dashed px-6 py-10 text-center", className)}>
      <svg viewBox="0 0 48 48" width="56" height="56" shapeRendering="crispEdges" aria-hidden="true">
        {art === "caixa" && (
          <>
            <rect x="8" y="18" width="32" height="22" fill="var(--mustard)" />
            <rect x="8" y="14" width="32" height="6" fill="#c98a2c" />
            <rect x="20" y="14" width="8" height="26" fill="var(--ember)" opacity=".85" />
          </>
        )}
        {art === "lupa" && (
          <>
            <rect x="10" y="10" width="20" height="20" fill="none" stroke="var(--basil)" strokeWidth="4" />
            <rect x="28" y="28" width="6" height="12" transform="rotate(-45 31 34)" fill="var(--ember)" />
          </>
        )}
        {art === "estrela" && <path d="M24 6l5 12h12l-10 8 4 13-11-8-11 8 4-13-10-8h12z" fill="var(--mustard)" />}
      </svg>
      <p className="font-display text-lg">{title}</p>
      {description && <p className="text-muted-foreground max-w-sm text-sm">{description}</p>}
      {action}
    </div>
  );
}
