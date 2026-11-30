"use client";

import { useAction, useMutation, useQuery } from "convex/react";
import { Copy, ExternalLink, Loader2, Search, Users, WandSparkles, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { AppShell } from "@/components/app/app-shell";
import { Section } from "@/components/app/ui-bits";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { errorMessage } from "@/lib/errors";
import { useCan } from "@/hooks/use-business";

export function ParceriasPage() {
  return (
    <AppShell
      title="Parcerias locais"
      subtitle="Criadores de conteúdo do seu bairro que combinam com você, com um convite pronto para mandar."
    >
      {(business) => <Partners business={business} />}
    </AppShell>
  );
}

const errMsg = (error: unknown) => errorMessage(error);

function Partners({ business }: { business: Doc<"businesses"> }) {
  const creators = useQuery(api.parcerias.list, { businessId: business._id });
  const discover = useAction(api.parcerias.discover);
  const [busy, setBusy] = useState(false);
  // M7: buscar criadores roda o Theo (agentes_rodar no servidor).
  const canDiscover = useCan("agentes_rodar");
  return (
    <div className="space-y-6">
      <Section
        title="Quem combina com você"
        hint="Ordenado por afinidade: quanto o público, o bairro e o tipo de conteúdo do criador combinam com o seu negócio (100% = combina muito). Sem pesquisa web configurada, mostramos perfis fictícios de exemplo."
        action={
          canDiscover && (
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await discover({ businessId: business._id });
              } catch (error) {
                toast.error(errMsg(error));
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? <Loader2 className="animate-spin" /> : <Search />} {creators?.length ? "Buscar de novo" : "Buscar criadores"}
          </Button>
          )
        }
      >
        {creators === undefined ? (
          <div className="grid gap-4 md:grid-cols-2" aria-busy="true" aria-label="Carregando criadores">
            {Array.from({ length: 2 }, (_, i) => (
              <Skeleton key={i} className="h-40 rounded-xl" />
            ))}
          </div>
        ) : creators.length === 0 ? (
          <div className="text-muted-foreground grid place-items-center rounded-xl border-2 border-dashed py-10 text-center text-sm">
            <Users className="mb-2 size-6" />O Theo procura criadores de conteúdo da sua cidade que falam com o seu público.
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {creators.map((c) => (
              <CreatorCard key={c._id} creator={c} />
            ))}
          </div>
        )}
      </Section>
      <p className="text-muted-foreground text-xs">
        Boas práticas: publicidade sempre sinalizada (#publi ou “parceria paga”, Guia CONAR de publicidade por influenciadores); nada de
        pedir avaliação positiva em troca; o criador conta a experiência do jeito dele.
      </p>
    </div>
  );
}

function CreatorCard({ creator }: { creator: Doc<"creators"> }) {
  const write = useAction(api.parcerias.writeBrief);
  const dismiss = useMutation(api.parcerias.dismiss);
  const restore = useMutation(api.parcerias.restore);
  const [busy, setBusy] = useState(false);
  return (
    <article className="rise-in rounded-xl border p-4">
      <header className="mb-2 flex items-start gap-3">
        <span className="bg-ember-soft grid size-10 text-orange-800 shrink-0 place-items-center rounded-full text-sm font-semibold">
          {creator.name.slice(0, 2).toUpperCase()}
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-medium">{creator.name}</p>
          <p className="text-muted-foreground text-xs">
            {creator.handle} · {creator.platform} · {creator.followers} seguidores
          </p>
        </div>
        <span
          className="text-right leading-tight"
          title="Afinidade: quanto o público, o bairro e o tipo de conteúdo do criador combinam com o seu negócio"
        >
          <span className="text-ember block text-sm font-semibold tabular-nums">{Math.round(creator.fit * 100)}%</span>
          <span className="text-muted-foreground block text-[10px]">afinidade</span>
        </span>
        <button
          aria-label={`Descartar ${creator.name}`}
          className="text-muted-foreground hover:text-foreground touch-hit grid place-items-center rounded-md p-1 max-md:size-11"
          onClick={async () => {
            try {
              await dismiss({ id: creator._id });
              toast(`${creator.name} saiu da lista`, {
                action: { label: "Desfazer", onClick: () => void restore({ id: creator._id }).catch((e) => toast.error(errMsg(e))) },
              });
            } catch (error) {
              toast.error(errMsg(error));
            }
          }}
        >
          <X className="size-4" />
        </button>
      </header>
      <p className="text-sm">{creator.why}</p>
      <p className="text-muted-foreground mt-1 text-xs">
        {creator.niche} · {creator.neighborhood}
        {creator.origin === "exemplo" && (
          <span className="ml-1 rounded-full bg-stone-100 px-1.5 py-0.5 text-[10px]">perfil fictício de exemplo</span>
        )}
        {creator.sourceUrl && (
          <a
            href={creator.sourceUrl}
            target="_blank"
            rel="noreferrer"
            className="text-ember ml-1 inline-flex items-center gap-0.5"
            aria-label="Fonte"
          >
            <ExternalLink className="size-3" /> fonte
          </a>
        )}
      </p>
      {creator.brief ? (
        <div className="bg-muted/60 mt-3 rounded-lg p-3 text-sm">
          <p className="text-muted-foreground mb-1 text-xs">Convite escrito pela Nina</p>
          <p className="whitespace-pre-line">{creator.brief}</p>
          <Button
            size="xs"
            variant="outline"
            className="touch-hit mt-2"
            onClick={async () => {
              await navigator.clipboard.writeText(creator.brief!);
              toast.success("Convite copiado. Envie pelo direct do criador");
            }}
          >
            <Copy /> Copiar convite
          </Button>
        </div>
      ) : (
        <Button
          size="sm"
          className="bg-ember hover:bg-ember/90 mt-3 text-white"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await write({ creatorId: creator._id });
            } catch (error) {
              toast.error(errMsg(error));
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? <Loader2 className="animate-spin" /> : <WandSparkles />} {busy ? "Nina escrevendo…" : "Escrever convite de collab"}
        </Button>
      )}
    </article>
  );
}
