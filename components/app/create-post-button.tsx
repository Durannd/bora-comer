"use client";

import { useAction, useQuery } from "convex/react";
import { ImagePlus, Loader2, WandSparkles } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { errorMessage } from "@/lib/errors";

export const EMPTY_LIBRARY_TEXT = "Sua biblioteca está vazia — suba fotos e vídeos reais no Estúdio.";

export function CreatePostButton({
  businessId,
  trendId,
  insightId,
  label = "Criar post com a Nina",
  size = "sm",
}: {
  businessId: Id<"businesses">;
  trendId?: Id<"trends">;
  insightId?: Id<"insights">;
  label?: string;
  size?: "sm" | "default";
}) {
  const create = useAction(api.nina.createPost);
  const library = useQuery(api.media.count, { businessId });
  const router = useRouter();
  const pathname = usePathname();
  const [busy, setBusy] = useState(false);

  // Biblioteca sem mídia pronta: em vez de gastar uma chamada, leva o dono para subir fotos reais.
  if (library && !library.hasMedia) {
    const analyzing = library.total > 0;
    const hint = analyzing ? "Suas mídias ainda estão sendo analisadas — já já dá para criar o post." : EMPTY_LIBRARY_TEXT;
    if (pathname.startsWith("/estudio")) {
      return (
        <Button size={size} variant="outline" disabled title={hint} aria-label={`${label}: ${hint}`}>
          {analyzing ? <Loader2 className="animate-spin" /> : <ImagePlus />} {analyzing ? "Analisando mídias…" : "Suba fotos para criar"}
        </Button>
      );
    }
    return (
      <Button size={size} variant="outline" asChild title={hint}>
        <Link href="/estudio" aria-label={hint}>
          <ImagePlus /> {analyzing ? "Mídias em análise" : "Suba fotos no Estúdio"}
        </Link>
      </Button>
    );
  }

  return (
    <Button
      size={size}
      className="bg-ember hover:bg-ember/90 text-white"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          await create({ businessId, trendId, insightId });
          toast.success("Roteiro pronto para aprovação no Estúdio");
          router.push("/estudio");
        } catch (error) {
          const message = errorMessage(error, "A Nina não conseguiu montar o roteiro agora. Tente de novo.");
          toast.error(message, /biblioteca/i.test(message) ? { action: { label: "Abrir Estúdio", onClick: () => router.push("/estudio") } } : undefined);
        } finally {
          setBusy(false);
        }
      }}
    >
      {busy ? <Loader2 className="animate-spin" /> : <WandSparkles />} {busy ? "Nina roteirizando…" : label}
    </Button>
  );
}
