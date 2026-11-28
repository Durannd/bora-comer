"use client";

import { useAuthActions } from "@convex-dev/auth/react";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import {
  Sparkles,
  Handshake,
  CalendarCheck,
  ClipboardList,
  Clapperboard,
  Ear,
  Flame,
  LayoutDashboard,
  Loader2,
  LogOut,
  MessageCircle,
  MoreHorizontal,
  Play,
  Plus,
  Settings2,
  Store,
  Telescope,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { SignInScreen } from "@/components/app/sign-in-screen";
import { CopilotLauncher } from "@/components/copilot/copilot-launcher";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { selectBusiness, useMembership, useMyBusinesses } from "@/hooks/use-business";
import { errorMessage } from "@/lib/errors";
import { cn } from "@/lib/utils";

const NAV = [
  { href: "/", label: "Painel", icon: LayoutDashboard },
  { href: "/escuta", label: "Escuta", icon: Ear },
  { href: "/mercado", label: "Mercado", icon: Telescope },
  { href: "/tendencias", label: "Tendências", icon: Flame },
  { href: "/visibilidade", label: "Visibilidade em IA", icon: Sparkles },
  { href: "/parcerias", label: "Parcerias", icon: Handshake },
  { href: "/plano", label: "Plano da semana", icon: CalendarCheck },
  { href: "/ordens", label: "Ordens", icon: ClipboardList },
  { href: "/estudio", label: "Estúdio", icon: Clapperboard },
  { href: "/copiloto", label: "Copiloto", icon: MessageCircle },
  { href: "/configuracoes", label: "Negócio", icon: Settings2 },
];

/** Barra inferior do celular: 4 telas do dia a dia + "Mais". */
const MOBILE_MAIN = ["/", "/escuta", "/plano", "/estudio"];
const MOBILE_MORE = NAV.filter((item) => !MOBILE_MAIN.includes(item.href));

function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname.startsWith(href);
}

type ShellProps = {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  children: (business: Doc<"businesses">) => ReactNode;
};

/**
 * Portão de login: nada que consulta dados do negócio monta antes da sessão existir (e tudo desmonta
 * ao sair). Sem sessão, a própria página mostra a tela de entrada — inclusive enquanto o `?code=` do
 * link mágico é trocado pela sessão, sem redirecionar no meio.
 */
export function AppShell(props: ShellProps) {
  const { isAuthenticated, isLoading } = useConvexAuth();
  if (isLoading) {
    return (
      <div className="text-muted-foreground flex min-h-screen items-center justify-center gap-2 text-sm">
        <Loader2 className="size-4 animate-spin" /> Carregando…
      </div>
    );
  }
  if (!isAuthenticated) return <SignInScreen />;
  return <AuthedShell {...props} />;
}

function AuthedShell({ title, subtitle, actions, children }: ShellProps) {
  const membership = useMembership();
  const business = membership === undefined ? undefined : (membership?.business ?? null);
  const pathname = usePathname();

  return (
    <div className="flex min-h-screen w-full max-w-full overflow-x-clip">
      <aside className="bg-sidebar text-sidebar-foreground sticky top-0 hidden h-screen w-60 shrink-0 flex-col px-4 py-6 md:flex">
        <Link href="/" className="mb-8 flex items-center gap-2 px-2">
          <span className="bg-mustard text-sidebar-primary-foreground grid size-8 place-items-center rounded-full text-lg font-bold">
            “
          </span>
          <span className="font-display text-xl tracking-tight">Boca a Boca</span>
        </Link>
        <nav className="flex flex-col gap-1">
          {NAV.map((item) => {
            const active = isActive(pathname, item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors",
                  active ? "bg-sidebar-accent text-white" : "text-sidebar-foreground/75 hover:bg-sidebar-accent/60 hover:text-white",
                )}
              >
                <item.icon className="size-4" />
                {item.label}
                {item.href === "/escuta" && business && <AlertCount businessId={business._id} />}
              </Link>
            );
          })}
        </nav>
        {business && membership && (
          <div className="border-sidebar-border mt-auto rounded-xl border p-3 text-xs">
            <div className="text-sidebar-foreground/60 mb-1 flex items-center gap-1.5">
              <Store className="size-3.5" /> {business.isDemo ? "Demo" : "Seu negócio"}
            </div>
            <BusinessSwitcher current={business} />
            <div className="text-sidebar-foreground/60">
              {business.niche}
              {business.neighborhood ? ` · ${business.neighborhood}` : ""}, {business.city}
            </div>
            {business.isDemo && <div className="text-mustard mt-2">Demo · restaurante fictício</div>}
            <AccountActions isDemo={Boolean(business.isDemo)} />
          </div>
        )}
      </aside>

      <main className="min-w-0 flex-1">
        <div className="bg-sidebar text-sidebar-foreground flex items-center gap-2 px-4 py-2.5 md:hidden">
          <Link href="/" className="flex min-w-0 items-center gap-2">
            <span className="bg-mustard text-sidebar-primary-foreground grid size-7 shrink-0 place-items-center rounded-full text-base font-bold">
              “
            </span>
            <span className="font-display shrink-0 text-lg tracking-tight">Boca a Boca</span>
          </Link>
          {business && (
            <span className="text-sidebar-foreground/75 ml-auto flex min-w-0 items-center gap-1 text-xs">
              <Store className="size-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">{business.name}</span>
            </span>
          )}
          <SignOutButton compact />
        </div>
        <header className="flex flex-wrap items-end justify-between gap-4 px-4 pt-6 pb-5 sm:px-6 md:pt-8 md:pb-6 lg:px-10">
          <div className="min-w-0">
            <h1 className="font-display text-3xl tracking-tight lg:text-4xl">{title}</h1>
            {subtitle && <p className="text-muted-foreground mt-1 max-w-2xl text-sm">{subtitle}</p>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {actions}
            {business && <RunCycleButton businessId={business._id} />}
          </div>
        </header>
        {/* No celular: espaço para a barra inferior (~56 px) + o botão flutuante do copiloto (~44 px, a 80 px do fundo). */}
        <div className={cn("min-w-0 px-4 sm:px-6 md:pb-16 lg:px-10", pathname.startsWith("/copiloto") ? "pb-24" : "pb-40")}>
          {business === undefined ? (
            <div className="text-muted-foreground flex items-center gap-2 text-sm">
              <Loader2 className="size-4 animate-spin" /> Carregando…
            </div>
          ) : business === null ? (
            <NoBusiness />
          ) : (
            children(business)
          )}
        </div>
      </main>
      <MobileNav pathname={pathname} businessId={business?._id} />
      {business && <CopilotLauncher />}
    </div>
  );
}

