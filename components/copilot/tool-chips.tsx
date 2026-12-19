"use client";

import { Ban, CheckCircle2, CircleAlert, Hourglass, Search } from "lucide-react";
import type { Doc } from "@/convex/_generated/dataModel";
import { useRaviVoice } from "@/hooks/use-ravi-voice";
import { cn } from "@/lib/utils";

type ToolCall = NonNullable<Doc<"chatMessages">["toolCalls"]>[number];

const WRITE_LABEL: Record<string, string> = {
  marcar_acao_feita: "marcar ação como feita",
  aprovar_resposta: "aprovar resposta",
  criar_rascunho_post: "criar post com a Nina",
  criar_story: "fazer o story",
  mudar_story: "mudar o story",
  aprovar_story: "aprovar o story",
  cancelar_story: "cancelar o story",
  rodar_agente: "rodar agente",
  adicionar_conhecimento: "adicionar à base",
  adicionar_ao_plano: "adicionar ao plano",
};

export function ToolChips({ calls }: { calls: ToolCall[] }) {
  const say = useRaviVoice();
  if (!calls.length) return null;
  return (
    <ul className="flex flex-wrap gap-1.5" aria-label="Dados consultados">
      {calls.map((c, i) => {
        const write = c.name in WRITE_LABEL;
        const Icon =
          c.status === "erro"
            ? CircleAlert
            : c.status === "recusada"
              ? Ban
              : c.status === "aguardando_confirmacao"
                ? Hourglass
                : write
                  ? CheckCircle2
                  : Search;
        const label = c.name === "rodar_agente" ? say(WRITE_LABEL[c.name], "atualizar") : say(WRITE_LABEL[c.name] ?? "");
        const text = write
          ? `${label}: ${say(c.resultSummary ?? c.status)}`
          : (c.resultSummary ?? c.name.replace(/_/g, " "));
        return (
          <li
            key={i}
            className={cn(
              "animate-in fade-in slide-in-from-bottom-1 flex max-w-full items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] duration-300",
              c.status === "erro" && "border-destructive/40 text-destructive",
              c.status === "confirmada" && "border-emerald-600/40 text-emerald-700 dark:text-emerald-400",
              c.status === "aguardando_confirmacao" && "border-mustard/60 text-foreground",
              (c.status === "ok" || c.status === "recusada") && "text-muted-foreground",
            )}
          >
            <Icon className="size-3 shrink-0" aria-hidden="true" />
            <span className="truncate">{text}</span>
          </li>
        );
      })}
    </ul>
  );
}
