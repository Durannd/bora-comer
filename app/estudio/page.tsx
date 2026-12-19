"use client";

import { useQuery } from "convex/react";
import { CalendarDays, Clapperboard, ImagePlus, Inbox, Lightbulb } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, use, useEffect, useState } from "react";
import { AppShell } from "@/components/app/app-shell";
import { CreatePostButton } from "@/components/app/create-post-button";
import { LearningsCard } from "@/components/app/learnings-card";
import { ParceriasPage } from "@/components/sections/parcerias";
import { PersonagemPage } from "@/components/sections/personagem";
import { BrandIdentity } from "@/components/studio/brand/brand-identity";
import { useProfileText } from "@/components/studio/guard-chips";
import { PostsTop } from "@/components/app/posts-top";
import { AskStoryButton, StoriesSection } from "@/components/studio/story-avulso";
import { PostItem } from "@/components/studio/post-card";
import type { IgState, PostRow } from "@/components/studio/post-meta";
import { StudioCalendar } from "@/components/studio/studio-calendar";
import { StudioLibrary } from "@/components/studio/studio-library";
import { bucketWeek, weekStart } from "@/components/studio/week-grid";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { hasFeature } from "@/convex/lib/features";
import { useRaviVoice } from "@/hooks/use-ravi-voice";

/**
 * Estúdio (`?aba=`): Posts (fila + agenda) · Fotos e vídeos · Identidade da Casa · Personagem · Parcerias.
 * As três primeiras vivem no mesmo componente: a biblioteca fica sempre montada (trocar de aba no meio de
 * um envio não perde o progresso). As abas da seção vêm de lib/nav (SectionTabs, no topo da página).
 */
export default function EstudioPage({ searchParams }: { searchParams: Promise<{ aba?: string | string[] }> }) {
  const { aba } = use(searchParams);
  const say = useRaviVoice();
  if (aba === "parcerias") return <ParceriasPage />;
  if (aba === "personagem") return <PersonagemPage />;
  const head =
    aba === "identidade"
      ? { title: "Identidade da Casa", subtitle: "Logo, cores, fontes e o jeito da casa. Todo post, carrossel e Reel segue isso." }
      : aba === "biblioteca"
        ? { title: "Fotos e vídeos", subtitle: say("O material real da casa. A Nina só monta posts com o que está aqui.") }
        : { title: "Posts", subtitle: "Feitos com as suas fotos e vídeos reais. Nada sai sem a sua aprovação." };
  return (
    <AppShell title={head.title} subtitle={head.subtitle}>
      {(business) => (
        // useSearchParams (?aba=, ?post=) pede Suspense para a página poder ser pré-renderizada.
        <Suspense fallback={null}>
          <Studio business={business} />
        </Suspense>
      )}
    </AppShell>
  );
}

const TABS = ["fila", "calendario", "biblioteca", "identidade"] as const;
type Tab = (typeof TABS)[number];
const isTab = (v: string | null): v is Tab => TABS.includes(v as Tab);
/** Dentro de Posts: a fila (esperando você) e a agenda. */
type PostsView = "fila" | "calendario";

