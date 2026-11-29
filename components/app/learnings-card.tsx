"use client";

import { useQuery } from "convex/react";
import { TrendingDown, TrendingUp } from "lucide-react";
import { Section } from "@/components/app/ui-bits";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { ratioToChange } from "@/lib/counters";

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
      {data.simulated && (
        <p className="mb-3 inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-900">
          SIMULADO · números de demonstração até conectar o Instagram
        </p>
      )}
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
            <p className="text-muted-foreground text-xs">cliques no WhatsApp{data.simulated ? " (simulado)" : ""}</p>
            {/* Medido no link rastreado: nunca somado ao número acima. */}
            <p className="text-basil mt-1 text-[11px] font-medium">{data.realWhatsappClicks.toLocaleString("pt-BR")} {data.realWhatsappClicks === 1 ? "clique real" : "cliques reais"} (link rastreado)</p>
          </div>
        </div>
      )}
      {data.items.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          {data.measured ? "Ainda sem conclusão: precisamos de pelo menos 5 posts medidos e 2 de cada tipo para comparar." : ""}
        </p>
      ) : (
        <ul className="space-y-2">
          {data.items.map((l) => (
            <li key={l.text} className="flex items-start gap-2 text-sm">
              {l.positive ? (
                <TrendingUp className="text-basil mt-0.5 size-4 shrink-0" aria-label="funcionou" />
              ) : (
                <TrendingDown className="text-destructive mt-0.5 size-4 shrink-0" aria-label="funcionou menos" />
              )}
              <span>
                {l.text}
                {/* 0,3x da média = ≈70% abaixo (não "66%"): a variação vem direto da razão. */}
                {ratioToChange(l.lift) && <span className="text-muted-foreground"> · {ratioToChange(l.lift)} da média</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
      {data.bestHours.length > 0 && (
        <p className="text-muted-foreground mt-3 text-xs">
          Instagram real: seus posts das {data.bestHours.map((h) => `${h}h`).join(" e ")} engajam mais — o agendamento prioriza esses
          horários.
        </p>
      )}
    </Section>
  );
}
