"use client";

// Painel: indicador "Cliques reais no WhatsApp" (link rastreado, reativo: sobe ao vivo) com minigráfico.
// O link da bio, o QR grande e os links que mais trazem clique ficam a um toque, num diálogo.
// Nunca soma com o whatsappClicks simulado dos posts.
import { useMutation, useQuery } from "convex/react";
import { Link2, Loader2, MessageCircle, QrCode } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { relativeTime } from "@/lib/agents";
import { errorMessage } from "@/lib/errors";
import { Indicator } from "./indicator";
import { QrImage, shortUrl, TrackedLink } from "./tracked-link";

function Sparkline({ series }: { series: Array<{ day: string; clicks: number }> }) {
  const max = Math.max(1, ...series.map((s) => s.clicks));
  return (
    <div className="flex h-8 items-end gap-1" role="img" aria-label={`Cliques por dia nos últimos 7 dias: ${series.map((s) => s.clicks).join(", ")}`}>
      {series.map((s) => (
        <span
          key={s.day}
          title={`${s.day.slice(8, 10)}/${s.day.slice(5, 7)}: ${s.clicks}`}
          className="bg-basil/80 w-full min-w-1.5 rounded-sm"
          style={{ height: `${Math.max(8, (s.clicks / max) * 100)}%`, opacity: s.clicks ? 1 : 0.25 }}
        />
      ))}
    </div>
  );
}

export function WhatsappClicksIndicator({ business }: { business: Doc<"businesses"> }) {
  const stats = useQuery(api.links.stats, { businessId: business._id, days: 7 });
  return (
    <Indicator
      label="Cliques reais no WhatsApp · 7 dias"
      icon={<MessageCircle className="size-3.5 shrink-0" aria-hidden="true" />}
      loading={stats === undefined}
      value={<span aria-live="polite">{stats?.total ?? 0}</span>}
      hint={stats?.lastClickAt ? `Último clique ${relativeTime(stats.lastClickAt)}` : "Medido no link rastreado da bio, story e balcão"}
      extra={
        <div className="space-y-2">
          {stats && <Sparkline series={stats.series} />}
          <LinkDialog business={business} top={stats?.top ?? []} />
        </div>
      }
    />
  );
}

function LinkDialog({ business, top }: { business: Doc<"businesses">; top: Array<{ code: string; label: string; clicks: number }> }) {
  const links = useQuery(api.links.list, { businessId: business._id });
  const ensureBio = useMutation(api.links.ensureBio);
  const [busy, setBusy] = useState(false);
  const bio = links?.find((l) => l.origin === "bio");

  return (
    <Dialog>
      <DialogTrigger asChild>
        <button className="text-ember focus-visible:ring-ember/50 -mx-1 flex min-h-11 text-left items-center gap-1 rounded-md px-1 text-xs font-medium outline-none focus-visible:ring-2 md:min-h-7">
          <QrCode className="size-3.5" aria-hidden="true" /> Link da bio e QR
        </button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] max-w-[min(92vw,32rem)] overflow-y-auto">
        <DialogTitle className="font-display text-2xl">Link rastreado do WhatsApp</DialogTitle>
        <DialogDescription>
          Use na bio do Instagram, no story, no balcão e na embalagem. Robôs, prévias e cliques repetidos em 30 min não contam.
        </DialogDescription>
        {links === undefined ? (
          <Skeleton className="h-24 w-full rounded-xl" />
        ) : bio ? (
          <div className="space-y-3">
            <TrackedLink link={bio} compact />
            <QrImage url={shortUrl(bio.code)} className="mx-auto aspect-square w-full max-w-xs" label={`QR do link ${shortUrl(bio.code)}`} />
            <p className="text-center font-mono text-sm break-all">{shortUrl(bio.code)}</p>
          </div>
        ) : (
          <div className="rounded-xl border border-dashed p-4 text-sm">
            <p className="font-medium">Você ainda não tem o link da bio</p>
            <p className="text-muted-foreground mt-1 text-xs">Um link fixo com QR. Cada clique real aparece na tela Hoje.</p>
            <Button
              size="sm"
              className="mt-3 min-h-11 md:min-h-8"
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
        {top.length > 0 && (
          <div>
            <h3 className="mb-1 text-sm font-medium">Links que mais trouxeram clique</h3>
            <ol className="space-y-1 text-sm">
              {top.map((t) => (
                <li key={t.code} className="flex min-w-0 items-center gap-2">
                  <span className="min-w-0 flex-1 truncate">{t.label}</span>
                  <span className="text-muted-foreground shrink-0 text-xs tabular-nums">{t.clicks}</span>
                </li>
              ))}
            </ol>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
