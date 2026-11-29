"use client";

import { useQuery } from "convex/react";
import { AlertTriangle } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { clichesIn, inventedPromises } from "@/convex/lib/guards";

/** Mesmo texto de perfil que a Nina usa na trava anti-promessa (objetivo, canais e ofertas cadastradas). */
export function useProfileText(business: Doc<"businesses">): string {
  const knowledge = useQuery(api.knowledge.list, { businessId: business._id });
  return `${business.goal} ${JSON.stringify(business.ctas)} ${(knowledge ?? [])
    .filter((k) => k.kind === "oferta")
    .map((k) => k.text)
    .join(" ")}`;
}

/** Resumo de uma linha das travas para o card compacto (o detalhe fica na gaveta). */
export function guardSummary(text: string, profileText: string): string | null {
  const promises = inventedPromises(text, profileText).length;
  const cliches = clichesIn(text).length;
  const parts = [
    promises && `${promises} ${promises === 1 ? "promessa não cadastrada" : "promessas não cadastradas"}`,
    cliches && `${cliches} ${cliches === 1 ? "clichê" : "clichês"}`,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}

/** Mesmas travas da Nina (convex/lib/guards), rodando no navegador enquanto o dono edita. */
export function GuardChips({ text, profileText }: { text: string; profileText: string }) {
  const promises = inventedPromises(text, profileText);
  const cliches = clichesIn(text);
  if (!promises.length && !cliches.length) return null;
  return (
    <div role="status" className="space-y-1.5 rounded-lg border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-950">
      <p className="flex items-center gap-1.5 font-medium">
        <AlertTriangle className="size-3.5 text-amber-600" aria-hidden /> Confira antes de aprovar
      </p>
      <div className="flex flex-wrap gap-1.5">
        {promises.map((p) => (
          <span key={p} className="rounded-full bg-amber-100 px-2 py-0.5" title="Não está nas ofertas cadastradas na base de conhecimento">
            Promessa não cadastrada: {p}
          </span>
        ))}
        {cliches.map((c) => (
          <span key={c} className="rounded-full bg-stone-100 px-2 py-0.5 text-stone-700" title="Soa genérico; troque por algo da casa">
            Clichê: “{c}”
          </span>
        ))}
      </div>
    </div>
  );
}
