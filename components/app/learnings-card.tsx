"use client";

import { useQuery } from "convex/react";
import { TrendingDown, TrendingUp } from "lucide-react";
import { Section } from "@/components/app/ui-bits";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useRaviVoice } from "@/hooks/use-ravi-voice";
import { ratioToChange } from "@/lib/counters";

const n = (x: number) => x.toLocaleString("pt-BR");
const pct = (x: number) => `${(x * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;

function Tile({ value, label, extra }: { value: string; label: string; extra?: React.ReactNode }) {
  return (
    <div className="bg-muted/60 rounded-xl p-3">
      <p className="font-display text-2xl">{value}</p>
      <p className="text-muted-foreground text-xs">{label}</p>
      {extra}
    </div>
  );
}

/**
 * Loop de aprendizado: o que funcionou nos posts publicados alimenta o próximo roteiro da Nina.
 * Real (Instagram) e simulado (histórico da demo) ficam em blocos separados, cada um com o seu rótulo.
 */
export function LearningsCard({ businessId }: { businessId: Id<"businesses"> }) {
  const data = useQuery(api.posts.learningsFor, { businessId });
  const say = useRaviVoice();
  if (!data) return null;
  const conta = data.igUsername ? `@${data.igUsername}` : "Instagram";
  const hasReal = data.realBasic.posts > 0;
  const hint = hasReal
    ? `${data.realBasic.posts} ${data.realBasic.posts === 1 ? "post real medido" : "posts reais medidos"} no ${conta} · a Nina usa isso no próximo roteiro`
    : data.demo.measured
      ? `Ainda sem post real medido · ${data.simulatedReason}`
      : "Assim que um post for publicado, medimos o desempenho e a Nina aprende com ele.";
  const realClicks = (
    <p className="text-basil mt-1 text-[11px] font-medium">
      {n(data.realWhatsappClicks)} {data.realWhatsappClicks === 1 ? "clique real" : "cliques reais"} em {data.realWhatsappClicksDays} dias (link rastreado)
    </p>
  );
  return (
    <Section title="O que aprendemos com seus posts" hint={say(hint)}>
      {hasReal && (
        <div className="mb-4">
          <p className="text-basil mb-2 text-xs font-semibold">REAL · {conta}</p>
          <div className="grid grid-cols-3 gap-3 text-center">
            {data.real.measured > 0 ? (
              <>
                <Tile value={n(data.real.totalReach)} label="alcance somado dos posts medidos" />
                <Tile value={pct(data.real.avgEngagement)} label="curtidas e comentários (média)" />
              </>
            ) : (
              <>
                <Tile value={n(data.realBasic.likes)} label="curtidas" />
                <Tile value={n(data.realBasic.comments)} label="comentários" />
              </>
            )}
            <Tile value={n(data.realWhatsappClicks)} label={`cliques no WhatsApp · ${data.realWhatsappClicksDays} dias (link rastreado)`} />
          </div>
          {data.igStatus === "sem_insights" && (
            <p className="text-muted-foreground mt-2 text-[11px]">
              Alcance, salvamentos e visualizações reais precisam de uma permissão a mais na conexão do Instagram. Curtidas e comentários
              acima já são reais.
            </p>
          )}
        </div>
      )}
      {data.showDemo && (
        <div className="mb-4">
          <p className="mb-2 inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-900">
            SIMULADO · histórico de demonstração ({data.demo.measured} posts) · {data.simulatedReason}
          </p>
          <div className="grid grid-cols-3 gap-3 text-center">
            <Tile value={n(data.demo.totalReach)} label="alcance somado dos posts (simulado)" />
            <Tile value={pct(data.demo.avgEngagement)} label="curtidas e comentários (simulado)" />
            <Tile value={n(data.demo.whatsappClicks)} label="cliques no WhatsApp (simulado)" extra={hasReal ? undefined : realClicks} />
          </div>
        </div>
      )}
      {data.items.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          {hasReal || data.demo.measured
            ? "Ainda sem conclusão: precisamos de pelo menos 5 posts medidos e 2 de cada tipo para comparar."
            : ""}
        </p>
      ) : (
        <>
          {data.itemsSource === "simulado" && (
            <p className="text-muted-foreground mb-2 text-xs">Conclusões do histórico simulado, até termos 5 posts reais medidos:</p>
          )}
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
                  {data.itemsSource === "simulado" && <span className="text-amber-800"> (simulado)</span>}
                  {/* 0,3x da média = ≈70% abaixo (não "66%"): a variação vem direto da razão. */}
                  {ratioToChange(l.lift) && <span className="text-muted-foreground"> · {ratioToChange(l.lift)} da média</span>}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      {data.bestHours.length > 0 && (
        <p className="text-muted-foreground mt-3 text-xs">
          Instagram real: seus posts das {data.bestHours.map((h) => `${h}h`).join(" e ")} recebem mais curtidas e comentários. Os próximos
          posts saem nesses horários.
        </p>
      )}
    </Section>
  );
}
