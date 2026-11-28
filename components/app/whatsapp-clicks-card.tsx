"use client";

// Painel: "Cliques reais no WhatsApp" (link rastreado, reativo: sobe ao vivo) + link da bio com QR grande
// para o balcão, a embalagem e o slide da demo. Nunca soma com o whatsappClicks simulado dos posts.
import { useMutation, useQuery } from "convex/react";
import { Link2, Loader2, Maximize2, MessageCircle } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { relativeTime } from "@/lib/agents";
import { errorMessage } from "@/lib/errors";
import { QrImage, shortUrl, TrackedLink } from "./tracked-link";

function Sparkline({ series }: { series: Array<{ day: string; clicks: number }> }) {
  const max = Math.max(1, ...series.map((s) => s.clicks));
  return (
    <div className="flex h-10 items-end gap-1" role="img" aria-label={`Cliques por dia: ${series.map((s) => s.clicks).join(", ")}`}>
      {series.map((s) => (
        <span
          key={s.day}
          title={`${s.day.slice(8, 10)}/${s.day.slice(5, 7)}: ${s.clicks}`}
          className="bg-basil/80 w-full min-w-1.5 rounded-sm"
          style={{ height: `${Math.max(6, (s.clicks / max) * 100)}%`, opacity: s.clicks ? 1 : 0.25 }}
        />
      ))}
    </div>
  );
}

export function WhatsappClicksCard({ business }: { business: Doc<"businesses"> }) {
  const stats = useQuery(api.links.stats, { businessId: business._id, days: 7 });
  const links = useQuery(api.links.list, { businessId: business._id });
  const ensureBio = useMutation(api.links.ensureBio);
  const [busy, setBusy] = useState(false);
  const bio = links?.find((l) => l.origin === "bio");

  return (
    <section className="bg-card rounded-2xl border p-5" aria-labelledby="cliques-reais-titulo">
      <div className="grid gap-5 md:grid-cols-[1fr_auto]">
        <div className="min-w-0">
          <p className="text-muted-foreground flex items-center gap-1.5 text-xs">
            <MessageCircle className="size-3.5" aria-hidden="true" />
            <span id="cliques-reais-titulo">Cliques reais no WhatsApp · últimos 7 dias</span>
          </p>
          {stats === undefined ? (
            <Skeleton className="mt-2 h-9 w-24" />
          ) : (
            <p className="font-display mt-1 text-4xl tracking-tight tabular-nums" aria-live="polite">
              {stats.total}
            </p>
          )}
          <p className="text-muted-foreground mt-1 text-xs">
            Medido no link rastreado (bio, story, QR do balcão). Robôs, prévias e cliques repetidos em 30 min não contam.
            {stats?.lastClickAt ? ` Último clique ${relativeTime(stats.lastClickAt)}.` : ""}
          </p>
          {stats && (
            <div className="mt-3 max-w-xs">
              <Sparkline series={stats.series} />
            </div>
          )}
          {stats && stats.top.length > 0 && (
            <ol className="mt-3 space-y-1 text-sm">
              {stats.top.map((t) => (
                <li key={t.code} className="flex min-w-0 items-center gap-2">
                  <span className="min-w-0 flex-1 truncate">{t.label}</span>
                  <span className="text-muted-foreground shrink-0 text-xs tabular-nums">{t.clicks}</span>
                </li>
              ))}
            </ol>
          )}
        </div>

        <div className="min-w-0 md:w-72">
          {links === undefined ? (
            <Skeleton className="h-24 w-full rounded-xl" />
          ) : bio ? (
            <div className="space-y-2">
              <TrackedLink link={bio} compact />
              <Dialog>
                <DialogTrigger asChild>
                  <Button size="sm" variant="outline" className="w-full">
                    <Maximize2 /> QR grande (balcão, embalagem, telão)
                  </Button>
                </DialogTrigger>
                <DialogContent className="max-w-[min(92vw,36rem)]">
                  <DialogTitle className="font-display text-2xl">Aponte a câmera do celular</DialogTitle>
                  <DialogDescription>
                    {business.isDemo
                      ? "Restaurante de exemplo: abre uma página de exemplo e o clique conta no Painel."
                      : "Abre o WhatsApp da casa com a mensagem pronta e o código do link."}
                  </DialogDescription>
                  <QrImage url={shortUrl(bio.code)} className="mx-auto aspect-square w-full max-w-md" label={`QR do link ${shortUrl(bio.code)}`} />
                  <p className="text-center font-mono text-sm break-all">{shortUrl(bio.code)}</p>
                </DialogContent>
              </Dialog>
            </div>
          ) : (
            <div className="rounded-xl border border-dashed p-4 text-sm">
              <p className="font-medium">Link da bio</p>
              <p className="text-muted-foreground mt-1 text-xs">
                Um link fixo com QR para a bio do Instagram, o balcão e a embalagem do delivery. Cada clique real aparece aqui.
              </p>
              <Button
                size="sm"
                className="mt-3"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await ensureBio({ businessId: business._id });
                    toast.success("Link da bio criado");
                  } catch (error) {
                    toast.error(errorMessage(error));
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                {busy ? <Loader2 className="animate-spin" /> : <Link2 />} Criar link da bio
              </Button>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
