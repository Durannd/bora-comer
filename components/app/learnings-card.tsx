"use client";

import { useQuery } from "convex/react";
import { TrendingDown, TrendingUp } from "lucide-react";
import { Section } from "@/components/app/ui-bits";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";

/** Loop de aprendizado: o que funcionou nos posts publicados alimenta o próximo roteiro da Nina. */
export function LearningsCard({ businessId }: { businessId: Id<"businesses"> }) {
  const data = useQuery(api.posts.learningsFor, { businessId });
  if (!data) return null;
  return (
    <Section
      title="O que aprendemos com seus posts"
      hint={
        data.measured
          ? `${data.measured} posts medidos · a Nina usa isso no próximo roteiro${data.simulated ? " · métricas simuladas (Instagram não conectado)" : ""}`
          : "Assim que um post for publicado, medimos o desempenho e a Nina aprende com ele."
      }
    >
      {data.measured > 0 && (
        <div className="mb-4 grid grid-cols-3 gap-3 text-center">
          <div className="bg-muted/60 rounded-xl p-3">
            <p className="font-display text-2xl">{data.totalReach.toLocaleString("pt-BR")}</p>
            <p className="text-muted-foreground text-xs">pessoas alcançadas</p>
          </div>
          <div className="bg-muted/60 rounded-xl p-3">
            <p className="font-display text-2xl">{(data.avgEngagement * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%</p>
            <p className="text-muted-foreground text-xs">engajamento médio</p>
          </div>
          <div className="bg-muted/60 rounded-xl p-3">
            <p className="font-display text-2xl">{data.whatsappClicks.toLocaleString("pt-BR")}</p>
            <p className="text-muted-foreground text-xs">cliques no WhatsApp</p>
          </div>
        </div>
      )}
      {data.items.length === 0 ? (
        <p className="text-muted-foreground text-sm">{data.measured ? "Ainda sem padrão claro — precisamos de mais posts." : ""}</p>
      ) : (
        <ul className="space-y-2">
          {data.items.map((l) => (
            <li key={l.text} className="flex items-start gap-2 text-sm">
              {l.positive ? (
                <TrendingUp className="text-basil mt-0.5 size-4 shrink-0" aria-label="funcionou" />
              ) : (
                <TrendingDown className="text-destructive mt-0.5 size-4 shrink-0" aria-label="funcionou menos" />
              )}
              {l.text}
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
