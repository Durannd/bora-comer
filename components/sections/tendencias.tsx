"use client";

import { useMutation, useQuery } from "convex/react";
import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { Box, ChevronDown, Clock, CloudRain, ExternalLink, Flame, LayoutGrid, PartyPopper, Search, Sparkles, TrendingDown, TrendingUp, X, Zap } from "lucide-react";
import { AppShell } from "@/components/app/app-shell";
import { CreatePostButton } from "@/components/app/create-post-button";
import { ScoreBar, Section } from "@/components/app/ui-bits";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { KIND_COLOR, KIND_ORDER, KIND_SHORT } from "@/components/three/trend-radar-3d";
import { use3DSupport } from "@/hooks/use-3d-support";
import { formatDateTime } from "@/lib/agents";
import { plural, trendCounts } from "@/lib/counters";
import { errorMessage } from "@/lib/errors";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { useCan } from "@/hooks/use-business";
import { hasSearchSuggestions } from "@/lib/search-entry-point";

const TrendRadar3D = dynamic(() => import("@/components/three/trend-radar-3d"), {
  ssr: false,
  loading: () => <div className="text-muted-foreground grid h-full place-items-center text-sm">Ligando o radar…</div>,
});

/** O que cada nota quer dizer, em uma linha (aparece na legenda e no toque/mouse sobre a barra). */
const SCORE_HELP = {
  velocity: ["Velocidade", "quão rápido o assunto está crescendo"],
  relevance: ["Relevância", "quanto combina com o seu público"],
  mediaFit: ["Sua mídia", "se você já tem fotos e vídeos para postar sobre isso"],
  shelfLife: ["Prazo", "quanto tempo ainda vale a pena postar"],
  safety: ["Segurança", "risco para a marca (100 = sem risco)"],
} as const;

/** Momento do assunto (juiz do Radar): pelo ritmo das menções nos últimos 30 dias. */
const MOMENTUM = {
  subindo: { label: "Subindo", icon: TrendingUp, className: "bg-basil/10 text-basil", hint: "mais menções nos últimos 7 dias do que antes" },
  no_pico: { label: "No pico", icon: Zap, className: "bg-ember-soft text-ember", hint: "muito falado agora, aproveite logo" },
  esfriando: { label: "Esfriando", icon: TrendingDown, className: "bg-muted text-muted-foreground", hint: "a menção mais nova tem mais de 14 dias" },
} as const;

const KIND = {
  busca: { label: "Busca em alta", icon: Search },
  data: { label: "Data comercial", icon: PartyPopper },
  clima: { label: "Clima", icon: CloudRain },
  evento: { label: "Evento local", icon: Sparkles },
  nicho: { label: "Tendência do nicho", icon: Flame },
  social: { label: "Social", icon: Flame },
} as const;

export function TendenciasPage() {
  return (
    <AppShell
      title="Assuntos em alta"
      subtitle="Assuntos do momento (buscas, datas, clima, eventos) que podem virar post, com prazo e nota."
    >
      {(business) => <Radar business={business} />}
    </AppShell>
  );
}

