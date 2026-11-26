"use client";

import { useMutation } from "convex/react";
import {
  Sparkles,
  CalendarCheck,
  Clapperboard,
  Ear,
  Flame,
  LayoutDashboard,
  Loader2,
  Play,
  Settings2,
  Store,
  Telescope,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { useBusiness } from "@/hooks/use-business";
import { cn } from "@/lib/utils";

const NAV = [
  { href: "/", label: "Painel", icon: LayoutDashboard },
  { href: "/escuta", label: "Escuta", icon: Ear },
  { href: "/mercado", label: "Mercado", icon: Telescope },
  { href: "/tendencias", label: "Tendências", icon: Flame },
  { href: "/visibilidade", label: "Visibilidade em IA", icon: Sparkles },
  { href: "/plano", label: "Plano da semana", icon: CalendarCheck },
  { href: "/estudio", label: "Estúdio", icon: Clapperboard },
  { href: "/configuracoes", label: "Negócio", icon: Settings2 },
];

export function AppShell({
  title,
  subtitle,
  actions,
  children,
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  children: (business: Doc<"businesses">) => ReactNode;
}) {
  const business = useBusiness();
  const pathname = usePathname();

  return (
    <div className="flex min-h-screen">
      <aside className="bg-sidebar text-sidebar-foreground sticky top-0 hidden h-screen w-60 shrink-0 flex-col px-4 py-6 md:flex">
        <Link href="/" className="mb-8 flex items-center gap-2 px-2">
          <span className="bg-mustard text-sidebar-primary-foreground grid size-8 place-items-center rounded-full text-lg font-bold">
            “
          </span>
          <span className="font-display text-xl tracking-tight">Boca a Boca</span>
        </Link>
        <nav className="flex flex-col gap-1">
          {NAV.map((item) => {
            const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors",
                  active ? "bg-sidebar-accent text-white" : "text-sidebar-foreground/75 hover:bg-sidebar-accent/60 hover:text-white",
                )}
              >
                <item.icon className="size-4" />
                {item.label}
              </Link>
            );
          })}
        </nav>
        {business && (
          <div className="border-sidebar-border mt-auto rounded-xl border p-3 text-xs">
            <div className="text-sidebar-foreground/60 mb-1 flex items-center gap-1.5">
              <Store className="size-3.5" /> Cliente
            </div>
            <div className="text-sm font-medium text-white">{business.name}</div>
            <div className="text-sidebar-foreground/60">
              {business.niche} · {business.neighborhood}, {business.city}
            </div>
            <div className="text-mustard mt-2">Demo · restaurante fictício</div>
          </div>
        )}
      </aside>

      <main className="min-w-0 flex-1">
        <nav className="bg-sidebar flex gap-1 overflow-x-auto px-3 py-2 md:hidden">
          {NAV.map((item) => (
            <Link key={item.href} href={item.href} className="text-sidebar-foreground/80 shrink-0 rounded-md px-2.5 py-1.5 text-xs">
              {item.label}
            </Link>
          ))}
        </nav>
        <header className="flex flex-wrap items-end justify-between gap-4 px-6 pt-8 pb-6 lg:px-10">
          <div>
            <h1 className="font-display text-3xl tracking-tight lg:text-4xl">{title}</h1>
            {subtitle && <p className="text-muted-foreground mt-1 max-w-2xl text-sm">{subtitle}</p>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {actions}
            {business && <RunCycleButton businessId={business._id} />}
          </div>
        </header>
        <div className="px-6 pb-16 lg:px-10">
          {business === undefined ? (
            <div className="text-muted-foreground flex items-center gap-2 text-sm">
              <Loader2 className="size-4 animate-spin" /> Carregando…
            </div>
          ) : business === null ? (
            <EmptyDemo />
          ) : (
            children(business)
          )}
        </div>
      </main>
    </div>
  );
}

function RunCycleButton({ businessId }: { businessId: Doc<"businesses">["_id"] }) {
  const start = useMutation(api.maya.startCycle);
  const [busy, setBusy] = useState(false);
  return (
    <Button
      className="bg-ember hover:bg-ember/90 text-white"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          await start({ businessId });
          toast.success("Ciclo iniciado — acompanhe os agentes no Painel.");
        } finally {
          setTimeout(() => setBusy(false), 4000);
        }
      }}
    >
      {busy ? <Loader2 className="animate-spin" /> : <Play />} Rodar agentes
    </Button>
  );
}

function EmptyDemo() {
  const reset = useMutation(api.seed.resetDemo);
  const [busy, setBusy] = useState(false);
  return (
    <div className="bg-card max-w-xl rounded-2xl border p-8">
      <h2 className="font-display mb-2 text-2xl">Nenhum negócio ainda</h2>
      <p className="text-muted-foreground mb-5 text-sm">
        Crie o cenário de demonstração: o restaurante fictício <b>Bora Comer</b> (Curitiba), com avaliações sintéticas e três concorrentes
        fictícios.
      </p>
      <Button
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          await reset({});
          setBusy(false);
        }}
      >
        {busy && <Loader2 className="animate-spin" />} Criar demo Bora Comer
      </Button>
    </div>
  );
}