function Studio({ business }: { business: Doc<"businesses"> }) {
  const posts = useQuery(api.posts.list, { businessId: business._id });
  const ig = useQuery(api.instagram.latest, { businessId: business._id });
  const mediaCount = useQuery(api.media.count, { businessId: business._id });
  const profileText = useProfileText(business);
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();

  // Sem ?aba=: biblioteca vazia abre em Fotos e vídeos (sem mídia real a Nina não roteiriza nada). Decidido
  // uma vez, na primeira leitura: trocar no meio do envio tiraria o dono da aba onde está subindo.
  const [defaultTab, setDefaultTab] = useState<Tab | null>(null);
  if (defaultTab === null && mediaCount !== undefined) setDefaultTab(mediaCount.total === 0 ? "biblioteca" : "fila");
  const abaParam = searchParams.get("aba");
  const tab: Tab = isTab(abaParam) ? abaParam : (defaultTab ?? "fila");
  const openPostId = searchParams.get("post");

  function navigate(next: { aba: Tab; post?: string | null }) {
    const params = new URLSearchParams(searchParams.toString());
    params.set("aba", next.aba);
    if (next.post) params.set("post", next.post);
    else params.delete("post");
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  }
  const setTab = (aba: Tab) => navigate({ aba });
  // Biblioteca vazia sem ?aba=: a URL passa a dizer "biblioteca" (título e aba da seção batem com a tela).
  useEffect(() => {
    if (!isTab(abaParam) && defaultTab === "biblioteca") {
      const params = new URLSearchParams(searchParams.toString());
      params.set("aba", "biblioteca");
      router.replace(`${pathname}?${params.toString()}`, { scroll: false });
    }
  }, [abaParam, defaultTab, searchParams, router, pathname]);
  const openPost = (id: string | null) => navigate({ aba: tab, post: id });

  const [now] = useState(() => Date.now());
  const pending = posts?.filter((p) => p.status === "aprovacao") ?? [];
  const scheduled = (posts?.filter((p) => p.status === "agendado") ?? []).sort((a, b) => a.scheduledFor - b.scheduledFor);
  // Aprovados sem Instagram conectado: ninguém publica por ele, então ficam à mão para baixar e postar.
  const ready = (posts?.filter((p) => p.status === "aprovado") ?? []).sort((a, b) => b._creationTime - a._creationTime).slice(0, 8);
  const calendarPosts =
    posts?.filter(
      (p) =>
        p.status === "agendado" || p.status === "publicando" || p.status === "publicado" || (p.status === "aprovacao" && p.scheduledFor >= now),
    ) ?? [];
  // Contagem da Agenda: posts desta semana (agendados, publicados e sugeridos esperando OK), como a grade abre.
  const thisWeek = bucketWeek(calendarPosts, weekStart(now)).reduce((s, d) => s + d.items.length, 0);
  const shared = { business, ig, profileText, openPostId, onOpenPost: openPost };
  const inPosts = tab === "fila" || tab === "calendario";

  // Sem a Hoje, Posts é a tela inicial: o urgente e o que falta conectar ficam aqui (e nas fotos, se a conta abre nelas).
  const showTop = !hasFeature(business, "hoje") && (inPosts || (tab === "biblioteca" && defaultTab === "biblioteca"));

  return (
    <div className="space-y-6">
      {showTop && <PostsTop business={business} />}
      {inPosts && (
        <Tabs value={tab} onValueChange={(v) => (v === "fila" || v === "calendario") && setTab(v as PostsView)} className="gap-5">
          <div className="flex flex-wrap items-center gap-3">
            <TabsList aria-label="Posts" className="h-auto w-full justify-start sm:w-fit">
              <StudioTab
                value="fila"
                icon={<Inbox />}
                label="Esperando você"
                short="Esperando"
                count={posts === undefined ? undefined : pending.length}
                highlight
              />
              <StudioTab value="calendario" icon={<CalendarDays />} label="Agenda" count={posts === undefined ? undefined : thisWeek} />
            </TabsList>
            <div className="ml-auto flex items-start gap-2 max-sm:w-full max-sm:flex-col max-sm:items-stretch max-sm:[&_button]:min-h-11 max-sm:[&_button]:w-full">
              <CreatePostButton businessId={business._id} label="Novo post" size="default" pickFormat />
              <AskStoryButton businessId={business._id} />
            </div>
          </div>

          <TabsContent value="fila" className="space-y-8">
            <StoriesSection businessId={business._id} esperando />
            <Queue
              posts={posts}
              pending={pending}
              ready={ready}
              scheduled={scheduled}
              libraryEmpty={mediaCount?.total === 0}
              onGoToLibrary={() => setTab("biblioteca")}
              {...shared}
            />
            <StoriesSection businessId={business._id} esperando={false} />
            <LearningsCard businessId={business._id} />
          </TabsContent>

          <TabsContent value="calendario">
            {posts === undefined ? (
              <Skeleton className="h-72 rounded-2xl" />
            ) : (
              <StudioCalendar posts={calendarPosts} onGoToQueue={() => setTab("fila")} {...shared} />
            )}
          </TabsContent>
        </Tabs>
      )}

      {/* Sempre montada: trocar de aba no meio de um envio não perde o progresso. */}
      <div hidden={tab !== "biblioteca"}>
        <StudioLibrary business={business} />
      </div>

      {tab === "identidade" && <BrandIdentity business={business} />}
    </div>
  );
}

function StudioTab({
  value,
  icon,
  label,
  short,
  count,
  highlight,
}: {
  value: PostsView;
  icon: React.ReactNode;
  label: string;
  /** L11: rótulo curto no celular (cabe em 390 px sem cortar a contagem). */
  short?: string;
  count?: number;
  /** Contagem que pede ação (posts esperando aprovação) ganha cor. */
  highlight?: boolean;
}) {
  return (
    // No celular os três gatilhos com ícone passavam de 390 px e cortavam "Fila" e "Biblioteca": sem ícone, cabem.
    <TabsTrigger value={value} className="min-h-11 px-3 max-sm:px-2 sm:min-h-8 max-sm:[&>svg]:hidden">
      {icon}
      {short ? (
        <>
          <span className="sm:hidden">{short}</span>
          <span className="max-sm:hidden">{label}</span>
        </>
      ) : (
        label
      )}
      {count !== undefined && (
        <span
          className={
            highlight && count > 0
              ? "bg-mustard rounded-full px-1.5 text-xs font-semibold text-stone-900 tabular-nums"
              : "bg-muted-foreground/15 rounded-full px-1.5 text-xs tabular-nums"
          }
        >
          <span className="sr-only">: </span>
          {count}
        </span>
      )}
    </TabsTrigger>
  );
}