/** Alertas de avaliação negativa abertos (badge no item Escuta). */
function AlertCount({ businessId, compact }: { businessId: Id<"businesses">; compact?: boolean }) {
  const alerts = useQuery(api.alerts.open, { businessId });
  const n = alerts?.length ?? 0;
  if (!n) return null;
  return (
    <span
      className={cn(
        "rounded-full bg-red-600 font-semibold text-white tabular-nums",
        compact ? "absolute -top-1 right-1/4 min-w-4 px-1 text-[10px] leading-4" : "ml-auto px-1.5 text-[11px]",
      )}
      aria-label={`${n} ${n === 1 ? "alerta urgente" : "alertas urgentes"}`}
    >
      {n}
    </span>
  );
}

function MobileNav({ pathname, businessId }: { pathname: string; businessId?: Id<"businesses"> }) {
  const moreActive = MOBILE_MORE.some((item) => isActive(pathname, item.href));
  const itemClass = (active: boolean) =>
    cn(
      "flex min-w-0 flex-1 flex-col items-center gap-0.5 rounded-lg px-1 py-1.5 text-[11px] leading-none",
      active ? "text-mustard font-semibold" : "text-sidebar-foreground/80",
    );
  return (
    <nav
      aria-label="Navegação principal"
      className="bg-sidebar border-sidebar-border fixed inset-x-0 bottom-0 z-40 flex border-t px-1 pt-1 pb-[max(0.25rem,env(safe-area-inset-bottom))] md:hidden"
    >
      {NAV.filter((item) => MOBILE_MAIN.includes(item.href)).map((item) => {
        const active = isActive(pathname, item.href);
        return (
          <Link key={item.href} href={item.href} aria-current={active ? "page" : undefined} className={cn(itemClass(active), "relative")}>
            {item.href === "/escuta" && businessId && <AlertCount businessId={businessId} compact />}
            <item.icon className="size-5" aria-hidden="true" />
            <span className="truncate">{item.label}</span>
          </Link>
        );
      })}
      <DropdownMenu>
        <DropdownMenuTrigger
          className={itemClass(moreActive)}
          aria-label={`Mais telas: ${MOBILE_MORE.map((item) => item.label).join(", ")}`}
        >
          <MoreHorizontal className="size-5" aria-hidden="true" />
          <span className="truncate">Mais</span>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="top" align="end" className="min-w-48">
          {MOBILE_MORE.map((item) => {
            const active = isActive(pathname, item.href);
            return (
              <DropdownMenuItem key={item.href} asChild>
                <Link href={item.href} aria-current={active ? "page" : undefined} className={cn("py-2.5", active && "font-semibold")}>
                  <item.icon aria-hidden="true" /> {item.label}
                </Link>
              </DropdownMenuItem>
            );
          })}
        </DropdownMenuContent>
      </DropdownMenu>
    </nav>
  );
}

