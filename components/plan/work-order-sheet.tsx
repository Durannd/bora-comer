"use client";

import { useMutation } from "convex/react";
import { ClipboardList, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { businessTypeOf, verticalProfile } from "@/convex/lib/vertical";
import { useBusiness } from "@/hooks/use-business";
import {
  defaultOwner,
  deriveTheme,
  dueFromLabel,
  endOfDayBrt,
  MAX_EVIDENCE,
  OWNER_LABEL,
  REEVALUATE_OPTIONS,
  ownerOptionsFor,
  SHIFT_LABEL,
  shiftOptionsFor,
  THEME_LABEL,
  type WorkOrderOwner,
  type WorkOrderShift,
} from "@/convex/lib/workOrders";
import { SOURCE_LABEL } from "@/lib/agents";
import type { PlanAction } from "./types";
import { errorMessage } from "@/lib/errors";

const BRT = 3 * 3600000;
/** Data (yyyy-mm-dd) em Brasília para o <input type="date">, e o caminho de volta (fim do dia). */
const toDateInput = (ts: number) => new Date(ts - BRT).toISOString().slice(0, 10);
const fromDateInput = (value: string) => endOfDayBrt(Date.parse(`${value}T12:00:00Z`) + BRT);

/** Mensagem amigável (ConvexError.data); nunca o texto técnico do servidor. */
export const errorText = (error: unknown) => errorMessage(error);

/** Formulário "Virar ordem de serviço": responsável, turno, prazo, tema medido, evidência e reavaliação. */
export function WorkOrderSheet({
  action: a,
  businessId,
  open,
  onOpenChange,
}: {
  action: PlanAction;
  businessId: Id<"businesses">;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const business = useBusiness();
  const businessType = businessTypeOf({ businessType: business?.businessType, niche: business?.niche });
  const suggestedTheme = deriveTheme(
    a.evidence.map((e) => e.themes),
    `${a.title} ${a.insightTitle ?? ""}`,
    businessType,
  );

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      {/* A key reinicia o formulário quando ação/tipo/tema chegam ou mudam, sem efeito cascata. */}
      <WorkOrderForm
        key={`${a._id}:${businessType}:${suggestedTheme}`}
        action={a}
        businessId={businessId}
        businessType={businessType}
        suggestedTheme={suggestedTheme}
        onOpenChange={onOpenChange}
      />
    </Sheet>
  );
}

function WorkOrderForm({
  action: a,
  businessId,
  businessType,
  suggestedTheme,
  onOpenChange,
}: {
  action: PlanAction;
  businessId: Id<"businesses">;
  businessType: ReturnType<typeof businessTypeOf>;
  suggestedTheme: string;
  onOpenChange: (open: boolean) => void;
}) {
  const create = useMutation(api.workOrders.createFromAction);
  const router = useRouter();
  const vertical = verticalProfile(businessType);
  const [theme, setTheme] = useState(suggestedTheme);
  const [owner, setOwner] = useState<WorkOrderOwner>(defaultOwner(suggestedTheme, businessType));
  const [shift, setShift] = useState<WorkOrderShift>("todos");
  const [due, setDue] = useState(() => toDateInput(dueFromLabel(a.dueLabel, Date.now())));
  const [days, setDays] = useState<number>(7);
  const [evidence, setEvidence] = useState<Set<string>>(() => new Set(a.evidence.slice(0, MAX_EVIDENCE).map((e) => e.id)));
  const [saving, setSaving] = useState(false);
  const [minDate] = useState(() => toDateInput(Date.now()));

  const submit = async () => {
    setSaving(true);
    try {
      await create({
        businessId,
        actionId: a._id,
        owner,
        shift,
        dueAt: fromDateInput(due),
        theme,
        evidenceIds: [...evidence] as Id<"signals">[],
        reevaluateDays: days,
      });
      toast.success("Ordem de serviço criada", {
        description: "Mande para a equipe pelo WhatsApp ou imprima para o mural.",
        action: { label: "Ver ordens", onClick: () => router.push("/ordens") },
      });
      onOpenChange(false);
    } catch (error) {
      toast.error(errorText(error));
    } finally {
      setSaving(false);
    }
  };

  const field = "grid gap-1.5 text-sm";
  return (
    <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle className="flex items-center gap-2">
            <ClipboardList className="size-5" aria-hidden="true" /> Virar ordem de serviço
          </SheetTitle>
          <SheetDescription>{a.title}</SheetDescription>
        </SheetHeader>
        <div className="grid gap-4 px-4">
          <label className={field}>
            <span className="font-medium">Responsável</span>
            <NativeSelect className="w-full" value={owner} onChange={(e) => setOwner(e.target.value as WorkOrderOwner)}>
              {ownerOptionsFor(businessType).map((o) => (
                <NativeSelectOption key={o} value={o}>
                  {OWNER_LABEL[o]}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label className={field}>
            <span className="font-medium">Turno</span>
            <NativeSelect className="w-full" value={shift} onChange={(e) => setShift(e.target.value as WorkOrderShift)}>
              {shiftOptionsFor(businessType).map((s) => (
                <NativeSelectOption key={s} value={s}>
                  {SHIFT_LABEL[s]}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label className={field}>
            <span className="font-medium">Prazo</span>
            <input
              type="date"
              value={due}
              min={minDate}
              onChange={(e) => e.target.value && setDue(e.target.value)}
              className="border-input h-9 rounded-md border bg-transparent px-3 text-sm"
            />
          </label>
          <label className={field}>
            <span className="font-medium">Tema medido</span>
            <NativeSelect className="w-full" value={theme} onChange={(e) => setTheme(e.target.value)}>
              {vertical.themes.map((t) => (
                <NativeSelectOption key={t} value={t}>
                  {THEME_LABEL[t]}
                </NativeSelectOption>
              ))}
            </NativeSelect>
            {theme === "geral" && <span className="text-xs text-amber-800">Sem tema, não dá para medir o antes e o depois.</span>}
          </label>
          {a.evidence.length > 0 && (
            <fieldset className="grid gap-1.5 text-sm">
              <legend className="mb-1 font-medium">Evidência (até {MAX_EVIDENCE})</legend>
              {a.evidence.map((e) => {
                const id = `wo-ev-${e.id}`;
                const checked = evidence.has(e.id);
                return (
                  <label key={e.id} htmlFor={id} className="hover:bg-muted/60 flex cursor-pointer items-start gap-2 rounded-lg p-2 text-xs">
                    <Checkbox
                      id={id}
                      checked={checked}
                      onCheckedChange={() =>
                        setEvidence((prev) => {
                          const next = new Set(prev);
                          if (next.has(e.id)) next.delete(e.id);
                          else if (next.size < MAX_EVIDENCE) next.add(e.id);
                          return next;
                        })
                      }
                    />
                    <span>
                      <span className="text-muted-foreground">
                        {SOURCE_LABEL[e.source] ?? e.source}
                        {e.rating !== null ? ` · ${e.rating}★` : ""}
                      </span>
                      <span className="block">“{e.text.length > 120 ? `${e.text.slice(0, 119)}…` : e.text}”</span>
                    </span>
                  </label>
                );
              })}
              <span className="text-muted-foreground text-[11px]">A OS guarda só um trecho curto e a fonte, nunca o nome do cliente.</span>
            </fieldset>
          )}
          <label className={field}>
            <span className="font-medium">Reavaliar em</span>
            <NativeSelect className="w-full" value={String(days)} onChange={(e) => setDays(Number(e.target.value))}>
              {REEVALUATE_OPTIONS.map((d) => (
                <NativeSelectOption key={d} value={String(d)}>
                  {d} dias depois de feita
                </NativeSelectOption>
              ))}
            </NativeSelect>
            <span className="text-muted-foreground text-xs">
              Comparamos as reclamações do tema antes e depois da mudança, sem IA, só contando avaliações.
            </span>
          </label>
        </div>
        <SheetFooter>
          <Button onClick={submit} disabled={saving} className="min-h-11">
            {saving ? <Loader2 className="animate-spin" /> : <ClipboardList />} Criar ordem de serviço
          </Button>
        </SheetFooter>
    </SheetContent>
  );
}