function Queue({
  posts,
  pending,
  ready,
  scheduled,
  libraryEmpty,
  onGoToLibrary,
  business,
  ig,
  profileText,
  openPostId,
  onOpenPost,
}: {
  posts: PostRow[] | undefined;
  pending: PostRow[];
  ready: PostRow[];
  scheduled: PostRow[];
  libraryEmpty: boolean;
  onGoToLibrary: () => void;
  business: Doc<"businesses">;
  ig: IgState;
  profileText: string;
  openPostId: string | null;
  onOpenPost: (id: string | null) => void;
}) {
  const say = useRaviVoice();
  if (posts === undefined) {
    return (
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4" aria-busy="true" aria-label="Carregando a fila">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-72 rounded-2xl" />
        ))}
      </div>
    );
  }
  const item = (p: PostRow, variant: "card" | "featured") => (
    <PostItem
      key={p._id}
      post={p}
      business={business}
      ig={ig}
      profileText={profileText}
      variant={variant}
      open={openPostId === p._id}
      onOpenChange={(o) => onOpenPost(o ? p._id : null)}
    />
  );
  return (
    <>
      <section aria-labelledby="fila-aprovacao" className="space-y-3">
        <h2 id="fila-aprovacao" className="font-display text-lg leading-tight">
          Aguardando sua aprovação
        </h2>
        {pending.length === 0 ? (
          <div className="bg-card grid place-items-center gap-3 rounded-2xl border border-dashed px-5 py-10 text-center">
            <span className="bg-mustard/20 grid size-12 place-items-center rounded-full" aria-hidden="true">
              <Clapperboard className="size-6" />
            </span>
            <div className="max-w-md">
              <p className="font-display text-lg">{say("Nenhum post na fila. Peça um à Nina")}</p>
              <p className="text-muted-foreground mt-1 text-sm">
                {libraryEmpty
                  ? say("Primeiro suba algumas fotos e vídeos reais da casa. A Nina monta o roteiro só com o que você enviar.", "Primeiro mande algumas fotos do que você vende. O Ravi faz o post com elas.")
                  : say("Ela escolhe as melhores fotos e vídeos da biblioteca, escreve o roteiro e deixa aqui para você aprovar.", "Ele escolhe a foto, escreve o texto e deixa aqui para você aprovar.")}
              </p>
            </div>
            <div className="flex flex-wrap justify-center gap-2 max-md:[&_a]:min-h-11 max-md:[&_button]:min-h-11">
              {libraryEmpty ? (
                <Button className="bg-ember hover:bg-ember/90 text-white" onClick={onGoToLibrary}>
                  <ImagePlus /> Subir fotos e vídeos
                </Button>
              ) : (
                <CreatePostButton businessId={business._id} label={say("Pedir um post à Nina")} size="default" />
              )}
              {hasFeature(business, "oportunidades") && (
                <Button variant="outline" asChild>
                  <Link href="/inteligencia?aba=tendencias">
                    <Lightbulb /> Ver ideias
                  </Link>
                </Button>
              )}
            </div>
          </div>
        ) : (
          // Só o primeiro (destaque) monta a prévia ao vivo e toca sozinho; os outros são miniaturas estáticas.
          <div className="stagger grid items-start gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {pending.map((p, i) => item(p, i === 0 ? "featured" : "card"))}
          </div>
        )}
      </section>

      {ready.length > 0 && (
        <section aria-labelledby="fila-prontos" className="space-y-3">
          <div>
            <h2 id="fila-prontos" className="font-display text-lg leading-tight">
              Prontos para você postar
            </h2>
            <p className="text-muted-foreground text-sm">Baixe a foto, copie o texto e poste no seu Instagram.</p>
          </div>
          <div className="grid items-start gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">{ready.map((p) => item(p, "card"))}</div>
        </section>
      )}

      {scheduled.length > 0 && (
        <section aria-labelledby="fila-agendados" className="space-y-3">
          <h2 id="fila-agendados" className="font-display text-lg leading-tight">
            Agendados
          </h2>
          <div className="grid items-start gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">{scheduled.map((p) => item(p, "card"))}</div>
        </section>
      )}
    </>
  );
}
