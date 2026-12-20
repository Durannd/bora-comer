import type { useQuery } from "convex/react";
import type { api } from "@/convex/_generated/api";
import { cn } from "@/lib/utils";

export type PostRow = NonNullable<ReturnType<typeof useQuery<typeof api.posts.list>>>[number];
export type IgState = { connected: boolean; autoPublish: boolean; latest?: { username?: string } | null } | undefined;

export const STATUS_LABEL: Record<string, string> = {
  aprovacao: "Esperando você",
  aprovado: "Pronto para você postar",
  agendado: "Agendado",
  publicando: "Publicando",
  publicado: "Publicado",
  rejeitado: "Rejeitado",
  rascunho: "Rascunho",
};

export const FORMAT_LABEL: Record<string, string> = { reel: "Vídeo", carrossel: "Várias fotos", foto: "Foto" };

export const STATUS_CLASS: Record<string, string> = {
  publicado: "bg-emerald-50 text-emerald-800",
  aprovado: "bg-emerald-50 text-emerald-800",
  agendado: "bg-sky-50 text-sky-800",
  publicando: "bg-sky-50 text-sky-800",
  rejeitado: "bg-stone-100",
  aprovacao: "bg-amber-50 text-amber-900",
  rascunho: "bg-stone-100",
};

export function StatusBadge({ post, className }: { post: PostRow; className?: string }) {
  return (
    <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", STATUS_CLASS[post.status], className)}>
      {STATUS_LABEL[post.status]}
      {post.status === "publicado" && post.publishMode === "simulado" && " (simulado)"}
      {post.status === "publicado" && post.publishMode === "instagram" && " no Instagram"}
    </span>
  );
}

const DIARY_PREFIX = /^\s*📓\s*Baseado no diário de hoje\.?\s*/u;

/** Motivo da Nina sem o prefixo do diário (vira selo) e se é um alerta (começa com ⚠️). */
export function rationaleOf(post: PostRow) {
  const diary = Boolean(post.usedDiary) || DIARY_PREFIX.test(post.rationale);
  const rationale = post.rationale.replace(DIARY_PREFIX, "").trim();
  const warning = rationale.startsWith("⚠️");
  return { diary, rationale, warning, warningText: warning ? rationale.replace(/^⚠️\s*/, "") : "" };
}

/** O alerta do post só com o problema: a parte "Dado: ..." é conversa interna. */
export function avisoDo(post: PostRow): string | null {
  const { warning, warningText } = rationaleOf(post);
  return (warning && warningText.split(/\s*Dado:/)[0].trim()) || null;
}
