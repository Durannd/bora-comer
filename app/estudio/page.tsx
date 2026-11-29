"use client";

import { useQuery } from "convex/react";
import { CalendarDays, Clapperboard, ImagePlus, Inbox, Lightbulb, Smile } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, use, useState } from "react";
import { AppShell } from "@/components/app/app-shell";
import { CreatePostButton } from "@/components/app/create-post-button";
import { LearningsCard } from "@/components/app/learnings-card";
import { ParceriasPage } from "@/components/sections/parcerias";
import { PersonagemPage } from "@/components/sections/personagem";
import { useProfileText } from "@/components/studio/guard-chips";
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

/** Estúdio = Conteúdo (fila, calendário, biblioteca) + as abas Parcerias e Personagem (`?aba=`). */
export default function EstudioPage({ searchParams }: { searchParams: Promise<{ aba?: string | string[] }> }) {
  const { aba } = use(searchParams);
  if (aba === "parcerias") return <ParceriasPage />;
  if (aba === "personagem") return <PersonagemPage />;
  return (
    <AppShell
      title="Estúdio"
      subtitle="Nada gerado por IA. Você sobe fotos e vídeos reais da casa; a Nina assiste, cataloga, escolhe os melhores trechos, roteiriza, legenda e agenda. Nada sai sem a sua aprovação."
    >
      {(business) => (
        // useSearchParams (?aba=, ?post=) pede Suspense para a página poder ser pré-renderizada.
        <Suspense fallback={null}>
          <Studio business={business} />
        </Suspense>
      )}
    </AppShell>
  );
}

// Criador do personagem (three.js): só baixa quando a aba abre.
const CharacterCreator = dynamic(() => import("@/components/character/creator"), {
  ssr: false,
  loading: () => <Skeleton className="h-[60dvh] rounded-3xl" />,
});

const TABS = ["fila", "calendario", "biblioteca", "personagem"] as const;
type Tab = (typeof TABS)[number];
const isTab = (v: string | null): v is Tab => TABS.includes(v as Tab);

function Studio({ business }: { business: Doc<"businesses"> }) {
  const posts = useQuery(api.posts.list, { businessId: business._id });
  const ig = useQuery(api.instagram.latest, { businessId: business._id });
  const mediaCount = useQuery(api.media.count, { businessId: business._id });
  const profileText = useProfileText(business);
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();

  // Sem ?aba=: biblioteca vazia abre na Biblioteca (sem mídia real a Nina não roteiriza nada). Decidido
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
  const openPost = (id: string | null) => navigate({ aba: tab, post: id });

  const pending = posts?.filter((p) => p.status === "aprovacao") ?? [];
  const scheduled = (posts?.filter((p) => p.status === "agendado") ?? []).sort((a, b) => a.scheduledFor - b.scheduledFor);
  const calendarPosts = posts?.filter((p) => p.status === "agendado" || p.status === "publicado") ?? [];
  // Contagem do Calendário: posts desta semana (agendados e publicados), como a grade abre.
  const [now] = useState(() => Date.now());
  const thisWeek = bucketWeek(calendarPosts, weekStart(now)).reduce((s, d) => s + d.items.length, 0);
  const shared = { business, ig, profileText, openPostId, onOpenPost: openPost };

  return (
    <Tabs value={tab} onValueChange={(v) => isTab(v) && setTab(v)} className="gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <TabsList aria-label="Seções do Estúdio" className="h-auto w-full sm:w-fit">
          <StudioTab value="fila" icon={<Inbox />} label="Fila" count={posts === undefined ? undefined : pending.length} highlight />
          <StudioTab value="calendario" icon={<CalendarDays />} label="Calendário" count={posts === undefined ? undefined : thisWeek} />
          <StudioTab value="biblioteca" icon={<ImagePlus />} label="Biblioteca" count={mediaCount?.total} />
          <StudioTab value="personagem" icon={<Smile />} label="Personagem" />
        </TabsList>
        <div className="ml-auto max-sm:w-full max-sm:[&_button]:min-h-11 max-sm:[&_button]:w-full">
          <CreatePostButton businessId={business._id} label="Novo post" size="default" />
        </div>
      </div>

      <TabsContent value="fila" className="space-y-6">
        <Queue
          posts={posts}
          pending={pending}
          scheduled={scheduled}
          libraryEmpty={mediaCount?.total === 0}
          onGoToLibrary={() => setTab("biblioteca")}
          {...shared}
        />
        <LearningsCard businessId={business._id} />
      </TabsContent>

      <TabsContent value="calendario">
        {posts === undefined ? (
          <Skeleton className="h-72 rounded-2xl" />
        ) : (
          <StudioCalendar posts={calendarPosts} onGoToQueue={() => setTab("fila")} {...shared} />
        )}
      </TabsContent>

      {/* Sempre montada: trocar de aba no meio de um envio não perde o progresso. */}
      <TabsContent value="biblioteca" forceMount className="data-[state=inactive]:hidden">
        <StudioLibrary business={business} />
      </TabsContent>

      <TabsContent value="personagem">{tab === "personagem" && <CharacterCreator business={business} />}</TabsContent>
    </Tabs>
  );
}

function StudioTab({
  value,
  icon,
  label,
  count,
  highlight,
}: {
  value: Tab;
  icon: React.ReactNode;
  label: string;
  count?: number;
  /** Contagem que pede ação (posts esperando aprovação) ganha cor. */
  highlight?: boolean;
}) {
  return (
    <TabsTrigger value={value} className="min-h-11 px-3 sm:min-h-8">
      {icon}
      {label}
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
  scheduled: PostRow[];
  libraryEmpty: boolean;
  onGoToLibrary: () => void;
  business: Doc<"businesses">;
  ig: IgState;
  profileText: string;
  openPostId: string | null;
  onOpenPost: (id: string | null) => void;
}) {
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
              <p className="font-display text-lg">Nenhum post na fila — peça um à Nina</p>
              <p className="text-muted-foreground mt-1 text-sm">
                {libraryEmpty
                  ? "Primeiro suba algumas fotos e vídeos reais da casa. A Nina monta o roteiro só com o que você enviar."
                  : "Ela escolhe as melhores fotos e vídeos da biblioteca, escreve o roteiro e deixa aqui para você aprovar."}
              </p>
            </div>
            <div className="flex flex-wrap justify-center gap-2 max-md:[&_a]:min-h-11 max-md:[&_button]:min-h-11">
              {libraryEmpty ? (
                <Button className="bg-ember hover:bg-ember/90 text-white" onClick={onGoToLibrary}>
                  <ImagePlus /> Subir fotos e vídeos
                </Button>
              ) : (
                <CreatePostButton businessId={business._id} label="Pedir um post à Nina" size="default" />
              )}
              <Button variant="outline" asChild>
                <Link href="/inteligencia?aba=tendencias">
                  <Lightbulb /> Ver ideias
                </Link>
              </Button>
            </div>
          </div>
        ) : (
          // Só o primeiro (destaque) monta a prévia ao vivo e toca sozinho; os outros são miniaturas estáticas.
          <div className="stagger grid items-start gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {pending.map((p, i) => item(p, i === 0 ? "featured" : "card"))}
          </div>
        )}
      </section>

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
