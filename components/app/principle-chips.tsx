import { Brain } from "lucide-react";
import { principleById } from "@/convex/lib/playbook/catalog";

/** Princípios do playbook que a Nina declarou usar no roteiro (ids desconhecidos são ignorados). */
export function PrincipleChips({ ids }: { ids?: string[] }) {
  const principles = (ids ?? []).map(principleById).filter((p) => p !== undefined);
  if (!principles.length) return null;
  return (
    <div className="mt-2 flex flex-wrap items-center gap-1.5" aria-label="Princípios de conteúdo usados">
      <Brain className="text-muted-foreground size-3.5" aria-hidden />
      {principles.map((p) => (
        <span
          key={p.id}
          title={`${p.comoAplicar} Evite: ${p.evitar}`}
          className="bg-muted text-muted-foreground rounded-full px-2 py-0.5 text-xs"
        >
          {p.nome}
        </span>
      ))}
    </div>
  );
}
