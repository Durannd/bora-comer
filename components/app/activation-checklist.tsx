"use client";

import { useMutation, useQuery } from "convex/react";
import { ArrowRight, CheckCircle2, Circle, Loader2, Play } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { Section } from "@/components/app/ui-bits";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { activationSteps, type ActivationStep } from "@/convex/lib/activation";
import { errorMessage } from "@/lib/errors";
import { cn } from "@/lib/utils";

type Step = ActivationStep;

/** Primeiros passos de um negócio real: some sozinho quando o essencial já está pronto. */
export function ActivationChecklist({ business }: { business: Doc<"businesses"> }) {
  const stats = useQuery(api.signals.stats, { businessId: business._id });
  const media = useQuery(api.media.count, { businessId: business._id });
  const actions = useQuery(api.actions.list, { businessId: business._id });
  const ingestRuns = useQuery(api.ingest.store.recentRuns, { businessId: business._id });
  const startCycle = useMutation(api.maya.startCycle);
  const [starting, setStarting] = useState(false);

  if (business.isDemo) return null;
  if (stats === undefined || media === undefined || actions === undefined || ingestRuns === undefined) {
    return (
      <Section title="Comece por aqui" hint="Preparando seu checklist">
        <div className="space-y-2">
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-9 w-4/5" />
        </div>
      </Section>
    );
  }

  const steps: Step[] = activationSteps({
    business,
    signalTotal: stats.total,
    sourcesSynced: ingestRuns.some((run) => run.status === "ok"),
    mediaReady: media.ready,
    actionCount: actions.length,
  });
  const doneCount = steps.filter((s) => s.done).length;
  if (doneCount === steps.length) return null;
  const current = steps.find((s) => !s.done)?.key;

  return (
    <Section
      title="Comece por aqui"
      hint={`${doneCount} de ${steps.length} prontos · faça na ordem que couber`}
    >
      <div className="bg-muted mb-4 h-1.5 overflow-hidden rounded-full" aria-hidden="true">
        <div className="bg-ember h-full rounded-full transition-all" style={{ width: `${(doneCount / steps.length) * 100}%` }} />
      </div>
      <ol className="space-y-2.5">
        {steps.map((step, index) => {
          const active = step.key === current;
          return (
            <li
              key={step.key}
              className={cn(
                "flex flex-wrap items-center gap-3 rounded-xl border px-3 py-2.5",
                active ? "border-ember bg-ember-soft/40" : step.done ? "bg-muted/30" : "opacity-70",
              )}
            >
              {step.done ? (
                <CheckCircle2 className="text-basil size-5 shrink-0" aria-hidden="true" />
              ) : (
                <Circle className={cn("size-5 shrink-0", active ? "text-ember" : "text-muted-foreground")} aria-hidden="true" />
              )}
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">
                  {index + 1}. {step.title}
                </p>
                <p className="text-muted-foreground text-xs">{step.detail}</p>
              </div>
              {!step.done && step.href && step.cta && (
                <Button size="sm" variant="outline" asChild className="min-h-10">
                  <Link href={step.href}>
                    {step.cta} <ArrowRight />
                  </Link>
                </Button>
              )}
              {!step.done && step.runCycle && (
                <Button
                  size="sm"
                  className="bg-ember hover:bg-ember/90 min-h-10 text-white"
                  disabled={starting}
                  onClick={async () => {
                    setStarting(true);
                    try {
                      await startCycle({ businessId: business._id });
                      toast.success("Os agentes começaram. Em instantes o primeiro plano aparece.");
                    } catch (error) {
                      toast.error(errorMessage(error));
                    } finally {
                      setStarting(false);
                    }
                  }}
                >
                  {starting ? <Loader2 className="animate-spin" /> : <Play />} Gerar plano
                </Button>
              )}
            </li>
          );
        })}
      </ol>
    </Section>
  );
}
