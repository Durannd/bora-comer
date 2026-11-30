"use client";

import { useMutation, useQuery } from "convex/react";
import { CheckCircle2, CircleDashed, ExternalLink, FileText, Globe, Link2, Loader2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { errorMessage } from "@/lib/errors";
import { plural } from "@/lib/plural";
import { cn } from "@/lib/utils";
import { RoleNote } from "@/components/app/role-note";
import { useCan } from "@/hooks/use-business";

/**
 * "Sua página para IA e Google": a plataforma publica por você uma página com nome, bairro, destaques,
 * FAQ e avaliações (com JSON-LD e llms.txt). Aqui o dono vê o link, se está no ar e publica a FAQ.
 */
export function PublicPageCard({ business, className }: { business: Doc<"businesses">; className?: string }) {
  const status = useQuery(api.businesses.publicPageStatus, { businessId: business._id });
  const setPage = useMutation(api.businesses.setPublicPage);
  const publishFaq = useMutation(api.businesses.publishFaq);
  const ensureBio = useMutation(api.links.ensureBio);
  const [busy, setBusy] = useState<null | "page" | "faq" | "bio">(null);
  // M7: publicar página/FAQ e o botão de WhatsApp exigem conteudo_criar no servidor.
  const canPublish = useCan("conteudo_criar");

  async function run(kind: "page" | "faq" | "bio", task: () => Promise<string>) {
    setBusy(kind);
    try {
      toast.success(await task());
    } catch (error) {
      toast.error(errorMessage(error, "Não deu agora. Tente de novo em instantes."));
    } finally {
      setBusy(null);
    }
  }

  const path = status?.slug ? `/n/${status.slug}` : null;
  return (
    <section aria-labelledby="pagina-publica-titulo" className={cn("bg-card rounded-2xl border p-5", className)}>
      <div className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-full bg-[color:var(--area)]/10 text-[color:var(--area)]">
          <Globe className="size-5" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="pagina-publica-titulo" className="font-display text-lg leading-tight">
            Sua página para IA e Google
          </h2>
          <p className="text-muted-foreground mt-0.5 text-sm">
            Uma página pública do {business.name} que o Google e as IAs conseguem ler: destaques, perguntas frequentes e avaliações. A
            plataforma mantém ela atualizada sozinha.
          </p>
        </div>
      </div>

      {status === undefined ? (
        <Skeleton className="mt-4 h-16 w-full rounded-xl" />
      ) : (
        <div className="mt-4 space-y-3">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            {status.active ? (
              <span className="text-basil inline-flex items-center gap-1 font-medium">
                <CheckCircle2 className="size-4" aria-hidden="true" /> No ar
              </span>
            ) : (
              <span className="text-muted-foreground inline-flex items-center gap-1">
                <CircleDashed className="size-4" aria-hidden="true" /> {status.slug ? "Fora do ar" : "Ainda não publicada"}
              </span>
            )}
            {path && status.active && (
              <a
                href={path}
                target="_blank"
                rel="noopener"
                className="text-ember inline-flex min-h-11 items-center gap-1 font-medium break-all hover:underline md:min-h-0"
              >
                {path} <ExternalLink className="size-3.5 shrink-0" aria-hidden="true" />
              </a>
            )}
            {path && status.active && (
              <a href={`${path}/llms.txt`} target="_blank" rel="noopener" className="text-muted-foreground text-xs hover:underline">
                llms.txt
              </a>
            )}
          </div>

          <p className="text-muted-foreground flex items-center gap-1.5 text-xs">
            <FileText className="size-3.5" aria-hidden="true" />
            {/* QA2: a página pública também monta as perguntas básicas dos dados da casa; o número aqui é só o das aprovadas. */}
            FAQ: {plural(status.faqPublished, "pergunta aprovada por você", "perguntas aprovadas por você")}
            {status.faqDraft > 0 && ` · ${plural(status.faqDraft, "esperando publicação", "esperando publicação")}`}
            {" · mais as básicas (endereço, horário, destaques), montadas dos seus dados"}
          </p>

          {!canPublish && (!status.active || status.faqDraft > 0) && <RoleNote cap="conteudo_criar" />}
          <div className="flex flex-wrap gap-2 max-md:[&_button]:min-h-11">
            {canPublish && !status.active && (
              <Button
                className="bg-ember hover:bg-ember/90 text-white"
                disabled={busy !== null}
                onClick={() =>
                  run("page", async () => {
                    await setPage({ businessId: business._id, active: true });
                    return "Página no ar. O Google e as IAs já podem ler.";
                  })
                }
              >
                {busy === "page" ? <Loader2 className="animate-spin" /> : <Globe />} Publicar página
              </Button>
            )}
            {canPublish && status.faqDraft > 0 && (
              <Button
                variant={status.active ? "default" : "outline"}
                className={status.active ? "bg-ember hover:bg-ember/90 text-white" : undefined}
                disabled={busy !== null}
                onClick={() =>
                  run("faq", async () => {
                    const { published } = await publishFaq({ businessId: business._id });
                    return `${plural(published, "pergunta publicada", "perguntas publicadas")} na sua página`;
                  })
                }
              >
                {busy === "faq" ? <Loader2 className="animate-spin" /> : <FileText />} Publicar FAQ
              </Button>
            )}
            {canPublish && status.active && !status.whatsappLink && (status.hasWhatsapp || business.isDemo) && (
              <Button
                variant="outline"
                disabled={busy !== null}
                onClick={() =>
                  run("bio", async () => {
                    await ensureBio({ businessId: business._id });
                    return "Botão de WhatsApp com link rastreado na página";
                  })
                }
              >
                {busy === "bio" ? <Loader2 className="animate-spin" /> : <Link2 />} Pôr botão de WhatsApp
              </Button>
            )}
          </div>
          {business.isDemo && (
            <p className="text-muted-foreground text-[11px]">Na demo a página fica fora do Google (noindex) e não mostra nota agregada: os dados são fictícios.</p>
          )}
        </div>
      )}
    </section>
  );
}
