"use client";

import { useMutation, useQuery } from "convex/react";
import { Clock, CloudRain, ExternalLink, Flame, PartyPopper, Search, Sparkles, X } from "lucide-react";
import { AppShell } from "@/components/app/app-shell";
import { CreatePostButton } from "@/components/app/create-post-button";
import { ScoreBar, Section } from "@/components/app/ui-bits";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { formatDateTime } from "@/lib/agents";
import { cn } from "@/lib/utils";

const KIND = {
  busca: { label: "Busca em alta", icon: Search },
  data: { label: "Data comercial", icon: PartyPopper },
  clima: { label: "Clima", icon: CloudRain },
  evento: { label: "Evento local", icon: Sparkles },
  nicho: { label: "Tendência do nicho", icon: Flame },
  social: { label: "Social", icon: Flame },
} as const;

export default function TendenciasPage() {
  return (
    <AppShell
      title="Radar de tendências"
      subtitle="Google Trends, datas comerciais, clima, eventos e o que está em alta no nicho. Cada tendência ganha uma nota de relevância, segurança de marca, encaixe com a sua mídia e prazo."
    >
      {(business) => <Radar business={business} />}
    </AppShell>
  );
}

function Radar({ business }: { business: Doc<"businesses"> }) {
  const trends = useQuery(api.trends.list, { businessId: business._id });
  const dismiss = useMutation(api.trends.dismiss);
  const active = trends?.filter((t) => t.status !== "descartada") ?? [];
  const dropped = trends?.filter((t) => t.status === "descartada") ?? [];

  return (
    <div className="space-y-6">
      <div className="bg-card text-muted-foreground rounded-2xl border px-5 py-3 text-xs">
        <b className="text-foreground">Como pontuamos:</b> score = segurança × (0,30·velocidade + 0,30·relevância + 0,25·encaixe com a sua
        mídia + 0,15·prazo). Abaixo de 0,7 de segurança (tragédia, política, polêmica, marca de terceiro) a tendência é descartada.
      </div>

      {trends !== undefined && active.length === 0 && (
        <p className="text-muted-foreground text-sm">O Radar ainda não rodou. Clique em “Rodar agentes”.</p>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        {active.map((t) => {
          const K = KIND[t.kind];
          return (
            <article
              key={t._id}
              className={cn("bg-card rise-in flex flex-col rounded-2xl border p-5", t.status === "usada" && "opacity-70")}
            >
              <header className="mb-2 flex items-start gap-3">
                <span className="bg-ember-soft text-ember grid size-9 shrink-0 place-items-center rounded-full">
                  <K.icon className="size-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-muted-foreground text-xs">{K.label}</p>
                  <h3 className="font-display text-lg leading-tight">{t.label}</h3>
                </div>
                <div className="text-right">
                  <p className="font-display text-ember text-3xl leading-none">{Math.round(t.score * 100)}</p>
                  <p className="text-muted-foreground text-[10px]">score</p>
                </div>
              </header>
              <p className="mb-1 text-[15px]">{t.angle}</p>
              <p className="text-muted-foreground mb-3 text-sm">{t.rationale}</p>
              <div className="mb-3 space-y-1">
                <ScoreBar label="Velocidade" value={t.scores.velocity} />
                <ScoreBar label="Relevância" value={t.scores.relevance} />
                <ScoreBar label="Sua mídia" value={t.scores.mediaFit} />
                <ScoreBar label="Prazo" value={t.scores.shelfLife} />
                <ScoreBar label="Segurança" value={t.scores.safety} />
              </div>
              <ul className="text-muted-foreground mb-4 space-y-0.5 text-xs">
                {t.evidence.map((e, i) => (
                  <li key={i} className="flex gap-1">
                    <b className="text-foreground/80 shrink-0">{e.source}:</b>
                    <span className="line-clamp-1">{e.detail}</span>
                    {e.url && (
                      <a href={e.url} target="_blank" rel="noreferrer" className="text-ember shrink-0">
                        <ExternalLink className="size-3" />
                      </a>
                    )}
                  </li>
                ))}
              </ul>
              <footer className="mt-auto flex items-center gap-2">
                <span className="text-muted-foreground flex items-center gap-1 text-xs">
                  <Clock className="size-3" /> até {formatDateTime(t.deadline)}
                </span>
                <span className="flex-1" />
                {t.status === "usada" ? (
                  <span className="text-basil text-xs font-medium">Virou post ✓</span>
                ) : (
                  <>
                    <button
                      className="text-muted-foreground hover:text-foreground p-1"
                      title="Descartar"
                      onClick={() => dismiss({ trendId: t._id })}
                    >
                      <X className="size-4" />
                    </button>
                    <CreatePostButton businessId={business._id} trendId={t._id} />
                  </>
                )}
              </footer>
            </article>
          );
        })}
      </div>

      {dropped.length > 0 && (
        <Section title="Ignoradas de propósito" hint="Em alta, mas sem relação com a marca ou arriscadas. Transparência: você vê o porquê.">
          <ul className="divide-y text-sm">
            {dropped.map((t) => (
              <li key={t._id} className="flex gap-3 py-2">
                <span className="w-48 shrink-0 truncate font-medium">{t.label}</span>
                <span className="text-muted-foreground flex-1">{t.rationale}</span>
                <span className="text-muted-foreground shrink-0 text-xs">seg. {Math.round(t.scores.safety * 100)}</span>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}