function Radar({ business }: { business: Doc<"businesses"> }) {
  const trends = useQuery(api.trends.list, { businessId: business._id });
  const research = useQuery(api.trends.research, { businessId: business._id });
  const dismiss = useMutation(api.trends.dismiss);
  const restore = useMutation(api.trends.restore);
  // M7: descartar/trazer de volta exige conteudo_criar no servidor.
  const canEdit = useCan("conteudo_criar");
  // Pautas da semana (juiz do Radar) primeiro; o resto segue pela nota.
  const active = (trends?.filter((t) => t.status !== "descartada") ?? []).sort((a, b) => Number(Boolean(b.pauta)) - Number(Boolean(a.pauta)));
  // Descartadas pelo Radar (regra de segurança) × descartadas por você (escolha sua, sem julgamento).
  const dropped = trends?.filter((t) => t.status === "descartada" && !t.dismissedByUser) ?? [];
  const mine = trends?.filter((t) => t.status === "descartada" && t.dismissedByUser) ?? [];
  const onDismiss = async (trendId: Id<"trends">, label: string) => {
    try {
      await dismiss({ trendId });
      toast(`“${label}” saiu da lista`, {
        action: {
          label: "Desfazer",
          onClick: () => void restore({ trendId }).catch((e) => toast.error(errorMessage(e))),
        },
      });
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };
  const support = use3DSupport();
  // A lista é o padrão (cada ideia com "Criar post"); o radar 3D é opcional, a um toque (e lembrado se a pessoa escolher).
  const [view, setView] = useState<"3d" | "lista">("lista");
  const [touch, setTouch] = useState(false);
  useEffect(() => {
    const saved = readView();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- preferência salva só existe no cliente
    if (saved) setView(saved);
    setTouch(window.matchMedia("(pointer: coarse)").matches);
  }, []);
  const [selected, setSelected] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(id);
  }, []);

  // Clicar num ponto do radar leva ao card da tendência.
  useEffect(() => {
    if (!selected) return;
    document.getElementById(`trend-${selected}`)?.scrollIntoView({ behavior: support.reducedMotion ? "auto" : "smooth", block: "center" });
  }, [selected, support.reducedMotion]);

  const radarTrends = (trends ?? []).map((t) => ({
    id: t._id,
    label: t.label,
    kind: t.kind,
    score: t.score,
    velocity: t.scores.velocity,
    relevance: t.scores.relevance,
    status: t.status,
    hoursLeft: (t.deadline - now) / 3600000,
  }));

  const counts = trendCounts(trends ?? []);
  const can3d = support.ready && support.webgl && Boolean(trends?.length);

  return (
    <div className="space-y-6">
      {trends && trends.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-muted-foreground text-sm">
            {plural(counts.active, "tendência para aproveitar agora", "tendências para aproveitar agora")} · {counts.evaluated} avaliadas no
            total
          </p>
          <NurtureButton businessId={business._id} />
          {can3d && (
            <div className="ml-auto flex rounded-lg border p-0.5" role="group" aria-label="Modo de visualização">
              {(
                [
                  ["lista", "Lista", LayoutGrid],
                  ["3d", "Radar 3D", Box],
                ] as const
              ).map(([key, label, Icon]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    setView(key);
                    saveView(key);
                  }}
                  aria-pressed={view === key}
                  className={cn(
                    "flex min-h-11 items-center gap-1 rounded-md px-3 text-xs md:min-h-8",
                    view === key ? "bg-foreground text-background" : "text-muted-foreground",
                  )}
                >
                  <Icon className="size-3.5" aria-hidden="true" /> {label}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {can3d && view === "3d" && (
        <section className="bg-card overflow-hidden rounded-2xl border">
          <div className="grid lg:grid-cols-[1fr_260px]">
            <div className="relative h-[300px] sm:h-[340px]">
              <TrendRadar3D trends={radarTrends} selected={selected} onSelect={setSelected} reducedMotion={support.reducedMotion} />
              <p className="text-muted-foreground pointer-events-none absolute bottom-2 left-3 text-[11px]">
                {touch ? "Arraste para girar · toque num ponto" : "Arraste para girar · passe o mouse ou clique num ponto"}
              </p>
            </div>
            <div className="border-t p-5 text-sm lg:border-t-0 lg:border-l">
              <h2 className="font-display mb-2 text-lg">Como ler o radar</h2>
              <ul className="text-muted-foreground space-y-1.5 text-xs">
                <li>
                  <b className="text-foreground">Mais perto do centro</b> = nota maior, vale mais a pena postar.
                </li>
                <li>
                  <b className="text-foreground">Mais alto</b> = mais relevante para o seu público.
                </li>
                <li>
                  <b className="text-foreground">Maior</b> = está crescendo mais rápido.
                </li>
                <li>
                  <b className="text-foreground">Piscando</b> = o prazo acaba em menos de 48h.
                </li>
                <li>
                  <b className="text-foreground">Cinza na borda</b> = ignorada de propósito.
                </li>
              </ul>
              <div className="mt-4 flex flex-wrap gap-x-3 gap-y-1.5">
                {KIND_ORDER.map((k) => (
                  <span key={k} className="flex items-center gap-1 text-xs">
                    <span className="size-2.5 rounded-full" style={{ background: KIND_COLOR[k] }} /> {KIND_SHORT[k]}
                  </span>
                ))}
              </div>
              <details className="text-muted-foreground mt-4 text-xs">
                <summary className="text-foreground cursor-pointer font-medium">Como a nota é calculada?</summary>
                <p className="mt-1.5">
                  Nota de 0 a 100 que soma: quanto o assunto cresce (30%), quanto combina com o seu público (30%), se você tem fotos e vídeos que servem (25%) e o prazo (15%). Assunto delicado perde nota; abaixo de 70% de
                  segurança (tragédia, política, polêmica, marca de terceiro) o assunto é descartado.
                </p>
              </details>
            </div>
          </div>
        </section>
      )}

      {trends === undefined && (
        <div className="grid gap-4 lg:grid-cols-2" aria-busy="true" aria-label="Carregando tendências">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-72 w-full rounded-2xl" />
          ))}
        </div>
      )}

      {trends !== undefined && active.length === 0 && (
        <p className="text-muted-foreground text-sm">O Radar ainda não rodou. Clique em “Atualizar dados”.</p>
      )}

      {active.length > 0 && (
        <details className="group bg-card text-muted-foreground rounded-2xl border px-4 py-2 text-xs">
          <summary className="text-foreground flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm font-medium sm:min-h-8 [&::-webkit-details-marker]:hidden">
            O que quer dizer cada nota
            <ChevronDown
              className="text-muted-foreground size-4 transition-transform group-open:rotate-180 motion-reduce:transition-none"
              aria-hidden="true"
            />
          </summary>
          <ul className="grid gap-x-6 gap-y-1 pb-2 sm:grid-cols-2 lg:grid-cols-3">
            {Object.values(SCORE_HELP).map(([label, help]) => (
              <li key={label}>
                <b className="text-foreground">{label}:</b> {help}
              </li>
            ))}
          </ul>
        </details>
      )}

      {/* Os cards são h3: sem este h2 a página pulava de h1 direto para h3. */}
      <h2 className="sr-only">Tendências ativas</h2>
      <div className="grid gap-4 lg:grid-cols-2">
        {active.map((t) => {
          const K = KIND[t.kind];
          return (
            <article
              key={t._id}
              id={`trend-${t._id}`}
              className={cn(
                "bg-card rise-in flex min-w-0 scroll-mt-24 flex-col rounded-2xl border p-5 transition-shadow",
                t.status === "usada" && "bg-muted/40 border-dashed",
                selected === t._id && "ring-ember shadow-lg ring-2",
              )}
            >
              <header className="mb-2 flex items-start gap-3">
                <span className="bg-ember-soft text-ember grid size-9 shrink-0 place-items-center rounded-full">
                  <K.icon className="size-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-muted-foreground flex flex-wrap items-center gap-1.5 text-xs">
                    {K.label}
                    {t.pauta && <span className="bg-foreground text-background rounded-full px-2 py-0.5 text-[10px] font-medium">Pauta da semana</span>}
                    {t.momentum && <MomentumBadge momentum={t.momentum} />}
                  </p>
                  <h3 className="font-display text-lg leading-tight">{t.label}</h3>
                </div>
                <div className="text-right">
                  <p className="font-display text-ember text-3xl leading-none">{Math.round(t.score * 100)}</p>
                  <p className="text-muted-foreground text-[10px]">nota</p>
                </div>
              </header>
              <p className="mb-1 text-[15px]">{t.angle}</p>
              <p className="text-muted-foreground mb-3 text-sm">{t.rationale}</p>
              {t.why && (
                <p className="mb-3 text-xs">
                  <b>Por quê:</b> {t.why}
                </p>
              )}
              {/* As 5 notas ficam a um toque: o cartão mostra a ideia, o porquê e a ação. */}
              <details className="group mb-3">
                <summary className="text-muted-foreground hover:text-foreground flex min-h-11 cursor-pointer list-none items-center gap-1 text-xs font-medium md:min-h-7 [&::-webkit-details-marker]:hidden">
                  Ver as notas
                  <ChevronDown className="size-3.5 transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
                </summary>
                <div className="space-y-1 pt-1">
                  {(Object.keys(SCORE_HELP) as Array<keyof typeof SCORE_HELP>).map((k) => (
                    <ScoreBar key={k} label={SCORE_HELP[k][0]} hint={SCORE_HELP[k][1]} value={t.scores[k]} />
                  ))}
                </div>
              </details>
              <ul className="text-muted-foreground mb-4 space-y-0.5 text-xs">
                {t.evidence.map((e, i) => (
                  <li key={i} className="flex gap-1">
                    <b className="text-foreground/80 shrink-0">
                      {e.source}
                      {e.date ? ` (${e.date.slice(8, 10)}/${e.date.slice(5, 7)})` : ""}:
                    </b>
                    <span className="line-clamp-1">{e.detail}</span>
                    {e.url && (
                      <a
                        href={e.url}
                        target="_blank"
                        rel="noreferrer"
                        className="text-ember touch-hit grid shrink-0 place-items-center max-md:-my-3 max-md:size-11"
                        aria-label={`Abrir fonte: ${e.source}`}
                      >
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
                    {canEdit && (
                    <button
                      type="button"
                      className="text-muted-foreground hover:text-foreground hover:bg-muted grid size-11 place-items-center rounded-md md:size-8"
                      title="Descartar"
                      aria-label={`Descartar tendência: ${t.label}`}
                      onClick={() => void onDismiss(t._id, t.label)}
                    >
                      <X className="size-4" />
                    </button>
                    )}
                    <CreatePostButton businessId={business._id} trendId={t._id} label="Criar post" />
                  </>
                )}
              </footer>
            </article>
          );
        })}
      </div>

      {research?.searchEntryPoint && hasSearchSuggestions(research.searchEntryPoint) && (
        <div>
          <p className="text-muted-foreground mb-1 text-[11px]">
            Pesquisa dos últimos 30 dias na busca do Google ({plural(research.findings, "achado com fonte", "achados com fonte")}
            {research.fetchedAt ? `, ${formatDateTime(research.fetchedAt)}` : ""}). Sugestões de pesquisa do Google, exibidas como o Google exige:
          </p>
          <iframe
            title="Sugestões de pesquisa do Google"
            srcDoc={research.searchEntryPoint}
            sandbox="allow-popups allow-popups-to-escape-sandbox"
            className="h-16 w-full rounded-lg border"
          />
        </div>
      )}

      {mine.length > 0 && (
        <Section title="Descartadas por você" hint="Você tirou da lista. Mudou de ideia? É só trazer de volta.">
          <ul className="divide-y text-sm">
            {mine.map((t) => (
              <li key={t._id} id={`trend-${t._id}`} className="flex min-w-0 scroll-mt-24 items-center gap-3 py-2">
                <span className="min-w-0 flex-1 truncate font-medium">{t.label}</span>
                {canEdit && (
                <button
                  type="button"
                  className="text-ember min-h-11 shrink-0 rounded-md px-2 text-xs font-medium hover:underline md:min-h-8"
                  onClick={() => void restore({ trendId: t._id }).catch((e) => toast.error(errorMessage(e)))}
                >
                  Trazer de volta
                </button>
                )}
              </li>
            ))}
          </ul>
        </Section>
      )}

      {dropped.length > 0 && (
        <Section title="Ignoradas de propósito" hint="Em alta, mas sem relação com a marca ou arriscadas. Transparência: você vê o porquê.">
          <ul className="divide-y text-sm">
            {dropped.map((t) => (
              <li
                key={t._id}
                id={`trend-${t._id}`}
                className={cn("flex min-w-0 scroll-mt-24 gap-3 rounded-lg py-2", selected === t._id && "bg-ember-soft")}
              >
                <span className="w-32 shrink-0 truncate font-medium sm:w-48">{t.label}</span>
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

function MomentumBadge({ momentum }: { momentum: keyof typeof MOMENTUM }) {
  const m = MOMENTUM[momentum];
  return (
    <span className={cn("flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium", m.className)} title={m.hint}>
      <m.icon className="size-3" aria-hidden="true" /> {m.label}
    </span>
  );
}

/** Série de nutrição da semana (descoberta → educação → prova social → oferta) direto no plano. */
export function NurtureButton({ businessId }: { businessId: Id<"businesses"> }) {
  const start = useMutation(api.maya.startNurture);
  const [busy, setBusy] = useState(false);
  // M7: montar a série roda a Maya (agentes_rodar no servidor).
  const canRun = useCan("agentes_rodar");
  if (!canRun) return null;
  return (
    <button
      type="button"
      disabled={busy}
      title="A Maya monta 4 posts da semana para quem já segue você, com base nos assuntos em alta, nos concorrentes e nas avaliações"
      className="hover:bg-muted flex min-h-11 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium disabled:opacity-60 md:min-h-8"
      onClick={async () => {
        setBusy(true);
        try {
          await start({ businessId });
          toast.success("A Maya está montando a série da semana. Veja no plano da semana, no Hoje.");
        } catch (error) {
          toast.error(errorMessage(error));
        } finally {
          setBusy(false);
        }
      }}
    >
      <Sparkles className="size-3.5" /> {busy ? "Montando…" : "Montar série da semana"}
    </button>
  );
}

// Preferência 3D/Lista: só conveniência deste navegador (sem storage, cai no padrão da tela).
const VIEW_KEY = "boca:tendencias:view";
function readView(): "3d" | "lista" | null {
  try {
    const v = window.localStorage.getItem(VIEW_KEY);
    return v === "3d" || v === "lista" ? v : null;
  } catch {
    return null;
  }
}
function saveView(v: "3d" | "lista"): void {
  try {
    window.localStorage.setItem(VIEW_KEY, v);
  } catch {
    // modo privado / storage bloqueado: só não lembra
  }
}
