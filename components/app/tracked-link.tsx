"use client";

// Link de WhatsApp rastreado: URL curta + copiar + QR (SVG/PNG) + texto para o story.
// O Instagram não deixa link clicável na legenda: o link vai na bio, no sticker do story, no QR do balcão.
import { useMutation } from "convex/react";
import { Check, Copy, Download, Link2, Loader2, QrCode } from "lucide-react";
import QRCode from "qrcode";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { isFoodNiche } from "@/convex/lib/niche";
import { useBusiness } from "@/hooks/use-business";
import { errorMessage } from "@/lib/errors";
import { cn } from "@/lib/utils";

export type TrackedLinkData = { _id: Id<"trackedLinks">; code: string; label: string; message: string; clicks: number; target: string };

export function shortUrl(code: string): string {
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  return `${origin}/r/${code}`;
}

function download(name: string, href: string) {
  const a = document.createElement("a");
  a.href = href;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export function useQrSvg(url: string | null): string | null {
  const [svg, setSvg] = useState<string | null>(null);
  useEffect(() => {
    if (!url) return;
    let alive = true;
    QRCode.toString(url, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#2b1d14", light: "#ffffff" } })
      .then((s) => alive && setSvg(s))
      .catch(() => alive && setSvg(null));
    return () => {
      alive = false;
    };
  }, [url]);
  return url ? svg : null;
}

export function QrImage({ url, className, label }: { url: string; className?: string; label: string }) {
  const svg = useQrSvg(url);
  if (!svg) return <div className={cn("bg-muted animate-pulse rounded-xl", className)} aria-hidden="true" />;
  return (
    <div
      role="img"
      aria-label={label}
      className={cn("overflow-hidden rounded-xl bg-white [&>svg]:h-full [&>svg]:w-full", className)}
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}

export function TrackedLink({ link, compact }: { link: TrackedLinkData; compact?: boolean }) {
  const url = shortUrl(link.code);
  const [copied, setCopied] = useState(false);
  const [showQr, setShowQr] = useState(!compact);
  const svg = useQrSvg(showQr ? url : null);
  const business = useBusiness();
  // M5: "Peça" só para comida.
  const story = `${business && !isFoodNiche(business.niche) ? "Fale direto com a gente no WhatsApp" : "Peça direto pelo nosso WhatsApp"}: ${url}`;

  async function copy(text: string, ok: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
      toast.success(ok);
    } catch {
      toast.error("Não deu para copiar. Selecione o texto e copie manualmente.");
    }
  }

  async function downloadPng() {
    try {
      const data = await QRCode.toDataURL(url, { width: 1024, margin: 2, color: { dark: "#2b1d14", light: "#ffffff" } });
      download(`qr-${link.code}.png`, data);
    } catch {
      toast.error("Não deu para gerar o PNG agora.");
    }
  }

  function downloadSvg() {
    if (!svg) return;
    download(`qr-${link.code}.svg`, `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
  }

  return (
    <div className="min-w-0 rounded-xl border bg-emerald-50/50 p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <Link2 className="size-4 shrink-0 text-emerald-700" aria-hidden="true" />
        <span className="font-medium">Link rastreado</span>
        <code className="min-w-0 truncate rounded bg-white px-1.5 py-0.5 text-xs">/r/{link.code}</code>
        <span className="text-muted-foreground ml-auto text-xs tabular-nums">
          {link.clicks} {link.clicks === 1 ? "clique real" : "cliques reais"}
        </span>
      </div>
      {link.target === "exemplo" && (
        <p className="text-muted-foreground mt-1 text-xs">Restaurante de exemplo: o QR abre uma página de exemplo e o clique conta.</p>
      )}
      <div className="mt-2 flex flex-wrap gap-2">
        <Button size="sm" variant="outline" className="bg-white" onClick={() => copy(url, "Link copiado")}>
          {copied ? <Check /> : <Copy />} Copiar
        </Button>
        <Button size="sm" variant="outline" className="bg-white" onClick={() => copy(story, "Texto do story copiado")}>
          Texto para o story
        </Button>
        {compact && (
          <Button size="sm" variant="outline" className="bg-white" aria-expanded={showQr} onClick={() => setShowQr(!showQr)}>
            <QrCode /> {showQr ? "Esconder QR" : "QR"}
          </Button>
        )}
      </div>
      {showQr && (
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <QrImage url={url} className="size-32" label={`QR do link ${url}`} />
          <div className="flex flex-col gap-2">
            <Button size="sm" variant="outline" className="bg-white" onClick={downloadSvg} disabled={!svg}>
              <Download /> SVG
            </Button>
            <Button size="sm" variant="outline" className="bg-white" onClick={downloadPng}>
              <Download /> PNG
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Botão "Gerar link para WhatsApp" (Plano: ação; Estúdio: post). Idempotente: se o link já existe, só mostra.
 * Para plugar no card da ação: `<TrackedLinkButton businessId={...} actionId={action._id} />`.
 */
export function TrackedLinkButton({
  businessId,
  postId,
  actionId,
  existing,
}: {
  businessId: Id<"businesses">;
  postId?: Id<"posts">;
  actionId?: Id<"actions">;
  existing?: TrackedLinkData | null;
}) {
  const ensurePost = useMutation(api.links.ensureForPost);
  const forAction = useMutation(api.links.createForAction);
  const [link, setLink] = useState<TrackedLinkData | null>(existing ?? null);
  const [busy, setBusy] = useState(false);
  const shown = existing ?? link;
  if (shown) return <TrackedLink link={shown} compact />;
  return (
    <Button
      size="sm"
      variant="outline"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          const created = postId
            ? await ensurePost({ businessId, postId })
            : actionId
              ? await forAction({ businessId, actionId })
              : null;
          if (created) setLink(created);
        } catch (error) {
          toast.error(errorMessage(error));
        } finally {
          setBusy(false);
        }
      }}
    >
      {busy ? <Loader2 className="animate-spin" /> : <Link2 />} Gerar link para WhatsApp
    </Button>
  );
}
