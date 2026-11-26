"use client";

import { useAction, useMutation, useQuery } from "convex/react";
import { CheckCircle2, Circle, Loader2, Mail } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { AppShell } from "@/components/app/app-shell";
import { CreatePostButton } from "@/components/app/create-post-button";
import { KindBadge, Section } from "@/components/app/ui-bits";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { relativeTime, SOURCE_LABEL } from "@/lib/agents";
import { cn } from "@/lib/utils";

export default function PlanoPage() {
  return (
    <AppShell
      title="Plano da semana"
      subtitle="A Maya transforma diagnóstico e tendências em poucas ações priorizadas. O dono executa a operação; o conteúdo, a Nina produz."
    >
      {(business) => <Plan business={business} />}
    </AppShell>
  );
}

function Plan({ business }: { business: Doc<"businesses"> }) {
  const actions = useQuery(api.actions.list, { businessId: business._id });
  const reports = useQuery(api.reports.list, { businessId: business._id });
  const toggle = useMutation(api.actions.toggle);
  const send = useAction(api.reports.sendNow);
  const [sending, setSending] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
      <div className="min-w-0 space-y-3">
        {actions === undefined &&
          Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-24 w-full rounded-2xl" aria-hidden="true" />)}
        {actions?.length === 0 && <p className="text-muted-foreground text-sm">Sem plano ainda. Clique em “Rodar agentes”.</p>}
        {actions?.map((a) => (
          <article key={a._id} className={cn("bg-card rise-in flex gap-4 rounded-2xl border p-4", a.status === "feita" && "opacity-60")}>
            <button
              onClick={() => toggle({ actionId: a._id })}
              className="mt-0.5 shrink-0"
              title={a.status === "feita" ? "Marcar como não feita" : "Marcar como feita"}
              aria-label={a.status === "feita" ? `Desmarcar: ${a.title}` : `Marcar como feita: ${a.title}`}
              aria-pressed={a.status === "feita"}
            >
              {a.status === "feita" ? <CheckCircle2 className="text-basil size-5" /> : <Circle className="text-muted-foreground size-5" />}
            </button>
            <div className="min-w-0 flex-1">
              <div className="mb-1 flex flex-wrap items-center gap-2">
                <KindBadge kind={a.kind} />
                <span className="text-ember text-xs font-medium">{a.dueLabel}</span>
                <span className="text-muted-foreground text-xs">
                  <span aria-hidden="true">{"●".repeat(a.priority)}</span>
                  <span className="sr-only">Prioridade {a.priority} de 5</span>
                </span>
              </div>
              <h3 className={cn("font-medium", a.status === "feita" && "line-through")}>{a.title}</h3>
              <p className="text-muted-foreground text-sm">{a.detail}</p>
              {a.evidence.length > 0 && (
                <details className="mt-2 text-sm">
                  <summary className="text-ember cursor-pointer text-xs font-medium">
                    Por quê? {a.insightMetric ? `(${a.insightMetric})` : `${a.evidence.length} avaliações`}
                  </summary>
                  <ul className="mt-2 space-y-1.5">
                    {a.evidence.map((e, i) => (
                      <li key={i} className="bg-muted/60 rounded-lg px-3 py-2 text-xs">
                        <span className="text-muted-foreground">
                          {SOURCE_LABEL[e.source] ?? e.source}
                          {e.rating !== null ? ` · ${e.rating}★` : ""} · {e.author}
                        </span>
                        <p className="mt-0.5">“{e.text}”</p>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
            {a.kind === "conteudo" && a.status === "aberta" && (
              <div className="shrink-0 self-center">
                <CreatePostButton businessId={business._id} trendId={a.trendId} insightId={a.insightId} label="Produzir" />
              </div>
            )}
          </article>
        ))}
      </div>

      <div className="min-w-0 space-y-4">
        <Section title="Resumo por e-mail" hint="Toda segunda às 8h, por e-mail">
          <Button
            variant="outline"
            disabled={sending}
            onClick={async () => {
              setSending(true);
              try {
                await send({ businessId: business._id });
                toast.success("Relatório gerado");
              } catch (error) {
                toast.error((error as Error).message);
              } finally {
                setSending(false);
              }
            }}
          >
            {sending ? <Loader2 className="animate-spin" /> : <Mail />} Enviar agora
          </Button>
          <ul className="mt-4 space-y-2 text-xs">
            {reports?.map((r) => (
              <li key={r._id} className="flex items-center gap-2">
                <span
                  className={cn(
                    "rounded-full px-2 py-0.5",
                    r.status === "enviado"
                      ? "bg-emerald-50 text-emerald-800"
                      : r.status === "erro"
                        ? "bg-red-50 text-red-800"
                        : "bg-stone-100",
                  )}
                >
                  {r.status}
                </span>
                <span className="text-muted-foreground flex-1 truncate">
                  {r.to} · {relativeTime(r.createdAt)}
                </span>
                <button className="text-ember hover:underline" onClick={() => setPreview(r.html)}>
                  ver
                </button>
              </li>
            ))}
          </ul>
        </Section>
        {preview && (
          <div className="bg-card overflow-hidden rounded-2xl border">
            <div className="flex items-center justify-between border-b px-4 py-2 text-xs">
              <span>Prévia do e-mail</span>
              <button onClick={() => setPreview(null)} className="text-ember hover:underline">
                fechar
              </button>
            </div>
            <iframe title="Prévia do relatório" srcDoc={preview} className="h-[520px] w-full" sandbox="" />
          </div>
        )}
      </div>
    </div>
  );
}
