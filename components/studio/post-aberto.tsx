"use client";

import { CalendarClock, ChevronDown, Lightbulb, Loader2, Send } from "lucide-react";
import dynamic from "next/dynamic";
import { useState, type ReactNode } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { AvisoDeErro } from "@/components/app/aviso-de-erro";
import { plainReason } from "@/convex/lib/postReason";
import { TrackedLinkButton } from "@/components/app/tracked-link";
import { Button } from "@/components/ui/button";
import type { Doc } from "@/convex/_generated/dataModel";
import { hasFeature } from "@/convex/lib/features";
import { formatWhenBr } from "@/convex/lib/schedule";
import { ApagarPost } from "./apagar-post";
import { EditPostButton } from "./edit-post-button";
import { MudarHorario } from "./escolher-horario";
import { ReelLookChips } from "./look-picker";
import { FotosDoPost } from "./melhorar-foto";
import { MusicPicker } from "./music-picker";
import { Desempenho, PostAlerts } from "./post-details";
import { PostDownloadMenu } from "./post-download-menu";
import { StatusBadge } from "./post-meta";
import { TextoNaFoto } from "./texto-na-foto";
import { TextosDoPost } from "./textos-do-post";
import type { PostActions } from "./use-post-actions";

// A prévia usa o Player do Remotion: só carrega quando um Reel abre.
const EstiloDoVideo = dynamic(() => import("./estilo-do-video").then((m) => m.EstiloDoVideo), { ssr: false });

type Props = {
  a: PostActions;
  business: Doc<"businesses">;
  busy: boolean;
  erro: ReactNode;
  /** Horário sugerido, por extenso; null enquanto carrega. */
  sugerido: string | null;
  podePostar: boolean;
  story: ReactNode;
  onPostar: (quando: "agora" | "sugerido") => void;
  onOutroDia: () => void;
  onGuardar: () => void;
  onApagado: () => void;
};

/** Um post numa tela só: ver, mudar e decidir. Tudo que se mexe guarda sozinho; a decisão fica sempre à vista. */
export function PostAberto(props: Props) {
  const { a, business, erro, story } = props;
  const { post } = a;
  const esperando = post.status === "aprovacao";
  const motivo = esperando ? plainReason(post) : null;
  /** Texto aberto na foto: postar agora sairia com o antigo. */
  const [editando, setEditando] = useState(false);
  return (
    <div className="flex min-h-full flex-col">
      <div className="grid flex-1 items-start gap-6 px-4 pt-1 pb-6 sm:px-6 md:grid-cols-2 md:gap-8">
        <div className="grid gap-4 md:sticky md:top-0">
          <TextoNaFoto a={a} onEditing={setEditando} />
          <FotosDoPost post={post} />
        </div>
        <div className="grid min-w-0 gap-5">
          {!esperando && (
            <div className="flex flex-wrap items-center gap-2 text-base">
              <StatusBadge post={post} />
              {post.status === "agendado" && <span>Sai {formatWhenBr(post.scheduledFor)}</span>}
              {post.status === "publicado" && post.publishedAt && <span>{formatWhenBr(post.publishedAt)}</span>}
            </div>
          )}
          <PostAlerts a={a} />
          {motivo && (
            <p className="flex gap-3 rounded-2xl bg-amber-50 p-4 text-base text-amber-950">
              <Lightbulb className="mt-0.5 size-5 shrink-0" aria-hidden="true" /> {motivo}
            </p>
          )}
          <TextosDoPost post={post} canEdit={a.canCreate} />
          <MusicPicker post={post} canEdit={a.canCreate} />
          {esperando && story}
          <Desempenho post={post} />
          <MaisOpcoes a={a} business={business} />
        </div>
      </div>
      <div className="bg-background/95 sticky bottom-0 z-10 grid gap-2 border-t px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur sm:px-6">
        {erro}
        <AvisoDeErro falha={a.falha} assunto="postar" guardado="O post continua guardado." />
        <Decisao {...props} busy={props.busy || editando} />
      </div>
    </div>
  );
}

const GRANDE = "h-auto min-h-13 rounded-2xl px-4 text-base whitespace-normal";
const PRINCIPAL = `${GRANDE} bg-ember hover:bg-ember/90 text-white`;

