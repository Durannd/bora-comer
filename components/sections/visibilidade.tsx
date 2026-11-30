"use client";

import { useAction, useMutation, useQuery } from "convex/react";
import { Check, ChevronDown, CircleAlert, ExternalLink, Loader2, MessageCircleQuestion, Plus, Radar, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { AgentAvatar } from "@/components/app/agent-office";
import { AppShell } from "@/components/app/app-shell";
import { PublicPageCard } from "@/components/app/public-page-card";
import { CardSkeleton } from "@/components/app/page-skeleton";
import { LocalSeoCard } from "@/components/app/reputation-card";
import { Section } from "@/components/app/ui-bits";
import { Button } from "@/components/ui/button";
import { api } from "@/convex/_generated/api";
import { useBusiness } from "@/hooks/use-business";
import type { Doc } from "@/convex/_generated/dataModel";
import { isExampleRun } from "@/convex/lib/demoExamples";
import { formatDateTime, type AgentKey } from "@/lib/agents";
import { cn } from "@/lib/utils";
import { isFoodNiche } from "@/convex/lib/niche";
import { errorMessage } from "@/lib/errors";
import { hasSearchSuggestions } from "@/lib/search-entry-point";

// Rótulos das intenções conforme o nicho (as perguntas da Vera também mudam: lib/visibility.buildPrompts).
const intentLabel = (food: boolean): Record<string, string> =>
  food
    ? {
        descoberta: "“Onde comer… no bairro?”",
        prato: "“Onde comer o melhor [prato]?”",
        atributo: "“Com delivery bom…”",
        marca: "A IA sabe quem você é?",
      }
    : {
        descoberta: "“Onde encontrar… no bairro?”",
        prato: "“Onde encontrar o melhor [produto/serviço]?”",
        atributo: "“Com bom atendimento e preço justo…”",
        marca: "A IA sabe quem você é?",
      };
const OWNER: Record<string, { label: string; agent?: AgentKey }> = {
  dono: { label: "Você" },
  lia: { label: "Lia", agent: "lia" },
  theo: { label: "Theo", agent: "theo" },
  nina: { label: "Nina", agent: "nina" },
  maya: { label: "Maya", agent: "maya" },
};
const pct = (n: number) => `${Math.round(n * 100)}%`;

export function VisibilidadePage() {
  return (
    <AppShell
      title="Presença nas IAs"
      subtitle="Veja se as IAs (como o Gemini) indicam o seu negócio quando alguém pede uma dica no bairro."
      actions={<MeasureButton />}
    >
      {(business) => (
        <div className="space-y-10">
          <Visibility business={business} />
          {/* Medir é metade: a outra é a plataforma publicar por você o que as IAs precisam ler. */}
          <PublicPageCard business={business} className="max-w-3xl" />
          {/* Ser encontrado também é o Google: o checklist do perfil saiu da Reputação e mora aqui. */}
          <section aria-labelledby="seo-local-titulo" className="space-y-4">
            <div>
              <h2 id="seo-local-titulo" className="font-display text-2xl tracking-tight">
                Google / SEO local
              </h2>
              <p className="text-muted-foreground text-sm">O que falta no seu perfil do Google para aparecer quando procuram por perto.</p>
            </div>
            <LocalSeoCard businessId={business._id} title="Perfil no Google" className="max-w-3xl" />
          </section>
        </div>
      )}
    </AppShell>
  );
}

/** CTA principal desta página (no cabeçalho e no corpo): uma medição nova da Vera. */
export function MeasureButton({ className }: { className?: string }) {
  const business = useBusiness();
  const start = useMutation(api.vera.start);
  const [busy, setBusy] = useState(false);
  const runs = useQuery(api.vera.latest, business ? { businessId: business._id } : "skip");
  // Com uma medição em andamento, outra só gastaria orçamento: o botão espera a atual terminar.
  const running = Boolean(runs?.some((r) => r.status === "rodando"));
  if (!business) return null;
  return (
    <Button
      className={cn("bg-ember hover:bg-ember/90 max-md:min-h-11 text-white", className)}
      disabled={busy || running}
      aria-busy={busy || running}
      title={running ? "A Vera ainda está medindo. Espere terminar" : undefined}
      onClick={async () => {
        setBusy(true);
        try {
          await start({ businessId: business._id });
          toast.success("A Vera começou a perguntar às IAs");
        } catch (error) {
          toast.error(errorMessage(error));
        } finally {
          setBusy(false);
        }
      }}
    >
      {busy || running ? <Loader2 className="animate-spin" /> : <Radar />} {running ? "Medindo…" : "Testar de novo"}
    </Button>
  );
}

function Visibility({ business }: { business: Doc<"businesses"> }) {
  const runs = useQuery(api.vera.latest, { businessId: business._id });
  if (runs === undefined) return <CardSkeleton lines={5} label="Carregando presença nas IAs" />;
  const current = runs[0];
  const lastDone = runs.find((r) => r.status === "pronto");
  if (!current) return <EmptyVisibility business={business} />;

  return (
    <div className="space-y-6">
      {current.status === "rodando" && (
        <div className="bg-card flex items-center gap-3 rounded-2xl border p-4 text-sm" aria-live="polite">
          <AgentAvatar agent="vera" working />
          <div>
            <p className="font-medium">A Vera está perguntando às IAs…</p>
            <p className="text-muted-foreground text-xs">
              {current.prompts.length} de ~6 perguntas feitas · {current.samplesPerPrompt} respostas por pergunta
            </p>
          </div>
        </div>
      )}
      {current.status === "erro" && (
        <div className="flex gap-2 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-900">
          <CircleAlert className="mt-0.5 size-4 shrink-0" />
          <div>
            <p className="font-medium">A última medição não terminou</p>
            <p className="text-xs">
              {/429|cota/i.test(current.error ?? "")
                ? "A cota gratuita do Gemini acabou por hoje. Tente amanhã ou use uma chave com cota."
                : current.error}
            </p>
          </div>
        </div>
      )}
      {lastDone ? <Results run={lastDone} business={business} /> : current.status !== "rodando" && <EmptyVisibility business={business} />}
    </div>
  );
}

/** Pergunta em que a IA não cita a casa → resposta (FAQ em rascunho) + post-resposta da Nina no Estúdio. */
export function AnswerContentButton({ run, business }: { run: Doc<"visibilityRuns">; business: Doc<"businesses"> }) {
  const answer = useAction(api.vera.answerContent);
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const missing = run.prompts.find((p) => p.intent !== "marca" && p.samples.length > 0 && p.samples.every((s) => !s.mentioned));
  if (!missing) return null;
  return (
    <div className="mb-3 flex flex-wrap items-center gap-3 rounded-xl border border-dashed p-3 text-sm">
      {/* Base mínima: com flex-1 (base 0) o texto nunca quebrava para cima do botão e virava uma palavra por linha no celular. */}
      <p className="min-w-[min(100%,16rem)] flex-1">
        A IA não cita {business.name} em <b>“{missing.prompt}”</b>. A Nina pode responder essa pergunta num post.
      </p>
      <Button
        size="sm"
        className="bg-ember hover:bg-ember/90 text-white"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            await answer({ businessId: business._id, question: missing.prompt });
            toast.success("Post que responde a pergunta está pronto para aprovar em Posts");
            router.push("/estudio");
          } catch (error) {
            toast.error(errorMessage(error));
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? <Loader2 className="animate-spin" /> : <MessageCircleQuestion />}{" "}
        {busy ? "Nina roteirizando…" : "Criar post que responde essa pergunta"}
      </Button>
    </div>
  );
}