function RunCycleButton({ businessId }: { businessId: Doc<"businesses">["_id"] }) {
  const start = useMutation(api.maya.startCycle);
  const runs = useQuery(api.runs.recent, { businessId, limit: 20 });
  const [requestedAt, setRequestedAt] = useState<number | null>(null);
  const latestMaya = runs?.find((r) => r.agent === "maya");
  const mayaRunning = latestMaya?.status === "rodando";
  // Entre o clique e o primeiro registro da Maya existe um intervalo: segura o botão até o ciclo aparecer.
  const waitingStart = requestedAt !== null && !(latestMaya && latestMaya.startedAt >= requestedAt - 5000);
  const busy = waitingStart || mayaRunning;
  return (
    <Button
      className="bg-ember hover:bg-ember/90 text-white"
      disabled={busy}
      aria-busy={busy}
      title="Leva uns 2 minutos: lê suas avaliações, concorrentes e tendências e prepara respostas, o plano da semana e um post."
      onClick={async () => {
        const at = Date.now();
        setRequestedAt(at);
        try {
          await start({ businessId });
          toast.success(
            "Atualizando: leva uns 2 minutos. Lemos suas avaliações, concorrentes e tendências e preparamos respostas, plano e posts.",
          );
          // Se o ciclo não registrar nada em 15 s, libera o botão mesmo assim.
          setTimeout(() => setRequestedAt((current) => (current === at ? null : current)), 15000);
        } catch (error) {
          setRequestedAt(null);
          toast.error((error as { data?: string }).data ?? "Não deu para atualizar agora. Tente de novo em alguns minutos.");
        }
      }}
    >
      {busy ? <Loader2 className="animate-spin" /> : <Play />} {busy ? "Atualizando…" : "Atualizar análise"}
    </Button>
  );
}

/** Sem negócio: convidado entra na demo sozinho; conta real vai para o cadastro do negócio. */
function NoBusiness() {
  const me = useQuery(api.tenancy.me, {});
  const joinDemo = useMutation(api.tenancy.joinDemo);
  const { signOut } = useAuthActions();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (!me || started.current) return;
    started.current = true;
    if (me.isAnonymous) {
      joinDemo({}).catch((e) => setError(errorMessage(e, "Não deu para abrir a demo agora. Recarregue a página.")));
    } else {
      router.replace("/novo-negocio");
    }
  }, [me, joinDemo, router]);

  if (error) {
    return (
      <div className="bg-card max-w-xl rounded-2xl border p-8">
        <h2 className="font-display mb-2 text-2xl">Não deu para abrir</h2>
        <p className="text-muted-foreground mb-5 text-sm">{error}</p>
        <Button variant="outline" onClick={() => void signOut()}>
          Sair
        </Button>
      </div>
    );
  }
  if (me && !me.isAnonymous) {
    return (
      <div className="bg-card max-w-xl rounded-2xl border p-8">
        <h2 className="font-display mb-2 text-2xl">Cadastre o seu negócio</h2>
        <p className="text-muted-foreground mb-5 text-sm">Sua conta ainda não tem nenhum negócio.</p>
        <Button asChild>
          <Link href="/novo-negocio">Cadastrar negócio</Link>
        </Button>
      </div>
    );
  }
  return (
    <div className="text-muted-foreground flex items-center gap-2 text-sm">
      <Loader2 className="size-4 animate-spin" /> Abrindo a demo…
    </div>
  );
}

/** Troca de negócio: só aparece com mais de um. */
function BusinessSwitcher({ current }: { current: Doc<"businesses"> }) {
  const list = useMyBusinesses();
  if (!list || list.length < 2) return <div className="text-sm font-medium text-white">{current.name}</div>;
  return (
    <label className="mb-1 block">
      <span className="sr-only">Negócio ativo</span>
      <select
        className="bg-sidebar-accent w-full rounded-md border-0 px-2 py-1 text-sm font-medium text-white"
        value={current._id}
        onChange={(e) => selectBusiness(e.target.value as Id<"businesses">)}
      >
        {list.map((m) => (
          <option key={m.business._id} value={m.business._id}>
            {m.business.name}
          </option>
        ))}
      </select>
    </label>
  );
}

function AccountActions({ isDemo }: { isDemo: boolean }) {
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2">
      {!isDemo && (
        <Link href="/novo-negocio" className="text-sidebar-foreground/75 inline-flex items-center gap-1 hover:text-white">
          <Plus className="size-3.5" aria-hidden="true" /> Novo negócio
        </Link>
      )}
      <SignOutButton label={isDemo ? "Sair da demo" : "Sair"} />
    </div>
  );
}

function SignOutButton({ compact, label = "Sair" }: { compact?: boolean; label?: string }) {
  const { signOut } = useAuthActions();
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      disabled={busy}
      aria-label={label}
      className={cn(
        "text-sidebar-foreground/75 inline-flex items-center gap-1 hover:text-white disabled:opacity-60",
        compact && "shrink-0 rounded-md p-1.5 md:hidden",
      )}
      onClick={async () => {
        setBusy(true);
        selectBusiness(null);
        await signOut().catch(() => undefined);
        setBusy(false);
      }}
    >
      <LogOut className="size-3.5" aria-hidden="true" />
      {!compact && label}
    </button>
  );
}
