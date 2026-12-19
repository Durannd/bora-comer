"use client";

import { useQuery } from "convex/react";
import Link from "next/link";
import { CalendarClock, Check, Clock, Loader2, Send } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api } from "@/convex/_generated/api";
import { brtHour, formatWhenBr, parseWhenPtBr, whenRetryText, MAX_AHEAD_MS, MIN_LEAD_MS } from "@/convex/lib/schedule";
import { nextOpenDay, openingHoursNote } from "@/convex/lib/copilot";
import { StoryChoice, useStoryChoice } from "./story-choice";
import { PostDownloadMenu } from "./post-download-menu";
import type { PostActions } from "./use-post-actions";

type Step = { kind: "escolher" } | { kind: "agendar" } | { kind: "confirmar"; quando: "agora" | "sugerido" | number; label: string };

/** "AAAA-MM-DDTHH:MM" (datetime-local) no fuso de Brasília → ms. */
const fromLocalInput = (value: string) => (value ? Date.parse(`${value}:00-03:00`) : NaN);

/**
 * P1 · "quando publicar?" no site: as mesmas 3 opções do Telegram/WhatsApp e do chat (Publicar agora /
 * Agendar / No horário sugerido). Agendar aceita linguagem natural (o mesmo parseWhenPtBr do bot, com a
 * prévia ao vivo) ou o seletor de data e hora. Tudo termina numa confirmação e no posts.approveWith.
 */
