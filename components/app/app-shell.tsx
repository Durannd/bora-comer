"use client";

import { useAuthActions } from "@convex-dev/auth/react";
import { useMutation, useQuery } from "convex/react";
import {
  Check,
  ChevronDown,
  Clapperboard,
  Loader2,
  LogOut,
  MessageCircle,
  MoreHorizontal,
  Play,
  Plus,
  Settings2,
  ShoppingBag,
  Sparkles,
  Star,
  Store,
  Sun,
  X,
  type LucideIcon,
} from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { AuthOpening, AuthRecovery } from "@/components/app/auth-boot";
import { SignInScreen } from "@/components/app/sign-in-screen";
import { CopilotLauncher } from "@/components/copilot/copilot-launcher";
import { Button } from "@/components/ui/button";
import { AvisoDoPlano, SemPlano } from "@/components/app/planos";
import { PageSkeleton } from "@/components/app/page-skeleton";
import { SectionTabs } from "@/components/app/section-tabs";
import { Sheet, SheetClose, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { useAuthBoot } from "@/hooks/use-auth-boot";
import { useLinkLogin } from "@/hooks/use-link-login";
import { selectBusiness, useCan, useMembership, useMyBusinesses, useSemPlano } from "@/hooks/use-business";
import { readAcquisition } from "@/lib/acquisition";
import { errorMessage } from "@/lib/errors";
import { hasFeature } from "@/convex/lib/features";
import { useRouteGate } from "@/hooks/use-route-gate";
import { hasLauncher as launcherOn, homeHref, mobileNav, navFor, sectionFor, showsCycle, type NavSection, type SectionKey } from "@/lib/nav";
import { cn } from "@/lib/utils";

/** Ícone de cada seção do menu (o mapa de rotas e abas mora em lib/nav, sem React). */
const SECTION_ICON: Record<SectionKey, LucideIcon> = {
  hoje: Sun,
  reputacao: Star,
  estudio: Clapperboard,
  inteligencia: Sparkles,
  vendas: ShoppingBag,
  copiloto: MessageCircle,
  ajustes: Settings2,
};

type ShellProps = {
  /** Título da página (Fraunces). */
  title: string;
  /** Uma linha de contexto: o que a pessoa encontra aqui. */
  subtitle?: string;
  /**
   * A ação principal da página (uma só). Sem ela, as telas de análise mostram "Atualizar análise"
   * (regra em lib/nav: showsCycle); passando uma, ela ocupa esse lugar.
   */
  actions?: ReactNode;
  /** Esconde o botão flutuante do copiloto (telas com barra de ações fixa embaixo, como o Personagem). */
  noLauncher?: boolean;
  children: (business: Doc<"businesses">) => ReactNode;
  /**
   * O que mostrar para quem não entrou (padrão: a tela de entrada). Só a Hoje ("/") passa a página
   * inicial pública (QA W02): renderizada no lugar, sem redirecionar, para não perder o `?code=` do link mágico.
   */
  signedOut?: ReactNode;
};

/**
 * Portão de login: nada que consulta dados do negócio monta antes da sessão existir (e tudo desmonta
 * ao sair). Sem sessão, a própria página mostra a tela de entrada — inclusive enquanto o `?code=` do
 * link mágico é trocado pela sessão, sem redirecionar no meio.
 */
export function AppShell(props: ShellProps) {
  const boot = useAuthBoot();
  const link = useLinkLogin().state;
  if (boot.isAuthenticated) return <AuthedShell {...props} />;
  if (boot.needsRecovery) return <AuthRecovery websocketConnected={boot.connection.isWebSocketConnected} />;
  if (boot.isLoading || boot.holdForSession) return <AuthOpening />;
  if (!boot.isAuthenticated) {
    // Link mágico chegando (`?code=`) ou que falhou: a tela de entrada mostra "entrando…" ou o motivo,
    // nunca a página inicial no meio.
    const arriving = typeof window !== "undefined" && new URLSearchParams(window.location.search).has("code");
    if (props.signedOut && !arriving && link.status === "idle") return <>{props.signedOut}</>;
    return <SignInScreen />;
  }
  return null;
}

function AuthedShell({ title, subtitle, actions, noLauncher, children }: ShellProps) {
  const membership = useMembership();
  const business = membership === undefined ? undefined : (membership?.business ?? null);
  const pathname = usePathname();
  // Copiloto ocupa a altura da tela: mensagens rolam por dentro e o campo de texto fica sempre à vista.
  const fill = pathname.startsWith("/copiloto");
  // Uma ação principal por página: a da própria página ou, nas telas de análise, "Atualizar análise".
  const showCycle = !fill && !actions && showsCycle(pathname) && hasFeature(business, "ajustes_avancados");
  const activeSection = sectionFor(pathname)?.section.key;
  // Flags: o menu só aparece quando o negócio chega, e tela escondida não mostra nem o título (vai para Posts).
  const sections = business ? navFor(business) : [];
  const currentSection = sections.find((s) => s.key === activeSection);
  const open = useRouteGate();
  const home = business ? homeHref(business) : "/";
  const hasLauncher = Boolean(business) && open && !noLauncher && launcherOn(pathname);
  // Sem plano ativo, nada do app monta: as consultas dele seriam recusadas.
  const semPlano = useSemPlano(membership);
  if (membership && semPlano) return <SemPlano key={membership.business._id} membership={membership} />;

  return (
    <div className={cn("flex w-full max-w-full overflow-x-clip", fill ? "h-dvh overflow-hidden" : "min-h-screen")}>
      <a
        href="#conteudo"
        className="bg-card text-foreground sr-only z-[60] rounded-md border px-4 py-2 text-sm font-medium shadow-lg focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        Pular para o conteúdo
      </a>
      <aside className="bg-sidebar text-sidebar-foreground sticky top-0 hidden h-screen w-60 shrink-0 flex-col px-4 py-5 md:flex">
        <Link href={home} className="mb-5 flex items-center gap-2 px-2">
          <span
            className="bg-mustard text-sidebar-primary-foreground grid size-8 place-items-center rounded-full text-lg font-bold"
            aria-hidden="true"
          >
            R
          </span>
          <span className="font-display text-xl tracking-tight">Ravi</span>
        </Link>
        <nav aria-label="Navegação principal" className="scrollbar-thin -mx-1 min-h-0 flex-1 overflow-y-auto px-1">
          <ul className="flex flex-col gap-0.5">
            {sections.map((section) => {
              const active = activeSection === section.key;
              const Icon = SECTION_ICON[section.key];
              return (
                <li key={section.key}>
                  <Link
                    href={section.href}
                    aria-current={active ? "page" : undefined}
                    data-section={section.key}
                    className={cn(
                      "focus-visible:ring-sidebar-ring flex min-h-10 items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors focus-visible:ring-2 focus-visible:outline-none",
                      "relative",
                      active
                        ? "bg-sidebar-accent font-medium text-white before:absolute before:inset-y-2 before:left-0 before:w-1 before:rounded-full before:bg-[color:var(--area-bright)]"
                        : "text-sidebar-foreground/75 hover:bg-sidebar-accent/60 hover:text-white",
                    )}
                  >
                    <Icon className="size-4 text-[color:var(--area-bright)]" aria-hidden="true" />
                    {section.label}
                    {section.key === "reputacao" && business && <AlertCount businessId={business._id} />}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
        {business && membership && (
          <div className="border-sidebar-border mt-3 shrink-0 rounded-xl border p-3 text-xs">
            <div className="text-sidebar-foreground/60 mb-1 flex items-center gap-1.5">
              <Store className="size-3.5" aria-hidden="true" /> {business.isDemo ? "Negócio de exemplo" : "Seu negócio"}
            </div>
            <BusinessSwitcher current={business} />
            <div className="text-sidebar-foreground/60">
              {business.niche}
              {business.neighborhood ? ` · ${business.neighborhood}` : ""}, {business.city}
            </div>
            {business.isDemo && (
              <div className="mt-2">
                <DemoSeal long />
              </div>
            )}
            <AccountActions isDemo={Boolean(business.isDemo)} />
          </div>
        )}
      </aside>

      {/* No celular a coluna reserva a altura da barra inferior quando a página ocupa a tela toda. */}
      <div className={cn("flex min-w-0 flex-1 flex-col", fill && "min-h-0 pb-14 md:pb-0")}>
        <div className="bg-sidebar text-sidebar-foreground flex shrink-0 items-center gap-2 px-4 py-2.5 md:hidden">
          <Link href={home} className="-my-1 flex min-h-11 min-w-0 items-center gap-2 py-1">
            <span
              className="bg-mustard text-sidebar-primary-foreground grid size-7 shrink-0 place-items-center rounded-full text-base font-bold"
              aria-hidden="true"
            >
              R
            </span>
            <span className="font-display shrink-0 text-lg tracking-tight">Ravi</span>
          </Link>
          {business && <MobileBusiness current={business} />}
          <SignOutButton compact label={business?.isDemo ? "Sair da demo" : "Sair"} />
        </div>

        <main
          id="conteudo"
          tabIndex={-1}
          data-section={currentSection?.key}
          className={cn("min-w-0 flex-1 outline-none", fill && "flex min-h-0 flex-col")}
        >
          {membership && <AvisoDoPlano membership={membership} />}
          {open && (
          <header
            className={cn(
              "flex flex-wrap items-start justify-between gap-x-4 gap-y-3 px-4 sm:px-6 lg:px-10",
              fill ? "shrink-0 pt-4 pb-3 md:pt-6 md:pb-4" : "pt-6 pb-4 md:pt-8 md:pb-5",
            )}
          >
            <div className="min-w-0 flex-1 basis-64">
              {currentSection && currentSection.label !== title && (
                <p className="mb-1 flex items-center gap-1.5 text-xs font-semibold tracking-wide text-[color:var(--area)] uppercase">
                  <span className="size-1.5 rounded-full bg-[color:var(--area)]" aria-hidden="true" />
                  {currentSection.label}
                </p>
              )}
              <h1 className={cn("font-display tracking-tight", fill ? "text-2xl md:text-3xl lg:text-4xl" : "text-3xl lg:text-4xl")}>
                {title}
              </h1>
              {subtitle && <p className={cn("text-muted-foreground mt-1 max-w-2xl text-sm", fill && "hidden sm:block")}>{subtitle}</p>}
            </div>
            {(actions || (business && showCycle)) && (
              <div className="ml-auto flex max-w-full flex-wrap items-center justify-end gap-2">
                {actions ?? (business && <RunCycleButton businessId={business._id} />)}
              </div>
            )}
          </header>
          )}
          <SectionTabs className={cn("px-4 sm:px-6 lg:px-10", fill ? "shrink-0 pb-3" : "pb-5 md:pb-6")} />
          {/* Fundo: barra inferior (~56 px) no celular + espaço para o botão flutuante não cobrir nada (~96 px). */}
          <div
            className={cn(
              "min-w-0 px-4 sm:px-6 lg:px-10",
              fill ? "flex min-h-0 flex-1 flex-col pb-2 md:pb-6" : hasLauncher ? "pb-40 md:pb-24" : "pb-24 md:pb-16",
            )}
          >
            {business === null ? <NoBusiness /> : !business || !open ? <PageSkeleton /> : children(business)}
          </div>
        </main>
      </div>
      <MobileNav sections={sections} activeSection={activeSection} businessId={business?._id} />
      {hasLauncher && <CopilotLauncher />}
    </div>
  );
}

/** Alertas de avaliação negativa abertos (badge no item Reputação). */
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

/** Ativo por seção: /estudio?aba=parcerias acende Posts, /ordens/<id> acende Hoje; o que não coube acende "Mais". */
function MobileNav({
  sections,
  activeSection,
  businessId,
}: {
  sections: NavSection[];
  activeSection?: SectionKey;
  businessId?: Id<"businesses">;
}) {
  const [moreOpen, setMoreOpen] = useState(false);
  const { main, more } = mobileNav(sections);
  const moreActive = more.some((s) => s.key === activeSection);
  const itemClass = (active: boolean) =>
    cn(
      // Sem "Mais" a largura segue o texto: "Falar com o Ravi" cabe inteiro ao lado dos outros.
      more.length ? "flex-1" : "flex-auto",
      "focus-visible:ring-sidebar-ring flex min-w-0 flex-col items-center justify-center gap-1 rounded-lg px-1 text-[11px] leading-none focus-visible:ring-2 focus-visible:outline-none",
      active ? "text-mustard font-semibold" : "text-sidebar-foreground/80",
    );
  return (
    <nav
      aria-label="Navegação principal"
      className="bg-sidebar border-sidebar-border fixed inset-x-0 bottom-0 z-40 flex h-[calc(3.5rem+env(safe-area-inset-bottom))] border-t px-1 pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      {main.map((section) => {
        const active = activeSection === section.key;
        const Icon = SECTION_ICON[section.key];
        return (
          <Link
            key={section.key}
            href={section.href}
            aria-current={active ? "page" : undefined}
            data-section={section.key}
            className={cn(itemClass(active), "relative")}
          >
            {section.key === "reputacao" && businessId && <AlertCount businessId={businessId} compact />}
            <Icon className={cn("size-5", active && "text-[color:var(--area-bright)]")} aria-hidden="true" />
            <span className="truncate">{section.short ?? section.label}</span>
          </Link>
        );
      })}
      {more.length > 0 && (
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
          <ul className="flex flex-col gap-1">
            {more.map((section) => {
              const active = activeSection === section.key;
              const Icon = SECTION_ICON[section.key];
              return (
                <li key={section.key}>
                  <Link
                    href={section.href}
                    aria-current={active ? "page" : undefined}
                    data-section={section.key}
                    onClick={() => setMoreOpen(false)}
                    className={cn(
                      "flex min-h-12 items-center gap-3 rounded-lg px-3 py-2",
                      active ? "bg-sidebar-accent text-mustard" : "hover:bg-sidebar-accent/60 hover:text-white",
                    )}
                  >
                    <Icon className="size-5 shrink-0" aria-hidden="true" />
                    <span className="min-w-0">
                      <span className={cn("block text-sm", active && "font-semibold")}>{section.label}</span>
                      {section.tabs.length > 1 && (
                        <span className="text-sidebar-foreground/60 block text-xs">{section.tabs.map((t) => t.label).join(" · ")}</span>
                      )}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </SheetContent>
      </Sheet>
      )}
    </nav>
  );
}

/** Selo único de demonstração (junto ao nome do negócio): substitui os avisos repetidos em cada página. */
function DemoSeal({ long }: { long?: boolean }) {
  return (
    <span
      className="border-mustard/50 text-mustard shrink-0 rounded-full border px-1.5 py-px text-[10px] font-semibold tracking-wide uppercase"
      title="Restaurante fictício com dados de exemplo"
    >
      {long ? "Demo · dados de exemplo" : "Demo"}
    </span>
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
  // M7: "Atualizar dados" roda os agentes (agentes_rodar); quem não pode não vê um botão que falha.
  const canRun = useCan("agentes_rodar");
  if (!canRun) return null;
  return (
    <Button
      className="bg-ember hover:bg-ember/90 text-white"
      disabled={busy}
      aria-busy={busy}
      title="Leva menos de 1 minuto: lemos suas avaliações, os concorrentes e os assuntos em alta e preparamos respostas, o plano da semana e um post."
      onClick={async () => {
        const at = Date.now();
        setRequestedAt(at);
        try {
          await start({ businessId });
          toast.success(
            "Atualizando: leva menos de 1 minuto. Lemos suas avaliações, os concorrentes e os assuntos em alta e preparamos respostas, plano e posts.",
          );
          // Se o ciclo não registrar nada em 15 s, libera o botão mesmo assim.
          setTimeout(() => setRequestedAt((current) => (current === at ? null : current)), 15000);
        } catch (error) {
          setRequestedAt(null);
          toast.error(errorMessage(error, "Não deu para atualizar agora. Tente de novo em alguns minutos."));
        }
      }}
    >
      {busy ? <Loader2 className="animate-spin" /> : <Play />} {busy ? "Atualizando…" : "Atualizar dados"}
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
    if (me.isDemo) {
      // A aquisição capturada na tela de entrada vai junto: o business_created do funil nasce com utm/referrer.
      joinDemo({ acquisition: readAcquisition() }).catch((e) => setError(errorMessage(e, "Não deu para abrir a demo agora. Recarregue a página.")));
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
  if (me && !me.isDemo) {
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

/** Celular: o nome do negócio no topo. Com mais de um, vira o botão de trocar. */
function MobileBusiness({ current }: { current: Doc<"businesses"> }) {
  const list = useMyBusinesses();
  const name = (
    <>
      <Store className="size-3.5 shrink-0" aria-hidden="true" />
      <span className="truncate">{current.name}</span>
    </>
  );
  if (!list || list.length < 2)
    return (
      <span className="text-sidebar-foreground/75 ml-auto flex min-w-0 items-center gap-1 text-xs">
        {name}
        {current.isDemo && <DemoSeal />}
      </span>
    );
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`Trocar de negócio. Agora: ${current.name}`}
        className="bg-sidebar-accent focus-visible:ring-sidebar-ring -my-1 ml-auto flex min-h-11 min-w-0 items-center gap-1.5 rounded-full px-3 text-sm text-white outline-none focus-visible:ring-2"
      >
        {name}
        <ChevronDown className="size-4 shrink-0" aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        {list.map((m) => (
          <DropdownMenuItem key={m.business._id} className="min-h-12 text-base" onSelect={() => selectBusiness(m.business._id)}>
            <Check className={cn("size-4", m.business._id !== current._id && "invisible")} aria-hidden="true" />
            <span className="truncate">{m.business.name}</span>
            {m.business._id === current._id && <span className="sr-only"> (aberto agora)</span>}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild className="min-h-12 text-base">
          <Link href="/novo-negocio?outro=1">
            <Plus aria-hidden="true" /> Cadastrar outro negócio
          </Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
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
        <Link href="/novo-negocio?outro=1" className="text-sidebar-foreground/75 inline-flex items-center gap-1 hover:text-white">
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
        // Área de toque de 44 px no celular sem engordar a barra do topo (margem negativa).
        compact && "-my-2 -mr-2 grid size-11 shrink-0 place-items-center rounded-md md:hidden",
      )}
      onClick={async () => {
        setBusy(true);
        selectBusiness(null);
        await signOut().catch(() => undefined);
        setBusy(false);
      }}
    >
      <LogOut className={compact ? "size-4" : "size-3.5"} aria-hidden="true" />
      {!compact && label}
    </button>
  );
}
