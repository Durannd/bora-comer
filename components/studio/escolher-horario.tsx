"use client";

import { Check, Loader2 } from "lucide-react";
import { useId, useState } from "react";
import { AvisoDeErro } from "@/components/app/aviso-de-erro";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { openingHoursNote } from "@/convex/lib/copilot";
import { formatWhenBr, MAX_AHEAD_MS, MIN_LEAD_MS } from "@/convex/lib/schedule";
import type { PostActions } from "./use-post-actions";

type Horas = Parameters<typeof openingHoursNote>[1];

/** "AAAA-MM-DDTHH:MM" (do seletor) no horário de Brasília. */
const doSeletor = (value: string) => (value ? Date.parse(`${value}:00-03:00`) : NaN);
const paraSeletor = (at: number) => new Date(at - 3 * 3_600_000).toISOString().slice(0, 16);

/** Dia e hora no seletor do próprio aparelho, com a data escrita por extenso antes de confirmar. */
export function EscolherHorario({ inicial, hours, busy, acao, onEscolher }: { inicial: number; hours?: Horas; busy: boolean; acao: string; onEscolher: (at: number) => void }) {
  const id = useId();
  const [value, setValue] = useState(() => paraSeletor(inicial));
  const [now, setNow] = useState(() => Date.now());
  const at = doSeletor(value);
  const problema = !Number.isFinite(at)
    ? "Escolha o dia e a hora."
    : at < now + MIN_LEAD_MS
      ? "Esse horário já passou. Escolha outro."
      : at > now + MAX_AHEAD_MS
        ? "Dá para agendar até 60 dias para a frente."
        : null;
  return (
    <div className="grid gap-3">
      <label htmlFor={id} className="text-base font-medium">
        Dia e hora
      </label>
      <Input
        id={id}
        type="datetime-local"
        value={value}
        min={paraSeletor(now)}
        onChange={(e) => {
          setValue(e.target.value);
          setNow(Date.now());
        }}
        className="min-h-14 rounded-2xl text-lg md:text-lg"
      />
      <p className={problema ? "text-destructive text-base" : "text-muted-foreground text-base"} role="status" aria-live="polite">
        {problema ?? `${formatWhenBr(at)}${openingHoursNote(at, hours)}`}
      </p>
      <Button className="bg-ember hover:bg-ember/90 min-h-14 rounded-2xl text-lg text-white" disabled={busy || Boolean(problema)} onClick={() => onEscolher(at)}>
        {busy ? <Loader2 className="animate-spin" /> : <Check />} {acao}
      </Button>
    </div>
  );
}

/** Post já agendado: só troca o horário. */
export function MudarHorario({ a, open, onOpenChange }: { a: PostActions; open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Mudar o horário</DialogTitle>
          <DialogDescription>Hoje ele está marcado para {formatWhenBr(a.post.scheduledFor)}.</DialogDescription>
        </DialogHeader>
        <AvisoDeErro falha={a.falha} assunto="mudar o horário de um post" guardado="O post segue marcado para o horário de antes." />
        {open && (
          <EscolherHorario
            inicial={a.post.scheduledFor}
            busy={a.busy}
            acao="Mudar"
            onEscolher={(at) => void a.reschedule(at).then((ok) => ok && onOpenChange(false))}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
