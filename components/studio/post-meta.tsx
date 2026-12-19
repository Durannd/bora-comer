import type { useQuery } from "convex/react";
import type { api } from "@/convex/_generated/api";
import { cn } from "@/lib/utils";

export type PostRow = NonNullable<ReturnType<typeof useQuery<typeof api.posts.list>>>[number];
export type IgState = { connected: boolean; autoPublish: boolean; latest?: { username?: string } | null } | undefined;

export const STATUS_LABEL: Record<string, string> = {
  aprovacao: "Aguardando aprovação",
  aprovado: "Pronto para você postar",
  agendado: "Agendado",
  publicando: "Publicando",
  publicado: "Publicado",
  rejeitado: "Rejeitado",
  rascunho: "Rascunho",
};

export const ORIGIN_LABEL: Record<string, string> = { tendencia: "Tendência", insight: "Diagnóstico", manual: "Livre" };
export const FORMAT_LABEL: Record<string, string> = { reel: "Reel", carrossel: "Carrossel", foto: "Foto" };
export const CHANNEL_LABEL: Record<string, string> = { whatsapp: "WhatsApp", ifood: "iFood", instagram: "Instagram" };

export const OBJECTIVE_BADGE: Record<string, { label: string; short: string; cls: string }> = {
  alcance: { label: "Alcançar gente nova", short: "Alcance", cls: "bg-orange-50 text-orange-900" },
  engajamento: { label: "Conversar com quem já segue", short: "Curtidas e comentários", cls: "bg-fuchsia-50 text-fuchsia-900" },
  venda: { label: "Vender hoje", short: "Venda", cls: "bg-emerald-50 text-emerald-900" },
};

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

export function ObjectiveBadge({ objective, short }: { objective: string; short?: boolean }) {
  const badge = OBJECTIVE_BADGE[objective];
  if (!badge) return null;
  return (
    <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", badge.cls)} title={badge.label}>
      <span aria-hidden="true">🎯 </span>
      {short ? badge.short : badge.label}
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
