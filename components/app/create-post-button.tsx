"use client";

import { useAction, useQuery } from "convex/react";
import { ImagePlus, Lightbulb, Loader2, WandSparkles } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { RoleNote } from "@/components/app/role-note";
import { useCan } from "@/hooks/use-business";
import { useRaviVoice } from "@/hooks/use-ravi-voice";
import { errorMessage } from "@/lib/errors";

type PostFormat = "reel" | "carrossel" | "foto";
const FORMAT_LABEL: Record<PostFormat, string> = { reel: "Reel", carrossel: "carrossel", foto: "post de foto" };

export const EMPTY_LIBRARY_TEXT = "Sua biblioteca está vazia. Suba fotos e vídeos reais em Posts.";

export function CreatePostButton({
  businessId,
  trendId,
  insightId,
  label: labelProp,
  size = "sm",
  pickFormat = false,
}: {
  businessId: Id<"businesses">;
  trendId?: Id<"trends">;
  insightId?: Id<"insights">;
  label?: string;
  size?: "sm" | "default";
  /** S1: pedido manual no Estúdio: o dono escolhe o formato e vê a dica dos dados (sem bloquear). */
  pickFormat?: boolean;
}) {
  const create = useAction(api.nina.createPost);
  const say = useRaviVoice();
  const label = labelProp ?? say("Criar post com a Nina");
  // A6: formatAdvice/createPost exigem conteudo_criar; sem a permissão a query lançaria e derrubaria a tela.
  const canCreate = useCan("conteudo_criar");
  const library = useQuery(api.media.count, canCreate ? { businessId } : "skip");
  const [format, setFormat] = useState<PostFormat | "">("");
  const [topic, setTopic] = useState("");
  const advice = useQuery(api.nina.formatAdvice, canCreate && pickFormat && format ? { businessId, format } : "skip");
  const router = useRouter();
  const pathname = usePathname();
  const [busy, setBusy] = useState(false);

  if (!canCreate) return <RoleNote cap="conteudo_criar" />;

  // Biblioteca sem mídia pronta: em vez de gastar uma chamada, leva o dono para subir fotos reais.
  if (library && !library.hasMedia) {
    const analyzing = library.total > 0;
    const hint = analyzing ? "Suas mídias ainda estão sendo analisadas. Já já dá para criar o post." : EMPTY_LIBRARY_TEXT;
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
          <ImagePlus /> {analyzing ? "Mídias em análise" : "Suba fotos em Posts"}
        </Link>
      </Button>
    );
  }

  const button = (
    <Button
      size={size}
      className="bg-ember hover:bg-ember/90 text-white"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          await create({
            businessId,
            trendId,
            insightId,
            ...(pickFormat && format ? { format } : {}),
            ...(pickFormat && topic.trim() ? { brief: topic.trim() } : {}),
          });
          setTopic("");
          toast.success(say("Roteiro pronto para aprovação em Posts", "Post pronto. Veja se você gostou."));
          router.push("/estudio");
        } catch (error) {
          const message = say(errorMessage(error, "A Nina não conseguiu montar o roteiro agora. Tente de novo."));
          toast.error(message, /biblioteca/i.test(message) ? { action: { label: "Abrir Posts", onClick: () => router.push("/estudio") } } : undefined);
        } finally {
          setBusy(false);
        }
      }}
    >
      {busy ? <Loader2 className="animate-spin" /> : <WandSparkles />} {busy ? say("Nina roteirizando…", "Fazendo o post…") : label}
    </Button>
  );
  if (!pickFormat) return button;
  // S1: dica inline quando os dados apontam outro formato (o dono decide; nada é bloqueado).
  const tip = format && advice?.alternativa && advice.recomendado !== format ? advice : null;
  return (
    <div className="flex flex-col gap-2 sm:items-end">
      {/* L11: no celular cada controle ocupa a linha inteira (o seletor não trunca mais o texto). */}
      <div className="flex flex-wrap items-center gap-2 max-sm:w-full max-sm:flex-col max-sm:items-stretch max-sm:[&>*]:w-full">
        {/* L07: tema opcional; vai como brief para a Nina (o mesmo do pedido pelo Assistente). */}
        <Input
          aria-label="Sobre o quê? (opcional)"
          placeholder="Sobre o quê? (opcional)"
          value={topic}
          maxLength={200}
          onChange={(e) => setTopic(e.target.value)}
          disabled={busy}
          className={size === "sm" ? "h-8 sm:w-56" : "max-sm:min-h-11 sm:w-56"}
        />
        <NativeSelect
          size={size === "sm" ? "sm" : "default"}
          aria-label="Formato do post"
          value={format}
          onChange={(e) => setFormat(e.target.value as PostFormat | "")}
          disabled={busy}
        >
          <NativeSelectOption value="">{say("Formato: a Nina escolhe")}</NativeSelectOption>
          <NativeSelectOption value="reel">Reel</NativeSelectOption>
          <NativeSelectOption value="carrossel">Carrossel</NativeSelectOption>
          <NativeSelectOption value="foto">Post de foto</NativeSelectOption>
        </NativeSelect>
        {button}
      </div>
      {tip && (
        <div role="status" className="bg-ember-soft/40 border-ember/30 flex max-w-md items-start gap-2 rounded-md border p-2.5 text-xs">
          <Lightbulb className="text-ember mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <div className="space-y-1.5">
            <p>
              Dica dos seus dados: um <strong>{FORMAT_LABEL[tip.recomendado]}</strong> costuma dar mais resultado.{" "}
              {tip.motivos.map((m) => `${m.charAt(0).toUpperCase()}${m.slice(1)}.`).join(" ")}
            </p>
            <Button size="sm" variant="outline" className="h-7" onClick={() => setFormat(tip.recomendado)}>
              Usar {FORMAT_LABEL[tip.recomendado]}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