export function ApproveDialog({
  a,
  open,
  onOpenChange,
  mode = "aprovar",
}: {
  a: PostActions;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** L02 · "reagendar": post já agendado, só o passo de escolher o novo horário. */
  mode?: "aprovar" | "reagendar";
}) {
  const { post, busy } = a;
  const rescheduling = mode === "reagendar";
  const first: Step = rescheduling ? { kind: "agendar" } : { kind: "escolher" };
  const options = useQuery(api.posts.approvalOptions, open ? { postId: post._id } : "skip");
  const [step, setStep] = useState<Step>(first);
  const [text, setText] = useState("");
  const [picked, setPicked] = useState("");
  // "Agora" da prévia: atualizado a cada tecla (render puro).
  const [now, setNow] = useState(() => Date.now());

  const close = (next: boolean) => {
    onOpenChange(next);
    if (!next) {
      setStep(first);
      setText("");
      setPicked("");
    }
  };
  const suggested = options ? `${options.label}${options.reason ? ` (${options.reason})` : ""}` : "…";

  // Prévia ao vivo do texto (ou do seletor, se preenchido).
  const fromPicker = fromLocalInput(picked);
  const parsed = text.trim() ? parseWhenPtBr(text, now, { defaultHour: options ? brtHour(options.suggestedAt) : 18 }) : null;
  let chosen: { quando: "agora" | "sugerido" | number; label: string } | null = null;
  let problem: string | null = null;
  if (Number.isFinite(fromPicker)) {
    if (fromPicker < now + MIN_LEAD_MS) problem = "Esse horário já passou.";
    else if (fromPicker > now + MAX_AHEAD_MS) problem = "Dá para agendar até 60 dias pra frente.";
    else chosen = { quando: fromPicker, label: `Agendar para ${formatWhenBr(fromPicker)}${openingHoursNote(fromPicker, options?.hours)}` };
  } else if (parsed) {
    if (parsed.kind === "at") {
      // M10: "sábado" (sem hora) com a casa fechada vai para o próximo dia aberto, como no chat; com hora, só avisa.
      const at = parsed.hasTime ? parsed.at : nextOpenDay(parsed.at, options?.hours);
      const note = openingHoursNote(at, options?.hours, parsed.hasTime ? undefined : parsed.at);
      chosen = { quando: at, label: `Agendar para ${formatWhenBr(at)}${note}` };
    }
    else if (rescheduling && (parsed.kind === "agora" || parsed.kind === "sugerido"))
      problem = "Escreva o novo dia e a hora (para publicar já, use “Publicar agora” no post).";
    else if (parsed.kind === "agora") chosen = { quando: "agora", label: "Publicar agora" };
    else if (parsed.kind === "sugerido") chosen = { quando: "sugerido", label: `No horário sugerido (${suggested})` };
    else problem = whenRetryText(parsed).replace(/\*/g, "");
  }

  // O story depende da hora do post: a da escolha que está na tela ou, antes dela, a sugerida.
  const picking = step.kind === "confirmar" ? step.quando : (chosen?.quando ?? "sugerido");
  const postAt = picking === "agora" ? now : picking === "sugerido" ? (options?.suggestedAt ?? now) : picking;
  const story = useStoryChoice(rescheduling ? null : options?.story, postAt, now);

  const confirm = async (quando: "agora" | "sugerido" | number) => {
    if (rescheduling && typeof quando === "number") await a.reschedule(quando);
    else await a.approve(quando, story.on);
    close(false);
  };

  if (a.handoff && !rescheduling)
    return (
      <Dialog open={open} onOpenChange={close}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Este post está bom?</DialogTitle>
            <DialogDescription>
              Seu Instagram ainda não está conectado, então eu não consigo postar por você. Guarde a foto, copie o texto e poste no seu Instagram.
            </DialogDescription>
          </DialogHeader>
          <PostDownloadMenu a={a} />
          <p className="text-sm">
            <Link href="/configuracoes#integracoes" className="underline underline-offset-4">
              Conectar o Instagram
            </Link>{" "}
            para eu postar os próximos.
          </p>
          <DialogFooter>
            <Button variant="ghost" disabled={busy} onClick={() => close(false)}>
              Voltar
            </Button>
            <Button className="bg-basil hover:bg-basil/90 text-white" disabled={busy} onClick={() => void confirm("sugerido")}>
              {busy ? <Loader2 className="animate-spin" /> : <Check />} Está bom
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{rescheduling ? "Mudar horário" : "Quando publicar?"}</DialogTitle>
          <DialogDescription>
            “{post.title}”{rescheduling ? ` · hoje agendado para ${formatWhenBr(post.scheduledFor)}` : ""}
          </DialogDescription>
        </DialogHeader>

        {step.kind === "escolher" && (
          <div className="grid gap-2">
            <Button
              variant="outline"
              className="justify-start"
              disabled={busy}
              onClick={() => {
                setNow(Date.now());
                setStep({ kind: "confirmar", quando: "agora", label: "Publicar agora" });
              }}
            >
              <Send /> Publicar agora
            </Button>
            <Button variant="outline" className="justify-start" disabled={busy} onClick={() => setStep({ kind: "agendar" })}>
              <CalendarClock /> Agendar
            </Button>
            <Button
              className="bg-basil hover:bg-basil/90 h-auto justify-start py-2 text-left whitespace-normal text-white"
              disabled={busy || !options}
              onClick={() => void confirm("sugerido")}
            >
              {busy ? <Loader2 className="animate-spin" /> : <Clock />}
              {/* L16: o horário fica no próprio botão; agenda com um clique e o aviso traz o "Desfazer". */}
              <span className="grid">
                <span className="font-semibold">{options ? `Agendar para ${options.label}` : "Agendar no horário sugerido"}</span>
                <span className="text-xs font-normal opacity-90">horário sugerido{options?.reason ? ` · ${options.reason}` : ""}</span>
              </span>
            </Button>
          </div>
        )}

        {step.kind === "agendar" && (
          <div className="grid gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor={`quando-${post._id}`}>Quando?</Label>
              <Input
                id={`quando-${post._id}`}
                autoFocus
                placeholder="hoje 19h, amanhã às 12h, sexta à noite"
                value={text}
                onChange={(e) => {
                  setText(e.target.value);
                  setPicked("");
                  setNow(Date.now());
                }}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor={`quando-data-${post._id}`} className="text-muted-foreground text-xs">
                ou escolha a data e a hora (Brasília)
              </Label>
              <Input
                id={`quando-data-${post._id}`}
                type="datetime-local"
                value={picked}
                onChange={(e) => {
                  setPicked(e.target.value);
                  setText("");
                  setNow(Date.now());
                }}
              />
            </div>
            <p className={problem ? "text-destructive text-sm" : "text-muted-foreground text-sm"} role="status" aria-live="polite">
              {problem ??
                (chosen ? chosen.label.replace(/^Agendar para /, "→ ") : "Escreva do seu jeito; eu mostro aqui a data que entendi.")}
            </p>
            <DialogFooter>
              <Button variant="ghost" onClick={() => (rescheduling ? close(false) : setStep({ kind: "escolher" }))}>
                {rescheduling ? "Cancelar" : "Voltar"}
              </Button>
              <Button disabled={!chosen} onClick={() => chosen && setStep({ kind: "confirmar", ...chosen })}>
                Continuar
              </Button>
            </DialogFooter>
          </div>
        )}

        {step.kind === "confirmar" && (
          <div className="grid gap-3">
            <p className="text-sm">
              {step.quando === "agora"
                ? "O post sai agora no Instagram. Depois de publicado, só dá para apagar pelo app do Instagram."
                : `${rescheduling ? step.label.replace(/^Agendar para/, "Mudar para") : step.label}?`}
            </p>
            <DialogFooter>
              <Button variant="ghost" disabled={busy} onClick={() => setStep(first)}>
                Voltar
              </Button>
              <Button className="bg-basil hover:bg-basil/90 text-white" disabled={busy} onClick={() => void confirm(step.quando)}>
                {busy ? <Loader2 className="animate-spin" /> : <Check />} {step.quando === "agora" ? "Publicar agora" : "Confirmar"}
              </Button>
            </DialogFooter>
          </div>
        )}
        {!rescheduling && <StoryChoice a={a} choice={story} disabled={busy} />}
      </DialogContent>
    </Dialog>
  );
}
