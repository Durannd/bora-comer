"use client";

import { useMutation, useQuery } from "convex/react";
import { useId, useState } from "react";
import { toast } from "sonner";
import { Section } from "@/components/app/ui-bits";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { errorMessage } from "@/lib/errors";

type Tipo = "post" | "reel" | "carrossel" | "resposta_positiva" | "resposta_negativa";

const ROWS: Array<{ tipo: Tipo; label: string; on: string; off: string; replies?: boolean }> = [
  {
    tipo: "reel",
    label: "Publicar vídeos curtos (Reels)",
    on: "Saem sozinhos no horário agendado e eu te aviso.",
    off: "No horário, esperam você publicar.",
  },
  {
    tipo: "carrossel",
    label: "Publicar álbuns de fotos (carrosséis)",
    on: "Saem sozinhos no horário agendado.",
    off: "No horário, esperam você publicar.",
  },
  { tipo: "post", label: "Publicar fotos", on: "Saem sozinhos no horário agendado.", off: "No horário, esperam você publicar." },
  {
    tipo: "resposta_positiva",
    label: "Responder elogios",
    on: "Aprovo sozinho o rascunho das avaliações novas.",
    off: "Cada resposta espera a sua aprovação.",
    replies: true,
  },
  {
    tipo: "resposta_negativa",
    label: "Responder reclamações",
    on: "Aprovo sozinho só quando a resposta não promete nada que não está cadastrado.",
    off: "Cada resposta espera a sua aprovação.",
    replies: true,
  },
];

/**
 * O que pode ser feito sem perguntar (a mesma chave que o dono liga falando no WhatsApp: "pode postar os reels sem
 * me perguntar") e como ele avisa (resumo diário ou tudo na hora).
 */
export function AutonomySettings({ businessId }: { businessId: Id<"businesses"> }) {
  const data = useQuery(api.copilot.prefs, { businessId });
  const setAutonomy = useMutation(api.copilot.setAutonomy);
  const setNotices = useMutation(api.copilot.setNotices);
  const [busy, setBusy] = useState<string | null>(null);
  const baseId = useId();

  async function toggle(tipo: Tipo, on: boolean) {
    setBusy(tipo);
    try {
      const res = await setAutonomy({ businessId, tipo, modo: on ? "so_com_ok" : "automatico" });
      toast.success(res.message);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  async function saveNotices(mode: "resumo_diario" | "tudo", hour: number) {
    setBusy("avisos");
    try {
      await setNotices({ businessId, mode, hour });
      toast.success(mode === "tudo" ? `Aviso tudo na hora (resumo às ${hour}h)` : `Resumo diário às ${hour}h`);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <Section
        title="O que pode ser feito sem perguntar"
        hint="Desligado: o app espera a sua aprovação. Ligado: faz e avisa você. Dá para mudar também pelo WhatsApp ou Telegram. Promessas e ofertas são sempre conferidas."
      >
        <ul className="divide-y">
          {ROWS.map((row) => {
            const on = data?.effective[row.tipo] === "automatico";
            const allowed = row.replies ? data?.canReplies : data?.canPosts;
            const id = `${baseId}-${row.tipo}`;
            return (
              <li key={row.tipo} className="flex items-start gap-3 py-2.5 first:pt-0 last:pb-0">
                <button
                  id={id}
                  type="button"
                  role="switch"
                  aria-checked={on}
                  aria-label={row.label}
                  disabled={!data || !allowed || busy !== null}
                  onClick={() => toggle(row.tipo, on)}
                  className={`touch-hit relative mt-0.5 h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-50 ${on ? "bg-basil" : "bg-stone-300"}`}
                >
                  <span
                    className={`absolute top-0.5 left-0.5 size-5 rounded-full bg-white shadow transition-transform ${on ? "translate-x-5" : ""}`}
                  />
                </button>
                <label htmlFor={id} className="min-w-0 text-sm">
                  <span className="font-medium">{row.label}</span>
                  <span className="text-muted-foreground block text-xs">
                    {on ? row.on : row.off}
                    {data && !allowed && " Seu papel não muda esta chave."}
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
        {!!data?.learned.length && <p className="text-muted-foreground mt-3 text-xs">O Ravi lembra: {data.learned.join(" · ")}</p>}
      </Section>

      <Section title="Avisos" hint="Avaliação negativa nova e post esperando aprovação avisam na hora.">
        {data ? (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <NativeSelect
              aria-label="Como avisar"
              className="h-10"
              value={data.notices.mode}
              disabled={busy !== null}
              onChange={(e) => void saveNotices(e.target.value as "resumo_diario" | "tudo", data.notices.hour)}
            >
              <NativeSelectOption value="resumo_diario">Um resumo por dia</NativeSelectOption>
              <NativeSelectOption value="tudo">Tudo na hora</NativeSelectOption>
            </NativeSelect>
            <span className="text-muted-foreground">resumo às</span>
            <NativeSelect
              aria-label="Hora do resumo"
              className="h-10"
              value={String(data.notices.hour)}
              disabled={busy !== null}
              onChange={(e) => void saveNotices(data.notices.mode, Number(e.target.value))}
            >
              {Array.from({ length: 24 }, (_, h) => (
                <NativeSelectOption key={h} value={String(h)}>
                  {h}h
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </div>
        ) : (
          <div className="bg-muted h-10 w-64 animate-pulse rounded-lg" />
        )}
      </Section>
    </>
  );
}
