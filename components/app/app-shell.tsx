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
  X,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { toast } from "sonner";
import { SignInScreen } from "@/components/app/sign-in-screen";
import { CopilotLauncher } from "@/components/copilot/copilot-launcher";
import { Button } from "@/components/ui/button";
import { PageSkeleton } from "@/components/app/page-skeleton";
import { Sheet, SheetClose, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { selectBusiness, useMembership, useMyBusinesses } from "@/hooks/use-business";
import { readAcquisition } from "@/lib/acquisition";
import { errorMessage } from "@/lib/errors";
import { cn } from "@/lib/utils";

type NavItem = { href: string; label: string; short?: string; icon: LucideIcon };
type NavGroup = { label: string | null; items: NavItem[] };

/** Menu na ordem da história do produto: escutar → entender → agir (+ assistente e ajustes). */
const NAV_GROUPS: NavGroup[] = [
  { label: null, items: [{ href: "/", label: "Painel", icon: LayoutDashboard }] },
  { label: "Escutar", items: [{ href: "/escuta", label: "Escuta", icon: Ear }] },
  {
    label: "Entender",
    items: [
      { href: "/mercado", label: "Mercado", icon: Telescope },
      { href: "/tendencias", label: "Tendências", icon: Flame },
      { href: "/visibilidade", label: "Visibilidade em IA", icon: Sparkles },
    ],
  },
  {
    label: "Agir",
    items: [
      { href: "/plano", label: "Plano da semana", short: "Plano", icon: CalendarCheck },
      { href: "/ordens", label: "Ordens", icon: ClipboardList },
      { href: "/vendas", label: "Vendas", icon: Store },
      { href: "/estudio", label: "Estúdio", icon: Clapperboard },
      { href: "/parcerias", label: "Parcerias", icon: Handshake },
    ],
  },
  { label: "Assistente", items: [{ href: "/copiloto", label: "Copiloto", icon: MessageCircle }] },
  { label: "Ajustes", items: [{ href: "/configuracoes", label: "Negócio", icon: Settings2 }] },
];
const NAV = NAV_GROUPS.flatMap((g) => g.items);

/** Barra inferior do celular: 4 telas do dia a dia (na ordem dos grupos) + "Mais" com o resto, agrupado. */
const MOBILE_MAIN = ["/", "/escuta", "/plano", "/estudio"];
const MOBILE_MORE_GROUPS = NAV_GROUPS.map((g) => ({ ...g, items: g.items.filter((i) => !MOBILE_MAIN.includes(i.href)) })).filter(
  (g) => g.items.length > 0,
);
const MOBILE_MORE = MOBILE_MORE_GROUPS.flatMap((g) => g.items);

/** Rotas sem o botão flutuante do copiloto (o próprio copiloto e o plano, que tem "Perguntar ao copiloto"). */
export const NO_LAUNCHER = ["/copiloto", "/plano"];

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
      <div className="text-muted-foreground flex min-h-screen items-center justify-center gap-2 text-sm" role="status">
        <Loader2 className="size-4 animate-spin" aria-hidden="true" /> Abrindo o Ravi…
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
  // Copiloto ocupa a altura da tela: mensagens rolam por dentro e o campo de texto fica sempre à vista.
  const fill = pathname.startsWith("/copiloto");
  // Visibilidade tem o próprio CTA principal ("Medir agora"): sem botão de ciclo concorrendo no topo.
  const showCycle = !fill && !pathname.startsWith("/visibilidade");
  const hasLauncher = Boolean(business) && !NO_LAUNCHER.some((p) => pathname.startsWith(p));

  return (
    <div className={cn("flex w-full max-w-full overflow-x-clip", fill ? "h-dvh overflow-hidden" : "min-h-screen")}>
      <a
        href="#conteudo"
        className="bg-card text-foreground sr-only z-[60] rounded-md border px-4 py-2 text-sm font-medium shadow-lg focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        Pular para o conteúdo
      </a>
      <aside className="bg-sidebar text-sidebar-foreground sticky top-0 hidden h-screen w-60 shrink-0 flex-col px-4 py-5 md:flex">
        <Link href="/" className="mb-5 flex items-center gap-2 px-2">
          <span
            className="bg-mustard text-sidebar-primary-foreground grid size-8 place-items-center rounded-full text-lg font-bold"
            aria-hidden="true"
          >
            R
          </span>
          <span className="font-display text-xl tracking-tight">Ravi</span>
        </Link>
        <nav aria-label="Navegação principal" className="scrollbar-thin -mx-1 min-h-0 flex-1 overflow-y-auto px-1">
          {NAV_GROUPS.map((group) => (
            <div
              key={group.label ?? "inicio"}
              className="mb-3"
              role="group"
              aria-labelledby={group.label ? `nav-${group.label}` : undefined}
            >
              {group.label && (
                <p
                  id={`nav-${group.label}`}
                  className="text-sidebar-foreground/50 mb-1 px-3 text-[11px] font-semibold tracking-wider uppercase"
                >
                  {group.label}
                </p>
              )}
              <ul className="flex flex-col gap-0.5">
                {group.items.map((item) => {
                  const active = isActive(pathname, item.href);
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        aria-current={active ? "page" : undefined}
                        className={cn(
                          "flex items-center gap-3 rounded-lg px-3 py-1.5 text-sm transition-colors",
                          active
                            ? "bg-sidebar-accent text-white"
                            : "text-sidebar-foreground/75 hover:bg-sidebar-accent/60 hover:text-white",
                        )}
                      >
                        <item.icon className="size-4" aria-hidden="true" />
                        {item.label}
                        {item.href === "/escuta" && business && <AlertCount businessId={business._id} />}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>
        {business && membership && (
          <div className="border-sidebar-border mt-3 shrink-0 rounded-xl border p-3 text-xs">
            <div className="text-sidebar-foreground/60 mb-1 flex items-center gap-1.5">
              <Store className="size-3.5" aria-hidden="true" /> {business.isDemo ? "Demo" : "Seu negócio"}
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

      {/* No celular a coluna reserva a altura da barra inferior quando a página ocupa a tela toda. */}
      <div className={cn("flex min-w-0 flex-1 flex-col", fill && "min-h-0 pb-14 md:pb-0")}>
        <div className="bg-sidebar text-sidebar-foreground flex shrink-0 items-center gap-2 px-4 py-2.5 md:hidden">
          <Link href="/" className="flex min-w-0 items-center gap-2">
            <span
              className="bg-mustard text-sidebar-primary-foreground grid size-7 shrink-0 place-items-center rounded-full text-base font-bold"
              aria-hidden="true"
            >
              R
            </span>
            <span className="font-display shrink-0 text-lg tracking-tight">Ravi</span>
          </Link>
          {business && (
            <span className="text-sidebar-foreground/75 ml-auto flex min-w-0 items-center gap-1 text-xs">
              <Store className="size-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">{business.name}</span>
            </span>
          )}
          <SignOutButton compact label={business?.isDemo ? "Sair da demo" : "Sair"} />
        </div>

        <main id="conteudo" tabIndex={-1} className={cn("min-w-0 flex-1 outline-none", fill && "flex min-h-0 flex-col")}>
          {business?.isDemo && membership?.role === "convidado" && <DemoConversionBanner />}
          <header
            className={cn(
              "flex flex-wrap items-start justify-between gap-x-4 gap-y-3 px-4 sm:px-6 lg:px-10",
              fill ? "shrink-0 pt-4 pb-3 md:pt-6 md:pb-4" : "pt-6 pb-5 md:pt-8 md:pb-6",
            )}
          >
            <div className="min-w-0 flex-1 basis-64">
              <h1 className={cn("font-display tracking-tight", fill ? "text-2xl md:text-3xl lg:text-4xl" : "text-3xl lg:text-4xl")}>
                {title}
              </h1>
              {subtitle && <p className={cn("text-muted-foreground mt-1 max-w-2xl text-sm", fill && "hidden sm:block")}>{subtitle}</p>}
            </div>
            {(actions || (business && showCycle)) && (
              <div className="ml-auto flex max-w-full flex-wrap items-center justify-end gap-2">
                {actions}
                {/* Sempre o último à direita, igual em todas as telas. */}
                {business && showCycle && <RunCycleButton businessId={business._id} />}
              </div>
            )}
          </header>
          {/* Fundo: barra inferior (~56 px) no celular + espaço para o botão flutuante não cobrir nada (~96 px). */}
          <div
            className={cn(
              "min-w-0 px-4 sm:px-6 lg:px-10",
              fill ? "flex min-h-0 flex-1 flex-col pb-2 md:pb-6" : hasLauncher ? "pb-40 md:pb-24" : "pb-24 md:pb-16",
            )}
          >
            {business === undefined ? <PageSkeleton /> : business === null ? <NoBusiness /> : children(business)}
          </div>
        </main>
      </div>
      <MobileNav pathname={pathname} businessId={business?._id} />
      {hasLauncher && <CopilotLauncher />}
    </div>
  );
}

const DEMO_CTA_KEY = "boca.demoCtaDismissed";
const demoCtaListeners = new Set<() => void>();

function subscribeDemoCta(listener: () => void) {
  demoCtaListeners.add(listener);
  return () => {
    demoCtaListeners.delete(listener);
  };
}

function readDemoCtaDismissed(): boolean {
  try {
    return window.sessionStorage.getItem(DEMO_CTA_KEY) === "1";
  } catch {
    return false;
  }
}

function dismissDemoCta() {
  try {
    window.sessionStorage.setItem(DEMO_CTA_KEY, "1");
  } catch {
    // Sem storage (aba privada): a dispensa vale só até recarregar.
  }
  for (const l of demoCtaListeners) l();
}

/**
 * Conversão demo → conta: faixa discreta e em fluxo (não cobre conteúdo nem fica por cima da demo).
 * Leva a /novo-negocio, que já explica ao convidado o passo de sair da demo e entrar com e-mail.
 * Dispensável; a dispensa vale só para a aba (sessionStorage) — na próxima visita a faixa volta.
 */
function DemoConversionBanner() {
  // Dispensa em sessionStorage via useSyncExternalStore (mesmo padrão do selectBusiness): no SSR e na
  // primeira pintura a resposta é "dispensado", então a faixa só aparece depois da hidratação — sem flash
  // errado e sem setState em effect.
  const dismissed = useSyncExternalStore(subscribeDemoCta, readDemoCtaDismissed, () => true);
  if (dismissed) return null;
  return (
    <div className="px-4 pt-4 sm:px-6 lg:px-10">
      <div className="border-ember/30 bg-ember-soft/50 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border px-4 py-2.5">
        <p className="min-w-0 flex-1 basis-56 text-sm">
          <b>Gostou?</b> Dá para usar com o seu negócio: avaliações reais, plano da semana e posts com a sua mídia.
        </p>
        <Button size="sm" asChild className="bg-ember hover:bg-ember/90 min-h-9 text-white">
          <Link href="/novo-negocio">Usar com meu negócio</Link>
        </Button>
        <button
          type="button"
          aria-label="Dispensar aviso"
          className="text-muted-foreground hover:text-foreground grid size-9 place-items-center rounded-md"
          onClick={dismissDemoCta}
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

/** Alertas de avaliação negativa abertos (badge no item Escuta). */
function AlertCount({ businessId, compact }: { businessId: Id<"businesses">; compact?: boolean }) {
  const alerts = useQuery(api.alerts.open, { businessId });
  const n = alerts?.length ?? 0;
  if (!n) return null;
  const text = `${n} ${n === 1 ? "alerta urgente" : "alertas urgentes"}`;
  return (
    <span
      className={cn(
        "rounded-full bg-red-600 font-semibold text-white tabular-nums",
        compact ? "absolute top-0.5 right-1/4 min-w-4 px-1 text-center text-[10px] leading-4" : "ml-auto px-1.5 text-[11px]",
      )}
      title={text}
    >
      <span aria-hidden="true">{n}</span>
      <span className="sr-only">, {text}</span>
    </span>
  );
}

function MobileNav({ pathname, businessId }: { pathname: string; businessId?: Id<"businesses"> }) {
  const [moreOpen, setMoreOpen] = useState(false);
  const moreActive = MOBILE_MORE.some((item) => isActive(pathname, item.href));
  const itemClass = (active: boolean) =>
    cn(
      "flex min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-lg px-1 text-[11px] leading-none",
      active ? "text-mustard font-semibold" : "text-sidebar-foreground/80",
    );
  return (
    <nav
      aria-label="Navegação principal"
      className="bg-sidebar border-sidebar-border fixed inset-x-0 bottom-0 z-40 flex h-[calc(3.5rem+env(safe-area-inset-bottom))] border-t px-1 pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      {NAV.filter((item) => MOBILE_MAIN.includes(item.href)).map((item) => {
        const active = isActive(pathname, item.href);
        return (
          <Link key={item.href} href={item.href} aria-current={active ? "page" : undefined} className={cn(itemClass(active), "relative")}>
            {item.href === "/escuta" && businessId && <AlertCount businessId={businessId} compact />}
            <item.icon className="size-5" aria-hidden="true" />
            <span className="truncate">{item.short ?? item.label}</span>
          </Link>
        );
      })}
      <Sheet open={moreOpen} onOpenChange={setMoreOpen}>
        <SheetTrigger className={itemClass(moreActive)} aria-label="Mais telas">
          <MoreHorizontal className="size-5" aria-hidden="true" />
          <span className="truncate">Mais</span>
        </SheetTrigger>
        <SheetContent
          side="bottom"
          showCloseButton={false}
          aria-describedby={undefined}
          className="bg-sidebar text-sidebar-foreground border-sidebar-border max-h-[85dvh] gap-0 overflow-y-auto rounded-t-2xl px-3 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]"
        >
          <div className="mb-2 flex items-center justify-between px-2">
            <SheetTitle className="font-display text-lg text-white">Mais telas</SheetTitle>
            <SheetClose className="text-sidebar-foreground/80 grid size-11 place-items-center rounded-lg hover:text-white">
              <X className="size-5" aria-hidden="true" />
              <span className="sr-only">Fechar</span>
            </SheetClose>
          </div>
          {MOBILE_MORE_GROUPS.map((group) => (
            <div key={group.label ?? "inicio"} className="mb-3" role="group" aria-labelledby={`mais-${group.label}`}>
              <p
                id={`mais-${group.label}`}
                className="text-sidebar-foreground/50 px-2 pb-1 text-[11px] font-semibold tracking-wider uppercase"
              >
                {group.label}
              </p>
              <ul className="grid grid-cols-2 gap-1">
                {group.items.map((item) => {
                  const active = isActive(pathname, item.href);
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        aria-current={active ? "page" : undefined}
                        onClick={() => setMoreOpen(false)}
                        className={cn(
                          "flex min-h-11 items-center gap-2.5 rounded-lg px-3 py-2 text-sm",
                          active ? "bg-sidebar-accent text-mustard font-semibold" : "hover:bg-sidebar-accent/60 hover:text-white",
                        )}
                      >
                        <item.icon className="size-4 shrink-0" aria-hidden="true" /> {item.label}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </SheetContent>
      </Sheet>
    </nav>
  );
}

function RunCycleButton({ businessId }: { businessId: Doc<"businesses">["_id"] }) {
  const start = useMutation(api.maya.startCycle);
  const latestMaya = useQuery(api.runs.latest, { businessId, agent: "maya" });
  const [requestedAt, setRequestedAt] = useState<number | null>(null);
  const mayaRunning = latestMaya?.status === "rodando";
  // Entre o clique e o primeiro registro da Maya existe um intervalo: segura o botão até o ciclo aparecer.
  const waitingStart = requestedAt !== null && !(latestMaya && latestMaya.startedAt >= requestedAt - 5000);
  const busy = waitingStart || mayaRunning;
  return (
    <Button
      className="bg-ember hover:bg-ember/90 text-white"
      disabled={busy}
      aria-busy={busy}
      title="Leva menos de 1 minuto: lê suas avaliações, concorrentes e tendências e prepara respostas, o plano da semana e um post."
      onClick={async () => {
        const at = Date.now();
        setRequestedAt(at);
        try {
          await start({ businessId });
          toast.success(
            "Atualizando: leva menos de 1 minuto. Lemos suas avaliações, concorrentes e tendências e preparamos respostas, plano e posts.",
          );
          // Se o ciclo não registrar nada em 15 s, libera o botão mesmo assim.
          setTimeout(() => setRequestedAt((current) => (current === at ? null : current)), 15000);
        } catch (error) {
          setRequestedAt(null);
          toast.error(errorMessage(error, "Não deu para atualizar agora. Tente de novo em alguns minutos."));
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
    if (me.isAnonymous) {
      started.current = true;
      // A aquisição capturada na tela de entrada vai junto: o demo_enter do funil nasce com utm/referrer.
      joinDemo({ acquisition: readAcquisition() }).catch((e) => setError(errorMessage(e, "Não deu para abrir a demo agora. Recarregue a página.")));
      return;
    }
    // Logo após criar o negócio a membership pode demorar alguns ciclos para chegar na assinatura:
    // sem esta folga, o usuário voltava para /novo-negocio com o cadastro já criado.
    const timer = setTimeout(() => {
      if (started.current) return;
      started.current = true;
      router.replace("/novo-negocio");
    }, 1200);
    return () => clearTimeout(timer);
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