function Results({ run, business }: { run: Doc<"visibilityRuns">; business: Doc<"businesses"> }) {
  const food = isFoodNiche(business.niche);
  const addToPlan = useMutation(api.vera.addToPlan);
  const score = run.score ?? 0;
  const tone = score >= 60 ? "text-basil" : score >= 25 ? "text-amber-600" : "text-destructive";
  const sov = run.shareOfVoice ?? [];
  const maxMentions = Math.max(1, ...sov.map((s) => s.mentions));

  const discoveryPrompts = run.prompts.filter((p) => p.intent !== "marca");
  const answers = discoveryPrompts.length * run.samplesPerPrompt;
  const cited = discoveryPrompts.flatMap((p) => p.samples).filter((s) => s.mentioned).length;
  const leader = sov.find((s) => !s.own);
  const legacyRun = run.brandRecognition === undefined; // medições antigas incluíam a pergunta de marca no score

  const example = isExampleRun(run);

  return (
    <>
      {example && (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-dashed border-amber-300 bg-amber-50/60 p-4 text-sm">
          <p className="min-w-[min(100%,16rem)] flex-1">
            <b>Medição de exemplo.</b> Os números e os concorrentes abaixo são fictícios, para mostrar como a Vera apresenta o resultado. Um
            negócio que a IA não conhece aparece em 0% das respostas. É o esperado aqui. Clique em <b>Testar de novo</b> para uma medição
            real (~1 a 2 min).
          </p>
          <MeasureButton />
        </div>
      )}
      <p className="bg-card rounded-2xl border p-4 text-[15px] leading-relaxed">
        Quando alguém pergunta a uma IA {food ? "onde comer" : "onde encontrar"} {business.niche} na região, <b>{business.name}</b> apareceu
        em{" "}
        <b>
          {cited} de {answers}
        </b>{" "}
        respostas{" "}
        <span className="text-muted-foreground text-sm">({example ? "exemplo" : `última medição, ${formatDateTime(run.createdAt)}`})</span>.
        {leader && (
          <>
            {" "}
            Quem mais aparece é <b>{leader.name}</b>.
          </>
        )}{" "}
        Veja abaixo o que fazer para entrar nessa lista.
        {legacyRun && <span className="text-muted-foreground block text-xs">Medição antiga. Meça de novo para o cálculo atualizado.</span>}
      </p>
      <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
        <section className="bg-card flex flex-col items-center justify-center rounded-2xl border p-6 text-center">
          <Gauge value={score} />
          <p className={cn("font-display mt-2 text-xl", tone)}>
            {score >= 60 ? "A IA conhece você" : score >= 25 ? "Aparece às vezes" : "Invisível para a IA"}
          </p>
          <p className="text-muted-foreground mt-1 text-sm">
            Citado em <b className="text-foreground">{pct(run.mentionRate ?? 0)}</b> das respostas de descoberta
            {run.interval && (
              <span className="block text-xs">
                faixa provável {pct(run.interval.low)}–{pct(run.interval.high)} (nas mesmas {answers} respostas)
              </span>
            )}
          </p>
          {typeof run.brandRecognition === "number" && (
            <p className="mt-3 rounded-lg bg-stone-100 px-3 py-1.5 text-xs">
              Quando perguntam pelo nome, a IA {run.brandRecognition >= 0.5 ? "sabe quem você é" : "não sabe quem você é"} (
              {pct(run.brandRecognition)})
            </p>
          )}
          <details className="text-muted-foreground mt-3 text-[11px]">
            <summary className="cursor-pointer">Detalhes da medição</summary>
            {example ? "Medição de exemplo (dados fictícios)" : `${run.engine} · ${formatDateTime(run.createdAt)}`}. {answers} respostas de
            descoberta
            {typeof run.brandRecognition === "number" ? " + as perguntas pelo nome (contadas à parte)" : ""}. Estimativa feita por API. O
            app que o cliente usa pode variar.
          </details>
        </section>

        <Section
          title="Quem a IA recomenda no seu lugar"
          hint={`Quantas das ${answers} respostas citaram cada lugar (perguntas de bairro, ${food ? "prato e delivery" : "destaques e atendimento"})`}
        >
          {sov.length === 0 ? (
            <p className="text-muted-foreground text-sm">Nenhum estabelecimento identificado nas respostas.</p>
          ) : (
            <ul className="space-y-2">
              {sov.map((s) => (
                <li key={s.name} className="flex items-center gap-3 text-sm">
                  <span className={cn("w-32 shrink-0 break-words sm:w-48", s.own && "text-ember font-semibold")}>{s.name}</span>
                  <span className="bg-muted h-2.5 flex-1 overflow-hidden rounded-full">
                    <span
                      className={cn("block h-full rounded-full transition-[width] duration-700", s.own ? "bg-ember" : "bg-stone-400")}
                      style={{ width: `${(s.mentions / maxMentions) * 100}%` }}
                    />
                  </span>
                  <span className="text-muted-foreground w-24 text-right text-xs tabular-nums">
                    {s.mentions} {s.mentions === 1 ? "citação" : "citações"}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Section title="Por tipo de pergunta" hint="Em quantas respostas você aparece">
          <ul className="space-y-3">
            {(run.byIntent ?? []).map((i) => (
              <li key={i.intent}>
                <div className="mb-1 flex justify-between text-sm">
                  <span>{intentLabel(food)[i.intent] ?? i.intent}</span>
                  <span className="tabular-nums">{pct(i.rate)}</span>
                </div>
                <span className="bg-muted block h-2 overflow-hidden rounded-full">
                  <span className="bg-ember block h-full rounded-full" style={{ width: `${Math.max(2, i.rate * 100)}%` }} />
                </span>
              </li>
            ))}
          </ul>
        </Section>
        <Section
          title="De onde a IA tira as respostas"
          hint="Sites que a IA consultou na busca do Google para responder. É aqui que dá para agir"
        >
          {(run.topDomains ?? []).length === 0 && (
            <p className="text-muted-foreground text-sm">
              {run.engine.includes("sem busca")
                ? "Esta medição usou só a memória do modelo (sem busca na web), então não há fontes citadas. Com a cota de busca do Google ativa, a Vera mostra aqui os sites que a IA consultou."
                : "A IA não citou fontes nesta rodada."}
            </p>
          )}
          <ul className="divide-y text-sm">
            {(run.topDomains ?? []).map((d) => (
              <li key={d.domain} className="flex items-center gap-3 py-2">
                <span className="flex-1 truncate font-medium">{d.domain}</span>
                <span className="text-muted-foreground rounded-full border px-2 py-0.5 text-[11px]">{d.kind}</span>
                <span className="text-muted-foreground w-10 text-right text-xs tabular-nums">{d.count}×</span>
              </li>
            ))}
          </ul>
        </Section>
      </div>

      <Section
        title="O que fazer para aparecer"
        hint="Tudo fora do site: perfil no Google, avaliações, listas locais e conteúdo. Cada ação já tem dono."
      >
        <AnswerContentButton run={run} business={business} />
        <div className="grid gap-3 md:grid-cols-2">
          {(run.recommendations ?? []).map((r, i) => {
            const owner = OWNER[r.owner] ?? OWNER.dono;
            return (
              <article key={i} className="rise-in flex gap-3 rounded-xl border p-4">
                {owner.agent ? (
                  <AgentAvatar agent={owner.agent} size="sm" />
                ) : (
                  <span className="bg-foreground text-background grid size-7 shrink-0 place-items-center rounded-full text-[10px] font-semibold">
                    VC
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <h3 className="font-medium">{r.title}</h3>
                  <p className="text-muted-foreground mt-0.5 text-sm">{r.detail}</p>
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px]">
                    <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-emerald-800">
                      {r.impact >= 3 ? "Ajuda muito" : r.impact === 2 ? "Ajuda" : "Ajuda um pouco"}
                    </span>
                    <span className="rounded-full bg-stone-100 px-2 py-0.5">
                      {r.effort <= 1 ? "Fácil" : r.effort === 2 ? "Médio" : "Trabalhoso"}
                    </span>
                    <span className="text-muted-foreground">{owner.agent ? `a ${owner.label} prepara` : "você faz"}</span>
                    <span className="flex-1" />
                    {r.addedToPlan ? (
                      <span className="text-basil flex items-center gap-1 font-medium">
                        <Check className="size-3" /> no plano
                      </span>
                    ) : (
                      <Button
                        size="xs"
                        variant="outline"
                        className="touch-hit max-md:h-11 max-md:px-3"
                        onClick={() => void addToPlan({ visibilityRunId: run._id, index: i }).catch((error) => toast.error(errorMessage(error)))}
                      >
                        <Plus /> Adicionar ao plano
                      </Button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </Section>

      <Section
        title="As perguntas e o que a IA respondeu"
        hint={`${run.samplesPerPrompt} respostas por pergunta. Respostas de IA variam a cada vez, por isso repetimos`}
      >
        <ul className="divide-y">
          {run.prompts.map((p) => (
            <PromptRow key={p.prompt} prompt={p} businessName={business.name} />
          ))}
        </ul>
        {run.searchEntryPoint && hasSearchSuggestions(run.searchEntryPoint) && (
          <div className="mt-4">
            <p className="text-muted-foreground mb-1 text-[11px]">
              Sugestões de pesquisa do Google (exibidas como o Google exige quando a IA usa a busca dele):
            </p>
            <iframe
              title="Sugestões de pesquisa do Google"
              srcDoc={run.searchEntryPoint}
              sandbox="allow-popups allow-popups-to-escape-sandbox"
              className="h-16 w-full rounded-lg border"
            />
          </div>
        )}
      </Section>
      <Method food={food} />
    </>
  );
}

function PromptRow({ prompt, businessName }: { prompt: Doc<"visibilityRuns">["prompts"][number]; businessName: string }) {
  const [open, setOpen] = useState(false);
  const hits = prompt.samples.filter((s) => s.mentioned).length;
  return (
    <li className="py-2">
      <button onClick={() => setOpen(!open)} className="flex w-full items-center gap-3 text-left text-sm" aria-expanded={open}>
        <span
          className={cn(
            "grid size-6 shrink-0 place-items-center rounded-full text-white",
            hits === prompt.samples.length ? "bg-basil" : hits > 0 ? "bg-amber-500" : "bg-destructive/80",
          )}
        >
          {hits > 0 ? <Check className="size-3.5" /> : <X className="size-3.5" />}
        </span>
        <span className="flex-1">{prompt.prompt}</span>
        <span className="text-muted-foreground text-xs tabular-nums">
          {hits}/{prompt.samples.length}
        </span>
        <ChevronDown className={cn("text-muted-foreground size-4 transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div className="mt-2 space-y-2 pl-9">
          {prompt.samples.map((s, i) => (
            <div key={i} className="bg-muted/50 rounded-lg p-3 text-xs">
              <p className="mb-1 font-medium">
                Resposta {i + 1}: {s.mentioned ? `cita ${businessName} (posição ${s.position})` : `não cita ${businessName}`}
              </p>
              {s.restaurants.length > 0 && (
                <p className="mb-1">
                  <b>Recomendados:</b> {s.restaurants.map((r) => `${r.name}${r.reason ? ` (${r.reason})` : ""}`).join(" · ")}
                </p>
              )}
              <p className="text-muted-foreground whitespace-pre-line">{s.excerpt}</p>
              {s.domains.length > 0 && (
                <p className="text-muted-foreground mt-1 flex items-center gap-1">
                  <ExternalLink className="size-3" /> {s.domains.join(", ")}
                </p>
              )}
            </div>
          ))}
        </div>
      )}
    </li>
  );
}

function Gauge({ value }: { value: number }) {
  const r = 70;
  const c = Math.PI * r;
  const v = Math.max(0, Math.min(100, value));
  return (
    <svg viewBox="0 0 180 105" className="w-56" role="img" aria-label={`Visibilidade ${v} de 100`}>
      <path d="M20 95 A70 70 0 0 1 160 95" fill="none" stroke="var(--muted)" strokeWidth="14" strokeLinecap="round" />
      <path
        d="M20 95 A70 70 0 0 1 160 95"
        fill="none"
        stroke="var(--ember)"
        strokeWidth="14"
        strokeLinecap="round"
        strokeDasharray={`${(v / 100) * c} ${c}`}
        className="transition-[stroke-dasharray] duration-1000"
      />
      <text x="90" y="88" textAnchor="middle" className="fill-foreground font-display" fontSize="38">
        {v}
      </text>
    </svg>
  );
}

/** Nunca medido: explica em 2 linhas, mostra uma prévia apagada (rotulada "exemplo") e um único CTA. */
function EmptyVisibility({ business }: { business: Doc<"businesses"> }) {
  const food = isFoodNiche(business.niche);
  const preview = [
    { name: "Concorrente A", n: 6 },
    { name: "Concorrente B", n: 4 },
    { name: "Concorrente C", n: 2 },
    { name: business.name, n: 0, own: true },
  ];
  return (
    <div className="space-y-4">
      <section className="bg-card flex flex-wrap items-center gap-4 rounded-2xl border p-5">
        <div className="min-w-0 flex-1">
          <h2 className="font-display text-xl">Ainda não medimos</h2>
          <p className="text-muted-foreground mt-1 max-w-xl text-sm">
            A Vera faz ao Gemini as perguntas que um cliente faria (“{food ? "onde comer" : "onde encontrar"} {business.niche} no{" "}
            {business.neighborhood || "bairro"}?”), repete cada uma e conta em quantas respostas o {business.name} aparece. Leva ~1 a 2
            minutos.
          </p>
        </div>
        <MeasureButton />
      </section>
      <div className="relative" aria-hidden="true">
        <span className="bg-background text-muted-foreground absolute top-3 right-3 z-10 rounded-full border border-dashed px-2 py-0.5 text-[11px]">
          exemplo
        </span>
        <div className="pointer-events-none grid gap-4 opacity-50 select-none lg:grid-cols-[320px_1fr]">
          <section className="bg-card flex flex-col items-center justify-center rounded-2xl border p-6 text-center">
            <Gauge value={0} />
            <p className="font-display text-destructive mt-2 text-xl">Invisível para a IA</p>
            <p className="text-muted-foreground mt-1 text-sm">Citado em 0% das respostas de descoberta</p>
          </section>
          <section className="bg-card rounded-2xl border p-5">
            <h3 className="font-display mb-3 text-lg">Quem a IA recomenda no seu lugar</h3>
            <ul className="space-y-2">
              {preview.map((s) => (
                <li key={s.name} className="flex items-center gap-3 text-sm">
                  <span className={cn("w-32 shrink-0 truncate sm:w-48", s.own && "text-ember font-semibold")}>{s.name}</span>
                  <span className="bg-muted h-2.5 flex-1 overflow-hidden rounded-full">
                    <span
                      className={cn("block h-full rounded-full", s.own ? "bg-ember" : "bg-stone-400")}
                      style={{ width: `${(s.n / 6) * 100}%` }}
                    />
                  </span>
                  <span className="text-muted-foreground w-20 text-right text-xs tabular-nums">{s.n} citações</span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
      <Method food={food} />
    </div>
  );
}

function Method({ food }: { food: boolean }) {
  return (
    <details className="bg-card text-muted-foreground rounded-2xl border p-4 text-xs">
      <summary className="text-foreground cursor-pointer text-sm font-medium">Como a Vera mede</summary>
      <ul className="mt-2 list-disc space-y-1 pl-4">
        <li>
          Monta perguntas como um cliente faria: descoberta no bairro,{" "}
          {food ? "prato, atributo (delivery)" : "produto ou serviço em destaque, atributo (atendimento e preço)"} e a própria marca.
        </li>
        <li>Pergunta ao Gemini com busca do Google ativada, várias vezes por pergunta. Respostas de IA mudam a cada rodada.</li>
        <li>Métrica principal: em quantas respostas você é citado (com faixa de confiança). Posição é secundária.</li>
        <li>Lê as fontes que a IA usou (Google, listas, imprensa{food ? ", iFood" : ", guias do segmento"}…) para dizer onde agir.</li>
        <li>Sem acesso ao seu site: as ações são no Perfil da Empresa no Google, avaliações, listas locais e conteúdo.</li>
      </ul>
    </details>
  );
}