function Decisao({ a, busy, sugerido, podePostar, onPostar, onOutroDia, onGuardar, onApagado }: Props) {
  const { post } = a;
  const [mudando, setMudando] = useState(false);
  const apagar = a.canPublish && post.status !== "publicando" && <ApagarPost post={post} onApagado={onApagado} compact />;
  if (!a.canPublish) return <p className="text-muted-foreground text-base">Postar fica com quem tem esse papel na equipe.</p>;

  if (post.status === "agendado")
    return (
      <div className="flex items-center gap-2">
        <Button className={`${PRINCIPAL} flex-1`} disabled={a.busy} onClick={() => setMudando(true)}>
          <CalendarClock /> Mudar horário
        </Button>
        <PostarJa a={a} />
        {apagar}
        <MudarHorario a={a} open={mudando} onOpenChange={setMudando} />
      </div>
    );
  if (post.status !== "aprovacao" && post.status !== "aprovado") return apagar ? <div className="flex justify-end">{apagar}</div> : null;

  if (!podePostar)
    return (
      <div className="flex items-center gap-2">
        <Button className={`${PRINCIPAL} flex-1`} disabled={busy} onClick={onGuardar}>
          {busy && <Loader2 className="animate-spin" />} {post.format === "reel" ? "Guardar o vídeo e copiar o texto" : "Guardar a foto e copiar o texto"}
        </Button>
        {apagar}
      </div>
    );
  return (
    <>
      <div className="grid grid-cols-2 gap-2">
        <Button className={PRINCIPAL} disabled={busy} onClick={() => onPostar("agora")}>
          {busy ? <Loader2 className="animate-spin" /> : <Send />} Postar agora
        </Button>
        <Button variant="outline" className={`${GRANDE} border-ember/40`} disabled={busy || !sugerido} onClick={() => onPostar("sugerido")}>
          {sugerido ? `Postar ${sugerido}` : "Vendo o horário…"}
        </Button>
      </div>
      <div className="flex items-center justify-between">
        <Button variant="ghost" className="min-h-11 text-base" disabled={busy} onClick={onOutroDia}>
          <CalendarClock /> Escolher outro dia
        </Button>
        {a.canPublish && <ApagarPost post={post} onApagado={onApagado} />}
      </div>
    </>
  );
}

/** Público e sem volta: no agendado, adiantar pergunta antes. */
function PostarJa({ a }: { a: PostActions }) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="outline" className={GRANDE} disabled={a.busy}>
          {a.busy ? <Loader2 className="animate-spin" /> : <Send />} Postar agora
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Postar agora?</AlertDialogTitle>
          <AlertDialogDescription>Ele sai agora no Instagram, em vez de {formatWhenBr(a.post.scheduledFor)}.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Voltar</AlertDialogCancel>
          <AlertDialogAction onClick={() => void a.publishNow()}>Postar agora</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function MaisOpcoes({ a, business }: { a: PostActions; business: Doc<"businesses"> }) {
  const { post } = a;
  const advanced = hasFeature(business, "ajustes_avancados");
  const link = advanced && (post.status === "agendado" || post.status === "publicado") && post.cta.channel.toLowerCase() === "whatsapp";
  return (
    <details className="group rounded-2xl border">
      <summary className="flex min-h-12 cursor-pointer items-center justify-between px-4 text-base font-medium [&::-webkit-details-marker]:hidden">
        Mais opções <ChevronDown className="size-5 transition-transform group-open:rotate-180" aria-hidden="true" />
      </summary>
      <div className="grid gap-4 px-4 pb-4">
        {post.format === "reel" && <EstiloDoVideo post={post} reelProps={a.reelProps} canEdit={a.canCreate} />}
        {/* Com direção de arte, o tratamento antigo não vale mais; sem ela, segue como opção. */}
        {post.format === "reel" && !post.direcao && <ReelLookChips post={post} />}
        <div className="flex flex-wrap gap-2 [&_button]:min-h-11">
          {a.canCreate && <EditPostButton post={post} business={business} />}
          <PostDownloadMenu a={a} />
        </div>
        {link && <TrackedLinkButton businessId={post.businessId} postId={post._id} existing={post.trackedLink} />}
      </div>
    </details>
  );
}
