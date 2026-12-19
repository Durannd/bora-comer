"use client";

import { useQuery } from "convex/react";
import { Loader2, Printer } from "lucide-react";
import Link from "next/link";
import { use } from "react";
import { AuthRecovery } from "@/components/app/auth-boot";
import { SemPlano } from "@/components/app/planos";
import { SignInScreen } from "@/components/app/sign-in-screen";
import { Button } from "@/components/ui/button";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { OWNER_LABEL, SHIFT_LABEL, shortDate } from "@/convex/lib/workOrders";
import { useAuthBoot } from "@/hooks/use-auth-boot";
import { useMembership, useSemPlano } from "@/hooks/use-business";
import { useRouteGate } from "@/hooks/use-route-gate";
import { SOURCE_LABEL } from "@/lib/agents";

/** OS para pregar no mural da equipe (A5, fonte grande). Exige login: nenhum link público. */
export default function ImprimirOrdemPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const boot = useAuthBoot();
  if (boot.needsRecovery) return <AuthRecovery websocketConnected={boot.connection.isWebSocketConnected} />;
  if (boot.isLoading || boot.holdForSession) return <Centered>Carregando…</Centered>;
  if (!boot.isAuthenticated) return <SignInScreen />;
  return <PrintOrder id={id as Id<"workOrders">} />;
}

function Centered({ children }: { children: React.ReactNode }) {
  return (
    <div className="text-muted-foreground flex min-h-screen items-center justify-center gap-2 text-sm">
      <Loader2 className="size-4 animate-spin" aria-hidden="true" /> {children}
    </div>
  );
}

function PrintOrder({ id }: { id: Id<"workOrders"> }) {
  const open = useRouteGate();
  const membership = useMembership();
  const semPlano = useSemPlano(membership);
  const wo = useQuery(api.workOrders.get, open && !semPlano ? { workOrderId: id } : "skip");
  if (membership && semPlano) return <SemPlano membership={membership} />;
  if (wo === undefined) return <Centered>Carregando a ordem…</Centered>;
  return (
    <main className="mx-auto max-w-[148mm] bg-white p-6 text-black print:p-0">
      <style>{`@page { size: A5; margin: 10mm; } @media print { .no-print { display: none !important; } body { background: #fff; } }`}</style>
      <div className="no-print mb-6 flex items-center gap-3">
        <Button onClick={() => window.print()} className="min-h-11">
          <Printer /> Imprimir
        </Button>
        <Link href="/#plano" className="text-ember text-sm hover:underline">
          Voltar ao plano
        </Link>
      </div>
      <p className="text-base font-semibold tracking-wide uppercase">
        OS #{wo.number} · {OWNER_LABEL[wo.owner]} · {SHIFT_LABEL[wo.shift]}
      </p>
      <p className="mt-1 text-lg">Prazo: até {shortDate(wo.dueAt)}</p>
      <h1 className="mt-4 text-3xl leading-tight font-bold">{wo.title}</h1>
      {wo.detail && <p className="mt-3 text-xl leading-snug">{wo.detail}</p>}
      {wo.why && <p className="mt-3 text-lg leading-snug">Por quê: {wo.why}</p>}
      {wo.steps.length > 0 && (
        <ol className="mt-5 space-y-3 text-xl">
          {wo.steps.map((s, i) => (
            <li key={i} className="flex gap-3">
              <span className="inline-block size-6 shrink-0 rounded border-2 border-black" aria-hidden="true" />
              <span>
                {i + 1}. {s.text}
              </span>
            </li>
          ))}
        </ol>
      )}
      {wo.evidence.length > 0 && (
        <section className="mt-6">
          <h2 className="text-lg font-semibold">O que os clientes disseram</h2>
          <ul className="mt-2 space-y-2 text-base">
            {wo.evidence.slice(0, 3).map((e, i) => (
              <li key={i}>
                “{e.excerpt}” <span className="text-stone-600">({SOURCE_LABEL[e.source] ?? e.source})</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <p className="mt-8 border-t pt-3 text-lg">Ao terminar, avise o dono. · {wo.businessName}</p>
    </main>
  );
}
